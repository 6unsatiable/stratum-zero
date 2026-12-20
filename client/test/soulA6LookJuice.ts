import assert from "node:assert/strict";
import { ditherConfigFor } from "../src/fx/biomePalettes";
import { juice } from "../src/fx/juice";
import { prefs } from "../src/game/prefs";

const biomes = ["timber_shafts", "seepage", "sub_basalt", "scribble_core"];
const kernels = new Set(biomes.map((b) => ditherConfigFor(b).kernel));
assert.equal(kernels.size, 4, "each biome should have a distinct dither kernel id");
for (const b of biomes) {
  const dc = ditherConfigFor(b);
  assert.ok(dc.scale >= 1 && dc.scale <= 2, `${b} dither scale in sane range`);
  assert.ok(dc.warmCool > 0 && dc.warmCool <= 0.5, `${b} warm/cool grade bounded`);
}

// nearMissSlow: 250ms dip to 0.4, skipped when reducedShake is on
const prevShake = prefs.data.reducedShake;
const prevFx = prefs.data.fxIntensity;
prefs.data.fxIntensity = 1;
prefs.data.reducedShake = false;
juice.nearMissT = 0;
juice.hitstopT = 0;
juice.nearMissSlow(0.25);
assert.equal(juice.timeScale(), 0.4, "nearMissSlow should set timeScale to 0.4");
assert.ok(juice.nearMissT > 0.2, "nearMissT should hold ~0.25 s");

juice.nearMissT = 0;
prefs.data.reducedShake = true;
juice.nearMissSlow(0.25);
assert.equal(juice.timeScale(), 1, "reducedShake must skip nearMissSlow");

prefs.data.reducedShake = prevShake;
prefs.data.fxIntensity = prevFx;
juice.nearMissT = 0;

console.log("soulA6LookJuice tests ok (4 biome dither configs + nearMissSlow + reducedShake)");
