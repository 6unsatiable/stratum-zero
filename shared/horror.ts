/**
 * Workstream A tuning: Foreman predator ramp, combat telegraph/flinch tables, dread pacing numbers.
 * Pure data + pure functions (no Math.random) so server and tests share them.
 */
import { SPRINT_SPEED } from "./movement";

export const FOREMAN = {
  baseSpeed: 3.4,
  maxSpeed: 5.0,
  rampMs: 90_000,
  burstSpeed: 6.2,
  burstRange: 10,
  burstMs: 1500,
  burstCooldownMs: 6000,
  /** The ramp (not the burst) must stay below sprint so a rested player can always outrun it. */
  sprintMargin: 0.3,
  /** Ms it "sniffs" (goes to the loudest noise / last-seen spot) before tracking by flood distance. */
  sniffMs: 12_000,
  /** Lose a target for this long (no LOS, no noise) and it falls back to sniffing again. */
  loseTrackMs: 7000,
  staggerCapMs: 1200,
  blackoutMs: 1500,
  /** Squad-size scale for the ramp top-end. */
  squadScale: (n: number): number => (n <= 1 ? 0.92 : n === 2 ? 1 : n === 3 ? 1.03 : 1.06),
} as const;

/** Foreman speed `sinceMs` after its roar. `burst` true while a LOS burst is active. */
export function foremanSpeed(sinceMs: number, squad: number, burst: boolean): number {
  const k = Math.max(0, Math.min(1, sinceMs / FOREMAN.rampMs));
  const ramp = (FOREMAN.baseSpeed + (FOREMAN.maxSpeed - FOREMAN.baseSpeed) * k) * FOREMAN.squadScale(squad);
  const capped = Math.min(ramp, SPRINT_SPEED - FOREMAN.sprintMargin, FOREMAN.maxSpeed * 1.06);
  return burst ? FOREMAN.burstSpeed : capped;
}

/** Telegraph windups (ms) before a strike lands. */
export const WINDUP_MS: Record<string, number> = { static_husk: 650, grinning_man: 750, mimic: 450, spiral_hound: 260 };
/** Strike only lands if the target is within this half-angle of the enemy's facing. */
export const STRIKE_CONE_DEG = 70;

export const FLINCH = { minFrac: 0.2, minMs: 110, maxMs: 180, immuneMs: 600 } as const;
export function flinchMs(damage: number, maxHp: number): number {
  if (!(maxHp > 0) || damage < maxHp * FLINCH.minFrac) return 0;
  const k = Math.min(1, damage / maxHp);
  return Math.round(FLINCH.minMs + (FLINCH.maxMs - FLINCH.minMs) * k);
}

export const NOISE = { clang: 8, backstabMult: 0.5, backstabDmgMult: 2 } as const;

export const PACING = {
  relaxMsMin: 60_000, relaxMsMax: 90_000,
  peakMs: 25_000,
  intensityRiseOnThreat: 0.35, /** per second while a hunter is alerted near */
  decayPerSec: 0.04,
  buildToPeak: 0.8,
  peakToRelax: 0.25,
  shockBudgetMs: 45_000,
  postDamageQuietMs: 3000,
  falseAlarmDelayMin: 40_000, falseAlarmDelayMax: 90_000,
  huddleRadius: 6, huddleMs: 90_000,
  tutorialBeatMs: 90_000,
  microGapMs: 25_000,
  /** mean ms between clear-band micro events by floor (1..4+) */
  microMeanMs: (floor: number): number => Math.max(70_000, 180_000 - (floor - 1) * 36_700),
} as const;
