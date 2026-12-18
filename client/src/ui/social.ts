import type { LobbyPlayer, ServerMsg } from "@stratum/shared";
import type { WsClient } from "../net/wsClient";
import { h, clear } from "./dom";

/**
 * Co-op social layer: invite links (?join=CODE), public room browser + quick match, lobby chat, in-run quick-chat.
 * Chat text is player-authored (or a fixed preset index) and relayed verbatim by the server - never game state.
 */
export const QUICK_CHAT = ["Follow me", "Wait here", "Need help!", "Do you see that?", "Reality check please", "Heading to the elevator", "Thanks", "Nice one"];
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
.soc-toast{position:fixed;left:.8em;bottom:5.5em;z-index:30;display:flex;flex-direction:column;gap:.25em;pointer-events:none;max-width:min(26em,70vw);font-size:.9em}
.soc-toast div{background:rgba(12,10,8,.78);padding:.25em .55em;border-left:3px solid var(--amber);color:var(--bone);transition:opacity .6s}
.soc-toast .who{color:var(--amber)}
.soc-wheel{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:40;background:rgba(12,10,8,.9);border:2px solid var(--line);padding:.7em 1em;display:none;pointer-events:none;color:var(--bone)}
.soc-wheel.on{display:block}.soc-wheel div{padding:.1em 0}.soc-wheel b{color:var(--amber);margin-right:.5em}
.soc-chatbtn{position:fixed;right:.8em;bottom:5.5em;z-index:30;display:none}
.pl .kickb,.pl .rdy{margin-left:auto}
.pl .rdy{font-size:.75em;color:var(--cold)}.pl .rdy.no{color:var(--dim)}
.soc-pub{display:flex;align-items:center;gap:.5em;font-size:.85em;color:var(--dim)}
`;

export class Social {
  /** run-time overlay (mount once on the game root) */
  readonly overlayEl = h("div", { class: "soc-overlay" });
  private toast = h("div", { class: "soc-toast" });
  private wheel = h("div", { class: "soc-wheel" });
  private chatBtn!: HTMLButtonElement;
  private log = h("div", { class: "soc-log", "aria-live": "polite" });
  private input = h("input", { class: "inp", type: "text", maxLength: CHAT_MAX, placeholder: "Message the squad", autocomplete: "off", spellcheck: false }) as HTMLInputElement;
  private chatEl: HTMLElement;
  private history: Array<{ from: string; name: string; text: string; ts: number }> = [];
  private muted = new Set<string>();
  private lastSend = 0;
  private wheelOpen = false;
  rooms: PublicRoom[] = [];
  private roomsEl = h("div", { class: "soc-list" });
  private browserEl: HTMLElement;
  private pubChk = h("input", { type: "checkbox", id: "pub-room" }) as HTMLInputElement;
  onChange: () => void = () => {};

  constructor(private d: SocialDeps) {
    const st = document.createElement("style"); st.textContent = CSS; document.head.append(st);
    this.overlayEl.append(this.toast, this.wheel);
    this.chatBtn = h("button", { class: "btn small soc-chatbtn", type: "button", on: { click: () => this.promptSend() } }, "Chat") as HTMLButtonElement;
    this.overlayEl.append(this.chatBtn);
    this.chatEl = this.buildChat();
    this.browserEl = this.buildBrowser();
    window.addEventListener("keydown", (e) => this.onKey(e), true);
    window.addEventListener("keyup", (e) => this.onKeyUp(e), true);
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
  async copyInvite(code: string, btn: HTMLButtonElement) {
    const url = Social.inviteUrl(code);
    try { await navigator.clipboard.writeText(url); } catch {
      const t = h("textarea", { value: url, style: { position: "fixed", opacity: "0" } }); document.body.append(t); t.select(); try { document.execCommand("copy"); } catch { /* ignore */ } t.remove();
    }
    const old = btn.textContent; btn.textContent = "Copied"; setTimeout(() => (btn.textContent = old), 1200);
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
    clear(this.roomsEl);
    if (!this.rooms.length) { this.roomsEl.append(h("div", { class: "soc-empty" }, "No open public lobbies right now.")); return; }
    for (const r of this.rooms) this.roomsEl.append(h("div", { class: "soc-row" },
      h("span", null, h("b", null, r.code), ` ${r.host || "Miner"}'s squad`), h("span", null, `${r.players}/${r.max} `),
      h("button", { class: "btn small", type: "button", on: { click: () => this.d.join(r.code) } }, "Join")));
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
    const send = () => { const t = this.input.value.trim(); if (t) { this.sendText(t); this.input.value = ""; } };
    this.input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") send(); });
    return h("div", { class: "soc-chat" }, h("span", { class: "k" }, "SQUAD CHAT"), this.log, presets,
      h("div", { class: "soc-in" }, this.input, h("button", { class: "btn small", type: "button", on: { click: send } }, "Send")));
  }
  sendPreset(i: number) { if (this.throttled()) return; this.d.net.send({ t: "chat", preset: i }); }
  sendText(text: string) { if (this.throttled()) return; this.d.net.send({ t: "chat", text: text.slice(0, CHAT_MAX) }); }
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
    if (this.d.getMode() === "run") this.showToast(m.name, m.text);
  }
  /** Call on `joined` for a fresh room and on leave: clears history + mutes. */
  reset() { this.history = []; this.muted.clear(); this.renderLog(); clear(this.toast); }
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
  private showToast(name: string, text: string) {
    const el = h("div", null, h("span", { class: "who" }, name), ": ", text);
    this.toast.append(el);
    while (this.toast.children.length > 4) this.toast.firstElementChild?.remove();
    setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 700); }, 6000);
  }

  // ───────────── in-run quick chat: hold T, press 1-8 (no pointer-lock loss, no hotbar conflict) ─────────────
  /** Call when the view mode changes. */
  setMode(mode: string) {
    this.chatBtn.style.display = mode === "run" ? "block" : "none";
    if (mode !== "run") { clear(this.toast); this.closeWheel(); }
  }
  private openWheel() {
    this.wheelOpen = true; clear(this.wheel);
    this.wheel.append(...QUICK_CHAT.map((t, i) => h("div", null, h("b", null, String(i + 1)), t)));
    this.wheel.classList.add("on");
  }
  private closeWheel() { this.wheelOpen = false; this.wheel.classList.remove("on"); }
  private onKey(e: KeyboardEvent) {
    if (this.d.getMode() !== "run" || (e.target instanceof HTMLInputElement)) return;
    if (e.code === "KeyT" && !e.repeat) { this.openWheel(); e.stopImmediatePropagation(); return; }
    if (this.wheelOpen && /^Digit[1-8]$/.test(e.code)) { this.sendPreset(Number(e.code.slice(5)) - 1); this.closeWheel(); e.stopImmediatePropagation(); e.preventDefault(); }
  }
  private onKeyUp(e: KeyboardEvent) { if (e.code === "KeyT") this.closeWheel(); }
  /** Touch / fallback: pick a preset from a prompt-free popup (cycles presets via the wheel). */
  private promptSend() { this.wheelOpen ? this.closeWheel() : this.openWheelTouch(); }
  private openWheelTouch() {
    this.wheelOpen = true; clear(this.wheel);
    this.wheel.style.pointerEvents = "auto";
    this.wheel.append(...QUICK_CHAT.map((t, i) => h("div", null, h("button", { class: "btn small", type: "button", on: { click: () => { this.sendPreset(i); this.closeWheel(); this.wheel.style.pointerEvents = "none"; } } }, t))));
    this.wheel.classList.add("on");
  }
}
