import assert from "node:assert/strict";
import { test } from "node:test";
import { wallEnd, wallRelief, wallShade, wallDistance, weldedNormals, type ShellGrid } from "./shellGeometry";

// an L-shaped tunnel: (1,1) (2,1) (2,2) are open
const open = new Set(["1,1", "2,1", "2,2"]);
const g: ShellGrid = { cellSize: 4, height: 3.6, walkable: (x, y) => open.has(`${x},${y}`) };

test("wall ends are classified from the neighbours", () => {
  const northOfFirst = { cx: 1, cy: 1, side: 0 };
  assert.equal(wallEnd(g, northOfFirst, -1), "inner"); // rock to the west
  assert.equal(wallEnd(g, northOfFirst, 1), "straight"); // carries on into (2,1)
  assert.equal(wallEnd(g, { cx: 1, cy: 1, side: 1 }, -1), "outer"); // the passage turns south
});

test("relief never opens the shell: zero at floor, roof and corners, and only ever into the rock", () => {
  for (let t = 0; t <= 1; t += 0.125) {
    assert.equal(wallRelief(g, 4 + t * 4, 0, 4, t, "inner", "straight", 0.34), 0);
    assert.equal(wallRelief(g, 4 + t * 4, 3.6, 4, t, "inner", "straight", 0.34), 0);
    const d = wallRelief(g, 4 + t * 4, 1.8, 4, t, "inner", "straight", 0.34);
    assert.ok(d >= 0 && d <= 0.34);
  }
  assert.equal(wallRelief(g, 4, 1.8, 4, 0, "inner", "straight", 0.34), 0);
});

test("shade is darker at the foot of a wall and near walls on the floor", () => {
  assert.ok(wallShade(g, 6, 0, 4, 0.5, "straight", "straight") < wallShade(g, 6, 1.8, 4, 0.5, "straight", "straight"));
  assert.equal(wallDistance(g, 6, 4), 0);
  assert.equal(wallDistance(g, 6, 6), 2);
});

test("welded normals agree across separate meshes", () => {
  const mk = (positions: number[], keys: string[]) => ({ positions, keys, index: [0, 1, 2], normals: new Array(9).fill(0) });
  const a = mk([0, 0, 0, 1, 0, 0, 0, 1, 0], ["s", "a1", "a2"]);
  const b = mk([0, 0, 0, 0, 1, 0, -1, 0, 0.4], ["s", "b1", "b2"]);
  weldedNormals([a, b]);
  assert.deepEqual(a.normals.slice(0, 3), b.normals.slice(0, 3));
});
