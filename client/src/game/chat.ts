import { QUICK_CHAT, SALUTE_PRESET } from "@stratum/shared";

/**
 * Quick-chat adapter. The wheel UI talks only to this module; `transport` is wired to the real server chat
 * (`{ t: "chat", preset }`, relayed back to everyone in the room including the sender). Phrases that point at something
 * also fire the existing "ping" action so teammates get a world marker. Without a transport (not connected) lines are echoed locally.
 */
export interface Phrase { id: string; text: string; /** index into the shared QUICK_CHAT list = wire preset */ preset: number; /** also drop a world ping where the player is looking */ ping: boolean }
const WHEEL: Array<[string, boolean, number]> = [["see", true, 0], ["check", true, 1], ["elevator", true, 2], ["danger", true, 3], ["help", false, 4], ["follow", false, 5], ["wait", false, 6], ["clear", false, 7], ["salute", false, SALUTE_PRESET]];
export const PHRASES: Phrase[] = WHEEL.map(([id, ping, preset]) => ({ id, text: QUICK_CHAT[preset]!, preset, ping }));
export const PHRASE_BY_ID = new Map(PHRASES.map((p) => [p.id, p]));

export interface ChatLine { who: string; text: string; self: boolean; at: number }
export interface ChatTransport { send(p: Phrase): void }

class ChatAdapter {
  transport: ChatTransport | null = null;
  private subs = new Set<(l: ChatLine) => void>();
  /** called when a phrase wants a world ping (the game sends the `ping` action) */
  onPing: (() => void) | null = null;
  onLine(f: (l: ChatLine) => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  private emit(l: ChatLine) { this.subs.forEach((f) => f(l)); }

  send(p: Phrase, selfName: string) {
    if (p.ping) this.onPing?.();
    if (!this.transport) { this.emit({ who: selfName, text: p.text, self: true, at: performance.now() }); return; }
    try { this.transport.send(p); } catch { /* socket closing */ }
  }
  /** Server `{ t: "chat", from (player id), name, text }` relay (the sender gets its own line back). Never throws. */
  onServerMsg(m: unknown, selfId: string) {
    if (!m || typeof m !== "object") return;
    const o = m as Record<string, unknown>;
    if (o.t !== "chat" || typeof o.text !== "string" || !o.text) return;
    this.emit({ who: typeof o.name === "string" && o.name ? o.name : "Miner", text: o.text.slice(0, 120), self: o.from === selfId, at: performance.now() });
  }
}
export const chat = new ChatAdapter();
