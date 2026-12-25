import { invMove, invSort, invSplit, type ClientMsg } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { applyInv, invView, type Player } from "../rooms/state";
import { cancelChannel } from "./combat";

type InvMsg = Extract<ClientMsg, { t: "inv_move" | "inv_split" | "inv_sort" }>;

/**
 * Inventory screen messages (shared/inventory.ts owns the rules and is transactional: a rejected request changes nothing).
 * Only the pack and hotbar are touched; keys and fuses are team counters (not items) and have no slot to move. The result
 * reaches the client in the next snapshot (self.hotbar / self.pack, and other players' `held` follows the selected slot).
 */
export function handleInventoryMsg(room: GameRoom, p: Player, msg: InvMsg): void {
  if (p.state !== "alive") return;
  const v = invView(p, room.mutatorFlags?.packCapDelta ?? 0);
  const before = JSON.stringify(v.hotbar);
  let err: string | null;
  if (msg.t === "inv_move") err = invMove(v, msg.from, msg.to, msg.count, msg.item);
  else if (msg.t === "inv_split") err = invSplit(v, msg.from, msg.count, msg.item);
  else err = invSort(v);
  if (err) { if (err !== "Changed" && err !== "Same slot" && err !== "Nothing there") room.notice(p, err); return; }
  applyInv(p, v);
  // moving the medkit out from under a channel (or swapping the slot it sits in) cancels the heal, like dropping it does
  if (p.channel?.kind === "medkit" && JSON.stringify(v.hotbar) !== before && p.hotbar[p.channel.itemSlot]?.itemId !== "med_kit") cancelChannel(room, p, "Interrupted");
}
