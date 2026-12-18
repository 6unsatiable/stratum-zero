import { randomUUID } from "node:crypto";
import { MAX_TIER, dailyId, dailySeed, type RunMode, type RunStats } from "@stratum/shared";
import { carriedValue, resetPlayerForRun, type Player } from "../rooms/state";
import type { GameRoom } from "../rooms/GameRoom";
import { accounts } from "./service";
import type { AccountMeta } from "./store";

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
export function handleProfileMsg(room: GameRoom, p: Player, msg: { t: string; id?: string; character?: unknown; journal?: AccountMeta["journal"] }): boolean {
  if (msg.t === "buy_upgrade") {
    if (room.phase !== "hub") { room.notice(p, "Shop is closed during a run"); return true; }
    const r = accounts().buyUpgrade(p.meta, msg.id ?? "", !!p.accountId);
    if (r !== "ok") room.notice(p, r === "poor" ? "Not enough cash" : r === "maxed" ? "Already maxed" : "Unknown upgrade");
    sendProfile(room, p);
    return true;
  }
  if (msg.t === "set_character") {
    if (room.phase !== "hub") return true;
    accounts().setCharacter(p.meta, msg.character, !!p.accountId);
    p.character = p.meta.character!;
    sendProfile(room, p);
    room.broadcastLobby();
    return true;
  }
  if (msg.t === "journal_sync") {
    if (msg.journal) accounts().setJournal(p, msg.journal);
    return true;
  }
  return false;
}

export function newRunId(): string { return randomUUID(); }

/**
 * Start of a run: pick mode/seed/floor (or, for resume, adopt the host's saved run incl. its mode), restore each matching
 * player's saved vitals/inventory, and reset per-run stats.
 */
export function beginRun(room: GameRoom, host: Player, mode: RunMode, resume: boolean): void {
  const save = resume ? accounts().runOf(host) : undefined;
  if (save) {
    room.runId = save.runId; room.runSeed = save.runSeed; room.floor = save.floor;
    room.mode = save.mode ?? "normal"; room.dailyId = save.dailyId;
  } else {
    room.runId = newRunId(); room.floor = 1; room.mode = mode;
    room.dailyId = mode === "daily" ? dailyId() : undefined;
    room.runSeed = mode === "daily" ? dailySeed(room.dailyId!) : process.env.STRATUM_TEST === "1" && process.env.STRATUM_SEED ? Number(process.env.STRATUM_SEED) >>> 0 : (Math.random() * 0xffffffff) >>> 0; // STRATUM_SEED: test-only deterministic runs
  }
  for (const q of room.players.values()) {
    resetPlayerForRun(q);
    if (save) accounts().restore(q, room.runId);
  }
  room.meta.startRun(room.mode, room.dailyId);
}

/** Persist every account player's run state (call at floor start, after Bank, on elevator choice). */
export function checkpointAll(room: GameRoom): void {
  if (room.phase !== "run") return;
  for (const p of room.players.values()) checkpointOne(room, p);
}
export function checkpointOne(room: GameRoom, p: Player): void {
  if (room.phase === "run" && p.accountId) accounts().checkpoint(p, room.runId, room.runSeed, room.floor, carriedValue(p), room.mode, room.dailyId);
}

/** Run over: credit cash + persist the career server-side and clear run saves. Returns achievement ids newly unlocked on the account. */
export function settleRun(_room: GameRoom, p: Player, earned: number, stats: RunStats): string[] {
  return accounts().settle(p, earned, stats);
}

/** Difficulty tier gate: Standard until the host account has extracted once; then one tier above their best cleared tier. */
export function allowedTier(host: Player, wanted: number): number {
  const prof = host.meta.profile;
  const unlocked = prof.extractions > 0 ? Math.min(MAX_TIER, (prof.maxTier ?? 0) + 1) : 0;
  return Math.max(0, Math.min(unlocked, Math.floor(wanted) || 0));
}
