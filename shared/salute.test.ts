import assert from "node:assert/strict";
import { SALUTE_PAIR_COOLDOWN_MS, SALUTE_SELF_COOLDOWN_MS, SALUTE_WINDOW_MS, newSaluteState, registerSalute, reviveReward, REVIVE_PAIR_COOLDOWN_MS } from "./salute";
import { QUICK_CHAT } from "./chatPresets";
import { SALUTE_PRESET_TEXT } from "./salute";

assert.ok(QUICK_CHAT.includes(SALUTE_PRESET_TEXT), "salute preset exists in quick chat");

const st = newSaluteState();
let r = registerSalute(st, "a", ["b"], 1000);
assert.deepEqual(r, { accepted: true, steadied: [] }, "lone salute steadies nobody");
r = registerSalute(st, "a", ["b"], 1000 + SALUTE_SELF_COOLDOWN_MS - 1);
assert.equal(r.accepted, false, "self cooldown");
r = registerSalute(st, "b", ["a"], 2000);
assert.deepEqual(r.steadied.sort(), ["a", "b"], "mutual salute steadies both");
r = registerSalute(st, "a", ["b"], 2000 + SALUTE_SELF_COOLDOWN_MS + 10);
assert.equal(r.steadied.length, 0, "pair cooldown stops farming");
// out of window
const s2 = newSaluteState();
registerSalute(s2, "a", [], 0);
assert.equal(registerSalute(s2, "b", ["a"], SALUTE_WINDOW_MS + 1).steadied.length, 0, "stale salute does not pair");
// pair cooldown expires
r = registerSalute(st, "b", ["a"], 2000 + SALUTE_PAIR_COOLDOWN_MS + 100);
r = registerSalute(st, "a", ["b"], 2000 + SALUTE_PAIR_COOLDOWN_MS + 100 + SALUTE_SELF_COOLDOWN_MS + 5);
assert.equal(r.steadied.length, 2, "pairs again after cooldown");

assert.ok(reviveReward(st, "a", "b", 0));
assert.equal(reviveReward(st, "a", "b", 1000), null, "no revive farming");
assert.ok(reviveReward(st, "a", "b", REVIVE_PAIR_COOLDOWN_MS + 1));
assert.ok(reviveReward(st, "b", "a", 1000), "other direction independent");
console.log("salute ok");
