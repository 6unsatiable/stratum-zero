/**
 * TEMPORARY P3 STUB of P1's shared/evolution.ts (pure, deterministic, no Math.random). Code against the spec signatures
 * (enemies.md 3.2 / 3.3); the merge step takes P1's real file and drops this one.
 */
import type { EvoTier, SquadStyle } from "./types";
import type { RunMode, SpawnArch } from "./constants";
import { mulberry32 } from "./rng";

export interface MutationDef {
  id: string; idx: number; name: string; arch: SpawnArch[]; minFloor: number; weight: number;
  counter?: keyof SquadStyle; hp?: number; dmg?: number; speed?: number; blurb: string;
}
/** idx = wire id (bit in `mu`); append-only. Index 0 is "none". */
export const MUTATIONS: readonly MutationDef[] = [
  { id: "none", idx: 0, name: "", arch: [], minFloor: 99, weight: 0, blurb: "" },
  { id: "slag", idx: 1, name: "Slag-Veined", arch: ["static_husk"], minFloor: 4, weight: 1, hp: 1.35, dmg: 1.1, speed: 0.9, blurb: "Furnace seams glow under the skin. It shrugs off flinches." },
  { id: "howler", idx: 2, name: "Howler", arch: ["static_husk", "spiral_hound"], minFloor: 5, weight: 1, counter: "loud", blurb: "Throws its head back and screams. Others come." },
  { id: "lampwise", idx: 3, name: "Lampwise", arch: ["static_husk", "grinning_man"], minFloor: 6, weight: 1, counter: "lamp", blurb: "It has learned your light." },
  { id: "flanker", idx: 4, name: "Flanker", arch: ["spiral_hound"], minFloor: 4, weight: 1, speed: 1.05, blurb: "Hunts in a pack that splits around you." },
  { id: "sniffer", idx: 5, name: "Sniffer", arch: ["spiral_hound"], minFloor: 5, weight: 1, counter: "hide", blurb: "Nose down. It checks the places you hid." },
  { id: "ashen", idx: 6, name: "Ashen", arch: ["spiral_hound"], minFloor: 8, weight: 1, hp: 0.8, speed: 1.12, blurb: "Burnt grey and trailing ash." },
  { id: "patient", idx: 7, name: "Patient", arch: ["mimic"], minFloor: 4, weight: 1, counter: "split", blurb: "It waits until you are truly alone." },
  { id: "ceilingborn", idx: 8, name: "Ceilingborn", arch: ["mimic"], minFloor: 6, weight: 1, counter: "hide", blurb: "Crawls the ceiling." },
  { id: "hollow", idx: 9, name: "Hollow", arch: ["grinning_man"], minFloor: 4, weight: 1, counter: "lamp", blurb: "Frozen when watched. Fast when not." },
  { id: "gaunt", idx: 10, name: "Gaunt", arch: ["shadow_tall"], minFloor: 5, weight: 1, hp: 0.7, dmg: 1.3, speed: 1.25, blurb: "Only hunts the dark." },
  { id: "fluent", idx: 11, name: "Fluent", arch: ["mimic"], minFloor: 7, weight: 1, blurb: "It speaks in your friend's voice." },
];
/** mutations whose behaviour is implemented (MVP cut; others stay reserved so the wire never changes) */
export const ACTIVE_MUTATIONS: readonly number[] = [1, 2, 4, 5, 7, 9];

export const evoTier = (floor: number, mode: RunMode): EvoTier => {
  void mode;
  return floor <= 3 ? 0 : floor <= 5 ? 1 : floor <= 8 ? 2 : floor <= 12 ? 3 : 4;
};
export const EVO = {
  mutChance: [0, 0.2, 0.35, 0.5, 0.6], eliteChance: [0, 0, 0.05, 0.12, 0.2], apexMinFloor: 7, apexChance: 0.08, apexEndlessEvery: 5,
  rankBonus: 0.04, maxPerEnemy: [0, 1, 1, 2, 2], styleBiasGain: 1.5,
} as const;
export function careerRank(profiles: ReadonlyArray<{ bestFloor: number; extractions: number } | null>): 0 | 1 | 2 | 3 {
  if (profiles.length === 0) return 0;
  let s = 0;
  for (const p of profiles) s += p ? p.bestFloor : 0;
  const m = s / profiles.length;
  return m < 4 ? 0 : m < 7 ? 1 : m < 10 ? 2 : 3;
}
export function rollEvolution(a: {
  runSeed: number; floor: number; slot: number; arch: SpawnArch; tier: EvoTier; rank: number; style?: SquadStyle; daily: boolean; isMiniBoss: boolean;
}): { muts: number[]; elite: 0 | 1 | 2 } {
  const rng = mulberry32((a.runSeed ^ Math.imul(a.floor, 0x9e3779b1) ^ Math.imul(a.slot + 1, 0x85ebca6b)) >>> 0);
  const rank = a.daily ? 0 : a.rank;
  const chance = a.floor <= 2 ? 0 : a.floor === 3 ? 0.1 : Math.min(0.9, EVO.mutChance[a.tier]! + rank * EVO.rankBonus);
  const elite = a.isMiniBoss && a.floor >= 9 ? 1 : (a.floor >= 6 && rng() < EVO.eliteChance[a.tier]! + rank * 0.01 ? 1 : 0);
  const cap = Math.max(a.floor === 3 ? 1 : EVO.maxPerEnemy[a.tier]!, elite ? 2 : 0);
  const muts: number[] = [];
  if (a.floor <= 2 || (!elite && rng() >= chance)) return { muts, elite: elite as 0 | 1 };
  const pool = MUTATIONS.filter((m) => ACTIVE_MUTATIONS.includes(m.idx) && m.arch.includes(a.arch) && m.minFloor <= a.floor);
  const want = elite ? Math.min(2, cap) : rng() < 0.3 ? Math.min(2, cap) : 1;
  while (muts.length < want && pool.length) {
    const ws = pool.filter((m) => !muts.includes(m.idx)).map((m) => ({ m, w: m.weight * (1 + (!a.daily && a.style && m.counter ? EVO.styleBiasGain * a.style[m.counter] : 0)) }));
    if (!ws.length) break;
    let r = rng() * ws.reduce((s, x) => s + x.w, 0);
    let pick = ws[ws.length - 1]!.m;
    for (const x of ws) { r -= x.w; if (r <= 0) { pick = x.m; break; } }
    muts.push(pick.idx);
  }
  return { muts, elite: elite as 0 | 1 };
}
