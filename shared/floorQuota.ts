/**
 * C1: Per-floor salvage Quota / Goal + Solo Second-Wind pure rules.
 * Pillars: solo AND party feel awesome — solo gets one dramatic Second-Wind per floor
 * (party uses downed + squad revive), and every floor gives a clear extract goal.
 */

export const SOLO_SECOND_WIND_HP_FRAC = 0.35;
export const SOLO_SECOND_WIND_LUCIDITY_MIN = 35;
export const SOLO_SECOND_WIND_INVULN_S = 2.5;
export const LAST_STAND_MAX_SCARS = 2;
export const LAST_STAND_SCAR_HP_MULT = 0.85;
export const LAST_STAND_LOOT_DROP_FRAC = 0.5;
export const LAST_STAND_LOOT_DROP_ESCALATION = 0.25;
export const LAST_STAND_NOISE_RADIUS_M = 25;
export const LAST_STAND_LAMP_CAP = 0.25;
export const LAST_STAND_BEAT_MS = 1200;
export const LAST_STAND_LINE = "Get up. Count the exits. Move.";
export const SOLO_SECOND_WIND_LINE = LAST_STAND_LINE;

/** Effective max-HP multiplier after `scars` Last Stands (compounding -15% per Scar, floored at 0.5). */
export function lastStandMaxHpMult(scars: number): number {
  const s = Math.max(0, Math.min(LAST_STAND_MAX_SCARS, Math.floor(Number.isFinite(scars) ? scars : 0)));
  return Math.max(0.5, Math.round(Math.pow(LAST_STAND_SCAR_HP_MULT, s) * 10000) / 10000);
}

/** Fraction of unbanked carried loot dropped into a recoverable crate on this Last Stand (50% first, 75% second). */
export function lastStandLootDropFrac(scarsBefore: number): number {
  const s = Math.max(0, Math.min(LAST_STAND_MAX_SCARS - 1, Math.floor(Number.isFinite(scarsBefore) ? scarsBefore : 0)));
  return Math.min(1, LAST_STAND_LOOT_DROP_FRAC + s * LAST_STAND_LOOT_DROP_ESCALATION);
}

/** Roman-numeral Scar label for HUD/recap copy. */
export function lastStandLabel(scars: number): string {
  const s = Math.max(1, Math.min(LAST_STAND_MAX_SCARS, Math.floor(Number.isFinite(scars) ? scars : 1)));
  return s === 1 ? "Scar I" : "Scar II";
}

export interface FloorQuota {
  floor: number;
  target: number;
  bonusCash: number;
}

export interface QuotaProgress {
  current: number;
  target: number;
  pct: number;
  met: boolean;
  bonusCash: number;
}

/** Deterministic per-floor salvage quota scaling gently with floor and party size (1..4). */
export function floorQuotaFor(floor: number, partySize: number): FloorQuota {
  const f = Math.max(1, Math.min(20, Math.round(floor)));
  const p = Math.max(1, Math.min(4, Math.round(partySize)));
  const base = 60 + (f - 1) * 35;
  const partyMult = 1 + (p - 1) * 0.35;
  const target = Math.round((base * partyMult) / 10) * 10;
  const bonusCash = Math.min(250, Math.round((target * 0.3) / 5) * 5);
  return { floor: f, target, bonusCash };
}

/** Compute live quota completion (0..100%) and bonus award state. */
export function quotaProgress(currentValue: number, quota: FloorQuota): QuotaProgress {
  const cur = Math.max(0, Math.round(currentValue));
  const met = cur >= quota.target;
  const pct = quota.target > 0 ? Math.max(0, Math.min(100, Math.round((cur / quota.target) * 100))) : 100;
  return {
    current: cur,
    target: quota.target,
    pct,
    met,
    bonusCash: met ? quota.bonusCash : 0,
  };
}

export interface SoloSecondWindInput {
  isSolo: boolean;
  usedThisFloor: boolean;
  wasAlive: boolean;
  hpAfterHit: number;
  /** Number of Last Stand Scars already carried this run (at MAX_SCARS, a 3rd stand is impossible). */
  scars?: number;
  /** Frozen while paused. */
  paused?: boolean;
}

/**
 * Solo Last Stand (Second-Wind) eligibility:
 * Triggers at most ONCE per floor in solo runs when a lethal hit would drop an alive miner to <= 0 HP,
 * provided they have fewer than LAST_STAND_MAX_SCARS (2) and the room is not paused.
 * Never triggers in party (co-op uses downed + teammate revive).
 */
export function canTriggerSoloSecondWind(input: SoloSecondWindInput): boolean {
  if (!input.isSolo) return false;
  if (input.paused) return false;
  if (input.usedThisFloor) return false;
  if ((input.scars ?? 0) >= LAST_STAND_MAX_SCARS) return false;
  if (!input.wasAlive) return false;
  return input.hpAfterHit <= 0;
}
