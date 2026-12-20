/**
 * F.3 Floor Rule Cards live wiring test (GameRoom level):
 *  - Floor 1 has no active floor rule (baseline onboarding)
 *  - Floor >= 2 deterministically picks a FloorRuleCard via (runSeed, floor)
 *  - Active rule broadcasts its notice on floor entry
 *  - Rule lootMult applies inside room.tuning while staying strictly capped at LOOT_MULT_CAP
 *  - Rule noiseMult / lampDrainMult / lucidityDrainMult fold cleanly per floor without compounding
 */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, LOOT_MULT_CAP, pickFloorRule } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";

const sent: string[] = [];
const ws = { readyState: 1, OPEN: 1, send: (raw: string) => { sent.push(raw); } };

const room = new GameRoom("FRTEST");
const p = room.join(ws as never, { roomCode: "FRTEST", name: "Tester", character: DEFAULT_CHARACTER });
assert.ok(p, "join must succeed");
room.handleMessage(p, { t: "start", mode: "normal" });

// Floor 1 must stay clean
assert.equal(room.activeFloorRule, null, "Floor 1 must have no active floor rule");

// Pick a deterministic seed + floor >= 2 that rolls a rule with a non-neutral modifier
let foundFloor = 0;
let expectedRule = null;
for (let f = 2; f <= 30; f++) {
  const r = pickFloorRule(room.runSeed, f);
  if (r && (r.lootMult !== 1 || r.noiseMult !== 1 || r.lampDrainMult !== 1 || r.lucidityDrainMult !== 1)) {
    foundFloor = f;
    expectedRule = r;
    break;
  }
}
assert.ok(expectedRule && foundFloor >= 2, "Expected to find a floor with an active rule");

sent.length = 0;
room.testJumpToFloor(foundFloor);
const activeRule = room.activeFloorRule as { id: string } | null;
assert.equal(activeRule?.id, expectedRule.id, "GameRoom must activate the deterministic rule for (runSeed, floor)");
assert.ok(
  sent.some((raw) => raw.includes(expectedRule!.name) && raw.includes(expectedRule!.tagline)),
  "Floor entry must broadcast the active rule notice"
);
assert.ok(room.tuning.lootMult <= LOOT_MULT_CAP, `lootMult must stay <= LOOT_MULT_CAP (${LOOT_MULT_CAP})`);

// Jumping to the same floor again must NOT compound mutatorFlags
const flagsOnce = { ...room.mutatorFlags };
room.testJumpToFloor(foundFloor);
assert.equal(room.mutatorFlags.noiseMult, flagsOnce.noiseMult, "noiseMult must not compound across floor restarts");
assert.equal(room.mutatorFlags.lampDrainMult, flagsOnce.lampDrainMult, "lampDrainMult must not compound across floor restarts");
assert.equal(room.mutatorFlags.lucidityDrainMult, flagsOnce.lucidityDrainMult, "lucidityDrainMult must not compound across floor restarts");

// Loot cap holds even on deep endless floors
room.testJumpToFloor(40);
assert.ok(room.tuning.lootMult <= LOOT_MULT_CAP, `Endless floor 40 lootMult must stay <= ${LOOT_MULT_CAP}`);

console.log("wireFloorRules tests ok");
process.exit(0);
