import assert from "node:assert/strict";
import { lootGlintStyle } from "../src/world/entityVisuals";

const low = lootGlintStyle(20);
const mid = lootGlintStyle(80);
const high = lootGlintStyle(200);
const rare = lootGlintStyle(520);

assert.equal(low.color, 0xfff0c0);
assert.equal(mid.color, 0xffe3b0);
assert.equal(high.color, 0xffb347);
assert.equal(rare.color, 0xffd23a);
assert.ok(low.scale < mid.scale && mid.scale < high.scale && high.scale < rare.scale, "tier glint scale grows with loot value");

console.log("lootContracts tests ok (4 value glint tiers)");
