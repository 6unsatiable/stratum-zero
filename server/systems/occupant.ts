/**
 * P0 STUB. Owned by P4 (Occupant server): replace this file wholesale, keeping the exported class + method names, which GameRoom calls.
 * Spec: enemies.md section 6 (dens, armed selection, state machine, fairness gates, resolution, reward, leak rules).
 */
import type { GameRoom } from "../rooms/GameRoom";

export class OccupantSystem {
  constructor(readonly room: GameRoom) {}
  /** After the floor's enemies are spawned: computeDens(level), choose armed dens, create the hidden Occupant entity. */
  onFloorStart(): void { /* P4 */ }
  /** Every tick, after `enemies.update`. */
  update(_dt: number): void { /* P4 */ }
  /** Entity ids not yet revealed; splitReality.entitiesFor must skip these for EVERY viewer (P4 adds that one-line filter). */
  hiddenIds(): ReadonlySet<string> { return EMPTY; }
  /** Floor swap / run end / hub return. */
  reset(): void { /* P4 */ }
}
const EMPTY: ReadonlySet<string> = new Set();
