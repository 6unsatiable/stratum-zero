/**
 * "The one that got you": the monster that last took a miner is remembered. It comes back on a later run, at that depth,
 * named and tougher. Killing it pays its owner a bounty; dying to it again makes it grow. Pure data and rules.
 */
import type { EnemyId } from "./types";

export interface Grudge { arch: EnemyId; floor: number; name: string; /** 1..3: how many times it has taken you */ rank: number; /** cash value of your loot it carries off, paid back when you kill it */ pack?: number }

export const GRUDGE_MAX_RANK = 3;
export const GRUDGE_MIN_FLOOR = 2;
export const GRUDGE_SETTLED_KEPT = 12;
/** hp multiplier over the floor's ordinary monster of that kind, by rank */
export const grudgeHpMult = (rank: number): number => 1.6 + 0.4 * rank;
export const GRUDGE_DMG_MULT = 1.15;
/** It keeps half of the loot that is truly lost when it takes you (after wipe salvage and anything a teammate got out). */
export const GRUDGE_PACK_SHARE = 0.5;
export const GRUDGE_PACK_CAP = 1000;
export const grudgePack = (held: number | undefined, carried: number): number => Math.min(GRUDGE_PACK_CAP, (held ?? 0) + Math.floor(Math.max(0, carried) * GRUDGE_PACK_SHARE));
export const grudgeBounty = (floor: number, rank: number): number => Math.min(600, (60 + 20 * floor) * rank);

/** Kinds that can hold a grudge: ordinary killable monsters. Not the Foreman / Occupant, not one that needs a squad. */
export const GRUDGE_ARCHS: ReadonlySet<EnemyId> = new Set<EnemyId>([
  "static_husk", "spiral_hound", "mimic", "grinning_man", "shadow_tall", "lamp_eater", "tessellate", "scrivener", "tick_heap", "weight", "shadowcaster", "surveyor",
]);

const NAMES = ["Old Splint", "Candlewax", "Nine Nails", "The Gaffer", "Long Tally", "Mother Soot", "Crooked Peg", "The Late Shift", "Tin Whistle", "Deacon", "Rustjaw", "Wet Harry"];

/** The grudge after `arch` takes a miner on `floor`. The same kind grows and keeps more loot; another kind changes nothing. */
export function nextGrudge(cur: Grudge | undefined, arch: EnemyId, floor: number, roll: number): Grudge | undefined {
  if (!GRUDGE_ARCHS.has(arch)) return cur;
  if (cur) return cur.arch === arch ? { ...cur, floor: Math.max(cur.floor, floor), rank: Math.min(GRUDGE_MAX_RANK, cur.rank + 1) } : cur;
  return { arch, floor: Math.max(GRUDGE_MIN_FLOOR, floor), name: NAMES[Math.abs(Math.trunc(roll)) % NAMES.length]!, rank: 1 };
}

/** Never throws: a damaged save just loses the grudge. */
export function sanitizeGrudge(raw: unknown): Grudge | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const g = raw as Record<string, unknown>;
  if (typeof g.arch !== "string" || !GRUDGE_ARCHS.has(g.arch as EnemyId) || typeof g.name !== "string" || !g.name) return undefined;
  const n = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : lo);
  const pack = n(g.pack, 0, GRUDGE_PACK_CAP);
  return { arch: g.arch as EnemyId, name: g.name.slice(0, 24), floor: n(g.floor, GRUDGE_MIN_FLOOR, 999), rank: n(g.rank, 1, GRUDGE_MAX_RANK), ...(pack ? { pack } : {}) };
}

export const grudgeTitle = (g: Grudge): string => (g.rank >= 3 ? `${g.name}, grown fat on you` : g.rank === 2 ? `${g.name}, twice fed` : g.name);
