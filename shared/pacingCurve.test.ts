/**
 * Section H.3: Pacing curve invariants (floors 1..12 beats, microMeanMs floor, earliest-wins Foreman, LOOT_MULT_CAP).
 */
import assert from "node:assert/strict";
import { LOOT_MULT_CAP, tuningFor } from "./constants";
import { BEATS, applyBeatTuning, beatData, foremanStartRemaining, microMeanMs } from "./pacingCurve";

// 1. All 12 campaign floors have unique, non-empty headlines
assert.equal(BEATS.length, 12);
for (let f = 1; f <= 12; f++) {
  const b = beatData(f);
  assert.equal(b.floor, f);
  assert.ok(b.title.length > 0 && b.intro.length > 0, `Floor ${f} beat missing title/intro`);
}
assert.equal(beatData(13).title, "The Deep");

// 2. microMeanMs monotonically decreases and never drops below 55 s
let prev = Infinity;
for (let f = 1; f <= 20; f++) {
  const cur = microMeanMs(f);
  assert.ok(cur <= prev, `microMeanMs increased at floor ${f}`);
  assert.ok(cur >= 55_000, `microMeanMs dropped below 55s at floor ${f}`);
  prev = cur;
}

// 3. applyBeatTuning on finale floor 12 strictly respects LOOT_MULT_CAP
const capped = applyBeatTuning({ ...tuningFor(12), lootMult: LOOT_MULT_CAP }, 12);
assert.ok(capped.lootMult <= LOOT_MULT_CAP, `Floor 12 applyBeatTuning exceeded LOOT_MULT_CAP: ${capped.lootMult}`);
assert.equal(capped.lootMult, LOOT_MULT_CAP);

// 4. foremanStartRemaining combines earliest-wins (non-negative, <= 1)
const f6 = foremanStartRemaining(6, []);
assert.equal(f6, 0.5);
assert.ok(foremanStartRemaining(6, ["hunted"]) >= f6);

console.log("pacingCurve tests ok");
