/**
 * Chat helpers. Chat content is ONLY what a player typed or a fixed preset index: the server never composes chat text
 * from game state, so chat can never carry private (per-player) hallucination information.
 */
export const CHAT_MAX_LEN = 120;

/** Quick-chat presets (index is the wire value; keep this list append-only and static). */
export const QUICK_CHAT: readonly string[] = [
  "Follow me",
  "Wait here",
  "Need help!",
  "Do you see that?",
  "Reality check please",
  "Heading to the elevator",
  "Thanks",
  "Nice one",
];

// Small blocklist; matched after normalising leetspeak/spacing. Masked rather than rejected.
const BAD = ["fuck", "shit", "bitch", "cunt", "dick", "cock", "pussy", "asshole", "bastard", "slut", "whore", "nigger", "nigga", "faggot", "retard", "rape", "nazi"];
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };

export function filterText(input: string): string {
  // strip control / zero-width / bidi characters, collapse whitespace
  let s = input.normalize("NFKC").replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/https?:\/\/\S+|www\.\S+/gi, "[link]");
  if (s.length > CHAT_MAX_LEN) s = s.slice(0, CHAT_MAX_LEN).trim();
  // build a normalised, letters-only view with a map back to original indices
  const idx: number[] = []; let norm = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!.toLowerCase();
    const m = LEET[ch] ?? ch;
    if (/[a-z]/.test(m)) { if (norm.length && norm[norm.length - 1] === m && idx.length) { /* keep repeats: collapse below */ } norm += m; idx.push(i); }
  }
  const collapsed: string[] = []; const cidx: number[] = [];
  for (let i = 0; i < norm.length; i++) if (norm[i] !== norm[i - 1]) { collapsed.push(norm[i]!); cidx.push(idx[i]!); }
  const flat = collapsed.join("");
  const mask = new Array<boolean>(s.length).fill(false);
  for (const w of BAD) {
    const cw = w.replace(/(.)\1+/g, "$1");
    let from = 0, at: number;
    while ((at = flat.indexOf(cw, from)) !== -1) {
      const a = cidx[at]!, b = cidx[at + cw.length - 1]!;
      for (let i = a; i <= b; i++) mask[i] = true;
      from = at + cw.length;
    }
  }
  let out = "";
  for (let i = 0; i < s.length; i++) out += mask[i] && s[i] !== " " ? "*" : s[i];
  return out;
}

/** Token bucket: burst `cap`, one token per `refillMs`; plus identical-message suppression. */
export class ChatLimiter {
  private tokens: number;
  private last: number;
  private lastText = "";
  private lastTextAt = 0;
  constructor(private cap = 4, private refillMs = 1500) { this.tokens = cap; this.last = Date.now(); }
  allow(text: string, now = Date.now()): boolean {
    this.tokens = Math.min(this.cap, this.tokens + (now - this.last) / this.refillMs); this.last = now;
    if (text === this.lastText && now - this.lastTextAt < 4000) return false;
    if (this.tokens < 1) return false;
    this.tokens -= 1; this.lastText = text; this.lastTextAt = now;
    return true;
  }
}
