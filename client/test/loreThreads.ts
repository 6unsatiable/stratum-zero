import assert from "node:assert/strict";
import { LORE_THREADS, NOTES, NOTE_BY_ID, loreThreadProgress, pickNotes } from "@stratum/shared";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

// 1. Structure & Tone Bible check for all 3 lore threads x 4 parts
assert.equal(LORE_THREADS.length, 3, "3 multi-floor lore threads");
const ids = new Set<string>();
for (const n of NOTES) {
  assert.ok(!ids.has(n.id), `unique note id ${n.id}`);
  ids.add(n.id);
}
for (const t of LORE_THREADS) {
  assert.equal(t.noteIds.length, 4, `${t.id} has 4 parts`);
  let prevMin = 0;
  for (let i = 0; i < t.noteIds.length; i++) {
    const note = NOTE_BY_ID.get(t.noteIds[i]!);
    assert.ok(note, `note ${t.noteIds[i]} exists`);
    assert.equal(note.thread, t.id);
    assert.equal(note.part, i + 1);
    assert.ok((note.minFloor ?? 1) >= prevMin, `monotonic minFloor for ${note.id}`);
    prevMin = note.minFloor ?? 1;
    assert.ok(!BANNED.test(note.text), `no banned words in ${note.id}`);
    assert.ok(note.text.trim().split(/\s+/).length <= 32, `concise note ${note.id}`);
  }
}

// 2. Deterministic pickNotes() surfaces thread parts across floors and prefers continuations
const facts = new Set<"ore">(["ore"]);
const f1a = pickNotes(424242, 1, 3, facts, new Set());
const f1b = pickNotes(424242, 1, 3, facts, new Set());
assert.deepEqual(f1a.map((n) => n.id), f1b.map((n) => n.id), "pickNotes is deterministic");
assert.ok(f1a.some((n) => n.thread && n.part === 1), "floor 1 surfaces a Part 1 lore thread note");

const started = new Set(["thread_alder_1"]);
const f4 = pickNotes(424242, 4, 3, facts, started);
assert.ok(f4.some((n) => n.id === "thread_alder_2"), "floor 4 prioritizes continuing started thread (Part 2)");

// 3. Progress helper counts found parts cleanly
const prog = loreThreadProgress(["thread_alder_1", "thread_alder_2", "thread_loom_1"]);
const alder = prog.find((p) => p.thread.id === "alder_survey")!;
const marl = prog.find((p) => p.thread.id === "marl_roster")!;
const loom = prog.find((p) => p.thread.id === "loom_cable")!;
assert.equal(alder.foundCount, 2);
assert.equal(marl.foundCount, 0);
assert.equal(loom.foundCount, 1);

console.log("loreThreads tests ok");
