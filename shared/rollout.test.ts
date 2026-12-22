import assert from "node:assert/strict";
import { ARRIVALS, isQuietFloor, withheldKinds } from "./rollout";

const all = Object.keys(ARRIVALS).length;
assert.equal(withheldKinds([{ runs: 0, seen: [] }]).size, all, "a first run has none of them");
assert.ok(!withheldKinds([{ runs: 1, seen: [] }]).has("lamp_eater"), "one arrives with the second run");
assert.equal(withheldKinds([{ runs: 30, seen: [] }]).size, 0, "veterans have everything");
assert.ok(!withheldKinds([{ runs: 0, seen: ["weight"] }]).has("weight"), "a met monster is never taken away");
assert.equal(withheldKinds([{ runs: 0, seen: [] }, { runs: 30, seen: [] }]).size, 0, "the veteran brings them");
assert.equal(withheldKinds([]).size, 0);
let quiet = 0;
for (let seed = 1; seed <= 200; seed++) for (let f = 1; f <= 20; f++) {
  const q = isQuietFloor(seed, f);
  if (q) { quiet++; assert.ok(f >= 3 && f !== 5 && f !== 10 && !isQuietFloor(seed, f - 1), `floor ${f}`); }
}
assert.ok(quiet > 200 && quiet < 800, `quiet floors are occasional (${quiet}/4000)`);
console.log("PASS (monster roll-out)");
