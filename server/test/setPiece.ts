/** Depth C6: floors 5 and 10 add a named boss; each weapon class lands its finisher once. */
import assert from "node:assert/strict";
import { ARENAS, DEFAULT_CHARACTER, RIG, arenaRigs, bfs, generateLevel } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { fireCrossbow } from "../systems/newWeapons";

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
// winch traps
for (let seed = 1; seed <= 60; seed++) for (const f of [5, 10]) {
  const rigs = arenaRigs(generateLevel(seed * 7919, f));
  assert.equal(rigs.length, 2, `seed ${seed} floor ${f}: two winches`);
  for (const r of rigs) assert.ok(Math.hypot(r.x - r.wx, r.z - r.wz) > RIG.radius + RIG.plateM, "the winch plate is clear of its own drop");
}
room.testJumpToFloor(5);
const big = room.enemies.enemies.find((e) => e.boss)!;
room.enemies.enemies.splice(0, room.enemies.enemies.length, big);
const rig = arenaRigs(room.level)[0]!;
const tick = (ms: number) => { for (let t = 0; t < ms; t += 50) room.setPiece.update(0.05); };
const fxEvents: Array<{ kind: string; val: number; text?: string }> = [];
const origFxAll = room.fxAll.bind(room);
room.fxAll = (kind: any, pos: any, val?: any, text?: any) => { fxEvents.push({ kind, val: Number(val ?? 0), text }); origFxAll(kind, pos, val, text); };
p.x = rig.wx; p.z = rig.wz; big.x = rig.x; big.z = rig.z;
const full = big.hp;
tick(RIG.holdMs + 100);
assert.equal(big.hp, full, "a warning comes before the load");
tick(RIG.fallMs + 100);
assert.ok(big.hp <= full - full * RIG.bossFrac + 1, "the load hurts the boss");
assert.ok(fxEvents.some((e) => e.kind === "hit" && e.text === "crit" && e.val >= Math.round(big.maxHp * RIG.bossFrac) - 1), "winch drop emits crit hit fx");
const once = big.hp;
tick(RIG.fallMs + 2000);
assert.equal(big.hp, once, "it has to reload");
p.x = rig.x; p.z = rig.z; const mine = p.hp;
big.hp = big.maxHp * 0.4; tick(50); // second wind: winches freed
p.x = rig.wx; p.z = rig.wz; tick(RIG.holdMs + 100); p.x = rig.x; p.z = rig.z; tick(RIG.fallMs);
assert.ok(p.hp < mine, "a miner under it is hurt too");

// Wave 3 weapons trigger setPiece finishers and emit finisher hit fx
room.testJumpToFloor(5);
const boss2 = room.enemies.enemies.find((e) => e.boss)!;
room.enemies.enemies.splice(0, room.enemies.enemies.length, boss2);
p.x = boss2.x - 2; p.z = boss2.z;
fxEvents.length = 0;
const hpBeforeBolt = boss2.hp;
fireCrossbow(room, p, { count: 1 }, [1, 0]);
assert.ok(boss2.hp <= hpBeforeBolt - boss2.maxHp * 0.2, "rebar_crossbow triggers named boss finisher (20% maxHp chunk)");
assert.ok(fxEvents.some((e) => e.kind === "hit" && e.text === "crit" && e.val >= Math.round(boss2.maxHp * 0.2) - 1), "boss finisher emits crit hit fx");

// squads: newer weapons' finishers bite less and leave the older ones theirs; all together they never finish the boss. Solo is unchanged.
for (const [squad, weapons, left] of [
  [1, ["shovel", "pickaxe", "road_flare", "dynamite", "arc_prod"], 0],
  [2, ["nail_gun", "dynamite", "arc_prod"], 0.94],
  [2, ["nail_gun", "pickaxe"], 0.78],
  [2, ["shovel", "pickaxe", "road_flare", "blast_charge", "pipe_wrench", "nail_gun", "dynamite", "arc_prod"], 0.2],
] as const) {
  const r = new GameRoom("CAP");
  const ps = Array.from({ length: squad }, (_, i) => r.join({ ...ws } as never, { roomCode: r.code, name: `M${i}`, character: DEFAULT_CHARACTER })!);
  r.handleMessage(ps[0]!, { t: "start", mode: "normal" });
  r.testJumpToFloor(5);
  const b = r.enemies.enemies.find((e) => e.boss)!;
  for (const w of weapons) r.setPiece.hit(w, b, 0, 0);
  assert.ok(Math.abs(Math.max(0, b.hp) - b.maxHp * left) < 1, `squad ${squad} ${weapons.join()}: ${Math.round((b.hp / b.maxHp) * 100)}% left`);
  r.dispose();
}
console.log("setPiece: ok");
process.exit(0);
