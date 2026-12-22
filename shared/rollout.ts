// New kinds of monster arrive as a miner's runs go by, and now and then a floor is quiet so the next thing lands. Pure.
import { miniBossFor } from "./constants";
import { setPieceForFloor } from "./setPieces";
import type { EnemyId } from "./types";

/** kind -> the run it can first turn up on. Anything not listed is there from the start. */
export const ARRIVALS: Partial<Record<EnemyId, number>> = {
  lamp_eater: 2, scrivener: 3, tessellate: 4, hollow_miner: 5, tick_heap: 6, surveyor: 7, shadowcaster: 8, weight: 9,
};
export interface RolloutMiner { /** completed runs */ runs: number; /** kinds already met */ seen: readonly string[] }

/**
 * The kinds nobody in the squad has reached yet. One miner who has met a kind (or worked enough runs) brings it for everyone:
 * a veteran never loses a monster by bringing a new friend.
 */
export function withheldKinds(squad: readonly RolloutMiner[]): Set<string> {
  const out = new Set<string>();
  if (!squad.length) return out;
  for (const [kind, run] of Object.entries(ARRIVALS)) if (!squad.some((m) => m.runs + 1 >= run! || m.seen.includes(kind))) out.add(kind);
  return out;
}

const roll = (seed: number, floor: number): boolean => floor >= 3 && !setPieceForFloor(floor) && !miniBossFor(floor) && ((Math.imul((seed ^ Math.imul(floor, 0x9e3779b1)) >>> 0, 0x85ebca6b) >>> 24) % 6 === 0);
/** About one floor in six, never a boss floor, never two in a row. Seeded, so a daily's quiet floors are the same for everyone. */
export function isQuietFloor(runSeed: number, floor: number): boolean {
  let quiet = false;
  for (let f = 3; f <= floor; f++) quiet = !quiet && roll(runSeed, f);
  return quiet;
}
