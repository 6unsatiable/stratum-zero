/** Depth C6: floors 5 and 10 add a named boss; each weapon class lands its finisher once. */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";

const sent: any[] = [];
const ws = { readyState: 1, OPEN: 1, send: (raw: string) => { sent.push(JSON.parse(raw)); } };
const room = new GameRoom("PIECE");
const p = room.join(ws as never, { roomCode: "PIECE", name: "Tester", character: DEFAULT_CHARACTER })!;
room.handleMessage(p, { t: "start", mode: "normal" });
room.runSeed = 424242;

room.testJumpToFloor(4);
const before = room.enemies.enemies.filter((e) => e.boss).length;
assert.equal(before, 0, "floor 4 has no boss");
room.testJumpToFloor(5);
const boss = room.enemies.enemies.find((e) => e.boss)!;
assert.ok(boss, "floor 5 adds the set piece boss");
assert.ok(sent.some((m) => m.t === "notice" && m.text.startsWith("The Collapse Hall")));
const hp = boss.hp;
room.setPiece.hit("pickaxe", boss, p.x, p.z);
assert.ok(boss.hp < hp, "finisher takes a chunk");
const after = boss.hp;
room.setPiece.hit("pickaxe", boss, p.x, p.z);
assert.equal(boss.hp, after, "one finisher per weapon class");
room.testJumpToFloor(10);
assert.ok(sent.some((m) => m.t === "notice" && m.text.startsWith("The Deep Foreman")));
console.log("setPiece: ok");
process.exit(0);
