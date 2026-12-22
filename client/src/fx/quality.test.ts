import { test } from "node:test";
import assert from "node:assert/strict";
import { AdaptiveScale, PHONE, PRESETS } from "./quality";

const run = (a: AdaptiveScale, frameMs: number, seconds: number) => { for (let t = 0; t < seconds; t += frameMs / 1000) a.tick(frameMs / 1000); };

test("phones keep a small pixel ratio and no desktop extras", () => {
  for (const p of [PRESETS.low, PRESETS.medium]) assert.ok(p.maxDpr <= 1.5 && p.msaa === 0 && !p.shadows);
});
test("a fast screen reaches full scale within seconds of starting", () => {
  const a = new AdaptiveScale(PRESETS.high.budgetMs);
  assert.ok(a.factor < 1);
  run(a, 1000 / 60, 6);
  assert.equal(a.factor, 1);
});
test("a slow phone drops to the floor within a few seconds", () => {
  const a = new AdaptiveScale(PRESETS.medium.budgetMs);
  run(a, 50, 6);
  assert.equal(a.factor, a.min);
});
test("the scale climbs back on a 60 Hz screen that keeps pace", () => {
  const a = new AdaptiveScale(PRESETS.medium.budgetMs);
  run(a, 50, 6);
  run(a, 1000 / 60, 90);
  assert.equal(a.factor, 1);
});
test("a phone capped at 30 fps keeps its picture, and never goes blocky", () => {
  const a = new AdaptiveScale(PHONE.budgetMs, PHONE.minScale);
  run(a, 1000 / 30, 30);
  assert.ok(a.factor >= 0.7);
  run(a, 80, 30);
  assert.equal(a.factor, 0.6);
});
