/**
 * P2 extraction greed: the more unbanked loot you carry deep down, the slower and louder you are.
 * Pure and bounded (never worse than GREED_MIN_SPEED / GREED_MAX_NOISE), identical on client and server
 * so prediction stays in step.
 */
export const GREED_MIN_FLOOR = 3;
export const GREED_START_VALUE = 250;
export const GREED_FULL_VALUE = 900;
export const GREED_MIN_SPEED = 0.88;
export const GREED_MAX_NOISE = 1.3;

export interface Greed { speedMult: number; noiseMult: number; /** 0..1 */ level: number }

export function greedFor(carried: number, floor: number): Greed {
  if (floor < GREED_MIN_FLOOR || !Number.isFinite(carried) || carried <= GREED_START_VALUE) return { speedMult: 1, noiseMult: 1, level: 0 };
  const level = Math.min(1, (carried - GREED_START_VALUE) / (GREED_FULL_VALUE - GREED_START_VALUE));
  return { speedMult: 1 - (1 - GREED_MIN_SPEED) * level, noiseMult: 1 + (GREED_MAX_NOISE - 1) * level, level };
}
