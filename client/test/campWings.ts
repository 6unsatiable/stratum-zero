import assert from "node:assert/strict";
import { computeCampWings } from "../src/ui/campWings";

const lv1 = computeCampWings({ runs: 0, extracts: 0, deepest: 0, totalEarned: 0 }, 1);
assert.deepEqual(lv1.map((w) => w.level), [1, 1, 1], "fresh profile starts at Lv 1 across all 3 wings");

const lv2 = computeCampWings({ runs: 3, extracts: 1, deepest: 4, totalEarned: 500 }, 8);
assert.deepEqual(lv2.map((w) => w.level), [2, 2, 2], "mid profile upgrades all 3 wings to Lv 2");

const lv3 = computeCampWings({ runs: 12, extracts: 5, deepest: 9, totalEarned: 2500 }, 25);
assert.deepEqual(lv3.map((w) => w.level), [3, 3, 3], "veteran profile upgrades all 3 wings to Lv 3");

console.log("campWings tests ok (Depot / Infirmary / Radio Lv 1-3)");
