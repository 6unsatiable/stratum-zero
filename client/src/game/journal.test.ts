import assert from "node:assert/strict";
import { EVO_FLAVOUR, JOURNAL_BEASTS, MUTATION_INFO, evoNotice, journal, mutationsFor, variantSummary } from "./journal";
import { MINE_LOGS, TIPS } from "./lore";
import { AMBIENT_EVENTS, PROP_PROPOSALS, ROOM_VARIANT_PROPOSALS, eligibleAmbientEvents } from "./ambientContent";
import { SCARE_LABELS, normScare, prefs } from "./prefs";

// mutation table: unique idxs within the 1..30 wire range, every arch has a card
assert.equal(new Set(MUTATION_INFO.map((m) => m.idx)).size, MUTATION_INFO.length);
assert.ok(MUTATION_INFO.every((m) => m.idx >= 1 && m.idx <= 30 && m.blurb.length > 10));
assert.ok(MUTATION_INFO.every((m) => m.arch.every((a) => JOURNAL_BEASTS.some((b) => b.id === a))));
assert.ok(JOURNAL_BEASTS.some((b) => b.id === "occupant"));

// variants: locked tags show "?" and never leak the name
const v0 = variantSummary("spiral_hound", undefined);
assert.equal(v0.found, 0); assert.equal(v0.total, mutationsFor("spiral_hound").length);
assert.ok(v0.tags.every((t) => t.label === "?" && !t.known));
const v1 = variantSummary("spiral_hound", [4, 99]);
assert.equal(v1.found, 1); assert.equal(v1.tags.find((t) => t.idx === 4)!.label, "Flanker");

// evolution flavour
assert.equal(evoNotice(0, undefined), null);
assert.equal(evoNotice(1, 0), EVO_FLAVOUR[1]);
assert.equal(evoNotice(2, 2), null);
assert.equal(evoNotice(4, 3), "Endless.");
assert.equal(evoNotice(9, 0), null);
assert.equal(evoNotice(Number.NaN, 0), null);

// journal records mutations once, rejects garbage, sorted
journal.reset();
journal.noteSeen("spiral_hound", 5);
journal.noteMutation("spiral_hound", 5); journal.noteMutation("spiral_hound", 4); journal.noteMutation("spiral_hound", 4);
journal.noteMutation("spiral_hound", 0); journal.noteMutation("spiral_hound", 1.5); journal.noteMutation("spiral_hound", 31);
assert.deepEqual(journal.mutationsSeen("spiral_hound"), [4, 5]);
journal.onServerMsg({ t: "bestiary", id: "spiral_hound", how: "killed", mut: 2 });
assert.deepEqual(journal.mutationsSeen("spiral_hound"), [2, 4, 5]);
journal.onServerMsg({ t: "bestiary", id: "occupant", how: "seen", floor: 3 });
assert.ok(journal.hasSeen("occupant"));
// career bind carries muts/apex
journal.bindServer({ bestiary: { static_husk: { seen: true, kills: 2, muts: [1, 1, 40], apex: 1 } }, achievements: [] } as never);
assert.deepEqual(journal.data.seen.static_husk!.muts, [1]); assert.equal(journal.data.seen.static_husk!.apex, 1);
journal.unbind();

// scare pref: normalisation never softens corrupt data; photosensitivity "reduce" button picks Soft once
assert.deepEqual([normScare(0), normScare(1), normScare(2), normScare(3), normScare("1"), normScare(undefined)], [0, 1, 2, 0, 0, 0]);
assert.equal(SCARE_LABELS.length, 3);
const seen: number[] = []; prefs.onScare((s) => seen.push(s));
prefs.setScare(2); prefs.setScare(2); prefs.setScare(0);
assert.deepEqual(seen, [2, 0]); assert.equal(prefs.data.scareChosen, true);
prefs.data.scareChosen = false; prefs.data.photoAck = false; prefs.save();
prefs.data.reducedFlicker = true; prefs.data.reducedShake = true; prefs.data.photoAck = true; prefs.save();
assert.equal(prefs.data.scare, 1);
await Promise.resolve();
assert.equal(seen.at(-1), 1);

// lore logs + tips + ambient event / prop data tables
assert.ok(MINE_LOGS.length >= 20, "expanded mine logs");
assert.equal(new Set(MINE_LOGS.map((l) => l.id)).size, MINE_LOGS.length, "unique mine log ids");
assert.ok(MINE_LOGS.every((l) => /^[a-z0-9_]+$/.test(l.id) && l.lines.length >= 2), "valid mine log format");
assert.ok(TIPS.length >= 25, "expanded tips");
assert.equal(new Set(AMBIENT_EVENTS.map((e) => e.id)).size, AMBIENT_EVENTS.length, "unique ambient event ids");
for (const biome of ["timber_shafts", "seepage", "sub_basalt", "scribble_core"] as const) {
  const safeList = eligibleAmbientEvents({ biome, floor: 8, lucidity: 40, scareOff: true });
  assert.ok(safeList.every((e) => e.scareSafe), `scareOff filters unsafe events in ${biome}`);
  assert.ok(eligibleAmbientEvents({ biome, floor: 8, lucidity: 40 }).length >= 2, `at least 2 ambient events for ${biome}`);
}
assert.ok(PROP_PROPOSALS.length >= 8 && new Set(PROP_PROPOSALS.map((p) => p.id)).size === PROP_PROPOSALS.length, "prop proposals unique");
assert.ok(ROOM_VARIANT_PROPOSALS.length >= 2, "room variant proposals present");
console.log("journal/prefs tests ok");
