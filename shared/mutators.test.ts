/**
 * Run mutators invariant & safety tests:
 *  - Unique ids, finite scoreMult, symmetric conflict graph
 *  - validateMutators drops unknown/locked/conflicting ids and caps at MAX_MUTATORS
 *  - mutatorScoreMult stays within [1, MUTATOR_SCORE_CAP]
 *  - tuningFor with stacked mutators still obeys LOOT_MULT_CAP
 */
import assert from "node:assert/strict";
import { LOOT_MULT_CAP, MAX_MUTATORS, mutatorScoreMult, tuningFor, validateMutators } from "./constants";
import { MUTATOR_BY_ID, MUTATOR_SCORE_CAP, MUTATORS } from "./mutators";

// 1. Unique ids, valid metadata, symmetric conflicts
const seen = new Set<string>();
for (const m of MUTATORS) {
  assert.ok(!seen.has(m.id), `Duplicate mutator id: ${m.id}`);
  seen.add(m.id);
  assert.ok(m.name.length > 0 && m.desc.length > 0, `Mutator ${m.id} missing name/desc`);
  assert.ok(Number.isFinite(m.scoreMult) && m.scoreMult > 0, `Mutator ${m.id} invalid scoreMult: ${m.scoreMult}`);
  for (const cid of m.conflicts ?? []) {
    const other = MUTATOR_BY_ID.get(cid);
    assert.ok(other, `Mutator ${m.id} conflicts with unknown id ${cid}`);
    assert.ok(other.conflicts?.includes(m.id), `Conflict ${m.id} <-> ${cid} is not symmetric`);
  }
}

// 2. validateMutators enforces unknown, rank, conflicts, and MAX_MUTATORS
assert.deepEqual(validateMutators(["nonexistent", "pay_day"], 10), ["pay_day"]);
assert.deepEqual(validateMutators(["pay_day"], 1), [], "Rank 1 must not unlock pay_day");
const noConflict = validateMutators(["pay_day", "no_second_chances", "glass_lamp", "swarm", "hunted"], 20);
assert.ok(noConflict.length <= MAX_MUTATORS, `Exceeded MAX_MUTATORS: ${noConflict.length}`);
assert.ok(!(noConflict.includes("pay_day") && noConflict.includes("no_second_chances")), "Conflicting pair kept");
assert.ok(!(noConflict.includes("swarm") && noConflict.includes("hunted")), "Conflicting pair kept");

// 3. Score multiplier bounds & LOOT_MULT_CAP on stacked endless mutators
const mult = mutatorScoreMult(MUTATORS.map((m) => m.id));
assert.ok(mult >= 1 && mult <= MUTATOR_SCORE_CAP, `Score mult out of bounds: ${mult}`);
const endless = tuningFor(40, ["red_tally", "gilded_dark"], 3, ["pay_day", "glass_lamp"]);
assert.ok(endless.lootMult <= LOOT_MULT_CAP, `Endless lootMult exceeded LOOT_MULT_CAP: ${endless.lootMult}`);

console.log(`mutators tests ok (${MUTATORS.length} mutators)`);
