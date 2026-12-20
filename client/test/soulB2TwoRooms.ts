import assert from "node:assert/strict";
import {
  TWO_ROOMS_BLOCKED_COOLDOWN_S,
  TWO_ROOMS_CHECK_REVEAL_S,
  TWO_ROOMS_COPY,
  TWO_ROOMS_MIN_FLOOR,
  TWO_ROOMS_MIN_LUCIDITY,
  assignTwoRoomsFacades,
  canTriggerTwoRooms,
  facadeForViewer,
  resolveTwoRoomsCheck,
  resolveTwoRoomsClasp,
} from "../../shared/twoRooms";
import { buildTwoRoomsCue } from "../src/ui/twoRoomsNote";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

const pA = { id: "a", lucidity: 60, alive: true, scaresOff: false };
const pB = { id: "b", lucidity: 50, alive: true, scaresOff: false };
const pOff = { id: "c", lucidity: 80, alive: true, scaresOff: true };
const pLow = { id: "d", lucidity: 20, alive: true, scaresOff: false };

// Eligibility gates
assert.equal(canTriggerTwoRooms({ floor: TWO_ROOMS_MIN_FLOOR - 1, alreadyTriggeredThisRun: false, secondsSinceBlockedEvent: 30, players: [pA, pB] }).ok, false);
assert.equal(canTriggerTwoRooms({ floor: 5, alreadyTriggeredThisRun: true, secondsSinceBlockedEvent: 30, players: [pA, pB] }).ok, false);
assert.equal(canTriggerTwoRooms({ floor: 5, alreadyTriggeredThisRun: false, secondsSinceBlockedEvent: TWO_ROOMS_BLOCKED_COOLDOWN_S - 1, players: [pA, pB] }).ok, false);
assert.equal(canTriggerTwoRooms({ floor: 5, alreadyTriggeredThisRun: false, secondsSinceBlockedEvent: 20, players: [pOff, pLow] }).ok, false);

// Party mode excludes Scares Off and low lucidity
const party = canTriggerTwoRooms({ floor: 4, alreadyTriggeredThisRun: false, secondsSinceBlockedEvent: 20, players: [pA, pB, pOff, pLow] });
assert.equal(party.ok, true);
assert.equal(party.mode, "party");
assert.deepEqual(party.eligibleIds, ["a", "b"]);

// Solo fallback
const solo = canTriggerTwoRooms({ floor: 4, alreadyTriggeredThisRun: false, secondsSinceBlockedEvent: 20, players: [pA, pOff] });
assert.equal(solo.ok, true);
assert.equal(solo.mode, "solo");
assert.deepEqual(solo.eligibleIds, ["a"]);

// Per-viewer isolation & resolve paths
const state = assignTwoRoomsFacades(10, 12, "a", "b", false);
assert.equal(facadeForViewer(state, "a", 1000), "collapsed_tunnel");
assert.equal(facadeForViewer(state, "b", 1000), "open_hall");
assert.equal(facadeForViewer(state, "c", 1000), null); // non-participant sees nothing

// Reality Check reveals for checker only for ~3 s
resolveTwoRoomsCheck(state, "a", 1000);
assert.equal(facadeForViewer(state, "a", 1500), null);
assert.equal(facadeForViewer(state, "b", 1500), "open_hall");
assert.equal(facadeForViewer(state, "a", 1000 + TWO_ROOMS_CHECK_REVEAL_S * 1000 + 1), "collapsed_tunnel");

// Clasp resolves both permanently
resolveTwoRoomsClasp(state, "a", "b");
assert.equal(facadeForViewer(state, "a", 99999), null);
assert.equal(facadeForViewer(state, "b", 99999), null);

// Copy & cue model
assert.equal(TWO_ROOMS_MIN_LUCIDITY, 30);
assert.equal(buildTwoRoomsCue("open_hall").harmful, false);
for (const text of Object.values(TWO_ROOMS_COPY)) {
  assert.ok(!BANNED.test(text), `Banned word in TWO_ROOMS_COPY: ${text}`);
}

console.log("soulB2TwoRooms tests ok");
