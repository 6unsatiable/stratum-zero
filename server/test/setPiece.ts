/** Depth C6: floors 5 and 10 add a named boss; each weapon class lands its finisher once. */
import assert from "node:assert/strict";
import { ARENAS, DEFAULT_CHARACTER, bfs, generateLevel } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";

const ws = { readyState: 1, OPEN: 1, send: () => {} };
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
const arena = room.level.rooms.find((r) => r.kind === "arena")!;
const inArena = (e: { x: number; z: number }) => e.x > arena.x * 4 && e.x < (arena.x + arena.w) * 4 && e.z > arena.y * 4 && e.z < (arena.y + arena.h) * 4;
assert.ok(arena && inArena(boss), "the boss waits in the hand-made arena");
for (let seed = 1; seed <= 150; seed++) {
  for (const f of [5, 10]) {
    const l = generateLevel(seed * 7919, f);
    const a = l.rooms.find((r) => r.kind === "arena")!;
    const dist = bfs(l, l.spawn.x, l.spawn.y);
    ARENAS[f]!.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const i = (a.y + y) * l.w + a.x + x;
        assert.equal(l.cells[i] === 0, row[x] === "#", `seed ${seed} floor ${f}: arena matches its plan`);
        if (row[x] === ".") assert.ok(dist[i]! >= 0, `seed ${seed} floor ${f}: arena floor is reachable`);
      }
    });
  }
}
const hp = boss.hp;
room.setPiece.hit("pickaxe", boss, p.x, p.z);
assert.ok(boss.hp < hp, "finisher takes a chunk");
const after = boss.hp;
room.setPiece.hit("pickaxe", boss, p.x, p.z);
assert.equal(boss.hp, after, "one finisher per weapon class");
room.testJumpToFloor(10);
assert.ok(room.level.rooms.some((r) => r.kind === "arena"), "floor 10 has its arena");
console.log("setPiece: ok");
process.exit(0);
