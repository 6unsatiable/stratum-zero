import assert from "node:assert/strict";
import { beamReveal } from "../src/world/entityVisuals";

const cam = { x: 0, z: 0 };
const fwd = { x: 0, z: -1 };

// Directly in front at 3m -> full reveal
assert.equal(beamReveal(cam, fwd, [0, 0, -3]), 1);

// Behind camera -> 0
assert.equal(beamReveal(cam, fwd, [0, 0, 5]), 0);

// Far beyond 18m -> 0
assert.equal(beamReveal(cam, fwd, [0, 0, -25]), 0);

// Off-axis at 90 degrees -> 0
assert.equal(beamReveal(cam, fwd, [5, 0, 0]), 0);

// Partial cone edge at 10m -> strictly between 0 and 1
const edge = beamReveal(cam, fwd, [4.5, 0, -9]);
assert.ok(edge > 0 && edge < 1, `expected partial reveal at cone edge, got ${edge}`);

// Missing camera/fwd -> safe 0
assert.equal(beamReveal(undefined, fwd, [0, 0, -3]), 0);

console.log("monsterReveal tests ok");
