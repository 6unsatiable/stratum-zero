import assert from "node:assert/strict";
import { formatPromptText, type RosterEntry } from "../src/ui/hud";

const clasp = formatPromptText("Clasp hands with Vera");
assert.equal(clasp.kind, "clasp");
assert.ok(clasp.text.includes("steady nerve"), "Clasp prompt should explain steady nerve benefit");

const rev = formatPromptText("Stabilise Vera");
assert.equal(rev.kind, "revive");
assert.equal(rev.text, "Stabilise Vera");

const revProg = formatPromptText("Stabilising Vera...");
assert.equal(revProg.kind, "revive");

const other = formatPromptText("Take Quartz Cluster");
assert.equal(other.kind, "default");

const sample: RosterEntry = {
  id: "p2",
  name: "Vera",
  state: "down",
  connected: true,
  held: "pickaxe",
  bleedMs: 14_200,
  reviveFrac: 0.45,
  claspReady: false,
};
assert.equal(sample.held, "pickaxe");
assert.equal(sample.bleedMs, 14_200);
assert.equal(sample.reviveFrac, 0.45);

console.log("squadHud tests ok");
