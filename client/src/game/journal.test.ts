import assert from "node:assert/strict";
import { EVO_FLAVOUR, JOURNAL_BEASTS, MUTATION_INFO, evoNotice, journal, mutationsFor, variantSummary } from "./journal";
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

// Corrupt localStorage resilience (NEXT_WORK D): "null", "[]", "42", and malformed JSON must never crash boot
const { DEFAULT_PREFS, loadPrefs } = await import("./prefs");
const { loadMeta } = await import("./meta");
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => mem.set(k, v),
  removeItem: (k: string) => mem.delete(k),
};
for (const junk of ["null", "[]", "42", '"str"', "{broken"]) {
  mem.set("stratum-zero/prefs/v1", junk);
  mem.set("stratum-zero/meta/v1", junk);
  const p = loadPrefs();
  const m = loadMeta();
  assert.equal(p.fov, DEFAULT_PREFS.fov, `loadPrefs survives ${junk}`);
  assert.equal(m.settings.volume, 0.8, `loadMeta survives ${junk}`);
}
console.log("journal/prefs tests ok");
