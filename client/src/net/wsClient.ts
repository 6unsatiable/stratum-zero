import { isMobileDevice } from "../engine/device";
import { guestId } from "./account";
import { visitFacts } from "../ops/visit";
import { ItemMirror, KEEPALIVE_MS, RECONNECT_GRACE_MS, type CharacterConfig, type ClientMsg, type InvPos, type RunMode, type ScarePref, type ServerMsg } from "@stratum/shared";

/**
 * Typed, reconnecting WebSocket client.
 *  - join(): remembers { roomCode, token } in sessionStorage so reloads and dropped sockets resume the same slot (30s server grace).
 *  - exponential backoff reconnect, gives up once the server grace window has certainly expired.
 *  - 25s keepalive + 2s RTT probe, clean reconnect on visibility/orientation/online changes, stale-socket watchdog.
 */
export type NetStatus = "idle" | "connecting" | "open" | "reconnecting" | "lost";

export interface JoinParams { roomCode: string; name: string; character: CharacterConfig; sessionToken?: string; public?: boolean; newbie?: boolean; career?: number; /** scare setting (0 full, 1 soft, 2 off) sent with every (re)join */ scare?: ScarePref }
interface Session { roomCode: string; token: string; lastSeen: number }
const SESSION_KEY = "stratum-zero/session";

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null") as Session | null;
    if (s && typeof s === "object" && typeof s.roomCode === "string" && typeof s.token === "string" && typeof s.lastSeen === "number" && Number.isFinite(s.lastSeen) && Date.now() - s.lastSeen < RECONNECT_GRACE_MS - 2000) return s;
  } catch { /* ignore */ }
  return null;
}
export function clearSession() { try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ } }

type Listener = (m: ServerMsg) => void;

export class WsClient {
  status: NetStatus = "idle";
  /** round trip in ms: the middle of the last few probes, so one stutter of this device does not read as a bad connection */
  rtt = 0;
  private rtts: number[] = [];
  private lastSnapAt = 0;
  private firstProbe = 0;
  /** ms since the last snapshot arrived (0 when none is expected), counted here so held or slow handling does not look like the network */
  snapAge() { return this.lastSnapAt ? Date.now() - this.lastSnapAt : 0; }
  /** last notice received before a close (rejection reason: "Room is full", ...) */
  lastNotice = "";
  private lastNoticeAt = 0;
  onMessage: Listener = () => {};
  onStatus: (s: NetStatus, info?: string) => void = () => {};

  private ws: WebSocket | null = null;
  private params: JoinParams | null = null;
  private token = "";
  private attempt = 0;
  private retryTimer = 0;
  private keepTimer = 0;
  private rttTimer = 0;
  private watchTimer = 0;
  private probeTimer = 0;
  private wantOpen = false;
  private lostSince = 0;
  private lastMsgAt = 0;
  private lastPongAt = 0;
  private hiddenAt = 0;
  private cleanups: Array<() => void> = [];
  private suppressRetry = false;
  /** rebuilds the full item list from the server's delta snapshots, so game code always sees `snapshot.items` in full */
  private items = new ItemMirror();

  constructor() {
    const on = (t: EventTarget, ev: string, f: () => void) => { t.addEventListener(ev, f); this.cleanups.push(() => t.removeEventListener(ev, f)); };
    on(document, "visibilitychange", () => {
      if (document.hidden) { this.hiddenAt = Date.now(); return; }
      const away = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
      this.hiddenAt = 0;
      this.checkHealth(away > 4000);
    });
    on(window, "pageshow", () => this.checkHealth(true));
    on(window, "online", () => this.checkHealth(true));
    on(window, "orientationchange", () => this.probe(1500));
    if (screen.orientation) on(screen.orientation, "change", () => this.probe(1500));
  }

  get connected() { return this.status === "open"; }
  get hasToken() { return !!this.token; }
  /** the current websocket join token (empty string if none); used as guestKey when upgrading a guest to an account */
  get guestKey() { return this.token; }

  /** Start (or resume) a session in a room. */
  join(p: JoinParams, resumeToken?: string) {
    this.params = p; this.token = resumeToken ?? ""; this.wantOpen = true; this.attempt = 0; this.lostSince = 0; this.lastNotice = "";
    this.suppressRetry = false;
    this.open("connecting");
  }

  send(m: ClientMsg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(m)); return true; }
    return false;
  }

  /** Drop a hotbar (default) or pack slot into the world; the server validates and answers with a snapshot/fx/notice. */
  drop(slot: number, from: "hotbar" | "pack" = "hotbar", count?: number) { return this.send(count ? { t: "drop", slot, from, count } : { t: "drop", slot, from }); }
  /** Inventory screen: move (merge / swap / place) a slot, split a stack, sort the pack. `item` = the itemId the UI saw, so a stale click is a server no-op. */
  invMove(from: InvPos, to: InvPos, count?: number, item?: string) { return this.send({ t: "inv_move", from, to, ...(count ? { count } : {}), ...(item ? { item } : {}) }); }
  invSplit(from: InvPos, count?: number, item?: string) { return this.send({ t: "inv_split", from, ...(count ? { count } : {}), ...(item ? { item } : {}) }); }
  invSort() { return this.send({ t: "inv_sort" }); }

  /** Scare setting (0 full, 1 soft, 2 off): remembered for reconnects and sent to the server (it clamps and rate limits). */
  setScare(scare: ScarePref) { if (this.params) this.params.scare = scare; return this.send({ t: "prefs", scare }); }
  /** Trader / bench / altar panel action; "close" ignores the id. */
  trade(op: "buy" | "sell" | "craft" | "repair" | "close", id = "") { return this.send({ t: "trade", op, id }); }
  /** Room pause (run phase): on freezes the world for everyone, off asks for the resume countdown. The server enforces limits and answers with a `paused` message. */
  pause(on: boolean) { return this.send({ t: "pause", on }); }
  /** Reserved: perks + starting item (account players, hub phase). */
  setLoadout(perks: string[], startItem: string | null) { return this.send({ t: "set_loadout", perks, startItem }); }
  /** Host: start a run. mutators (max 3) are checked against the host's rank server-side. */
  startRun(o: { mode?: RunMode; resume?: boolean; tier?: number; mutators?: string[]; weekly?: boolean; darkRun?: number; startFloor?: number } = {}) { return this.send({ t: "start", ...o }); }

  // social helpers (server validates/limits everything; these are thin typed senders)
  sendChat(text: string) { return this.send({ t: "chat", text: text.slice(0, 120) }); }
  sendQuickChat(preset: number) { return this.send({ t: "chat", preset }); }
  setReady(ready: boolean) { return this.send({ t: "ready", ready }); }
  kick(id: string) { return this.send({ t: "kick", id }); }
  mute(id: string, muted: boolean) { return this.send({ t: "mute", id, muted }); }
  setRoomPublic(isPublic: boolean) { return this.send({ t: "room_opts", public: isPublic }); }
  voteCard(id: string) { return this.send({ t: "card_vote", id }); }
  recall(targetId?: string) { return this.send({ t: "elevator", choice: "recall", targetId }); }

  /** Intentionally leave the room (no reconnect). */
  leave() {
    this.wantOpen = false; this.params = null; this.token = ""; clearSession();
    this.teardown(4001); // 4001: deliberate leave, the server frees the slot immediately
    this.setStatus("idle");
  }

  dispose() { this.leave(); this.cleanups.forEach((c) => c()); this.cleanups = []; }

  private open(initial: NetStatus) {
    this.teardown();
    if (!this.params) return;
    this.setStatus(initial);
    const proto = location.protocol === "https:" ? "wss" : "ws";
    let ws: WebSocket;
    try { ws = new WebSocket(`${proto}://${location.host}/ws`); } catch { this.scheduleRetry(); return; }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws || !this.params) return;
      this.items.reset();
      const p = this.params;
      ws.send(JSON.stringify({ t: "join", roomCode: p.roomCode, name: p.name, character: p.character, token: this.token || undefined, sessionToken: p.sessionToken, guestId: p.sessionToken ? undefined : guestId(), public: p.public || undefined, newbie: p.newbie || undefined, scare: p.scare, career: p.career, device: isMobileDevice ? "phone" : "desktop", auto: navigator.webdriver || undefined, ...visitFacts() } satisfies ClientMsg));
      this.lastMsgAt = this.lastPongAt = Date.now();
      this.rtts.length = 0; this.rtt = 0; this.lastSnapAt = 0;
      this.startTimers();
    };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      this.lastMsgAt = Date.now();
      let m: ServerMsg;
      try { m = JSON.parse(e.data as string) as ServerMsg; } catch { return; }
      if (!m || typeof m !== "object" || typeof m.t !== "string") return;
      if (m.t === "floor_init") this.items.reset();
      else if (m.t === "snapshot") { m.items = this.items.apply(m); this.lastSnapAt = Date.now(); }
      if (m.t === "floor_init" || m.t === "lobby" || m.t === "run_end" || m.t === "paused") this.lastSnapAt = 0;
      if (m.t === "pong_keepalive") { this.lastPongAt = Date.now(); if (!document.hidden) { this.rtts.push(Math.max(0, Math.round(Date.now() - m.ts))); if (this.rtts.length > 5) this.rtts.shift(); this.rtt = [...this.rtts].sort((a, b) => a - b)[(this.rtts.length - 1) >> 1]!; } return; }
      if (m.t === "joined") {
        this.token = m.token; this.attempt = 0; this.lostSince = 0;
        this.params = this.params ? { ...this.params, roomCode: m.roomCode } : this.params;
        this.saveSession(m.roomCode);
        this.setStatus("open");
      } else if (m.t === "notice") { this.lastNotice = m.text; this.lastNoticeAt = Date.now(); }
      this.onMessage(m);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null; this.stopTimers();
      if (!this.wantOpen) return;
      // 1008/1013: server rejected us (room full, run in progress, rate limit): do not hammer it.
      if (ev.code === 1008 || ev.code === 1013 || this.suppressRetry) {
        this.wantOpen = false; clearSession();
        // a rejection sends its notice right before closing; an older notice is just in-game chatter ("Event room spotted")
        const why = Date.now() - this.lastNoticeAt < 3000 ? this.lastNotice : "";
        this.setStatus("lost", why || ev.reason || "Connection refused");
        return;
      }
      this.scheduleRetry();
    };
    ws.onerror = () => { /* followed by close */ };
  }

  private saveSession(roomCode: string) {
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ roomCode, token: this.token, lastSeen: Date.now() } satisfies Session)); } catch { /* ignore */ }
  }

  private scheduleRetry() {
    if (!this.wantOpen) return;
    if (!this.lostSince) this.lostSince = Date.now();
    if (Date.now() - this.lostSince > RECONNECT_GRACE_MS - 1500) {
      this.wantOpen = false; clearSession();
      this.setStatus("lost", "Connection lost - the slot was released");
      return;
    }
    this.setStatus("reconnecting");
    const delay = Math.min(3000, 250 * 2 ** this.attempt) * (0.8 + Math.random() * 0.4);
    this.attempt++;
    clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.open("reconnecting"), delay);
  }

  private startTimers() {
    this.stopTimers();
    this.keepTimer = window.setInterval(() => this.send({ t: "ping_keepalive", ts: Date.now() }), KEEPALIVE_MS);
    this.rttTimer = window.setInterval(() => {
      this.send({ t: "ping_keepalive", ts: Date.now() });
      if (this.token && this.params) this.saveSession(this.params.roomCode);
    }, 2000);
    this.firstProbe = window.setTimeout(() => this.send({ t: "ping_keepalive", ts: Date.now() }), 1200);
    // watchdog: the server snapshots at 20Hz in a run and pongs every 5s; 12s of silence = zombie socket
    this.watchTimer = window.setInterval(() => {
      if (this.status === "open" && Date.now() - this.lastMsgAt > 12_000) this.forceReconnect();
    }, 3000);
  }
  private stopTimers() { clearInterval(this.keepTimer); clearInterval(this.rttTimer); clearTimeout(this.firstProbe); clearInterval(this.watchTimer); clearTimeout(this.probeTimer); this.probeTimer = 0; }

  private teardown(code?: number) {
    clearTimeout(this.retryTimer); this.stopTimers();
    const ws = this.ws; this.ws = null;
    if (ws) {
      ws.onmessage = ws.onclose = ws.onerror = null;
      if (ws.readyState === WebSocket.CONNECTING) ws.onopen = () => { try { ws.close(1000); } catch { /* ignore */ } }; // avoid "closed before established" noise
      else { ws.onopen = null; try { ws.close(code ?? 1000); } catch { /* ignore */ } }
    }
  }

  /** Drop the current socket and reconnect with our token (slot is held for 30s server side). */
  forceReconnect() {
    if (!this.wantOpen || !this.params) return;
    this.teardown(); this.attempt = 0;
    this.lostSince = this.lostSince || Date.now();
    this.open("reconnecting");
  }

  /** Ping and reconnect if no pong arrives within `ms`. */
  probe(ms: number) {
    if (!this.wantOpen) return;
    if (this.status !== "open") { this.forceReconnect(); return; }
    const before = this.lastPongAt;
    this.send({ t: "ping_keepalive", ts: Date.now() });
    clearTimeout(this.probeTimer);
    this.probeTimer = window.setTimeout(() => { this.probeTimer = 0; if (this.wantOpen && this.lastPongAt === before) this.forceReconnect(); }, ms);
  }

  private checkHealth(force: boolean) {
    if (!this.wantOpen) return;
    if (this.status !== "open" || force) { if (this.status === "open") this.probe(1200); else this.forceReconnect(); }
    else this.probe(1500);
  }

  private setStatus(s: NetStatus, info?: string) {
    const changed = this.status !== s;
    this.status = s;
    if (s === "open") this.lostSince = 0;
    if (changed || info) this.onStatus(s, info);
  }
}
