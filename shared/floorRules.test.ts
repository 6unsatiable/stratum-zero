import assert from "node:assert/strict";
import { FLOOR_RULES, FLOOR_RULE_BY_ID, pickFloorRule } from "./floorRules";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

assert.ok(FLOOR_RULES.length >= 6);
assert.equal(pickFloorRule(4242, 1), null, "Floor 1 stays clean for onboarding");

for (const r of FLOOR_RULES) {
  assert.equal(FLOOR_RULE_BY_ID.get(r.id), r);
  assert.ok(!BANNED.test(r.name) && !BANNED.test(r.tagline), `Banned word in ${r.id}`);
  assert.ok(r.noiseMult >= 0.75 && r.noiseMult <= 1.35, `${r.id} noiseMult`);
  assert.ok(r.lampDrainMult >= 0.75 && r.lampDrainMult <= 1.35, `${r.id} lampDrainMult`);
  assert.ok(r.lootMult >= 0.9 && r.lootMult <= 1.35, `${r.id} lootMult`);
  assert.ok(r.lucidityDrainMult >= 0.75 && r.lucidityDrainMult <= 1.25, `${r.id} lucidityDrainMult`);
}

// Determinism across floors 2..12
for (let f = 2; f <= 12; f++) {
  const a = pickFloorRule(9876, f);
  const b = pickFloorRule(9876, f);
  assert.equal(a?.id ?? null, b?.id ?? null);
  if (a) assert.ok(f >= a.minFloor);
}

console.log(`floorRules tests ok (${FLOOR_RULES.length} rules)`);
