// The mine remembers what each miner has seen: unseen scares come first, a seen one rests for a few runs,
// and a few moments happen once in a career. Pure; the server owns the memory and picks (server/systems/scares.ts).

/** Small sound-and-lamp scares that need nothing from the floor. */
export const SMALL_SCARES = ["knock", "breath", "chain", "lamp"] as const;
export const SCARE_KINDS = ["beckon", "hands", "stalker", "room", ...SMALL_SCARES] as const;
export type ScareKind = (typeof SCARE_KINDS)[number];
/** A kind met on run N is left out until run N + REST_RUNS + 1. */
export const REST_RUNS = 3;
/** Never fewer than this many small scares in a run, however much a veteran has seen. */
export const MIN_SMALL = 2;

/** Once per miner, on or after their Nth run. At most one a run, so a veteran meets them over several. */
export const ONCE_MOMENTS = [
  { id: "double", run: 3 }, // someone in your outfit walks away from you
  { id: "plate", run: 7 }, // your own name on a memorial plate
  { id: "lift", run: 15 }, // the lift doors open onto the lobby
  { id: "rollcall", run: 30 }, // the radio says you are already up top
] as const;
export type OnceId = (typeof ONCE_MOMENTS)[number]["id"];

export interface ScareMemory { /** kind -> run number it last happened on */ seen: Partial<Record<ScareKind, number>>; once: OnceId[] }
export const emptyScareMemory = (): ScareMemory => ({ seen: {}, once: [] });

export function sanitizeScareMemory(raw: unknown): ScareMemory {
  const m = emptyScareMemory();
  const r = (raw ?? {}) as { seen?: Record<string, unknown>; once?: unknown };
  for (const k of SCARE_KINDS) { const n = r.seen?.[k]; if (typeof n === "number" && Number.isFinite(n) && n >= 0) m.seen[k] = Math.floor(n); }
  if (Array.isArray(r.once)) m.once = ONCE_MOMENTS.map((o) => o.id).filter((id) => (r.once as unknown[]).includes(id));
  return m;
}

/** The kinds in play on run `runNo`. */
export function scareDeck(m: ScareMemory, runNo: number): Set<ScareKind> {
  const fresh = (k: ScareKind) => { const s = m.seen[k]; return s === undefined || s >= runNo || runNo - s > REST_RUNS; };
  const deck = new Set<ScareKind>(SCARE_KINDS.filter(fresh));
  const oldest = SMALL_SCARES.filter((k) => !deck.has(k)).sort((a, b) => m.seen[a]! - m.seen[b]!);
  for (let n = SMALL_SCARES.filter((k) => deck.has(k)).length; n < MIN_SMALL && oldest.length; n++) deck.add(oldest.shift()!);
  return deck;
}

export function dueOnce(m: ScareMemory, runNo: number): OnceId | null {
  return ONCE_MOMENTS.find((o) => runNo >= o.run && !m.once.includes(o.id))?.id ?? null;
}
