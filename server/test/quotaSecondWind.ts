import assert from "node:assert/strict";
import {
  SOLO_SECOND_WIND_HP_FRAC,
  SOLO_SECOND_WIND_INVULN_S,
  SOLO_SECOND_WIND_LINE,
  SOLO_SECOND_WIND_LUCIDITY_MIN,
  canTriggerSoloSecondWind,
  floorQuotaFor,
  quotaProgress,
} from "@stratum/shared";
import { renderQuotaChipModel } from "../../client/src/ui/quotaChip";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

// 1. Quota scales monotonically with floor & party size
const q1s = floorQuotaFor(1, 1);
const q1p = floorQuotaFor(1, 4);
const q5s = floorQuotaFor(5, 1);
assert.equal(q1s.target, 60);
assert.ok(q1p.target > q1s.target);
assert.ok(q5s.target > q1s.target);
assert.ok(floorQuotaFor(20, 4).bonusCash <= 250);

// 2. Progress clamping & bonus transition
const half = quotaProgress(30, q1s);
assert.equal(half.pct, 50);
assert.equal(half.met, false);
assert.equal(half.bonusCash, 0);

const done = quotaProgress(999, q1s);
assert.equal(done.pct, 100);
assert.equal(done.met, true);
assert.equal(done.bonusCash, q1s.bonusCash);

// 3. Chip render model
assert.equal(renderQuotaChipModel(30, q1s).label, "QUOTA $30/$60");
assert.equal(renderQuotaChipModel(60, q1s).label, `QUOTA MET +$${q1s.bonusCash}`);

// 4. Solo Second-Wind safety rules
assert.equal(canTriggerSoloSecondWind({ isSolo: true, usedThisFloor: false, wasAlive: true, hpAfterHit: 0 }), true);
assert.equal(canTriggerSoloSecondWind({ isSolo: true, usedThisFloor: false, wasAlive: true, hpAfterHit: -15 }), true);
assert.equal(canTriggerSoloSecondWind({ isSolo: true, usedThisFloor: false, wasAlive: true, hpAfterHit: 1 }), false);
assert.equal(canTriggerSoloSecondWind({ isSolo: true, usedThisFloor: true, wasAlive: true, hpAfterHit: 0 }), false);
assert.equal(canTriggerSoloSecondWind({ isSolo: false, usedThisFloor: false, wasAlive: true, hpAfterHit: 0 }), false);
assert.equal(canTriggerSoloSecondWind({ isSolo: true, usedThisFloor: false, wasAlive: false, hpAfterHit: 0 }), false);

assert.ok(SOLO_SECOND_WIND_HP_FRAC > 0 && SOLO_SECOND_WIND_HP_FRAC <= 0.5);
assert.ok(SOLO_SECOND_WIND_LUCIDITY_MIN >= 30);
assert.ok(SOLO_SECOND_WIND_INVULN_S >= 2);
assert.ok(!BANNED.test(SOLO_SECOND_WIND_LINE));

console.log("quotaSecondWind tests ok");
