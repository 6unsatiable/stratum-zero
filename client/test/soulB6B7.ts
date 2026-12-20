import assert from "node:assert/strict";
import { VIGNETTES, pickVignette } from "../../shared/vignettes";
import { BANTER_LINES, pickBanter, BANTER_COOLDOWN_SEC, BANTER_PROXIMITY_M } from "../../shared/banter";

const BANNED = [
  /\bcrazy\b/i, /\bpsycho\b/i, /\binsane\b/i, /\blunatic\b/i, /\bnuts\b/i,
  /\bschizo\b/i, /\bderanged\b/i, /\bin your head\b/i, /\bmad\b/i, /\byou(?:'re| are) not real\b/i,
];
const lint = (label: string, text: string) => {
  for (const re of BANNED) assert.ok(!re.test(text), `banned word ${re} in ${label}: "${text}"`);
};

// B6 vignettes: every biome covered, footprints positive, Tone Bible clean
for (const b of ["timber_shafts", "seepage", "sub_basalt", "scribble_core"] as const) {
  const v = pickVignette(b, 42);
  assert.equal(v.biome, b, `pickVignette should match biome ${b}`);
}
for (const v of VIGNETTES) {
  lint(`vignette:${v.id}`, v.inspectText);
  assert.ok(v.footprint[0] > 0 && v.footprint[1] > 0, `vignette ${v.id} footprint must be positive`);
}
assert.equal(pickVignette("seepage", 1, "flooded_shaft").theme, "flooded_shaft");

// B7 banter: Tone Bible clean, solo safety (never picks requiresMate when alone)
for (const l of BANTER_LINES) lint(`banter:${l.id}`, l.text);
assert.equal(BANTER_COOLDOWN_SEC, 90);
assert.equal(BANTER_PROXIMITY_M, 8);

for (const ev of ["quiet_walk", "after_check", "low_squad_lucidity", "pickup_big", "lift_wait", "blackout_over"] as const) {
  for (let s = 0; s < 10; s++) {
    const picked = pickBanter(ev, "supporter", false, s);
    if (picked) assert.equal(picked.requiresMate, false, `solo banter for ${ev} must not require a mate (${picked.id})`);
  }
}
assert.equal(pickBanter("clasp", "supporter", false, 1), null, "clasp banter requires nearby mate");
assert.ok(pickBanter("clasp", "supporter", true, 1)?.requiresMate === true);

console.log(`soulB6B7 tests ok (${VIGNETTES.length} vignettes, ${BANTER_LINES.length} banter lines)`);
