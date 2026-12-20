/**
 * Achievements invariant & Tone Bible safety tests.
 */
import assert from "node:assert/strict";
import { ACHIEVEMENTS, applyRunResult, emptyProfile, emptyRunStats } from "./achievements";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

const seen = new Set<string>();
for (const a of ACHIEVEMENTS) {
  assert.ok(!seen.has(a.id), `Duplicate achievement id: ${a.id}`);
  seen.add(a.id);
  assert.ok(a.name.trim().length > 0 && a.description.trim().length > 0, `${a.id}: empty name/description`);
  assert.ok(a.scope === "run" || a.scope === "meta", `${a.id}: invalid scope ${a.scope}`);
  assert.ok(!BANNED.test(a.name) && !BANNED.test(a.description), `${a.id}: Tone Bible banned word`);
}

// applyRunResult unlocks first_blood & first_descent once (idempotent on re-run)
const p0 = emptyProfile();
const stats = { ...emptyRunStats("normal"), killsTotal: 2, floorReached: 2, lootValue: 100, extracted: true };
const r1 = applyRunResult(p0, stats);
const ids1 = r1.newAchievements.map((x) => x.id);
assert.ok(ids1.includes("first_blood") && ids1.includes("first_descent") && ids1.includes("home_safe"));
const r2 = applyRunResult(r1.profile, stats);
assert.equal(r2.newAchievements.length, 0, "Already-unlocked achievements must not re-award");

console.log(`achievements tests ok (${ACHIEVEMENTS.length} achievements)`);
