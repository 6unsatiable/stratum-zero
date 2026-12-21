/**
 * Wave 2 enemies (docs/monsters + plans/REFINEMENT_PLAN_v3): Tessellate and Scrivener.
 * Pure data shared by the server AI, the client tells and the tests. All numbers are starting (spec) values.
 */

/** Held back from spawning until its replacement model lands (the first one read as a flower). Flip to true to release. */
export const TESSELLATE_LIVE: boolean = false;

/** Extra shared enemies per floor, placed on top of the classic spawn table. Counts at 1 player; see wave2Counts. */
export function wave2Counts(floor: number): { tessellate: number; scrivener: number } {
  if (!(floor >= 1)) return { tessellate: 0, scrivener: 0 };
  return {
    scrivener: floor >= 8 ? 2 : floor >= 3 ? 1 : 0,
    tessellate: !TESSELLATE_LIVE ? 0 : floor >= 9 ? 2 : floor >= 4 ? 1 : 0,
  };
}

/** Tessellate: mirrors its target, then fans open ("Shutter") and snaps shut across a frontal arc. */
export const TESSELLATE = {
  /** it wakes (unfolds) when a miner comes this close, folds back when everyone is farther than restAt */
  wakeRange: 11, restRange: 22, unfoldMs: 900,
  /** distance it tries to hold from its mirror target (metres) and how fast that gap shrinks when the target stands or retreats */
  holdDist: 4.6, drift: 0.45,
  /** Shutter: 1.2 s tell, then a 3 m frontal arc of this half-angle */
  shutterMs: 1200, shutterReach: 3, shutterHalfDeg: 65, cooldownMs: 4500, lucidity: 5,
  /** it will not step closer than this to a wall-cornered target while mirroring (also its trigger distance for Shutter) */
  strikeDist: 2.8,
} as const;

/** Scrivener: never chases; writes an ink ring around a miner ("Ledger ring") that closes, then stays as slow ground. */
export const SCRIVENER = {
  /** ring radius (m), write time (ms), damage + lucidity if inside when it closes */
  ringR: 2.3, writeMs: 2000, dmg: 14, lucidity: 6,
  /** it keeps this distance band from miners and only writes at a target inside castRange with a clear line */
  castRange: 13, keepAway: 5.5, cooldownMs: 8500, firstDelayMs: 3500,
  /** closed rings: slow ground (movement multiplier = 1 - slowK), max alive at once, lifetime, burn time under a held headlamp */
  slowK: 0.4, maxRings: 6, ringLifeMs: 70_000, lampBurnMs: 2600,
} as const;

/** Snapshot ring encoding (`rg` on the Scrivener entity): flat groups of RG_STRIDE numbers [x, z, r, msToClose (0 = closed)]. */
export const RG_STRIDE = 4;
