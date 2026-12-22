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
  /** Knockdown: he cannot die, but this much damage (fading by `poiseDecayPerSec`) drops him; each extra miner raises the bar. */
  knockDamage: 150,
  knockPerMiner: 0.35,
  poiseDecayPerSec: 20,
  /** Time on the ground, the last `riseMs` of which is him getting up with a roar (still harmless). */
  downMs: 5000,
  riseMs: 1000,
  /** After he is up, nothing can drop him again for this long, so a squad cannot keep him down. */
  knockImmuneMs: 20_000,
  blackoutMs: 1500,
  /** Squad-size scale for the ramp top-end. */
  squadScale: (n: number): number => (n <= 1 ? 0.92 : n === 2 ? 1 : n === 3 ? 1.03 : 1.06),
} as const;

/** Damage needed to knock the Foreman down for a squad of `n`. */
export const foremanKnockDamage = (n: number): number => FOREMAN.knockDamage * (1 + FOREMAN.knockPerMiner * (Math.max(1, n) - 1));

/** Foreman speed `sinceMs` after its roar. `burst` true while a LOS burst is active. */
export function foremanSpeed(sinceMs: number, squad: number, burst: boolean): number {
  const k = Math.max(0, Math.min(1, sinceMs / FOREMAN.rampMs));
  const ramp = (FOREMAN.baseSpeed + (FOREMAN.maxSpeed - FOREMAN.baseSpeed) * k) * FOREMAN.squadScale(squad);
  const capped = Math.min(ramp, SPRINT_SPEED - FOREMAN.sprintMargin, FOREMAN.maxSpeed * 1.06);
  return burst ? FOREMAN.burstSpeed : capped;
}

/** Telegraph windups (ms) before a strike lands. */
export const WINDUP_MS: Record<string, number> = { static_husk: 650, grinning_man: 750, mimic: 450, spiral_hound: 320, shadow_tall: 550, lamp_eater: 1500, hollow_miner: 1200, tessellate: 1200, scrivener: 2000, tick_heap: 1200, weight: 2000, shadowcaster: 2000, surveyor: 1200 };
/** Strike only lands if the target is within this half-angle of the enemy's facing. */
export const STRIKE_CONE_DEG = 70;

export const FLINCH = { minFrac: 0.2, minMs: 110, maxMs: 180, immuneMs: 600 } as const;
export function flinchMs(damage: number, maxHp: number): number {
  if (!(maxHp > 0) || damage < maxHp * FLINCH.minFrac) return 0;
  const k = Math.min(1, damage / maxHp);
  return Math.round(FLINCH.minMs + (FLINCH.maxMs - FLINCH.minMs) * k);
}

export const NOISE = { clang: 8, backstabMult: 0.5, backstabDmgMult: 2 } as const;

/** Truth Dividend (docs/SOUL_PLAN.md A8): what a verified Reality Check pays. */
export const TRUTH = {
  /** Grounded after a dissolved fake: stamina regen has no delay and runs x regenMult, the lamp holds its charge */
  groundedMs: 2000, regenMult: 3,
  /** a confirmed real shared threat stays marked for the whole squad this long */
  verifiedMs: 8000,
} as const;

/**
 * Held Breath (docs/SOUL_PLAN.md A9): after a natural peak the squad gets a guaranteed calm with something to do in it, and the next swell
 * is announced by a visible tell. The watchdog keeps any stretch from going numb: never more than 90 s without a decision (something to
 * choose or pick up) or 120 s without a cue (a sound or a visible beat); thresholds leave a margin for the 4 Hz update.
 */
export const HELD_BREATH = {
  minMs: 20_000, maxMs: 30_000,
  /** the tell (lamp tick, draught) comes this long before a swell may start */
  tellLeadMs: 3000,
  /** a held breath needs this much collapse time left (it never softens the chase) */
  minCollapseFrac: 0.25,
  /** watchdog: act when this long has passed (limits are 90 s / 120 s) */
  decisionWatchMs: 75_000, cueWatchMs: 105_000,
  decisionMaxMs: 90_000, cueMaxMs: 120_000,
  /** loot caches per floor (held breath: 2 small pieces, watchdog: 1) */
  maxCaches: 10,
} as const;

export const PACING = {
  relaxMsMin: 60_000, relaxMsMax: 90_000,
  peakMs: 25_000,
  /** no two big scares closer than this */
  bigGapMs: 30_000,
  /** scripted hit: the mine goes quiet (lead), a far sound hints (hintAt into the lead), then it lands; relief after */
  leadMs: 6000, hintAtMs: 2500, reliefMs: 30_000,
  /** just after a scare, no hints or small noises; a refused scare keeps its place in line this long */
  reliefQuietMs: 10_000, queueHoldMs: 15_000,
  /** a hallucination: the bed drops, a faint knock, then it is there */
  privateLeadMs: 2500, privateHintMs: 1200,
  /** floor 1: one harmless scare lands in this window */
  firstScareMinMs: 60_000, firstScareMaxMs: 90_000,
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
  /** no miner waits longer than this for the next small noise */
  microMaxGapMs: 150_000,
  /** floors that build: a small cue every microGapMs..risingGapMaxMs, each nearer than the last */
  risingFloors: 2, risingGapMaxMs: 32_000,
  /** mean ms between clear-band micro events by floor (1..4+) */
  microMeanMs: (floor: number): number => Math.max(70_000, 180_000 - (floor - 1) * 36_700),
} as const;

/**
 * The Occupant jump scare (P4, enemies.md 6). Pure data shared by the server gate, the tests and the client copy.
 * Fairness contract: it never reduces hp, it is telegraphed (tellMs), gated (hp / lucidity / recent damage / hunters / pacing)
 * and fully resolved (fire -> removed) inside `resolveMaxMs`.
 */
export const JOLT = {
  /** no jolt while a non-hallucination enemy is hunting/investigating within this many metres of a player in range */
  noHunterWithinM: 20,
  /** no jolt within this many metres of a trader / bench (midrun safe zone) */
  safeZoneM: 14,
  minFloor: 3,
  /** the Occupant never appears on this floor (boss floor) */
  noFloor: 12,
  cooldownSquadMs: 150_000,
  cooldownPlayerMs: 300_000,
  quietAfterDamageMs: 8000,
  /** quiet window after a foreman roar / ambush / blackout */
  quietAfterEventMs: 20_000,
  /** no jolt once the collapse meter is below this fraction */
  collapseMinFrac: 0.25,
  tellMs: [3000, 6000] as readonly [number, number],
  dudChance: 0.12,
  hpMin: 0.4,
  lucMin: 20,
  runCap: 4,
  /** endless mode: +1 jolt per this many floors beyond floor 12 */
  runCapEndlessEvery: 6,
  /** armed chance by floor band (3-4, 5-8, 9+) */
  armChance: (floor: number): number => (floor < 3 ? 0 : floor <= 4 ? 0.35 : floor <= 8 ? 0.55 : 0.65),
  armedDensMax: (floor: number, endless: boolean): number => (endless && floor >= 10 ? 2 : 1),
  /** armed den path rules (BFS cells from spawn) */
  denBfsMin: 12, denBfsMax: 40,
  /** gates distances */
  primedRangeM: 12, primedGazeDeg: 40, primedHeardM: 5,
  fireRangeM: 2.4, fireGazeDeg: 60, fireCloseM: 3,
  /** how long the torn-away figure stays visible after a hit banishes it */
  banishMs: 500,
  hitRangeM: 3.2, doorHitRangeM: 6, softMinDistM: 2.0, aheadM: 1.1,
  /** tell sound / fx range, den_open range */
  tellRangeM: 24, openRangeM: 30, giveUpM: 16, offDisableM: 25,
  lampTickM: 10,
  /** timings */
  lungeMs: 350, lingerMs: 300, retreatMs: 1400, resolveMaxMs: 2500, staggerMs: 400,
  slowMs: 900, slowK: 0.35, softSlowK: 0.2,
  lucDrain: 8, softDrain: 4,
  maxTellsPerDen: 2, primedHoldMs: 20_000,
  rewardMult: 1.5, rewardMedKitChance: 0.25,
} as const;

/** Lamp Eater tuning (plan v3 wave 1). */
export const LAMP_EATER = {
  /** spawns it and lists it in the journal */
  released: true as boolean,
  lightSpeed: 1.2, auraM: 10, senseM: 26, tellMs: 1500, snuffMs: 4000, cdMs: 5500, bite: 18, startFloor: 3, twoFromFloor: 8,
} as const;
/** Hollow Miner tuning (plan v3 wave 1). */
export const HOLLOW_MINER = {
  minPlayers: 2, startFloor: 4, unmaskMs: 1200, dmg: 26, fleeMs: 7000, restMs: 30_000, firstStrikeMs: [45_000, 90_000] as const,
} as const;
