import assert from "node:assert/strict";
import { openViewYaw } from "./levelGen";
import { CELL_SIZE } from "./constants";

// an L of open cells: from the corner, the long arm runs +x, the short one +z
const w = 12, h = 6, cells = new Uint8Array(w * h);
for (let x = 1; x < 11; x++) cells[w + x] = 1;
cells[2 * w + 1] = 1;
const at = (c: number) => (c + 0.5) * CELL_SIZE;
const dir = (yaw: number) => [-Math.sin(yaw), -Math.cos(yaw)] as const;
const open = dir(openViewYaw({ w, h, cells }, at(1), at(1)));
assert.ok(open[0] > 0.95, `faces down the long tunnel, got ${open}`);
const blocked = dir(openViewYaw({ w, h, cells }, at(1), at(1), (x) => x > 2 * CELL_SIZE + 0.4));
assert.ok(blocked[1] > 0.6, `turns away from a blocker, got ${blocked}`);
console.log("openView ok");
