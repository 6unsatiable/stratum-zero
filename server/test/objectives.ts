/** Depth C2: the side objective spawns on reachable floor, progresses on pickup, and pays salvage + a page once. */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, pickObjective } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { tryPickup } from "../systems/loot";

const sent: any[] = [];
const ws = { readyState: 1, OPEN: 1, send: (raw: string) => { sent.push(JSON.parse(raw)); } };
const room = new GameRoom("OBJ");
const p = room.join(ws as never, { roomCode: "OBJ", name: "Tester", character: DEFAULT_CHARACTER })!;
room.handleMessage(p, { t: "start", mode: "normal" });
room.runSeed = 424242;
assert.equal(room.objectives.current, null, "floor 1 has no side job");

const kinds = new Set<string>();
for (let floor = 2; floor <= 12; floor++) {
  sent.length = 0;
  room.testJumpToFloor(floor);
  const want = pickObjective(424242, floor)!;
  const items = [...room.items.values()].filter((i) => i.id.startsWith("obj"));
  assert.equal(items.length, want.target, `floor ${floor} spawns its ${want.kind}`);
  assert.equal(sent.find((m) => m.t === "objective")?.progress, 0);
  const banked = p.banked;
  for (const it of items) assert.ok(tryPickup(room, p, it));
  assert.equal(p.banked, banked + want.reward.scrap);
  assert.equal(sent.filter((m) => m.t === "objective").at(-1).done, true);
  assert.equal(sent.find((m) => m.t === "lore_page")?.id, want.reward.page);
  kinds.add(want.kind);
}
assert.ok(kinds.size >= 2);
console.log("objectives: ok");
process.exit(0);

// a squad has a second errand from floor 1: a reason to split up early
{
  const pair = new GameRoom("OBJ2");
  const [a] = ["A", "B"].map((n) => pair.join({ ...ws } as never, { roomCode: "OBJ2", name: n, character: DEFAULT_CHARACTER })!);
  pair.handleMessage(a!, { t: "start", mode: "normal" });
  assert.ok(pair.objectives.current, "squad floor 1 has a side job");
  assert.equal([...pair.items.values()].filter((i) => i.id.startsWith("obj1_")).length, pair.objectives.current!.target);
}
