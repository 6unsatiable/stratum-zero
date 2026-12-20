import assert from "node:assert/strict";
import { ECHO_MAX_VALUE, ECHO_TTL_MS, buildRollCall, edgeStatusForLucidity } from "@stratum/shared";
import { EchoStore } from "../systems/echoStore";

// 1. B4 Edge: owner-only threshold check matches fractured band (< 40)
assert.equal(edgeStatusForLucidity(100), "steady");
assert.equal(edgeStatusForLucidity(40), "steady");
assert.equal(edgeStatusForLucidity(39), "edge");

// 2. B3 Roll Call: shared count reflects phantom without exposing private entity IDs
const rcClean = buildRollCall([{ id: "a", name: "Wren", alive: true }, { id: "b", name: "Dana", alive: true }], false, 7);
assert.equal(rcClean.expectedCount, 2);
assert.equal(rcClean.countedCount, 2);
assert.equal(rcClean.phantomPipId, null);

const rcPhantom = buildRollCall([{ id: "a", name: "Wren", alive: true }, { id: "b", name: "Dana", alive: true }], true, 7);
assert.equal(rcPhantom.expectedCount, 2);
assert.equal(rcPhantom.countedCount, 3);
assert.ok(rcPhantom.phantomPipId?.startsWith("phantom_"));

// 3. B1 EchoStore: guest skipped, value capped at ECHO_MAX_VALUE, 14-day TTL enforced, max 2/floor
const store = new EchoStore();
const t0 = 1_700_000_000_000;
assert.equal(
  store.recordDeath(undefined, { id: "g1", name: "Guest", floor: 3, cause: "crawler", ts: t0, value: 500 }, t0),
  null
);
store.recordDeath("acc1", { id: "e1", name: "Wren", floor: 3, cause: "crawler", ts: t0, value: 999 }, t0);
store.recordDeath("acc1", { id: "e2", name: "Wren", floor: 3, cause: "gas", ts: t0 + 1000, value: 50 }, t0 + 1000);
store.recordDeath("acc1", { id: "e3", name: "Wren", floor: 3, cause: "fall", ts: t0 + 2000, value: 80 }, t0 + 2000);

const floorEchoes = store.forFloor("acc1", 3, t0 + 3000);
assert.equal(floorEchoes.length, 2);
assert.equal(store.all("acc1", t0 + 3000).find((e) => e.id === "e1")?.value, ECHO_MAX_VALUE);

// Expire all after TTL
assert.equal(store.all("acc1", t0 + ECHO_TTL_MS + 5000).length, 0);

console.log("soulB1234 server tests ok");
