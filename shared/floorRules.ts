/**
 * C6: Floor Rule Cards — one memorable, deterministic rule per floor
 * (seeded via shared/rng.ts mulberry32, never Math.random).
 * Multipliers stay strictly bounded so no floor is ever unfair or soft-locked.
 */
import { mulberry32 } from "./rng";

export interface FloorRuleCard {
  id: string;
  name: string;
  tagline: string;
  minFloor: number;
  noiseMult: number;
  lampDrainMult: number;
  lootMult: number;
  lucidityDrainMult: number;
}

export const FLOOR_RULES: readonly FloorRuleCard[] = [
  {
    id: "steady_lamps",
    name: "Steady Lamps",
    tagline: "Clean air tonight. Lamps burn 20% slower.",
    minFloor: 1,
    noiseMult: 1,
    lampDrainMult: 0.8,
    lootMult: 1,
    lucidityDrainMult: 1,
  },
  {
    id: "echoing_shaft",
    name: "Echoing Shaft",
    tagline: "Every step rings farther. +15% salvage value.",
    minFloor: 2,
    noiseMult: 1.25,
    lampDrainMult: 1,
    lootMult: 1.15,
    lucidityDrainMult: 1,
  },
  {
    id: "rich_seam",
    name: "Rich Seam",
    tagline: "Bright veins along the ribs. +25% salvage value.",
    minFloor: 2,
    noiseMult: 1,
    lampDrainMult: 1.1,
    lootMult: 1.25,
    lucidityDrainMult: 1,
  },
  {
    id: "damp_quiet",
    name: "Damp Quiet",
    tagline: "Wet stone swallows footsteps. Slight lamp drain.",
    minFloor: 1,
    noiseMult: 0.8,
    lampDrainMult: 1.12,
    lootMult: 1,
    lucidityDrainMult: 1,
  },
  {
    id: "heavy_air",
    name: "Heavy Air",
    tagline: "Thick air tests nerves slightly. +20% salvage value.",
    minFloor: 3,
    noiseMult: 1,
    lampDrainMult: 1,
    lootMult: 1.2,
    lucidityDrainMult: 1.15,
  },
  {
    id: "calm_drift",
    name: "Calm Drift",
    tagline: "A gentle draft keeps heads clear.",
    minFloor: 1,
    noiseMult: 1,
    lampDrainMult: 1,
    lootMult: 0.95,
    lucidityDrainMult: 0.82,
  },
  {
    id: "low_battery",
    name: "Cold Brass",
    tagline: "Cold cells drain faster. +18% salvage value.",
    minFloor: 4,
    noiseMult: 0.95,
    lampDrainMult: 1.25,
    lootMult: 1.18,
    lucidityDrainMult: 1,
  },
];

export const FLOOR_RULE_BY_ID: ReadonlyMap<string, FloorRuleCard> = new Map(
  FLOOR_RULES.map((r) => [r.id, r])
);

/** Deterministically pick at most one Floor Rule Card for (runSeed, floor). */
export function pickFloorRule(runSeed: number, floor: number): FloorRuleCard | null {
  const f = Math.max(1, Math.round(floor));
  if (f <= 1) return null; // Floor 1 stays clean so new players learn the baseline first
  const pool = FLOOR_RULES.filter((r) => f >= r.minFloor);
  if (pool.length === 0) return null;
  const rng = mulberry32((runSeed ^ Math.imul(f, 0x517cc1b7)) >>> 0);
  if (rng() > 0.75) return null;
  return pool[Math.floor(rng() * pool.length)] ?? null;
}
