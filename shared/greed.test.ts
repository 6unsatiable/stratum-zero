import assert from "node:assert/strict";
import { GREED_MAX_NOISE, GREED_MIN_SPEED, greedFor } from "./greed";

assert.equal(greedFor(5000, 1).speedMult, 1, "no greed on shallow floors");
assert.equal(greedFor(100, 6).noiseMult, 1, "light packs are free");
const mid = greedFor(575, 5);
assert.ok(mid.speedMult < 1 && mid.speedMult > GREED_MIN_SPEED && mid.noiseMult > 1 && mid.noiseMult < GREED_MAX_NOISE);
const max = greedFor(99999, 12);
assert.equal(max.speedMult, GREED_MIN_SPEED);
assert.equal(max.noiseMult, GREED_MAX_NOISE);
assert.equal(greedFor(NaN, 6).level, 0);
console.log("greed ok");
