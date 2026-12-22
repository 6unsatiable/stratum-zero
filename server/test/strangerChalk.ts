/** Strangers' chalk end to end on real rooms: one miner's death turns up in another room, signed. npx tsx server/test/strangerChalk.ts */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sz-chalk-"));
const { DEFAULT_CHARACTER } = await import("@stratum/shared");
const { GameRoom } = await import("../rooms/GameRoom");

const ws = { readyState: 1, OPEN: 1, send: () => {} };
const open = (code: string, name: string) => {
  const room = new GameRoom(code);
  const p = room.join(ws as never, { roomCode: code, name, character: DEFAULT_CHARACTER })!;
  room.handleMessage(p, { t: "start", mode: "normal" });
  room.testJumpToFloor(3);
  return { room, p };
};
const a = open("CHALKA", "Deacon");
assert.ok(!a.room.chalk.list().some((m) => m.note), "nothing to read before anyone has been here");
a.p.state = "down"; a.room.killPlayer(a.p);
const b = open("CHALKB", "Ana");
const note = b.room.chalk.list().find((m) => m.note);
assert.ok(note && /(Deacon|nocaeD): .*got me here/.test(note.note!), "a stranger reads it, signed");
const again = open("CHALKC", "Deacon");
assert.ok(!again.room.chalk.list().some((m) => m.note), "you never read your own");
console.log("strangerChalk: ok");
process.exit(0);
