/**
 * Item catalog invariants: key===id, finite bounds, loot values, weapon stats, stack sizes.
 */
import assert from "node:assert/strict";
import { ITEMS, LOOT_IDS } from "./items";

const VALID_CATS = new Set(["melee", "ranged", "utility", "grounding", "healing", "loot", "quest"]);

let count = 0;
for (const [key, def] of Object.entries(ITEMS)) {
  assert.equal(def.id, key, `Item key '${key}' !== id '${def.id}'`);
  assert.ok(def.name.trim().length > 0, `${key}: empty name`);
  assert.ok(VALID_CATS.has(def.category), `${key}: invalid category ${def.category}`);
  assert.ok(Number.isFinite(def.noise) && def.noise >= 0, `${key}: invalid noise ${def.noise}`);
  if (def.maxStack !== undefined) {
    assert.ok(Number.isInteger(def.maxStack) && def.maxStack >= 1, `${key}: invalid maxStack ${def.maxStack}`);
  }
  if (def.category === "loot") {
    assert.ok(typeof def.value === "number" && Number.isFinite(def.value) && def.value > 0, `${key}: loot must have value > 0`);
  }
  if (def.category === "melee" || def.category === "ranged") {
    assert.ok(typeof def.damage === "number" && def.damage > 0, `${key}: weapon must have damage > 0`);
    assert.ok(typeof def.range === "number" && def.range > 0, `${key}: weapon must have range > 0`);
  }
  count++;
}

for (const id of LOOT_IDS) {
  assert.equal(ITEMS[id]?.category, "loot", `LOOT_IDS entry '${id}' is not category 'loot'`);
}

console.log(`items tests ok (${count} items)`);
