/**
 * NEXT_WORK E: Seasonal mutators calendar.
 * Four deterministic UTC-calendar seasonal mutator sets built from the canonical 12-mutator catalog
 * (preserving MUTATORS.length === 12 and all conflict/score rules). Pure, no Math.random, no I/O.
 */
import { MUTATOR_BY_ID, pickUniversalMutators, scoreMultFor } from "./mutators";

export type SeasonId = "winter" | "spring" | "summer" | "autumn";

export interface SeasonalMutatorSet {
  id: string;
  season: SeasonId;
  name: string;
  /** 1-indexed UTC months (1 = Jan .. 12 = Dec) when this seasonal set is active. */
  months: readonly number[];
  tagline: string;
  mutators: readonly string[];
}

export const SEASONAL_MUTATORS: readonly SeasonalMutatorSet[] = [
  {
    id: "frost_shift",
    season: "winter",
    name: "The Frost Shift",
    months: [12, 1, 2],
    tagline: "Cold air drops down the shaft. Thick fog, restless minds, and an early Foreman.",
    mutators: ["long_dark", "hunted", "heavy_sleeper"],
  },
  {
    id: "thaw_seep",
    season: "spring",
    name: "The Spring Thaw",
    months: [3, 4, 5],
    tagline: "Meltwater fills the drifts. Tight packs, loud hauls, and deep-floor phantoms.",
    mutators: ["pay_day", "cramped", "ghost_shift"],
  },
  {
    id: "red_seam",
    season: "summer",
    name: "The Red Seam",
    months: [6, 7, 8],
    tagline: "Dry timber and bright lamps. One pickaxe against a thicker swarm.",
    mutators: ["glass_lamp", "one_pick", "swarm"],
  },
  {
    id: "harvest_bell",
    season: "autumn",
    name: "The Harvest Bell",
    months: [9, 10, 11],
    tagline: "Short days above, loud halls below. Every third floor wakes the whole drift.",
    mutators: ["blood_moon", "fragile", "pay_day"],
  },
];

/** Meteorological UTC season for a given date (Dec-Feb winter, Mar-May spring, Jun-Aug summer, Sep-Nov autumn). */
export function seasonForDate(d: Date = new Date()): SeasonId {
  const m = d.getUTCMonth() + 1;
  if (m === 12 || m <= 2) return "winter";
  if (m <= 5) return "spring";
  if (m <= 8) return "summer";
  return "autumn";
}

/** Active seasonal mutator set for a given UTC date. */
export function seasonalMutatorForDate(d: Date = new Date()): SeasonalMutatorSet {
  const season = seasonForDate(d);
  return SEASONAL_MUTATORS.find((s) => s.season === season) ?? SEASONAL_MUTATORS[0]!;
}

/** Validated, non-conflicting seasonal mutator ids for a given UTC date. */
export function seasonalMutatorsForDate(d: Date = new Date()): string[] {
  return pickUniversalMutators(seasonalMutatorForDate(d).mutators);
}

/** Combined score multiplier for the active seasonal mutator set. */
export function seasonalScoreMult(d: Date = new Date()): number {
  return scoreMultFor(seasonalMutatorsForDate(d));
}

/** Human-readable mutator names for a seasonal set. */
export function seasonalMutatorNames(set: SeasonalMutatorSet): string {
  return set.mutators.map((id) => MUTATOR_BY_ID.get(id)?.name ?? id).join(" + ");
}
