import { randomUUID } from "node:crypto";
import { carriedValue, resetPlayerForRun, type Player } from "../rooms/state";
import type { GameRoom } from "../rooms/GameRoom";
import { accounts } from "./service";

/** Glue between GameRoom and the account service. Kept out of GameRoom.ts to keep merges small. */

/** Resolve a join's session token. Returns the account id bound (or "" for guest), or null if the account is already in this room. */
export function bindJoin(room: GameRoom, p: Player, sessionToken: string | undefined): { ok: true } | { ok: false; reason: string } {
  const a = sessionToken ? accounts().accountFor(sessionToken) : undefined;
  if (a) for (const q of room.players.values()) if (q.accountId === a.id) return { ok: false, reason: "This account is already in the room" };
  accounts().bind(p, a);
  return { ok: true };
}

export function sendProfile(room: GameRoom, p: Player) { room.send(p, accounts().profileFor(p)); }

/** Hub-phase WS profile messages. Returns true if handled. */
export function handleProfileMsg(room: GameRoom, p: Player, msg: { t: string; id?: string; character?: unknown }): boolean {
  if (msg.t === "buy_upgrade") {
    if (room.phase !== "hub") { room.notice(p, "Shop is closed during a run"); return true; }
    const r = accounts().buyUpgrade(p.meta, msg.id ?? "");
    if (r !== "ok") room.notice(p, r === "poor" ? "Not enough cash" : r === "maxed" ? "Already maxed" : "Unknown upgrade");
    sendProfile(room, p);
    return true;
  }
  if (msg.t === "set_character") {
    if (room.phase !== "hub") return true;
    accounts().setCharacter(p.meta, msg.character);
    p.character = p.meta.character!;
    sendProfile(room, p);
    room.broadcastLobby();
    return true;
  }
  return false;
}

export function newRunId(): string { return randomUUID(); }

/** Start of a run. For resume, adopt the host's saved seed/floor and restore each matching player. */
export function beginRun(room: GameRoom, host: Player, resume: boolean): void {
  const save = resume ? accounts().runOf(host) : undefined;
  if (save) { room.runId = save.runId; room.runSeed = save.runSeed; room.floor = save.floor; }
  else { room.runId = newRunId(); room.runSeed = (Math.random() * 0xffffffff) >>> 0; room.floor = 1; }
  for (const q of room.players.values()) {
    resetPlayerForRun(q);
    if (save) accounts().restore(q, room.runId);
  }
}

/** Persist every account player's run state (call at floor start, after Bank, on elevator choice). */
export function checkpointAll(room: GameRoom): void {
  if (room.phase !== "run") return;
  for (const p of room.players.values()) checkpointOne(room, p);
}
export function checkpointOne(room: GameRoom, p: Player): void {
  if (room.phase === "run" && p.accountId) accounts().checkpoint(p, room.runId, room.runSeed, room.floor, carriedValue(p));
}

/** Run over: credit cash server-side, clear run saves, tell clients their new profile. */
export function settleRun(room: GameRoom, p: Player, earned: number): void {
  accounts().settle(p, earned);
  sendProfile(room, p);
}
