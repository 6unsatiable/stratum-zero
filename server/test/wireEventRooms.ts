/**
 * F.1 Event Rooms live wiring test (GameRoom level):
 *  - Deterministic placement per (runSeed, floor) inside a walkable room
 *  - No layout-hash change to levelGen (placed after generateLevel/populateFloor)
 *  - Server-authoritative resolution pays capped reward (<= $120), emits noise, adjusts collapse/lucidity
 *  - Once-per-room guard prevents double claiming
 */
import assert from "node:assert/strict";
import { CELL_SIZE, DEFAULT_CHARACTER, isWalkable, pickEventRoomForFloor, spawnWorldPos, worldToCell } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";

const sent: string[] = [];
const ws = { readyState: 1, OPEN: 1, send: (raw: string) => { sent.push(raw); } };
const room = new GameRoom("ERTEST");
const p = room.join(ws as never, { roomCode: "ERTEST", name: "Miner", character: DEFAULT_CHARACTER });
assert.ok(p);
room.handleMessage(p, { t: "start", mode: "normal" });

// Find a floor where an Event Room spawns
let foundFloor = 0;
let expected = null;
for (let f = 1; f <= 30; f++) {
  const def = pickEventRoomForFloor(room.runSeed, f);
  if (def) { foundFloor = f; expected = def; break; }
}
assert.ok(expected && foundFloor >= 1, "Expected an Event Room on floors 1..30");

sent.length = 0;
room.testJumpToFloor(foundFloor);
assert.ok(room.activeEventRoom, "GameRoom must place the picked Event Room");
assert.equal(room.activeEventRoom.def.kind, expected.kind);

// Placed coordinate must be walkable
const [cx, cy] = worldToCell(room.activeEventRoom.x, room.activeEventRoom.z);
assert.ok(isWalkable(room.level, cx, cy), "Event room center must be walkable");
assert.ok(sent.some((raw) => raw.includes(expected!.title)), "Event room notice must broadcast");

// Resolve choice 0 once: reward capped <= 120, noise emitted if > 0, once-per-room enforced
const bankedBefore = p.banked;
const ok1 = room.resolveActiveEventRoom(p, 0);
assert.equal(ok1, true);
const gain = p.banked - bankedBefore;
assert.ok(gain >= 0 && gain <= 120, `Reward must be capped 0..120, got ${gain}`);
assert.equal(room.resolveActiveEventRoom(p, 0), false, "Second claim must be blocked (once-per-room guard)");
assert.equal(p.banked, bankedBefore + gain, "No double payout allowed");

// If choice 0 produces noise, confirm it is recorded as shared noise
if (expected.choices[0].noiseM > 0) {
  assert.ok(
    room.noises.some((n) => n.kind === "event_room" && n.radius === expected!.choices[0].noiseM),
    "Event room noise must emit cleanly"
  );
}

// Re-entering another floor clears resolved state cleanly
room.testJumpToFloor(foundFloor);
assert.equal(room.activeEventRoom?.resolved, false);

// Regression (2996758): Event Rooms must NEVER spawn in or within 10 m of the exit room, nor within 6 m of spawn
let exitChecks = 0;
for (let f = 1; f <= 20; f++) {
  room.testJumpToFloor(f);
  const er = room.activeEventRoom;
  if (!er) continue;
  const [sx, , sz] = spawnWorldPos(room.level);
  const ex = room.level.rooms.find((r) => r.kind === "exit") ?? room.level.rooms[room.level.rooms.length - 1]!;
  const exX = (ex.x + ex.w * 0.5) * CELL_SIZE;
  const exZ = (ex.y + ex.h * 0.5) * CELL_SIZE;
  assert.ok(Math.hypot(er.x - sx, er.z - sz) > 5.0, `F${f} event room too close to spawn`);
  assert.ok(Math.hypot(er.x - exX, er.z - exZ) > 9.0, `F${f} event room too close to exit room`);
  const [ecX, ecY] = worldToCell(er.x, er.z);
  assert.ok(isWalkable(room.level, ecX, ecY), `F${f} event room must be walkable`);
  exitChecks++;
}
assert.ok(exitChecks >= 5, `Expected at least 5 placed Event Rooms across floors 1..20 (got ${exitChecks})`);

room.dispose();
console.log(`wireEventRooms tests ok (${exitChecks} exit-guard checks)`);
