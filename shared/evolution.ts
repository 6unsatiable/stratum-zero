/**
 * Enemy evolution (P1): which mutations / elite / apex upgrades a spawned monster rolls. Pure and deterministic:
 * the same args always give the same result on the server, client and in tests. No Math.random, no clock.
 *
 * `EvoTier` and `SquadStyle` live in types.ts (P0); import them from there.
 * The wire format is a bitmask of mutation idxs (`muMask`), `el` 0|1|2 (1 elite, 2 apex), see protocol.ts.
 */
import { mulberry32 } from "./rng";
import { SPRINT_SPEED } from "./movement";
import type { RunMode, SpawnArch } from "./constants";
import { miniBossFor } from "./constants";
import type { EvoTier, SquadStyle } from "./types";
import type { ProfileData } from "./achievements";

export interface MutationDef {
  id: string;
  /** wire id (bit index in the `mu` mask); 0 is the "none" sentinel. Append-only. */
  idx: number;
  name: string;
  arch: SpawnArch[];
  minFloor: number;
  weight: number;
  /** squad habit this mutation counters (biases the roll unless daily) */
  counter?: keyof SquadStyle;
  /** stat multipliers (omitted = 1) */
  hp?: number;
  dmg?: number;
  speed?: number;
  /** guaranteed telegraph before its dangerous action, ms (>= 1200 for anything that can hurt; 0 = passive) */
  tellMs: number;
  /** other mutation ids this one cannot be combined with */
  excludes?: string[];
  /** false = id reserved on the wire but its behaviour is deferred; never rolled */
  live: boolean;
  blurb: string;
}

const H = "static_husk", D = "spiral_hound", M = "mimic", G = "grinning_man", S = "shadow_tall";

export const MUTATIONS: readonly MutationDef[] = [
  { id: "none", idx: 0, name: "Base form", arch: [], minFloor: 1, weight: 0, tellMs: 0, live: false, blurb: "Nothing has changed it yet." },
  { id: "slag", idx: 1, name: "Slagged", arch: [H], minFloor: 4, weight: 10, hp: 1.35, dmg: 1.1, speed: 0.9, tellMs: 0, live: true,
    blurb: "Ember seams crawl under its skin. Slow, heavy, and it shrugs off the first hit." },
  { id: "howler", idx: 2, name: "Howler", arch: [H, D], minFloor: 5, weight: 8, counter: "loud", tellMs: 1200, live: true,
    blurb: "Throws its head back and screams the whole floor awake. Stop it before the shriek lands." },
  { id: "lampwise", idx: 3, name: "Lampwise", arch: [H, G], minFloor: 6, weight: 6, counter: "lamp", tellMs: 0, excludes: ["hollow"], live: false,
    blurb: "It has stopped flinching from lamplight. It learned where the light does not reach." },
  { id: "flanker", idx: 4, name: "Flanker", arch: [D], minFloor: 4, weight: 10, speed: 1.05, tellMs: 1200, live: true,
    blurb: "Hunts in a pair and takes the other way around. Do not back into a corridor." },
  { id: "sniffer", idx: 5, name: "Sniffer", arch: [D], minFloor: 5, weight: 8, counter: "hide", tellMs: 2000, excludes: ["ashen"], live: true,
    blurb: "Nose down, it checks the places people hide. The growl comes short, but it always comes." },
  { id: "ashen", idx: 6, name: "Ashen", arch: [D], minFloor: 8, weight: 6, hp: 0.8, speed: 1.12, tellMs: 2000, excludes: ["sniffer"], live: false,
    blurb: "Burnt grey and fast. Smoke trails it and it always growls first." },
  { id: "patient", idx: 7, name: "Patient", arch: [M], minFloor: 4, weight: 10, counter: "split", tellMs: 1400, excludes: ["ceilingborn"], live: true,
    blurb: "It waits at the edge of sight for someone to wander off alone. Stay within reach of each other." },
  { id: "ceilingborn", idx: 8, name: "Ceilingborn", arch: [M], minFloor: 6, weight: 6, counter: "hide", tellMs: 1200, excludes: ["patient"], live: false,
    blurb: "Crawls the ceiling and drops. Watch for the skitter overhead." },
  { id: "hollow", idx: 9, name: "Hollow", arch: [G], minFloor: 4, weight: 10, counter: "lamp", tellMs: 1200, excludes: ["lampwise"], live: true,
    blurb: "Freezes while watched and sprints when you look away. Keep it in view or keep moving." },
  { id: "gaunt", idx: 10, name: "Gaunt", arch: [S], minFloor: 5, weight: 8, hp: 0.7, dmg: 1.3, speed: 1.25, tellMs: 1200, live: false,
    blurb: "Tall, thin, and drawn to a dark lamp or a crouched shape." },
  { id: "fluent", idx: 11, name: "Fluent", arch: [M], minFloor: 7, weight: 5, tellMs: 0, live: false,
    blurb: "It speaks in your friends' voices. Trust the ping you can verify." },
];

export const MAX_MUTATION_IDX = MUTATIONS.length - 1;
export const mutDef = (idx: number): MutationDef | undefined => MUTATIONS[idx];
export const mutById = (id: string): MutationDef | undefined => MUTATIONS.find((m) => m.id === id);
/** idxs whose behaviour is implemented and may be rolled */
export const LIVE_MUTATIONS: readonly number[] = MUTATIONS.filter((m) => m.live).map((m) => m.idx);
/** Alias used by server tests / P3 (same set as LIVE_MUTATIONS). */
export const ACTIVE_MUTATIONS: readonly number[] = LIVE_MUTATIONS;

/** bitmask for the wire (`mu`); idxs are < 31 */
export function muMask(muts: readonly number[]): number {
  let m = 0;
  for (const i of muts) if (i > 0 && i < 31) m |= 1 << i;
  return m >>> 0;
}
export function musFromMask(mask: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < 31; i++) if (mask & (1 << i)) out.push(i);
  return out;
}

export const EVO = {
  mutChance: [0, 0.2, 0.35, 0.5, 0.6] as readonly number[],
  /** floors 1-2 always 0; floor 3 uses this instead of the tier-0 value */
  floor3MutChance: 0.1,
  eliteChance: [0, 0, 0.05, 0.12, 0.2] as readonly number[],
  apexMinFloor: 7,
  apexChance: 0.08,
  apexRankChance: 0.02,
  apexEndlessEvery: 5,
  rankBonus: 0.04,
  maxPerEnemy: [0, 1, 1, 2, 2] as readonly number[],
  styleBiasGain: 1.5,
  /** floors from which a mini-boss is automatically elite */
  miniBossEliteFloor: 9,
  hpCap: 2.2,
  apexHpCap: 4.0,
  elite: { hp: 1.6, dmg: 1.2, radius: 1.15 },
  apex: { hp: 3.5, dmg: 1.3, radius: 1.4 },
} as const;

/** Apex spawns have a fixed mutation set and hp multiplier per archetype. */
export const APEX_DEFS: Partial<Record<SpawnArch, { name: string; muts: number[]; hp: number; dmg: number; pups: number }>> = {
  static_husk: { name: "Matron Static", muts: [1, 2, 3], hp: 4.0, dmg: 1.3, pups: 0 },
  spiral_hound: { name: "Alpha Spiral", muts: [2, 4, 5], hp: 3.0, dmg: 1.3, pups: 2 },
};

export function evoTier(floor: number, _mode: RunMode): EvoTier {
  if (floor <= 3) return 0;
  if (floor <= 5) return 1;
  if (floor <= 8) return 2;
  if (floor <= 12) return 3;
  return 4;
}

/** Squad career rank 0..3 from the mean best floor of the members; guests (null) count as 0 so a rookie protects the squad. */
export function careerRank(profiles: ReadonlyArray<Pick<ProfileData, "bestFloor" | "bestEndlessFloor"> | null>): 0 | 1 | 2 | 3 {
  if (!profiles.length) return 0;
  let sum = 0;
  for (const p of profiles) sum += p ? Math.max(p.bestFloor | 0, p.bestEndlessFloor | 0, 0) : 0;
  const mean = sum / profiles.length;
  return mean < 4 ? 0 : mean < 7 ? 1 : mean < 10 ? 2 : 3;
}

export interface RollArgs {
  runSeed: number; floor: number; slot: number; arch: SpawnArch; tier: EvoTier; rank: number;
  style?: SquadStyle; daily: boolean; isMiniBoss: boolean;
  /** this spawn is the floor's apex (see apexForFloor): fixed mutation set, elite=2 */
  apex?: boolean;
}
export interface EvoRoll { muts: number[]; elite: 0 | 1 | 2 }

const clamp01 = (n: number) => (n > 0 ? (n < 1 ? n : 1) : 0);

const compatible = (a: MutationDef, chosen: readonly number[]): boolean => {
  for (const c of chosen) {
    const d = MUTATIONS[c]!;
    if (d.id === a.id || a.excludes?.includes(d.id) || d.excludes?.includes(a.id)) return false;
  }
  return true;
};

export function rollEvolution(args: RollArgs): EvoRoll {
  const { runSeed, floor, slot, arch, tier, daily, isMiniBoss } = args;
  if (args.apex) {
    const a = APEX_DEFS[arch];
    if (a && floor >= EVO.apexMinFloor) return { muts: [...a.muts].sort((x, y) => x - y), elite: 2 };
  }
  if (floor < 3) return { muts: [], elite: 0 };
  const rank = daily ? 0 : Math.max(0, Math.min(3, args.rank | 0));
  const style = daily ? undefined : args.style;
  const rng = mulberry32((runSeed ^ Math.imul(floor, 0x9e3779b1) ^ Math.imul(slot + 1, 0x85ebca6b)) >>> 0);

  const eliteP = EVO.eliteChance[tier]! > 0 ? EVO.eliteChance[tier]! + rank * 0.01 : 0;
  const eliteRoll = rng();
  let elite: 0 | 1 = eliteRoll < eliteP ? 1 : 0;
  if (isMiniBoss && floor >= EVO.miniBossEliteFloor) elite = 1;

  const base = floor === 3 ? EVO.floor3MutChance : EVO.mutChance[tier]!;
  const chance = base > 0 ? Math.min(0.9, base + rank * EVO.rankBonus) : 0;
  const maxN = elite ? 2 : EVO.maxPerEnemy[tier]!;
  const want = elite ? 2 : rng() < chance ? (maxN >= 2 && rng() < chance * 0.5 ? 2 : 1) : 0;
  if (want === 0) return { muts: [], elite };

  const muts: number[] = [];
  for (let n = 0; n < Math.min(want, maxN); n++) {
    const pool = MUTATIONS.filter((m) => m.live && m.arch.includes(arch) && m.minFloor <= floor && compatible(m, muts));
    if (!pool.length) break;
    const ws = pool.map((m) => m.weight * (1 + (m.counter && style ? EVO.styleBiasGain * clamp01(style[m.counter]) : 0)));
    let r = rng() * ws.reduce((a, b) => a + b, 0);
    let pick = pool[pool.length - 1]!;
    for (let i = 0; i < pool.length; i++) { r -= ws[i]!; if (r < 0) { pick = pool[i]!; break; } }
    muts.push(pick.idx);
  }
  muts.sort((a, b) => a - b);
  // an elite with no available mutation is still an elite (stat upgrade only)
  return { muts, elite };
}

export interface EvoMult { hp: number; dmg: number; speed: number; radius: number }

/** Combined stat multipliers for a rolled enemy; hp is capped (2.2 normal, apex per APEX_DEFS up to 4.0). */
export function evoMult(arch: SpawnArch, muts: readonly number[], elite: 0 | 1 | 2): EvoMult {
  let hp = 1, dmg = 1, speed = 1, radius = 1;
  for (const i of muts) {
    const d = MUTATIONS[i];
    if (!d) continue;
    hp *= d.hp ?? 1; dmg *= d.dmg ?? 1; speed *= d.speed ?? 1;
  }
  if (elite === 1) { hp *= EVO.elite.hp; dmg *= EVO.elite.dmg; radius = EVO.elite.radius; }
  if (elite === 2) {
    const a = APEX_DEFS[arch];
    // apex hp replaces the mutation product (the table value is the total)
    hp = a ? a.hp : EVO.apex.hp; dmg = (a ? a.dmg : EVO.apex.dmg) * dmg; radius = EVO.apex.radius;
    return { hp: Math.min(hp, EVO.apexHpCap), dmg, speed, radius };
  }
  return { hp: Math.min(hp, EVO.hpCap), dmg, speed, radius };
}

/** Speed ceiling after every multiplier: non-hounds may never reach sprint speed (hounds have the growl tell instead). */
export function capSpeed(arch: SpawnArch, speed: number): number {
  return arch === "spiral_hound" ? speed : Math.min(speed, SPRINT_SPEED - 0.3);
}

export interface ApexArgs { runSeed: number; floor: number; mode: RunMode; rank: number; daily: boolean; finalFloor?: number }
/**
 * Does this floor have an apex, and of which archetype? At most one per floor; floors >= 7; guaranteed on floor 12
 * and every 5th endless floor (15, 20, ...). Chance = apexChance (+ rank*0.02, rank >= 2 only, never in daily).
 * An apex replaces the floor's mini-boss.
 */
export function apexForFloor(a: ApexArgs): "static_husk" | "spiral_hound" | null {
  const { floor } = a;
  if (floor < EVO.apexMinFloor) return null;
  const rng = mulberry32((a.runSeed ^ Math.imul(floor, 0x9e3779b1) ^ 0xa9e8) >>> 0);
  const roll = rng(), pickRoll = rng();
  const guaranteed = floor === 12 || (a.mode === "endless" && floor > 12 && floor % EVO.apexEndlessEvery === 0);
  const rank = a.daily ? 0 : a.rank;
  const p = EVO.apexChance + (rank >= 2 ? rank * EVO.apexRankChance : 0);
  if (!guaranteed && roll >= p) return null;
  // prefer the floor's own mini-boss archetype when it has one we can upgrade
  const mb = miniBossFor(floor);
  if (mb === "static_husk") return "static_husk";
  return pickRoll < 0.5 ? "static_husk" : "spiral_hound";
}

/** Journal / bestiary text for a mutation idx (undefined for 0 or unknown). */
export const mutText = (idx: number): { name: string; blurb: string } | undefined => {
  const d = MUTATIONS[idx];
  return d && idx > 0 ? { name: d.name, blurb: d.blurb } : undefined;
};
