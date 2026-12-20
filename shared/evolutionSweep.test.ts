/**
 * Section I.4: Evolution & Apex fairness sweep across seeds and floors 1..20.
 */
import assert from "node:assert/strict";
import type { SpawnArch } from "./constants";
import { APEX_DEFS, EVO, apexForFloor, evoMult, rollEvolution } from "./evolution";

// 1. Floors 1..6 never spawn an apex; floor 12 always spawns one
for (let seed = 1; seed <= 20; seed++) {
  for (let f = 1; f < EVO.apexMinFloor; f++) {
    assert.equal(apexForFloor({ runSeed: seed, floor: f, mode: "normal", rank: 3, daily: false }), null, `Floor ${f} must not spawn apex`);
  }
  const f12 = apexForFloor({ runSeed: seed, floor: 12, mode: "normal", rank: 0, daily: false });
  assert.ok(f12 !== null, `Floor 12 must always spawn an apex (seed ${seed})`);
}

// 2. Every APEX_DEFS entry stays bounded, sorted, and elite=2
for (const [arch, def] of Object.entries(APEX_DEFS)) {
  if (!def) continue;
  const rolled = rollEvolution({
    runSeed: 4242, floor: 12, slot: 0, arch: arch as SpawnArch, tier: 0, rank: 0, daily: false, isMiniBoss: true, apex: true,
  });
  assert.equal(rolled.elite, 2, `${arch} apex must be elite=2`);
  for (let i = 1; i < rolled.muts.length; i++) {
    assert.ok(rolled.muts[i - 1]! < rolled.muts[i]!, `${arch} apex mutations must be sorted unique`);
  }
  const st = evoMult(arch as SpawnArch, rolled.muts, rolled.elite);
  assert.ok(Number.isFinite(st.hp) && st.hp > 0 && st.hp <= EVO.apexHpCap, `${arch} apex hp out of bounds: ${st.hp}`);
  assert.ok(Number.isFinite(st.dmg) && st.dmg > 0, `${arch} apex dmg invalid: ${st.dmg}`);
  assert.ok(Number.isFinite(st.speed) && st.speed > 0, `${arch} apex speed invalid: ${st.speed}`);
  assert.ok(Number.isFinite(st.radius) && st.radius >= 1, `${arch} apex radius invalid: ${st.radius}`);
}

console.log("evolutionSweep tests ok");
