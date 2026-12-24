import assert from "node:assert/strict";
import {
  MUTATOR_BY_ID,
  SEASONAL_MUTATORS,
  pickUniversalMutators,
  seasonForDate,
  seasonalMutatorForDate,
  seasonalMutatorNames,
  seasonalMutatorsForDate,
  seasonalScoreMult,
} from "@stratum/shared";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

assert.equal(SEASONAL_MUTATORS.length, 4, "4 seasonal mutator campaigns");
const coveredMonths = new Set<number>();
for (const s of SEASONAL_MUTATORS) {
  assert.ok(!BANNED.test(s.name) && !BANNED.test(s.tagline), `Tone Bible clean for ${s.id}`);
  assert.equal(s.mutators.length, 3, `${s.id} has 3 mutators`);
  for (const id of s.mutators) assert.ok(MUTATOR_BY_ID.has(id), `known mutator ${id} in ${s.id}`);
  assert.deepEqual(pickUniversalMutators(s.mutators), [...s.mutators], `${s.id} has zero mutator conflicts`);
  assert.ok(seasonalMutatorNames(s).includes(" + "), "formatted mutator names");
  for (const m of s.months) coveredMonths.add(m);
}
assert.equal(coveredMonths.size, 12, "all 12 UTC months covered");

// Calendar mapping checks
assert.equal(seasonForDate(new Date("2026-12-21T00:00:00Z")), "winter");
assert.equal(seasonForDate(new Date("2026-01-15T00:00:00Z")), "winter");
assert.equal(seasonForDate(new Date("2026-04-10T00:00:00Z")), "spring");
assert.equal(seasonForDate(new Date("2026-07-04T00:00:00Z")), "summer");
assert.equal(seasonForDate(new Date("2026-10-31T00:00:00Z")), "autumn");

const dec = new Date("2026-12-24T12:00:00Z");
assert.equal(seasonalMutatorForDate(dec).id, "frost_shift");
assert.equal(seasonalMutatorsForDate(dec).length, 3);
const mult = seasonalScoreMult(dec);
assert.ok(mult > 1 && mult <= 3, `valid seasonal score mult (${mult})`);

console.log("seasonalMutators tests ok");
