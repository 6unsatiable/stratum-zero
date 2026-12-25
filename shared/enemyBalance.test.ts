import assert from "node:assert/strict";
import { ENEMY_STATS, INVULN_HP } from "./constants";
import { STRIKE_CONE_DEG, WINDUP_MS, flinchMs } from "./horror";
import { capSpeed } from "./evolution";
import { SPRINT_SPEED } from "./movement";

const MIN_WINDUP_MS = 300;

// 1. Every listed windup gives a fair human reaction window (>= 300 ms)
for (const [arch, ms] of Object.entries(WINDUP_MS)) {
  assert.ok(ms >= MIN_WINDUP_MS, `${arch} windup ${ms}ms < ${MIN_WINDUP_MS}ms`);
}
assert.ok(WINDUP_MS.spiral_hound! >= 320);
assert.ok(WINDUP_MS.shadow_tall! >= 500);
assert.ok(STRIKE_CONE_DEG >= 45 && STRIKE_CONE_DEG <= 90);

// 2. All killable combat archetypes (Wave 1 + Wave 2/3) have finite, sane HP / DMG / speed and an explicit >= 300ms windup
const KILLABLE_ARCHS = [
  "static_husk",
  "grinning_man",
  "mimic",
  "spiral_hound",
  "shadow_tall",
  "tessellate",
  "scrivener",
  "tick_heap",
  "weight",
  "shadowcaster",
  "surveyor",
  "lamp_eater",
  "hollow_miner",
] as const;

const EVOLVABLE_NON_HOUND = new Set<string>(["static_husk", "grinning_man", "mimic", "shadow_tall"]);

for (const arch of KILLABLE_ARCHS) {
  const s = ENEMY_STATS[arch];
  assert.ok(Number.isFinite(s.hp) && s.hp > 0 && s.hp <= 200, `${arch} hp`);
  assert.ok(Number.isFinite(s.dmg) && s.dmg > 0 && s.dmg <= 40, `${arch} dmg`);
  assert.ok(Number.isFinite(s.speed) && s.speed > 0 && s.speed <= SPRINT_SPEED, `${arch} speed`);
  const windup = WINDUP_MS[arch];
  assert.ok(typeof windup === "number" && windup >= MIN_WINDUP_MS, `${arch} must define WINDUP_MS >= ${MIN_WINDUP_MS}ms`);
  if (EVOLVABLE_NON_HOUND.has(arch)) {
    assert.ok(capSpeed(arch as "static_husk" | "grinning_man" | "mimic" | "shadow_tall", 99) <= SPRINT_SPEED - 0.3 + 1e-6, `${arch} speed cap`);
  }
}

// 3. Occupant fairness contract: JSON-safe invulnerable sentinel, zero HP damage
assert.equal(ENEMY_STATS.occupant.dmg, 0);
assert.ok(Number.isFinite(ENEMY_STATS.occupant.hp) && ENEMY_STATS.occupant.hp >= INVULN_HP);

// 4. Flinch helper bounds
assert.equal(flinchMs(5, 100), 0);
assert.ok(flinchMs(25, 100) >= 110 && flinchMs(100, 100) <= 180);

console.log("enemyBalance tests ok");
