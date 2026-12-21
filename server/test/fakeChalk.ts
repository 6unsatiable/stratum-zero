/** Private fake chalk: only the owner's chalk_state lists it; a Reality Check at a mark dissolves it. */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, REALITY_VERIFY_LUCIDITY, generateLevel, worldToCell } from "@stratum/shared";
import { createPlayer } from "../rooms/state";
import { SplitReality } from "../systems/splitReality";

const level = generateLevel(4242, 4);
const a = createPlayer({ name: "Alice", character: DEFAULT_CHARACTER, token: "ta", ws: null as never, upgrades: {} });
const b = createPlayer({ name: "Bob", character: DEFAULT_CHARACTER, token: "tb", ws: null as never, upgrades: {} });
a.x = (level.spawn.x + 0.5) * 4; a.z = (level.spawn.y + 0.5) * 4; b.x = a.x; b.z = a.z;
a.lucidity = 40; b.lucidity = 40;
void worldToCell;
const sent: Array<{ to: string; marks: Array<{ id: string }> }> = [];
const fxs: string[] = [];
let n = 0;
const players = new Map([[a.id, a], [b.id, b]]);
const room: any = {
  level, players, tick: 0, phase: "run", blockFn: () => false, nextId: (p: string) => `${p}${++n}`,
  chalk: { list: () => [] },
  sendChalk(p: any) { sent.push({ to: p.id, marks: this.split.chalkFor(p) }); },
  fx(_p: any, kind: string) { fxs.push(kind); }, notice() {}, send() {},
  lucidity: { restore(p: any, v: number) { p.lucidity += v; } },
  rayDistance: () => 6, enemies: { enemies: [], privateOf: () => [] }, meta: {},
};
room.split = new SplitReality(room);
const split: SplitReality = room.split;

let f = null;
for (let i = 0; i < 40 && !f; i++) f = split.addFakeChalk(a);
assert.ok(f, "fake chalk placed");
assert.equal(split.chalkFor(a).length, 1, "owner sees it");
assert.equal(split.chalkFor(b).length, 0, "teammate never sees it");
assert.ok(!("by" in split.chalkFor(a)[0]!), "fake carries no `by`");
assert.ok(sent.every((s) => s.to === a.id), "only the owner was sent state");

// Reality Check aimed at it dissolves it (lucid enough), else nothing changes
const dx = f!.x - a.x, dz = f!.z - a.z, l = Math.hypot(dx, dz) || 1;
a.lucidity = REALITY_VERIFY_LUCIDITY - 1;
room.rayDistance = () => l + 0.3;
split.realityCheck(a, [dx / l, 0, dz / l]);
assert.equal(split.chalkFor(a).length, 1, "shaken owner cannot dissolve it");
a.nextActionTick = 0; a.lucidity = REALITY_VERIFY_LUCIDITY;
split.realityCheck(a, [dx / l, 0, dz / l]);
assert.equal(split.chalkFor(a).length, 0, "Reality Check dissolves it");
assert.ok(fxs.includes("chalk_dissolve"), "dissolve fx sent to owner");
split.addFakeChalk(a); split.clearFakeChalk();
assert.equal(split.chalkFor(a).length, 0, "floor change clears fakes");
console.log("PASS (fake chalk)");
