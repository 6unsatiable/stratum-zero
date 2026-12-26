import { parseDailyLink, type DailyLink } from "@stratum/shared";
import type { LobbyPlayer, ServerMsg } from "@stratum/shared";
import type { WsClient } from "../net/wsClient";
import { QUICK_CHAT } from "@stratum/shared";
import { h, clear } from "./dom";

/**
 * Co-op social layer: invite links (?join=CODE), public room browser + quick match, lobby chat. In-run quick chat is the stage-4
 * wheel (game/chat.ts + ui/chatWheel.ts), which sends the same server `chat` presets; this class only logs them for the lobby panel.
 * Chat text is player-authored (or a fixed preset index) and relayed verbatim by the server - never game state.
 */
const CHAT_MAX = 120;
const KEEP = 60;

export interface PublicRoom { code: string; players: number; max: number; host: string }
export interface SocialDeps {
  net: WsClient;
  getMode(): string; // "hub" | "run" | "ended"
  selfId(): string;
  players(): LobbyPlayer[];
  join(code: string): void;
  create(isPublic: boolean): void;
}

const CSS = `
.soc-box{display:flex;flex-direction:column;gap:.4em;margin-top:.8em}
.soc-box .k{font-size:.75em;letter-spacing:.12em;color:var(--dim)}
.soc-list{display:flex;flex-direction:column;gap:.35em;max-height:9em;overflow:auto}
.soc-row{display:flex;align-items:center;justify-content:space-between;gap:.6em;padding:.35em .6em;background:#100e0b;border:2px solid #2a2620}
.soc-row b{color:var(--amber)}
.soc-empty{color:var(--dim);font-size:.85em;padding:.3em 0}
.soc-chat{display:flex;flex-direction:column;gap:.4em;margin-top:.8em}
.soc-log{height:8.5em;overflow:auto;background:#0c0a08;border:2px solid #2a2620;padding:.4em .55em;font-size:.85em;line-height:1.35;word-break:break-word}
.soc-log .who{color:var(--amber);cursor:pointer}.soc-log .who.me{color:var(--cold);cursor:default}.soc-log .sys{color:var(--dim)}
.soc-presets{display:flex;flex-wrap:wrap;gap:.3em}.soc-presets .btn{font-size:.75em;padding:.25em .55em;min-height:0}
.soc-in{display:flex;gap:.4em}.soc-in input{flex:1;min-width:0}
.pl .kickb,.pl .rdy{margin-left:auto}
.pl .rdy{font-size:.75em;color:var(--cold)}.pl .rdy.no{color:var(--dim)}
.soc-pub{display:flex;align-items:center;gap:.5em;font-size:.85em;color:var(--dim)}
`;

export class Social {
  private log = h("div", { class: "soc-log", "aria-live": "polite" });
  private input = h("input", { class: "inp", type: "text", maxLength: CHAT_MAX, placeholder: "Message the squad", autocomplete: "off", spellcheck: false }) as HTMLInputElement;
  private chatEl: HTMLElement;
  private history: Array<{ from: string; name: string; text: string; ts: number }> = [];
  private muted = new Set<string>();
  private lastSend = 0;
  rooms: PublicRoom[] = [];
  private roomsEl = h("div", { class: "soc-list" });
  private browserEl: HTMLElement;
  private pubChk = h("input", { type: "checkbox", id: "pub-room" }) as HTMLInputElement;
  onChange: () => void = () => {};

  constructor(private d: SocialDeps) {
    const st = document.createElement("style"); st.textContent = CSS; document.head.append(st);
    this.chatEl = this.buildChat();
    this.browserEl = this.buildBrowser();
  }

  // ───────────── invite links ─────────────
  static inviteUrl(code: string) { return `${location.origin}${location.pathname}?join=${encodeURIComponent(code)}`; }
  /** Returns the room code from `?join=CODE` (and strips it from the address bar so reloads don't re-join). */
  consumeDeepLink(): string | null {
    const q = new URLSearchParams(location.search);
    const raw = q.get("join");
    if (!raw) return null;
    q.delete("join");
    try { history.replaceState(null, "", location.pathname + (q.toString() ? `?${q}` : "") + location.hash); } catch { /* ignore */ }
    const code = raw.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 16);
    return code.length >= 1 ? code : null;
  }
  /** `?daily=...` from a "beat my floor" link, stripped from the address bar like `?join`. */
  consumeDailyLink(): DailyLink | null {
    const link = parseDailyLink(location.search);
    if (!link) return null;
    const q = new URLSearchParams(location.search);
    for (const k of ["daily", "floor", "by"]) q.delete(k);
    try { history.replaceState(null, "", location.pathname + (q.toString() ? `?${q}` : "") + location.hash); } catch { /* ignore */ }
    return link;
  }
  /** Phone share sheet where there is one, else copy the link. Call it straight from a tap. */
  static async shareInvite(code: string, btn?: HTMLButtonElement) {
    const url = Social.inviteUrl(code);
    const nav = navigator as Navigator & { share?: (d: unknown) => Promise<void> };
    if (nav.share && matchMedia("(pointer: coarse)").matches) {
      try { await nav.share({ title: "Stratum Zero", text: "Come down the mine with me.", url }); return; } catch (e) { if ((e as Error)?.name === "AbortError") return; }
    }
    if (btn) await Social.copy(url, btn); else await navigator.clipboard?.writeText(url).catch(() => {});
  }
  static async copy(url: string, btn: HTMLButtonElement) {
    try { await navigator.clipboard.writeText(url); } catch {
      const t = h("textarea", { value: url, style: { position: "fixed", opacity: "0" } }); document.body.append(t); t.select(); try { document.execCommand("copy"); } catch { /* ignore */ } t.remove();
    }
    const orig = (btn.dataset.orig ??= btn.textContent || "Invite Friends");
    const prevTimer = Number(btn.dataset.copyTimer || 0);
    if (prevTimer) clearTimeout(prevTimer);
    btn.textContent = "Copied";
    btn.dataset.copyTimer = String(window.setTimeout(() => { btn.textContent = orig; delete btn.dataset.copyTimer; }, 1200));
  }

  // ───────────── public rooms / quick match ─────────────
  async refreshRooms(): Promise<PublicRoom[]> {
    try {
      const r = await fetch("/api/rooms", { cache: "no-store" });
      if (r.ok) this.rooms = ((await r.json()) as { rooms: PublicRoom[] }).rooms ?? [];
    } catch { this.rooms = []; }
    this.renderRooms();
    return this.rooms;
  }
  async quickMatch() {
    const rooms = await this.refreshRooms();
    const open = rooms.find((r) => r.players < r.max);
    if (open) this.d.join(open.code); else this.d.create(true);
  }
  private renderRooms() {
    const active = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const focusRoom = active && this.roomsEl.contains(active) ? active.getAttribute("data-room") : null;
    clear(this.roomsEl);
    if (!this.rooms.length) { this.roomsEl.append(h("div", { class: "soc-empty" }, "No open public lobbies right now.")); return; }
    for (const r of this.rooms) this.roomsEl.append(h("div", { class: "soc-row" },
      h("span", null, h("b", null, r.code), ` ${r.host || "Miner"}'s squad`), h("span", null, `${r.players}/${r.max} `),
      h("button", { class: "btn small", type: "button", "data-room": r.code, on: { click: () => this.d.join(r.code) } }, "Join")));
    if (focusRoom) {
      const target = this.roomsEl.querySelector<HTMLElement>(`[data-room="${focusRoom.replace(/"/g, '\\"')}"]`)
        ?? this.roomsEl.querySelector<HTMLElement>("[data-room]");
      target?.focus();
    }
  }
  private buildBrowser(): HTMLElement {
    return h("div", { class: "soc-box" },
      h("span", { class: "k" }, "PUBLIC LOBBIES"),
      this.roomsEl,
      h("div", { class: "row" },
        h("button", { class: "btn small primary", type: "button", on: { click: () => void this.quickMatch() } }, "Quick Match"),
        h("button", { class: "btn small", type: "button", on: { click: () => void this.refreshRooms() } }, "Refresh")),
      h("label", { class: "soc-pub" }, this.pubChk, "List my new room publicly"));
  }
  /** Element for the offline Hub tab (browser + quick match). Refreshes on each call. */
  browser(): HTMLElement { void this.refreshRooms(); this.renderRooms(); return this.browserEl; }
  get createPublic() { return this.pubChk.checked; }

  // ───────────── chat ─────────────
  /** Element for the in-room lobby. */
  chatPanel(): HTMLElement { this.renderLog(); return this.chatEl; }
  private buildChat(): HTMLElement {
    const presets = h("div", { class: "soc-presets" }, ...QUICK_CHAT.map((t, i) => h("button", { class: "btn", type: "button", on: { click: () => this.sendPreset(i) } }, t)));
    const send = () => { const t = this.input.value.trim(); if (t && this.sendText(t)) this.input.value = ""; };
    this.input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" && !e.repeat) send(); });
    return h("div", { class: "soc-chat" }, h("span", { class: "k" }, "SQUAD CHAT"), this.log, presets,
      h("div", { class: "soc-in" }, this.input, h("button", { class: "btn small", type: "button", on: { click: send } }, "Send")));
  }
  sendPreset(i: number) { if (this.throttled()) return; this.d.net.send({ t: "chat", preset: i }); }
  sendText(text: string): boolean { if (this.throttled()) return false; this.d.net.send({ t: "chat", text: text.slice(0, CHAT_MAX) }); return true; }
  private throttled() { const n = Date.now(); if (n - this.lastSend < 400) return true; this.lastSend = n; return false; }

  isMuted(id: string) { return this.muted.has(id); }
  toggleMute(id: string) {
    const m = !this.muted.has(id);
    if (m) this.muted.add(id); else this.muted.delete(id);
    this.d.net.send({ t: "mute", id, muted: m });
    this.sys(`${this.nameOf(id)} ${m ? "muted" : "unmuted"}`);
  }
  private nameOf(id: string) { return this.d.players().find((p) => p.id === id)?.name ?? "player"; }

  onMsg(m: ServerMsg) {
    if (m.t !== "chat") return;
    if (this.muted.has(m.from)) return;
    this.history.push({ from: m.from, name: m.name, text: m.text, ts: m.ts });
    if (this.history.length > KEEP) this.history.shift();
    this.renderLog();
  }
  /** Call on `joined` for a fresh room and on leave: clears history + mutes. */
  reset() { this.history = []; this.muted.clear(); this.renderLog(); }
  private sys(text: string) { this.history.push({ from: "", name: "", text, ts: Date.now() }); this.renderLog(); }

  private renderLog() {
    clear(this.log);
    const me = this.d.selfId();
    for (const c of this.history) {
      if (!c.from) { this.log.append(h("div", { class: "sys" }, c.text)); continue; }
      const who = h("span", { class: `who${c.from === me ? " me" : ""}`, title: c.from === me ? "" : "Click to mute / unmute", on: { click: () => { if (c.from !== me) this.toggleMute(c.from); } } }, c.name || "Miner");
      this.log.append(h("div", null, who, ": ", c.text));
    }
    this.log.scrollTop = this.log.scrollHeight;
  }
}
