import assert from "node:assert/strict";
import {
  EVENT_ROOMS,
  EVENT_ROOM_BY_KIND,
  pickEventRoomForFloor,
  resolveEventRoomChoice,
} from "./eventRooms";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

assert.equal(EVENT_ROOMS.length, 3);
assert.ok(EVENT_ROOM_BY_KIND.has("sealed_vault"));
assert.ok(EVENT_ROOM_BY_KIND.has("collapsed_cart"));
assert.ok(EVENT_ROOM_BY_KIND.has("radio_room"));

// Determinism check (same seed + floor -> identical result)
for (let f = 1; f <= 12; f++) {
  const a = pickEventRoomForFloor(4242, f);
  const b = pickEventRoomForFloor(4242, f);
  assert.equal(a?.kind ?? null, b?.kind ?? null);
  if (a) assert.ok(f >= a.minFloor, `${a.kind} appeared below minFloor ${a.minFloor}`);
}

// Choice resolution
const pry = resolveEventRoomChoice("sealed_vault", "pry_vault");
assert.ok(pry && pry.rewardCash === 95 && pry.noiseM > 0);
assert.equal(resolveEventRoomChoice("sealed_vault", "nope"), null);

const radio = resolveEventRoomChoice("radio_room", "call_surface");
assert.ok(radio && radio.lucidityDelta > 0 && radio.collapseDeltaS > 0);

// Tone Bible checks
for (const r of EVENT_ROOMS) {
  assert.ok(!BANNED.test(r.title) && !BANNED.test(r.prompt), `Banned word in ${r.kind}`);
  for (const c of r.choices) {
    assert.ok(!BANNED.test(c.label) && !BANNED.test(c.line), `Banned word in ${r.kind}.${c.id}`);
  }
}

console.log("eventRooms tests ok");
