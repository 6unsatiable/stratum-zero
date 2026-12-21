/** Depth C1: card draft -> shaft vote -> next floor, and what each shaft does to that floor. */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, offerCards } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";

function run(pick: "safe" | "deep" | null) {
  const sent: any[] = [];
  const ws = { readyState: 1, OPEN: 1, send: (raw: string) => { sent.push(JSON.parse(raw)); } };
  const room = new GameRoom("SHAFT");
  const p = room.join(ws as never, { roomCode: "SHAFT", name: "Tester", character: DEFAULT_CHARACTER })!;
  room.handleMessage(p, { t: "start", mode: "normal" });
  room.runSeed = 424242;
  room.testJumpToFloor(3);
  const before = room.floor;
  room.testAdvance();
  if (offerCards(room.runSeed, before, []).length) {
    room.handleMessage(p, { t: "card_vote", id: room.draft!.offers[0]! });
  }
  assert.ok(room.shaftDraft, "shaft vote opens after the card draft");
  assert.equal(room.floor, before, "no descent while the vote is open");
  if (pick) room.handleMessage(p, { t: "shaft_vote", id: pick });
  else { room.shaftDraft!.deadlineTick = 0; (room as unknown as { step(): void }).step(); }
  assert.equal(room.floor, before + 1);
  assert.equal(room.shaftDraft, null);
  assert.equal(sent.filter((m) => m.t === "floor_init").at(-1).shaft, pick ?? "safe");
  const counts = Object.values(room.tuning.counts).reduce((a, b) => a + b, 0);
  return { room, counts };
}

const safe = run("safe"), deep = run("deep"), timeout = run(null);
assert.ok(deep.counts > safe.counts, "deep shaft has more enemies");
assert.ok(deep.room.tuning.lootMult > safe.room.tuning.lootMult, "deep shaft pays more");
assert.ok([...deep.room.items.values()].some((i) => i.id === "cache4"), "deep shaft hides a cache");
assert.ok(![...safe.room.items.values()].some((i) => i.id === "cache4"));
assert.ok(safe.room.floorQuotaTarget < deep.room.floorQuotaTarget, "safe shaft asks for less");
assert.equal(timeout.room.shaft?.id, "safe", "no vote takes the safe shaft");
console.log("shaftVote: ok");
process.exit(0);
