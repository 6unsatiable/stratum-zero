/** Strangers' chalk (shared/strangerChalk.ts): remember how other miners' runs ended, per floor, across rooms. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bestiaryDef, scrawl, type EnemyId, type StrangerEntry } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";

const KEPT_PER_FLOOR = 12;
/** guests type any name they like, so only account usernames (the ones the daily board shows) are ever written on a wall */
const NOBODY = "Someone";
let entries: StrangerEntry[] | null = null;
/** beside the account store; memory only until that directory exists (guest-only servers, tests) */
const file = () => { const dir = process.env.DATA_DIR ?? "./data"; return existsSync(dir) ? join(dir, "strangers.json") : null; };

function all(): StrangerEntry[] {
  if (entries) return entries;
  entries = [];
  try {
    const f = file();
    const raw = f && existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as unknown) : [];
    if (Array.isArray(raw)) entries = (raw as StrangerEntry[]).filter((e) => e && typeof e.name === "string" && Number.isFinite(e.floor) && (e.kind === "died" || e.kind === "out"));
  } catch (err) { console.error("[chalk] could not read strangers' marks", (err as Error).message); }
  return entries;
}

export function forgetStrangers(): void { entries = []; }

export function leaveMark(p: Player, floor: number, kind: StrangerEntry["kind"], killer?: EnemyId): void {
  const e: StrangerEntry = { floor, name: p.accountId ? p.name.slice(0, 24) : NOBODY, kind, what: killer ? bestiaryDef(killer)?.name : undefined };
  // one mark per miner per floor, newest first
  const rest = all().filter((x) => !(x.floor === floor && x.name === e.name));
  let n = 0;
  entries = [e, ...rest].filter((x) => x.floor !== floor || ++n <= KEPT_PER_FLOOR);
  try { const f = file(); if (f) writeFileSync(f, JSON.stringify(entries)); } catch (err) { console.error("[chalk] could not save strangers' marks", (err as Error).message); }
}

/** Call after enemies spawn and the chalk board was reset. */
export function placeStrangerChalk(room: GameRoom): void {
  const here = new Set([...room.players.values()].map((p) => p.name));
  const old = all().filter((e) => e.floor === room.floor && !here.has(e.name));
  const monsters = room.enemies.enemies.filter((e) => e.scope === "shared" && e.killable).map((e) => [e.x, e.z] as const);
  for (const m of scrawl(room.level, (room.runSeed ^ Math.imul(room.floor, 0x2545f491)) >>> 0, old, monsters)) room.chalk.scrawl(m);
}
