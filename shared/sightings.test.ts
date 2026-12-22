import assert from "node:assert/strict";
import { bestMismatch, cleanSightingLabel, formatMismatchShare, pickSightings, pushSighting, sightingLine, SIGHTING_RING, type PrivateSighting } from "./sightings";

const rec = (o: Partial<PrivateSighting> = {}): PrivateSighting => ({ tMs: 0, floor: 1, playerId: "a", name: "Ann", kind: "entity", label: "a door", ...o });

assert.ok(!/[<>]/.test(cleanSightingLabel("<b>A Tall shadow</b>")));
assert.equal(cleanSightingLabel(""), "something");
assert.ok(cleanSightingLabel("x".repeat(200)).length <= 40);

const ring: PrivateSighting[] = [];
pushSighting(ring, rec({ tMs: 1000 }));
pushSighting(ring, rec({ tMs: 2000 })); // immediate repeat collapses
assert.equal(ring.length, 1);
pushSighting(ring, rec({ tMs: 9000 }));
assert.equal(ring.length, 2);
for (let i = 0; i < SIGHTING_RING + 20; i++) pushSighting(ring, rec({ tMs: 20000 + i * 5000, label: `thing ${i}` }));
assert.equal(ring.length, SIGHTING_RING);

assert.equal(sightingLine(rec(), "a", 3), "You saw a door. Nobody else did.");
assert.equal(sightingLine(rec(), "b", 3), "Ann saw a door. Nobody else did.");
assert.equal(sightingLine(rec(), "a", 1), "You saw a door. It was never there.");

const many = Array.from({ length: 30 }, (_, i) => rec({ tMs: i * 5000, playerId: i % 3 === 0 ? "a" : "b", label: `x${i}`, kind: i % 5 === 0 ? "room" : "other" }));
const picked = pickSightings(many, 8);
assert.equal(picked.length, 8);
assert.ok(picked.every((r, i) => i === 0 || r.tMs >= picked[i - 1]!.tMs), "chronological");
assert.ok(picked.filter((r) => r.playerId === "a").length <= 4, "per-player cap");

assert.equal(bestMismatch([], "a", 1), null);
const bm = bestMismatch([rec({ kind: "other", label: "x" }), rec({ kind: "room", label: "a hall" }), rec({ playerId: "b", kind: "room", label: "q" })], "a", 7);
assert.equal(bm?.label, "a hall");
assert.equal(bestMismatch(many, "a", 5)?.label, bestMismatch(many, "a", 5)?.label);

const share = formatMismatchShare("You saw a door. Nobody else did.", 3, "https://x/?room=ABCD");
assert.ok(share.includes("https://x/?room=ABCD") && share.includes("Floor 3"));
assert.equal(sightingLine(rec({ kind: "voice", label: "a voice in the dark" }), "a", 1), "You heard a voice in the dark. It was never there.");
assert.equal(pickSightings([rec(), rec({ tMs: 60000 })]).length, 1, "no repeated lines");
console.log("sightings ok");
