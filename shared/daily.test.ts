/**
 * Daily / weekly challenge determinism & conflict-safety tests.
 */
import assert from "node:assert/strict";
import { dailyId, dailyMutators, dailySeed, dayDiff, weeklyId, weeklyMutators, weeklySeed } from "./daily";
import { MUTATOR_BY_ID } from "./mutators";

// 1. Format & determinism for fixed UTC dates
const d1 = new Date(Date.UTC(2026, 11, 20)); // 2026-12-20
assert.equal(dailyId(d1), "2026-12-20");
assert.equal(dailySeed("2026-12-20"), dailySeed("2026-12-20"));
assert.notEqual(dailySeed("2026-12-20"), dailySeed("2026-12-21"));
assert.equal(dayDiff("2026-12-20", "2026-12-23"), 3);
assert.ok(Number.isNaN(dayDiff("bad", "2026-12-20")));

// 2. Weekly ISO-8601 week determinism
const w = weeklyId(d1);
assert.match(w, /^\d{4}-W\d{2}$/);
assert.equal(weeklySeed(w), weeklySeed(w));
assert.notEqual(weeklySeed("2026-W51"), weeklySeed("2026-W52"));

// 3. Daily mutator is valid & deterministic; weekly mutators are 3 unique non-conflicting ids
for (let day = 1; day <= 30; day++) {
  const id = `2026-11-${String(day).padStart(2, "0")}`;
  const dm = dailyMutators(id);
  assert.equal(new Set(dm).size, 2);
  assert.ok(MUTATOR_BY_ID.has(dm[0]!));
  assert.deepEqual(dm, dailyMutators(id));
}
for (let wk = 1; wk <= 20; wk++) {
  const wid = `2026-W${String(wk).padStart(2, "0")}`;
  const wm = weeklyMutators(wid);
  assert.equal(wm.length, 3);
  assert.equal(new Set(wm).size, 3, `Duplicate weekly mutator in ${wid}`);
  for (const mid of wm) {
    const def = MUTATOR_BY_ID.get(mid)!;
    assert.ok(def, `Unknown weekly mutator ${mid}`);
    for (const other of wm) {
      if (other !== mid) assert.ok(!def.conflicts?.includes(other), `Conflicting weekly mutators ${mid} <-> ${other}`);
    }
  }
}

console.log("daily tests ok");
