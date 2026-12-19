import assert from "node:assert/strict";
import { rampFor } from "../src/fx/biomePalettes";
import { paletteFor } from "../src/audio/music";

const ramps = new Set<string>();
const roots = new Set<number>();

for (let f = 7; f <= 12; f++) {
  const r = rampFor("scribble_core", f);
  assert.equal(r.length, 5, `floor ${f} ramp must have 5 stops`);
  ramps.add(r.join(","));

  const p = paletteFor("scribble_core", "", f);
  roots.add(p.root);
}

assert.equal(ramps.size, 6, "floors 7-12 should each have a distinct colour ramp");
assert.equal(roots.size, 6, "floors 7-12 should each have a distinct music root");

// Floors 1-6 remain unaffected by deep floor override
assert.deepEqual(rampFor("timber_shafts", 1), rampFor("timber_shafts", 2));
assert.deepEqual(rampFor("scribble_core", 12), rampFor("scribble_core", 14));

console.log("deepBiomes tests ok (floors 7-12 palettes + music)");
