/**
 * P0 STUB. Owned by P17 (trader / bench / altar / notes runtime). GameRoom owns the instance (`room.midrun`) and forwards
 * `trade` messages here; P17 routes `interact` on the new ItemKinds through FloorState and sends `trade_state`.
 */
import type { ClientMsg } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";

export class MidrunRuntime {
  constructor(readonly room: GameRoom) {}
  /** After the floor loaded: read `level.features` midrun placements (shared/midrun placeMidrun), build trader/bench/altar state. */
  onFloorStart(): void { /* P17 */ }
  update(_dt: number): void { /* P17 */ }
  /** Already validated shape + rate limited (6/s per player); the runtime checks distance (<= 3.2 m), cash, pack space, caps. */
  handleTrade(p: Player, _msg: Extract<ClientMsg, { t: "trade" }>): void { this.room.send(p, { t: "trade_state", open: false, cash: 0 }); }
  /** A player left / went down / the floor ended: close their panel. */
  closeFor(_p: Player): void { /* P17 */ }
  reset(): void { /* P17 */ }
}
