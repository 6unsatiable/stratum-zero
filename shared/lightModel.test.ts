import { strict as assert } from "node:assert";
import { LAMP_MODEL, lampIsBright, lampNoticeMult, lampShieldM } from "./lightModel";

assert.equal(lampIsBright({ headlamp: true }), true);
assert.equal(lampIsBright({ headlamp: true, lampLow: true }), false);
assert.equal(lampIsBright({ headlamp: false }), false);
assert.ok(lampNoticeMult({ headlamp: true }) > 1, "bright lamp is noticed from farther");
assert.ok(lampNoticeMult({ headlamp: true, lampLow: true }) < 1, "low lamp is quieter");
assert.equal(lampNoticeMult({ headlamp: false }), 1);
assert.equal(lampShieldM({ headlamp: false }), 0);
assert.ok(lampShieldM({ headlamp: true }) > lampShieldM({ headlamp: true, lampLow: true }));
assert.ok(LAMP_MODEL.lowSightMul < 1);
console.log("lightModel ok");
