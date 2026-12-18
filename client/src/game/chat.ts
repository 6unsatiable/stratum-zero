/**
 * Quick-chat adapter. The wheel UI talks only to this module, so wiring real server chat later is a one-liner:
 *
 *   chat.transport = { send: (p) => net.send({ t: "chat", phrase: p.id } as ClientMsg) };
 *
 * until then phrases are shown locally and, for the ones that point at something, sent as the existing "ping" action so
 * teammates still get a world marker. Incoming `{ t: "chat", from, phrase | text }` messages (once the server has them)
 * are accepted structurally in `onServerMsg`.
 */
export interface Phrase { id: string; text: string; /** also drop a world ping where the player is looking */ ping: boolean }
export const PHRASES: Phrase[] = [
  { id: "see", text: "Do you see that?", ping: true },
  { id: "check", text: "Check this", ping: true },
  { id: "elevator", text: "Elevator!", ping: true },
  { id: "danger", text: "Danger!", ping: true },
  { id: "help", text: "Need help!", ping: false },
  { id: "follow", text: "Follow me", ping: false },
  { id: "wait", text: "Wait for me", ping: false },
  { id: "clear", text: "Looks clear", ping: false },
];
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
    this.emit({ who: selfName, text: p.text, self: true, at: performance.now() });
    if (p.ping) this.onPing?.();
    try { this.transport?.send(p); } catch { /* server may not support chat yet */ }
  }
  /** Accepts `{ t: "chat", from?: string (name), phrase?: id, text?: string }`. Never throws. */
  onServerMsg(m: unknown, nameOf: (idOrName: string) => string) {
    if (!m || typeof m !== "object") return;
    const o = m as Record<string, unknown>;
    if (o.t !== "chat") return;
    const phrase = typeof o.phrase === "string" ? PHRASE_BY_ID.get(o.phrase) : undefined;
    const text = phrase?.text ?? (typeof o.text === "string" ? o.text.slice(0, 80) : "");
    if (!text) return;
    this.emit({ who: nameOf(typeof o.from === "string" ? o.from : "Miner"), text, self: false, at: performance.now() });
  }
}
export const chat = new ChatAdapter();
