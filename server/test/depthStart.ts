/** Depth C4 + C7: Dark Run and elevator stops, as chosen at run start. */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, XP_FLOOR, emptyRunStats, xpForRun } from "@stratum/shared";
import { accounts } from "../accounts/service";
import { GameRoom } from "../rooms/GameRoom";

function start(opts: { darkRun?: number; startFloor?: number }, bestFloor = 0, account = false) {
  const sent: any[] = [];
  const ws = { readyState: 1, OPEN: 1, send: (raw: string) => { sent.push(JSON.parse(raw)); } };
  const room = new GameRoom("DEPTH");
  const p = room.join(ws as never, { roomCode: "DEPTH", name: "Tester", character: DEFAULT_CHARACTER })!;
  if (account) p.accountId = "acct-test";
  p.meta.profile.bestFloor = bestFloor;
  room.handleMessage(p, { t: "start", mode: "normal", ...opts });
  return { room, p, init: sent.find((m) => m.t === "floor_init") };
}

const plain = start({}), dark = start({ darkRun: 3 });
assert.ok(dark.room.tuning.lootMult > plain.room.tuning.lootMult, "Dark Run pays more");
assert.ok(dark.room.mutatorFlags.lampDrainMult > plain.room.mutatorFlags.lampDrainMult, "Dark Run drains the lamp");
assert.equal(dark.init.darkRun, 3);
assert.equal(start({ startFloor: 6 }, 7, true).room.floor, 6, "a reached stop is honoured");
assert.equal(start({ startFloor: 6 }, 7, true).p.stats.startFloor, 6);
assert.equal(start({ startFloor: 9 }, 7, true).room.floor, 1, "a locked stop is dropped");
assert.equal(start({ startFloor: 6 }, 7).room.floor, 1, "guests have no stops");
assert.equal(start({ startFloor: 5 }, 7, true).room.floor, 1, "only real stops");
const s = { ...emptyRunStats("normal"), floorReached: 7, startFloor: 6 };
assert.equal(xpForRun(s).floor, XP_FLOOR(7) - XP_FLOOR(6), "skipped floors earn no XP");
// resume keeps the dial: the save carries it, like the Dread tier (without this, leaving and resuming turned a Dark Run off)
accounts().runOf = () => ({ runId: "run-dark", runSeed: 77, floor: 4, mode: "normal", hp: 100, lucidity: 100, hotbar: [], pack: [], banked: 0, carried: 0, darkRun: 2, savedAt: Date.now() });
const resumed = start({ resume: true } as never, 7, true);
assert.equal(resumed.room.floor, 4);
assert.equal(resumed.room.darkRun, 2, "a resumed Dark Run stays dark");
assert.equal(resumed.init.darkRun, 2);
console.log("depthStart: ok");
process.exit(0);
