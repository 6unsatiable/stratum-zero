import assert from "node:assert/strict";
import {
  DULL_DMG_MULT,
  MAX_DURABILITY,
  WEAR_PER_ORE_HIT,
  WEAR_PER_SWING,
  applyWeaponWear,
  benchRepairCost,
  durabilityBand,
  durabilityDmgMult,
  traderDiscountMult,
  traderPriceFor,
} from "./midrunDepth";

assert.equal(durabilityBand(100), "sharp");
assert.equal(durabilityBand(50), "worn");
assert.equal(durabilityBand(25), "dull");
assert.equal(durabilityBand(0), "dull");

// Soft-lock guard: dull never drops below 0.7x damage
assert.equal(durabilityDmgMult(100), 1);
assert.equal(durabilityDmgMult(25), DULL_DMG_MULT);
assert.equal(durabilityDmgMult(0), DULL_DMG_MULT);

// Wear clamping
assert.equal(applyWeaponWear(100, WEAR_PER_SWING), 97.5);
assert.equal(applyWeaponWear(2, WEAR_PER_ORE_HIT), 0);

// Depot discount scaling
assert.equal(traderDiscountMult(1), 1);
assert.equal(traderDiscountMult(2), 0.9);
assert.equal(traderDiscountMult(3), 0.82);
assert.equal(traderPriceFor(100, 1), 100);
assert.equal(traderPriceFor(100, 2), 90);
assert.equal(traderPriceFor(100, 3), 82);
assert.equal(traderPriceFor(3, 3), 5);

// Bench repair cost
assert.equal(benchRepairCost(MAX_DURABILITY, 1), 0);
assert.ok(benchRepairCost(20, 1) > benchRepairCost(20, 3));

console.log("midrunDepth tests ok");
