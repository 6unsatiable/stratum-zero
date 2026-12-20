import assert from "node:assert/strict";
import { CARDS, CARD_BY_ID, tuningFor } from "./constants";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

assert.equal(CARDS.length, 30, `Expected 30 Dread Cards, got ${CARDS.length}`);

const ids = new Set<string>();
const names = new Set<string>();
for (const c of CARDS) {
  assert.ok(!ids.has(c.id), `Duplicate card id: ${c.id}`);
  assert.ok(!names.has(c.name), `Duplicate card name: ${c.name}`);
  ids.add(c.id);
  names.add(c.name);
  assert.equal(CARD_BY_ID.get(c.id), c);
  assert.ok(!BANNED.test(c.name) && !BANNED.test(c.desc), `Banned word in card ${c.id}`);

  // Safety bounds across floors 1..12
  for (let f = 1; f <= 12; f++) {
    const out = c.apply(tuningFor(f));
    assert.ok(Number.isFinite(out.hpMult) && out.hpMult >= 0.6, `${c.id} f${f} hpMult`);
    assert.ok(Number.isFinite(out.dmgMult) && out.dmgMult >= 0.6, `${c.id} f${f} dmgMult`);
    assert.ok(Number.isFinite(out.lootMult) && out.lootMult >= 0.5, `${c.id} f${f} lootMult`);
    assert.ok(Number.isFinite(out.collapseMin) && out.collapseMin >= 4 && out.collapseMin <= 10, `${c.id} f${f} collapseMin`);
    assert.ok(out.gas >= 0 && out.cave_in >= 0 && out.timber >= 0 && out.flood >= 0, `${c.id} f${f} hazards`);
    assert.ok(out.ore >= 0 && out.ore <= 10, `${c.id} f${f} ore`);
    for (const [k, v] of Object.entries(out.counts)) {
      assert.ok(v >= 0, `${c.id} f${f} count ${k}`);
    }
  }
}

console.log(`cards30 tests ok (${CARDS.length} cards across floors 1-12)`);
