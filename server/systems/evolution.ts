/**
 * P0 STUB. Owned by P3 (server enemies). Module-level seam so GameRoom never has to change again:
 *  - `prepareFloorEvolution(room)` runs right before `enemies.spawnForFloor` and stashes the spawn context (runSeed, mode,
 *    rank = careerRank(profiles), style from SquadMemory, daily flag) in this module for `spawnForFloor` / `applyEvolution` to read.
 *  - `endFloorEvolution(room)` runs when a floor ends (descend / run end): SquadMemory.endFloor().
 *  - `resetEvolution(room)` at run start and on wipe / hub return.
 *  - `sampleEvolution(room, dt)` every tick after enemies.update (4 Hz sampling inside).
 *  - `evoInfoFor(room)` feeds `floor_init.evo` (flavour only; undefined = omit).
 */
import type { EvoTier } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";

export function prepareFloorEvolution(_room: GameRoom): void { /* P3 */ }
export function endFloorEvolution(_room: GameRoom): void { /* P3 */ }
export function resetEvolution(_room: GameRoom): void { /* P3 */ }
export function sampleEvolution(_room: GameRoom, _dt: number): void { /* P3 */ }
export function evoInfoFor(_room: GameRoom): { tier: EvoTier; rank: number } | undefined { return undefined; }
