/**
 * Run mutators: modifiers a squad picks at run start (max 3). Each trades danger for a score multiplier (cash payout AND xp).
 * Single source of truth for ranks: `MUTATORS[].unlockRank` generates the mutator rows of `UNLOCKS` (shared/progression.ts).
 * Pure + deterministic. Loading this module registers the tables with constants.ts (`registerMutators`), so shared/index.ts
 * must `export * from "./mutators"` (it does) on both the server and the client.
 */
import {
  DEFAULT_MUTATOR_FLAGS, MAX_MUTATORS, registerMutators,
  type FloorTuning, type MutatorFlags, type SpawnArch,
} from "./constants";

/** Extra data for P6's runtime (director / mutatorRuntime) that does not fit the frozen MutatorFlags contract. All neutral by default. */
export interface MutatorExtras {
  /** the Foreman starts hunting once collapse has this fraction REMAINING (combine with the beat table via min, never stack); 0 = no change */
  foremanStartRemaining: number;
  /** every Nth floor all hunters get a one-shot global alert at floor start (0 = never) */
  bloodMoonEvery: number;
  /** multiplier on Rx pill restore */
  pillsMult: number;
  /** lamp beam brightness multiplier while on (client cosmetic read through floor_init.mutators) */
  lampBrightMult: number;
  /** ambient light multiplier (renderer / fog only, no extra lights) */
  ambientMult: number;
}
export const DEFAULT_MUTATOR_EXTRAS: Readonly<MutatorExtras> = Object.freeze({
  foremanStartRemaining: 0, bloodMoonEvery: 0, pillsMult: 1, lampBrightMult: 1, ambientMult: 1,
});

export interface MutatorDef {
  id: string; name: string; desc: string;
  /** additive: total multiplier = 1 + sum, capped 3.0 */
  scoreMult: number;
  unlockRank: number;
  /** pure tuning transform folded after cards */
  apply?: (t: FloorTuning) => FloorTuning;
  /** runtime flags (partial over the neutral defaults) */
  rt?: Partial<MutatorFlags>;
  ext?: Partial<MutatorExtras>;
  conflicts?: string[];
}

const addCounts = (t: FloorTuning, d: Partial<Record<SpawnArch, number>>): FloorTuning => {
  const counts = { ...t.counts };
  for (const k of Object.keys(d) as SpawnArch[]) counts[k] = Math.max(0, counts[k] + (d[k] ?? 0));
  return { ...t, counts };
};

export const MUTATORS: readonly MutatorDef[] = [
  { id: "glass_lamp", name: "Glass Lamp", desc: "The lamp burns twice as fast, but throws a brighter beam.", scoreMult: 0.10, unlockRank: 2,
    rt: { lampDrainMult: 2 }, ext: { lampBrightMult: 1.2 }, conflicts: ["long_dark"] },
  { id: "ghost_shift", name: "Ghost Shift", desc: "Nothing private haunts you until floor 4. After that, 50% more.", scoreMult: 0.05, unlockRank: 3,
    rt: { halluFromFloor: 4, halluMult: 1.5 } },
  { id: "one_pick", name: "One Pick", desc: "One melee weapon per run. The pickaxe hits 30% harder.", scoreMult: 0.10, unlockRank: 4,
    rt: { singleMelee: true, meleeDmgMult: 1.3 } },
  { id: "pay_day", name: "Pay Day", desc: "Loot is worth 50% more. Every pickup rings out for 10 m.", scoreMult: 0.20, unlockRank: 5,
    apply: (t) => ({ ...t, lootMult: t.lootMult * 1.5 }), rt: { pickupNoiseM: 10 }, conflicts: ["no_second_chances"] },
  { id: "heavy_sleeper", name: "Heavy Sleeper", desc: "Your mind slips 50% faster. Pills restore 50% more.", scoreMult: 0.15, unlockRank: 6,
    rt: { lucidityDrainMult: 1.5 }, ext: { pillsMult: 1.5 } },
  { id: "cramped", name: "Cramped", desc: "Two fewer pack slots and only three hotbar slots.", scoreMult: 0.05, unlockRank: 7,
    rt: { packCapDelta: -2, hotbarSlots: 3 } },
  { id: "hunted", name: "Hunted", desc: "The Foreman starts the hunt when 60% of the collapse clock remains.", scoreMult: 0.25, unlockRank: 8,
    ext: { foremanStartRemaining: 0.6 }, conflicts: ["swarm"] },
  { id: "fragile", name: "Fragile", desc: "Max HP 70. Med kits heal 50% more.", scoreMult: 0.15, unlockRank: 9,
    rt: { startHpMult: 0.7, healMult: 1.5 }, conflicts: ["no_second_chances"] },
  { id: "no_second_chances", name: "No Second Chances", desc: "No revives, no recall. Loot is worth 40% more.", scoreMult: 0.35, unlockRank: 10,
    apply: (t) => ({ ...t, lootMult: t.lootMult * 1.4 }), rt: { noRevives: true }, conflicts: ["pay_day", "fragile"] },
  { id: "swarm", name: "Swarm", desc: "One more hound and one more husk every floor. The collapse waits a minute longer.", scoreMult: 0.20, unlockRank: 11,
    apply: (t) => ({ ...addCounts(t, { spiral_hound: 1, static_husk: 1 }), collapseMin: t.collapseMin + 1 }), conflicts: ["hunted", "blood_moon"] },
  { id: "blood_moon", name: "Blood Moon", desc: "Every third floor opens with every hunter alerted to you.", scoreMult: 0.25, unlockRank: 13,
    ext: { bloodMoonEvery: 3 }, conflicts: ["swarm"] },
  { id: "long_dark", name: "Long Dark", desc: "Thicker fog, 25% less light, hunters hear 15% farther.", scoreMult: 0.20, unlockRank: 15,
    apply: (t) => ({ ...t, blackout: Math.min(0.95, t.blackout + 0.1) }),
    rt: { fogMult: 1.4, noiseMult: 1.15 }, ext: { ambientMult: 0.75 }, conflicts: ["glass_lamp"] },
];
export const MUTATOR_BY_ID: ReadonlyMap<string, MutatorDef> = new Map(MUTATORS.map((m) => [m.id, m]));
export const MUTATOR_SCORE_CAP = 3.0;

/** Distinct, known ids in order (shape only; no rank / conflict check). */
const known = (ids: readonly string[]): string[] => {
  const out: string[] = [];
  for (const id of ids) if (MUTATOR_BY_ID.has(id) && !out.includes(id)) out.push(id);
  return out;
};

/**
 * Keep the ids the account may take: known, unique, rank-unlocked, not conflicting with an earlier pick, at most MAX_MUTATORS.
 * Order is preserved and the first of a conflicting pair wins.
 */
export function pickMutators(ids: readonly string[], rank: number): string[] {
  const out: string[] = [];
  for (const id of known(ids)) {
    const d = MUTATOR_BY_ID.get(id)!;
    if (d.unlockRank > rank || out.length >= MAX_MUTATORS) continue;
    if (out.some((o) => d.conflicts?.includes(o) || MUTATOR_BY_ID.get(o)!.conflicts?.includes(id))) continue;
    out.push(id);
  }
  return out;
}
/** Same checks but skipping rank (daily / weekly sets are universal). */
export const pickUniversalMutators = (ids: readonly string[]): string[] => pickMutators(ids, Infinity);

export function foldMutators(t: FloorTuning, ids: readonly string[]): FloorTuning {
  let out = t;
  for (const id of known(ids)) { const d = MUTATOR_BY_ID.get(id)!; if (d.apply) out = d.apply(out); }
  return out;
}

/** Multiplicative flags fold by product, deltas by sum, booleans by OR, "from" thresholds by max/min as noted. */
export function foldMutatorFlags(ids: readonly string[]): MutatorFlags {
  const f: MutatorFlags = { ...DEFAULT_MUTATOR_FLAGS };
  for (const id of known(ids)) {
    const rt = MUTATOR_BY_ID.get(id)!.rt;
    if (!rt) continue;
    f.lampDrainMult *= rt.lampDrainMult ?? 1; f.sprintStaminaMult *= rt.sprintStaminaMult ?? 1; f.lucidityDrainMult *= rt.lucidityDrainMult ?? 1;
    f.noiseMult *= rt.noiseMult ?? 1; f.healMult *= rt.healMult ?? 1; f.hunterSpeedMult *= rt.hunterSpeedMult ?? 1; f.fogMult *= rt.fogMult ?? 1;
    f.startHpMult *= rt.startHpMult ?? 1; f.halluMult *= rt.halluMult ?? 1; f.meleeDmgMult *= rt.meleeDmgMult ?? 1;
    f.halluFromFloor = Math.max(f.halluFromFloor, rt.halluFromFloor ?? 1);
    f.pickupNoiseM = Math.max(f.pickupNoiseM, rt.pickupNoiseM ?? 0);
    f.packCapDelta += rt.packCapDelta ?? 0;
    if (rt.hotbarSlots) f.hotbarSlots = f.hotbarSlots ? Math.min(f.hotbarSlots, rt.hotbarSlots) : rt.hotbarSlots;
    f.lootRespawn ||= !!rt.lootRespawn; f.noRevives ||= !!rt.noRevives; f.oneLife ||= !!rt.oneLife; f.singleMelee ||= !!rt.singleMelee;
  }
  return f;
}

/** Extras for P6 (Foreman threshold, blood moon cadence, pills, lamp/ambient). `foremanStartRemaining` takes the max remaining fraction (earliest start). */
export function mutatorExtras(ids: readonly string[]): MutatorExtras {
  const e: MutatorExtras = { ...DEFAULT_MUTATOR_EXTRAS };
  for (const id of known(ids)) {
    const x = MUTATOR_BY_ID.get(id)!.ext;
    if (!x) continue;
    e.foremanStartRemaining = Math.max(e.foremanStartRemaining, x.foremanStartRemaining ?? 0);
    e.bloodMoonEvery = e.bloodMoonEvery ? Math.min(e.bloodMoonEvery, x.bloodMoonEvery ?? e.bloodMoonEvery) : x.bloodMoonEvery ?? 0;
    e.pillsMult *= x.pillsMult ?? 1; e.lampBrightMult *= x.lampBrightMult ?? 1; e.ambientMult *= x.ambientMult ?? 1;
  }
  return e;
}

/** Raw score multiplier: 1 + sum(scoreMult), capped at 3.0. Unknown ids add nothing. */
export function scoreMultFor(ids: readonly string[]): number {
  let m = 1;
  for (const id of known(ids).slice(0, MAX_MUTATORS)) m += MUTATOR_BY_ID.get(id)!.scoreMult;
  return Math.min(MUTATOR_SCORE_CAP, Math.round(m * 1000) / 1000);
}

/** A mutator's own chip text, e.g. "+25%". */
export const mutatorBonusLabel = (id: string): string => `+${Math.round((MUTATOR_BY_ID.get(id)?.scoreMult ?? 0) * 100)}%`;

registerMutators({ fold: foldMutators, flags: foldMutatorFlags, validate: pickMutators, scoreMult: scoreMultFor });
