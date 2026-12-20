import assert from "node:assert/strict";
import { OPENING_BEATS, nextOpeningBeat, type OpeningBeatId } from "@stratum/shared";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

assert.equal(OPENING_BEATS.length, 5);
for (const b of OPENING_BEATS) {
  assert.ok(!BANNED.test(b.headline) && !BANNED.test(b.sub), `Banned word in ${b.id}`);
  assert.ok(b.maxTimeS <= 180, `${b.id} exceeds 3-minute opening window`);
}

const seen = new Set<OpeningBeatId>();
const base = { elapsedS: 0, hasLoot: false, heardThreat: false, lucidityDipped: false, nearLift: false, seen };
assert.equal(nextOpeningBeat(base), null);

const b1 = nextOpeningBeat({ ...base, elapsedS: 3 });
assert.equal(b1?.id, "premise_lamp");
seen.add("premise_lamp");

const b2 = nextOpeningBeat({ ...base, elapsedS: 20, hasLoot: true });
assert.equal(b2?.id, "premise_loot");
seen.add("premise_loot");

const b3 = nextOpeningBeat({ ...base, elapsedS: 45, heardThreat: true });
assert.equal(b3?.id, "premise_sound");
seen.add("premise_sound");

const b4 = nextOpeningBeat({ ...base, elapsedS: 90, lucidityDipped: true });
assert.equal(b4?.id, "premise_truth");
seen.add("premise_truth");

const b5 = nextOpeningBeat({ ...base, elapsedS: 140, nearLift: true });
assert.equal(b5?.id, "premise_lift");
seen.add("premise_lift");

assert.equal(nextOpeningBeat({ ...base, elapsedS: 150, hasLoot: true, nearLift: true }), null);
assert.equal(nextOpeningBeat({ ...base, elapsedS: 181, hasLoot: true, seen: new Set() }), null);

console.log("openingBeat tests ok");
