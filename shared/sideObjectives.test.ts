import assert from "node:assert/strict";
import { OBJECTIVE_KINDS, pickObjective } from "./sideObjectives";

assert.equal(pickObjective(424242, 1), null);
const first = pickObjective(424242, 1, true)!; // a squad gets an errand on floor 1 too
assert.ok(first && first.reward.scrap > 0);
assert.deepEqual(pickObjective(424242, 5), pickObjective(424242, 5));
const seen = new Set<string>();
for (let f = 2; f <= 60; f++) {
  const o = pickObjective(424242, f)!;
  seen.add(o.kind);
  assert.equal(o.target, o.kind === "glyph_trio" ? 3 : 1);
  assert.ok(o.reward.scrap > 0);
  assert.equal(!!o.reward.page, f <= 12, `floor ${f} page`);
}
assert.equal(seen.size, OBJECTIVE_KINDS.length);
console.log("sideObjectives: ok");
