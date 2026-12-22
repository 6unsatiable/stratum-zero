import { test } from "node:test";
import assert from "node:assert/strict";
import { BODY_FLOOR, NAME_M, bodyLight, lampGlint, nameRange } from "./friendLook";

test("close friends keep their colours, far ones go dark and are found by the lamp", () => {
  assert.equal(bodyLight(3), 1);
  assert.ok(Math.abs(bodyLight(16) - BODY_FLOOR) < 1e-6);
  assert.equal(lampGlint(1), 0);
  assert.ok(lampGlint(16) > 0.8);
});

test("a downed friend is never hidden, and High-visibility stays bright", () => {
  assert.equal(bodyLight(20, { down: true }), 1);
  assert.ok(lampGlint(20, { down: true }) > 0.8);
  assert.equal(bodyLight(20, { highVis: true }), 1);
  assert.ok(nameRange({ down: true }) > nameRange());
});

test("the lookalike (8-9 m) is inside name range, so its missing tag is the tell", () => {
  assert.equal(nameRange(), NAME_M);
  assert.ok(NAME_M >= 9);
});
