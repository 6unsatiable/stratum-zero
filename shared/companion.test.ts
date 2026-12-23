/** The solo radio's rules: it tells the truth early, lies only late, never twice running, and a lie has no click. */
import assert from "node:assert/strict";
import { RADIO, RADIO_LINES, radioAnswer } from "./companion";

const has = (pool: readonly string[], t: string) => pool.includes(t);
const early = radioAnswer("real", RADIO.lieFromFloor - 1, 0, false, 0, 0);
assert.ok(early.click && has(RADIO_LINES.real, early.text), "early floors are honest");
const lie = radioAnswer("real", RADIO.lieFromFloor, 0, false, 0, 0);
assert.ok(!lie.click && has(RADIO_LINES.false, lie.text), "late lie flips the answer and drops the click");
assert.ok(!radioAnswer("false", 12, 0, false, 0, 0.99).click, "fakes can be called real");
assert.ok(radioAnswer("real", 12, 0, true, 0, 0).click, "never two lies running");
assert.ok(radioAnswer("real", 12, 1, false, 0, 0).click && radioAnswer("real", 12, 2, false, 0, 0).click, "Soft and Off are never lied to");
assert.ok(radioAnswer("nothing", 12, 0, false, 0, 0).click && radioAnswer("steps", 12, 0, false, 0, 0).click, "only real / fake get lied about");
assert.ok(radioAnswer("real", 12, 0, false, RADIO.lieChance, 0.999).click, "most late answers are still true");
console.log("PASS (radio rules)");
