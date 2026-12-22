import assert from "node:assert/strict";
import { CELL_SIZE } from "./constants";
import { LANDMARKS, REMAINS, planFloorStory, storyInView } from "./floorStory";
import { biomeForFloor, Cell, generateLevel } from "./index";

let signs = 0;
for (let seed = 1; seed <= 60; seed++) for (const floor of [1, 2, 5, 9]) {
  const level = generateLevel(seed * 7919, floor), biome = biomeForFloor(floor);
  const a = planFloorStory(level, biome);
  assert.deepEqual(a, planFloorStory(level, biome), "deterministic");
  assert.equal(a.filter((p) => p.kind === "landmark").length, 1, `one landmark (seed ${seed} floor ${floor})`);
  assert.equal(a.filter((p) => p.kind === "remains").length, floor === 1 ? 0 : floor >= 5 ? 2 : 1);
  signs += a.filter((p) => p.kind === "sign").length;
  for (const p of a) {
    // the cell just off the wall is floor, the cell behind it is rock
    const nx = Math.sin(p.yaw), nz = Math.cos(p.yaw);
    const at = (k: number) => level.cells[Math.floor((p.z + nz * k) / CELL_SIZE) * level.w + Math.floor((p.x + nx * k) / CELL_SIZE)];
    assert.equal(at(0.5), Cell.Floor);
    assert.ok(at(-0.5) === Cell.Wall || at(-0.5) === undefined, "backs onto a wall");
  }
}
assert.ok(signs > 60 * 4 * 4, "nearly every floor gets its five signs");

const piece = { kind: "sign" as const, id: "t", title: "t", text: "t", x: 10, z: 8, yaw: 0 };
assert.ok(storyInView([piece], 10, 9.5, 0, -1), "facing it from in front");
assert.equal(storyInView([piece], 10, 9.5, 0, 1), null, "looking away");
assert.equal(storyInView([piece], 10, 7, 0, 1), null, "from behind the wall");
assert.equal(storyInView([piece], 10, 12, 0, -1), null, "too far");
for (const t of [...Object.values(LANDMARKS), ...REMAINS]) assert.ok(t.text.split(/\s+/).length <= 30, t.id);
console.log("floorStory: ok");
