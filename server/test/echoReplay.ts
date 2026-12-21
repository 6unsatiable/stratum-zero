/** Memorial echoes: floor filter, claimed echoes never respawn, per-floor cap, and claimed survives sanitize. */
import assert from "node:assert/strict";
import { ECHO_MAX_PER_FLOOR } from "@stratum/shared";
import { echoesForFloor } from "../systems/echoes";
import { sanitizeEchoes } from "../accounts/store";

const now = Date.now();
const e = (id: string, floor: number, extra: object = {}) => ({ id, name: "Wren", floor, cause: "the shaft", ts: now - 1000, value: 90, ...extra });
const picks = echoesForFloor([
  { playerId: "a", echoes: [e("1", 3), e("2", 4), e("3", 3, { claimed: true })] },
  { playerId: "b", echoes: [e("4", 3)] },
  { playerId: "c", echoes: [e("5", 3)] },
  { playerId: "d", echoes: undefined },
], 3);
assert.equal(picks.length, ECHO_MAX_PER_FLOOR, "capped per floor");
assert.deepEqual(picks.map((p) => p.echo.id), ["1", "4"], "wrong floors and claimed echoes skipped");
assert.equal(echoesForFloor([{ playerId: "a", echoes: [e("3", 3, { claimed: true })] }], 3).length, 0);
assert.equal(sanitizeEchoes([e("9", 2, { claimed: true })], now)[0]?.claimed, true, "claimed survives a save round trip");
console.log("echoReplay ok");
