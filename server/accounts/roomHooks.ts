import { randomUUID } from "node:crypto";
import { CARD_BY_ID, WEEKLY_TIER, dailyId, dailySeed, weeklyId, weeklySeed, type RunMode, type RunStats } from "@stratum/shared";
import { carriedValue, resetPlayerForRun, type Player } from "../rooms/state";
import { addToHotbar } from "../systems/loot";
import { allowedTierFor, startItemFor } from "./progression";
import type { GameRoom } from "../rooms/GameRoom";
import { accounts } from "./service";
import { sanitizeName } from "../rooms/validate";
import type { AccountMeta } from "./store";

/** Glue between GameRoom and the account service. Kept out of GameRoom.ts to keep merges small. */

/** Resolve a join's session token. Returns the account id bound (or "" for guest), or null if the account is already in this room. */
export function bindJoin(room: GameRoom, p: Player, sessionToken: string | undefined, guestId?: string): { ok: true } | { ok: false; reason: string } {
  let a: ReturnType<ReturnType<typeof accounts>["accountFor"]>;
  try { a = sessionToken ? accounts().accountFor(sessionToken) : undefined; }
  catch (err) { console.error("[accounts] store unavailable at join:", (err as Error).message); return { ok: false, reason: "Accounts are unavailable right now. Sign out to play as a guest, or try again shortly." }; }
  if (a) {
    for (const q of room.players.values()) if (q.accountId === a.id) return { ok: false, reason: "This account is already in the room" };
    // One live seat per account across ALL rooms: two rooms resuming the same run save would both pay it out (cash/loot dupe).
    const live = seats.get(a.id);
    if (live && live.room.players.get(live.player.id) === live.player) {
      if (live.player.connected) return { ok: false, reason: "This account is already in another room" };
      live.room.removePlayer(live.player); // a disconnected ghost still holding the seat: free it now
    }
    seats.set(a.id, { room, player: p });
  }
  // a second tab of one browser in the same room plays on a throwaway wallet
  let wallet = a ? undefined : accounts().guestWallet(guestId);
  if (wallet && [...room.players.values()].some((q) => q.meta === wallet)) wallet = undefined;
  try { accounts().bind(p, a, p.token, wallet); }
  catch (err) {
    if (a && seats.get(a.id)?.player === p) seats.delete(a.id);
    console.error("[accounts] bind failed at join:", (err as Error).message);
    return { ok: false, reason: "Your saved data could not be loaded. Sign out to play as a guest, or try again shortly." };
  }
  if (a) p.name = sanitizeName(a.username); // signed-in accounts are always known by their username, whatever the client sent
  return { ok: true };
}
const seats = new Map<string, { room: GameRoom; player: Player }>();
/** The player's slot was freed for good (grace expired, left, kicked): release its account seat so the account can join elsewhere. */
export function releaseSeat(p: Player) { if (p.accountId && seats.get(p.accountId)?.player === p) seats.delete(p.accountId); }

export function sendProfile(room: GameRoom, p: Player) { room.send(p, accounts().profileFor(p)); }

/** Hub-phase WS profile messages. Returns true if handled. */
export function handleProfileMsg(room: GameRoom, p: Player, msg: { t: string; id?: string; character?: unknown; journal?: AccountMeta["journal"] }): boolean {
  if (msg.t === "buy_upgrade") {
    if (room.phase !== "hub") { room.notice(p, "Shop is closed during a run"); return true; }
    const r = accounts().buyUpgrade(p.meta, msg.id ?? "", !!p.accountId || !!p.guestSaved);
    if (r !== "ok") room.notice(p, r === "poor" ? "Not enough cash" : r === "maxed" ? "Already maxed" : "Unknown upgrade");
    sendProfile(room, p);
    return true;
  }
  if (msg.t === "set_character") {
    if (room.phase !== "hub") return true;
    accounts().setCharacter(p.meta, msg.character, !!p.accountId || !!p.guestSaved);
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
export function beginRun(room: GameRoom, host: Player, mode: RunMode, resume: boolean, weekly = false): void {
  const save = resume ? accounts().runOf(host) : undefined;
  if (save) {
    room.runId = save.runId; room.runSeed = save.runSeed; room.floor = save.floor;
    room.mode = save.mode ?? "normal"; room.dailyId = save.dailyId;
    room.cards = (save.cards ?? []).filter((id) => CARD_BY_ID.has(id)).slice(0, 40); // a resumed run keeps the Dread Cards it already took
  } else {
    room.runId = newRunId(); room.floor = 1; room.mode = mode;
    room.dailyId = mode === "daily" ? dailyId() : undefined;
    room.runSeed = mode === "daily" ? (weekly ? weeklySeed(weeklyId()) : dailySeed(room.dailyId!)) : process.env.STRATUM_TEST === "1" && process.env.STRATUM_SEED ? Number(process.env.STRATUM_SEED) >>> 0 : (Math.random() * 0xffffffff) >>> 0; // STRATUM_SEED: test-only deterministic runs
  }
  for (const q of room.players.values()) {
    resetPlayerForRun(q);
    if (save) accounts().restore(q, room.runId);
    else grantStartItem(q); // the account's equipped loadout item (rank-clamped server-side); a resumed run keeps its saved inventory
  }
  room.meta.startRun(room.mode, room.dailyId);
  if (save) for (const q of room.players.values()) q.stats.cards = [...room.cards];
}

/** Persist every account player's run state (call at floor start, after Bank, on elevator choice). */
export function checkpointAll(room: GameRoom): void {
  if (room.phase !== "run") return;
  for (const p of room.players.values()) checkpointOne(room, p);
}
export function checkpointOne(room: GameRoom, p: Player): void {
  if (room.phase === "run" && p.accountId) accounts().checkpoint(p, room.runId, room.runSeed, room.floor, carriedValue(p), room.mode, room.dailyId, room.cards, room.tier, room.mutators, room.collapseTotalMs > 0 ? room.collapseMsLeft / room.collapseTotalMs : 1, room.shaft?.id, room.darkRun);
}

/** Run over: credit cash + persist the career server-side and clear run saves. Returns achievement ids newly unlocked on the account. */
export function settleRun(room: GameRoom, p: Player, earned: number, stats: RunStats): string[] {
  if (room.mode === "daily" && room.dailyId && !room.weekly) accounts().recordDaily(p, room.dailyId, room.floor);
  return accounts().settle(p, earned, stats);
}

/** Free starting item from the account's loadout (rank-clamped by `startItemFor`). Guests have none; a full hotbar simply skips it. */
function grantStartItem(p: Player): void {
  if (!p.accountId) return;
  const id = startItemFor(p.meta);
  if (id) addToHotbar(p, id, 1);
}

/**
 * Difficulty tier gate (P5 rules): guests play Standard; accounts get what rank + career allow (`allowedTierFor`: Dread I at rank 6 or after
 * an extraction, II/III by rank and a clear one tier below). Daily runs are Standard for everyone (one shared mine); the weekly contract
 * is forced to `WEEKLY_TIER`. Resumes carry no tier.
 */
export function allowedTier(host: Player, wanted: number, mode: RunMode = "normal", weekly = false): number {
  if (mode === "daily") return weekly ? WEEKLY_TIER : 0;
  if (!host.accountId) return 0;
  return allowedTierFor(host.meta.profile, wanted);
}
