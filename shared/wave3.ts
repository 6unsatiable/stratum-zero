/**
 * Wave 3 enemies (plans/REFINEMENT_PLAN_v3): Tick Heap, The Weight, Shadowcaster. Pure data shared by server, client and tests.
 */
export type Wave3Arch = "tick_heap" | "weight" | "shadowcaster" | "surveyor";

/**
 * Which of the four appear on a floor: none above floor 5, one from floor 5, two different ones from floor 8.
 * `roll` is any stable per-floor integer (the level seed), so the same seed always gives the same monsters.
 */
export function wave3Picks(floor: number, roll: number): Wave3Arch[] {
  if (!(floor >= 5)) return [];
  const pool: Wave3Arch[] = floor >= 6 ? ["tick_heap", "shadowcaster", "weight", "surveyor"] : ["tick_heap", "shadowcaster", "surveyor"];
  const a = (roll >>> 0) % pool.length;
  return floor >= 8 ? [pool[a]!, pool[(a + 1) % pool.length]!] : [pool[a]!];
}

export const TICK_HEAP = {
  /** speed toward a noise younger than freshMs */
  rushSpeed: 4.5, freshMs: 2500, hearing: 1.2,
  /** it rears for this long when a noise-maker is within reach, then leaps */
  rearMs: 1200, rearReach: 2.6, leapMs: 500, latchReach: 2.6,
  /** latched: slow, a clicking noise every clickMs that draws others, bite after biteAfterMs */
  slowK: 0.25, clickMs: 2000, clickRadius: 14, biteAfterMs: 6000, giveUpMs: 22_000, cooldownMs: 6000,
} as const;

export const WEIGHT = {
  /** dust and creak before it drops (>= 2 s), drop time, and how close under it you must be */
  triggerM: 3.2, tellMs: 2200, dropMs: 350, pinReach: 1.6,
  /** pin: breath drains, then damage; a teammate within reach lifts it (two lift faster); soft scares halve the breath */
  breathMs: 8000, liftMs: 3000, liftMsTwo: 1500, liftReach: 2.2, maxPinMs: 26_000,
  rollMs: 900, exposedMs: 8000,
} as const;

export const SURVEYOR = {
  /** rod reach along the axis and half-width of the strip it hits */
  reach: 6, halfWidth: 0.75, tellMs: 1200, thrustMs: 600, recoverMs: 900, alignMs: 1000, cooldownMs: 2500, sightM: 20,
  /** drawn at a constant on-screen size between these distances (client only) */
  farNearM: 8, farM: 18, maxScale: 1.5,
} as const;

export const SHADOWCASTER = {
  sightM: 14, keepM: 8, aimMs: 2000, holdMs: 2500, drainPerS: 5, rushSpeed: 6, rushMaxMs: 2200, strikeReach: 1.4, cooldownMs: 6000,
  breakMs: 700, breakStaggerMs: 1500, breakDmgFrac: 0.2,
  /** shared shadow shapes thrown on walls: up to this far from the lamp */
  shadowRangeM: 11,
} as const;
