/**
 * P0 STUB. Owned by P6 (director + mutator runtime). `room.mutators` (validated ids) and `room.mutatorFlags` (pre-folded
 * flags, defaults all neutral) are set by GameRoom.handleStart before `startMutators`. Consumers (enemyAI, lucidity, tools)
 * read ONLY `room.mutatorFlags`.
 */
import { validateMutators } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";

/** Once per floor (after `startFloor` populated the floor): per-floor mutator setup (epoch rules, blood_moon ping, ...). */
export function startMutators(_room: GameRoom): void { /* P6 */ }
/** Every tick, after `director.update`. */
export function tickMutators(_room: GameRoom, _dt: number): void { /* P6 */ }

/**
 * Mutators for a new run. Called by GameRoom.handleStart AFTER beginRun (so `room.mode`, `room.dailyId`, `room.weekly` are set).
 * `picked` = the host's `start.mutators` (shape-validated, max 3); `rank` = host account rank (0 for guests).
 * P6 returns the fixed day/week set for daily/weekly runs (shared/daily `dailyMutators` / weekly set) and `validateMutators(picked, rank)` otherwise.
 */
export function resolveRunMutators(room: GameRoom, picked: readonly string[], rank: number): string[] {
  return room.mode === "daily" ? [] : validateMutators(picked, rank);
}
