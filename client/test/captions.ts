/**
 * Section G accessibility: sound-caption direction math and subtitle coverage check.
 */
import assert from "node:assert/strict";
import { relativeAngle } from "../src/ui/captions";
import { SUBTITLE_FX } from "../src/game/lore";

// Straight ahead (yaw=0 -> forward is -Z)
const fwd = relativeAngle([0, 0, -5], 0);
assert.equal(fwd.close, false);
assert.ok(Math.abs(fwd.angle) < 1e-6, `ahead angle should be ~0, got ${fwd.angle}`);

// To the right (+X when yaw=0)
const right = relativeAngle([5, 0, 0], 0);
assert.ok(Math.abs(right.angle - Math.PI / 2) < 1e-6, `right angle should be +PI/2, got ${right.angle}`);

// Very close sound (<0.5m) marks close=true (no spinning arrow)
assert.equal(relativeAngle([0.1, 0, -0.1], 0).close, true);

// Key FX sounds (incl. Last Stand noise ring & Occupant den tells) have non-empty captions
for (const k of ["heard", "blackout", "chalk_note", "shock_tick", "den_tell", "den_open", "drop", "radio", "foreman_roar", "revive", "down"]) {
  const txt = SUBTITLE_FX[k];
  assert.ok(txt && txt.trim().length > 0, `SUBTITLE_FX missing caption for ${k}`);
}

console.log("captions tests ok");
