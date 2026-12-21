/**
 * C-4: Dark Run dial.
 * Level 0..3 trades lamp battery life for better rewards.
 * Pure data + a clamping accessor; no randomness, no protocol surface.
 */
export interface DarkRunLevel {
  /** multiplies headlamp battery drain (lower = the lamp dies sooner) */
  lampMult: number;
  /** multiplies the cash value of everything looted */
  lootMult: number;
  /** multiplies end-of-run cash payout (mirrors lootMult) */
  cashMult: number;
}

export const DARK_RUN_LEVELS: readonly DarkRunLevel[] = [
  { lampMult: 1, lootMult: 1, cashMult: 1 },
  { lampMult: 0.85, lootMult: 1.2, cashMult: 1.2 },
  { lampMult: 0.7, lootMult: 1.4, cashMult: 1.4 },
  { lampMult: 0.55, lootMult: 1.7, cashMult: 1.7 },
];

/** Highest selectable dial level (0-based). */
export const DARK_RUN_MAX_LEVEL = DARK_RUN_LEVELS.length - 1;

/** Dial entry for `level`, clamped to 0..3. Fractions truncate; NaN falls back to 0. */
export function darkRun(level: number): DarkRunLevel {
  const n = Number.isNaN(level) ? 0 : Math.trunc(level);
  const i = Math.min(DARK_RUN_MAX_LEVEL, Math.max(0, n));
  return DARK_RUN_LEVELS[i] as DarkRunLevel;
}
