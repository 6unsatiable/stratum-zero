import assert from "node:assert/strict";
import { ONCE_MOMENTS, REST_RUNS, SCARE_KINDS, SMALL_SCARES, dueOnce, emptyScareMemory, sanitizeScareMemory, scareDeck } from "./scareMemory";

const m = emptyScareMemory();
assert.equal(scareDeck(m, 1).size, SCARE_KINDS.length, "everything is new at first");
m.seen.knock = 5;
assert.ok(scareDeck(m, 5).has("knock"), "stays for the run it happened on");
for (let r = 6; r <= 5 + REST_RUNS; r++) assert.ok(!scareDeck(m, r).has("knock"), `rests on run ${r}`);
assert.ok(scareDeck(m, 6 + REST_RUNS).has("knock"), "comes back");
SMALL_SCARES.forEach((k, i) => (m.seen[k] = 10 + i));
assert.deepEqual(SMALL_SCARES.filter((k) => scareDeck(m, 14).has(k)).sort(), ["breath", "knock"], "a veteran still gets the two oldest");

assert.equal(dueOnce(emptyScareMemory(), 2), null);
const v = emptyScareMemory();
for (const o of ONCE_MOMENTS) { assert.equal(dueOnce(v, 40), o.id, "in order, one at a time"); v.once.push(o.id); }
assert.equal(dueOnce(v, 40), null, "never twice");
assert.deepEqual(sanitizeScareMemory({ seen: { knock: 2.7, nope: 1, chain: "x" }, once: ["lift", "zzz"] }), { seen: { knock: 2 }, once: ["lift"] });
assert.deepEqual(sanitizeScareMemory(null), emptyScareMemory());
console.log("PASS (scare memory)");
