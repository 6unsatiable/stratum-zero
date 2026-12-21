/**
 * C-1: elevator shaft choice. After clearing a floor the squad picks how the next shaft is cut:
 *  - "safe": shorter, quieter, poorer.
 *  - "deep": longer, meaner, richer, and it hides a cache.
 * Floor 1 has no choice: the first shaft is always the safe one.
 *
 * Pure and deterministic: the same (runSeed, floor) always yields the same options, so the client can
 * render the choice and the server can validate it without talking to each other.
 */
export type ShaftOptionId = "safe" | "deep";

export interface ShaftOption {
  id: ShaftOptionId;
  /** multiplies enemy count / hp on the next floor */
  enemyMult: number;
  /** multiplies the cash value of everything looted on the next floor */
  lootMult: number;
  /** multiplies the generated floor's size / walk length */
  lengthMult: number;
  /** deep shafts hide a bonus cache somewhere on the floor */
  cache?: boolean;
}

const SAFE: ShaftOption = { id: "safe", enemyMult: 0.8, lootMult: 0.8, lengthMult: 0.8 };
const DEEP: ShaftOption = { id: "deep", enemyMult: 1.3, lootMult: 1.6, lengthMult: 1.2, cache: true };

/** Copy so callers can never mutate the shared templates. */
function clone(o: ShaftOption): ShaftOption {
  return { ...o };
}

/**
 * The shaft options offered when leaving `floor` of the run seeded with `runSeed`.
 * Floor 1 (and anything below it) offers only the safe shaft; floor 2+ offers safe then deep.
 * Deterministic: the current tuning needs no RNG draw, so the result depends only on `floor`.
 * If the tuning ever becomes seed-derived, draw from mulberry32(floorSeed(runSeed, floor)) in ./rng
 * — never Math.random.
 */
export function shaftOptions(runSeed: number, floor: number): ShaftOption[] {
  void runSeed; // part of the contract; kept so the signature stays stable if tuning becomes seed-derived
  if (!Number.isFinite(floor) || floor < 2) return [clone(SAFE)];
  return [clone(SAFE), clone(DEEP)];
}
