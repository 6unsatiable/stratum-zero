/**
 * C1: Per-floor salvage Quota / Goal + Solo Second-Wind pure rules.
 * Pillars: solo AND party feel awesome — solo gets one dramatic Second-Wind per floor
 * (party uses downed + squad revive), and every floor gives a clear extract goal.
 */

export const SOLO_SECOND_WIND_HP_FRAC = 0.35;
export const SOLO_SECOND_WIND_LUCIDITY_MIN = 35;
export const SOLO_SECOND_WIND_INVULN_S = 2.5;
export const SOLO_SECOND_WIND_LINE = "Not yet. Boots under me. Keep moving.";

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
}

/**
 * Solo Second-Wind eligibility:
 * Triggers at most ONCE per floor in solo runs when a lethal hit would drop an alive miner to <= 0 HP.
 * Never triggers in party (co-op uses downed + teammate revive).
 */
export function canTriggerSoloSecondWind(input: SoloSecondWindInput): boolean {
  if (!input.isSolo) return false;
  if (input.usedThisFloor) return false;
  if (!input.wasAlive) return false;
  return input.hpAfterHit <= 0;
}
