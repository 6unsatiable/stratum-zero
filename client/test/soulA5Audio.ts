import assert from "node:assert/strict";
import { motifDetuneCents, motifNotesHz, organismSchedule } from "../src/audio/sfx";

// S18: lucidity detune bands
assert.equal(motifDetuneCents(100), 0);
assert.equal(motifDetuneCents(70), 0);
assert.equal(motifDetuneCents(55), 12);
assert.equal(motifDetuneCents(20), 32);

const calm = motifNotesHz(90);
const low = motifNotesHz(20);
assert.equal(calm.length, 4);
assert.equal(low.length, 4);
assert.notDeepEqual(calm, low, "low lucidity should detune Wren's 4-note motif");

// S12: party-seed determinism — two clients with the same seed schedule identical organism events
const a = organismSchedule(77123, 5, 420);
const b = organismSchedule(77123, 5, 420);
const c = organismSchedule(77124, 5, 420);
assert.deepEqual(a, b, "same floor seed must yield identical organism event times");
assert.equal(a[0]?.kind, "settling", "first floor event should be the Settling");
assert.notDeepEqual(a, c, "different seeds should vary organism schedule");

console.log("soulA5Audio tests ok (motif detune + S12 party-seed determinism)");
