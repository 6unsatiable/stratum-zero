import assert from "node:assert/strict";
import { ITEMS } from "@stratum/shared";
import { FEEL, NailHeat, hitWeight, repeatsWhileHeld, useCooldownMs } from "./weaponFeel";

for (const d of Object.values(ITEMS)) if (d.category === "melee" || d.category === "ranged") assert.ok(FEEL[d.id], `${d.id} has no feel profile`);
assert.equal(useCooldownMs("blast_charge"), 1525);
assert.equal(useCooldownMs("sledgehammer", 0.85), 1045);
assert.equal(useCooldownMs("unknown"), 300);
const n = new NailHeat();
assert.deepEqual([0, 375, 750, 1125].map((t) => n.shot(t)), [false, false, false, true]);
assert.deepEqual([4000, 4375, 5200, 5575].map((t) => n.shot(t)), [false, false, false, false]); // easing off cools it
assert.ok(hitWeight(105) > hitWeight(10));
assert.deepEqual([["pickaxe", 1], ["nail_gun", 5], ["nail_gun", 0], ["rusty_revolver", 6], ["med_kit", 1]].map(([i, c]) => repeatsWhileHeld(i as string, c as number)), [true, true, false, false, false]);
console.log("weapon feel ok");
