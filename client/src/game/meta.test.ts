// run: npx tsx client/src/game/meta.test.ts  (pure helpers only; no DOM)
import assert from "node:assert/strict";
import { FALLBACK_MUTATORS, scoreMultOf, togglePick, prunePicks, rankTitle, xpFill, tierGate, unlockName, mutatorCatalog } from "./meta";

const cat = [...FALLBACK_MUTATORS, { id: "x", name: "X", desc: "", scoreMult: 0.9, unlockRank: 1, conflicts: ["glass_lamp"] }];
assert.ok(mutatorCatalog().length >= 6);
// rank lock
assert.equal(togglePick([], "hunted", 3, cat).why, "locked");
assert.deepEqual(togglePick([], "glass_lamp", 2, cat).next, ["glass_lamp"]);
// cap at 3
let p: string[] = [];
for (const id of ["glass_lamp", "ghost_shift", "one_pick"]) p = togglePick(p, id, 99, cat).next;
assert.equal(p.length, 3);
assert.equal(togglePick(p, "pay_day", 99, cat).why, "full");
assert.deepEqual(togglePick(p, "ghost_shift", 99, cat).next, ["glass_lamp", "one_pick"]); // untoggle always works
// conflicts both directions
assert.equal(togglePick(["glass_lamp"], "x", 9, cat).why, "conflict");
assert.equal(togglePick(["x"], "glass_lamp", 9, cat).why, "conflict");
assert.equal(togglePick([], "nope", 9, cat).why, "unknown");
// score mult additive and capped at 3
assert.equal(scoreMultOf(["glass_lamp", "one_pick"], cat), 1.2);
assert.equal(scoreMultOf(["x", "x", "x", "x", "x"], cat), 3);
assert.equal(scoreMultOf([], cat), 1);
// prune
assert.deepEqual(prunePicks(["hunted", "glass_lamp", "glass_lamp", "bogus"], 2, cat), ["glass_lamp"]);
// ranks / xp
assert.equal(rankTitle(0), "Greenhorn"); assert.equal(rankTitle(7), "Hand"); assert.equal(rankTitle(99), "Stratum Zero");
assert.equal(xpFill(50, 200), 0.25); assert.equal(xpFill(5, 0), 0); assert.equal(xpFill(999, 10), 1);
// tier gate
assert.equal(tierGate(0, 0, null).ok, true);
assert.equal(tierGate(1, 0, { extractions: 0 }).ok, false);
assert.equal(tierGate(1, 6, { extractions: 0 }).ok, true);
assert.equal(tierGate(1, 0, { extractions: 1 }).ok, true);
assert.equal(tierGate(2, 5, { extractions: 3, maxTier: 1 }).text, "Rank 12 required");
assert.equal(tierGate(2, 12, { extractions: 3, maxTier: 0 }).ok, false);
assert.equal(tierGate(2, 12, { extractions: 3, maxTier: 1 }).ok, true);
assert.equal(unlockName("mutator:glass_lamp").includes("Glass"), true);
console.log("client meta helpers ok");
