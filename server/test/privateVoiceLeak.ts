/**
 * SOUL B5 Voices that lie: owner-only leak & gating test.
 * Proves:
 *  - Scares Off emits nothing; Scares Soft emits only soothe; Scares Full emits lie/soothe
 *  - Lucidity outside 40..70 is blocked
 *  - 150 s per-player cooldown is enforced independently per player
 *  - Blocked windows suppress emission
 *  - Strictly owner-only delivery (non-owner receives ZERO notices)
 *  - Resolving a lie restores +6 lucidity and emits "Caught it" to owner only
 *  - Deep-floor Dispatch miscount only fires on floor >= 9
 *  - Tone Bible banned-word check over PRIVATE_VOICE_LINES
 */
import assert from "node:assert/strict";
import {
  DEFAULT_CHARACTER,
  PRIVATE_VOICE_CAUGHT_LUCIDITY,
  PRIVATE_VOICE_COOLDOWN_S,
  PRIVATE_VOICE_LINES,
  formatDeepDispatchMiscount,
} from "@stratum/shared";
import { createPlayer } from "../rooms/state";
import { SplitReality } from "../systems/splitReality";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

for (const line of PRIVATE_VOICE_LINES) {
  assert.ok(!BANNED.test(line.text), `Banned word in ${line.id}: ${line.text}`);
}

const delivered = new Map<string, string[]>();
let restoredTotal = 0;
const fakeRoom = {
  notice(p: { id: string }, text: string) {
    const arr = delivered.get(p.id) ?? [];
    arr.push(text);
    delivered.set(p.id, arr);
  },
  lucidity: {
    restore(p: { lucidity: number }, amount: number) {
      p.lucidity = Math.min(100, p.lucidity + amount);
      restoredTotal += amount;
    },
  },
} as never;

const split = new SplitReality(fakeRoom);
const a = createPlayer({ name: "Alice", character: DEFAULT_CHARACTER, token: "ta", ws: null as never, upgrades: {} });
const b = createPlayer({ name: "Bob", character: DEFAULT_CHARACTER, token: "tb", ws: null as never, upgrades: {} });
a.lucidity = 55;
b.lucidity = 55;

// Scares Off -> disabled
assert.equal(split.tryEmitPrivateVoice(a, "off", 1000, false, 1), null);
// Blocked window -> disabled
assert.equal(split.tryEmitPrivateVoice(a, "full", 1000, true, 1), null);
// Lucidity out of 40..70 band -> disabled
a.lucidity = 85;
assert.equal(split.tryEmitPrivateVoice(a, "full", 1000, false, 1), null);
a.lucidity = 25;
assert.equal(split.tryEmitPrivateVoice(a, "full", 1000, false, 1), null);
a.lucidity = 55;

// Scares Soft -> soothe only across many seeds
for (let s = 0; s < 20; s++) {
  const sp = new SplitReality(fakeRoom);
  const res = sp.tryEmitPrivateVoice(a, "soft", 10_000, false, s);
  assert.ok(res && res.kind === "soothe", `Soft must only emit soothe, got ${res?.kind}`);
}

// Clear delivered, test strict owner-only isolation + 150s cooldown + "Caught it" resolution
delivered.clear();
restoredTotal = 0;
let lieLine = null;
let lieSeed = 0;
for (let s = 0; s < 50; s++) {
  const sp = new SplitReality(fakeRoom);
  const probe = sp.tryEmitPrivateVoice(a, "full", 1000, false, s, "Dobbs");
  if (probe?.kind === "lie") {
    lieSeed = s;
    break;
  }
}
delivered.clear();
lieLine = split.tryEmitPrivateVoice(a, "full", 200_000, false, lieSeed, "Dobbs");
assert.ok(lieLine && lieLine.kind === "lie");
assert.equal(delivered.get(a.id)?.length, 1);
assert.equal(delivered.get(b.id) ?? undefined, undefined, "B must receive ZERO private voice notices");

// Cooldown enforced for A, independent for B
assert.equal(split.tryEmitPrivateVoice(a, "full", 200_000 + (PRIVATE_VOICE_COOLDOWN_S - 1) * 1000, false, lieSeed), null);
assert.ok(split.tryEmitPrivateVoice(b, "full", 201_000, false, lieSeed), "B has its own independent cooldown");

// Resolving A's lie pays +6 lucidity and emits "Caught it" to A only
assert.equal(split.resolvePrivateVoice(a), true);
assert.equal(restoredTotal, PRIVATE_VOICE_CAUGHT_LUCIDITY);
assert.equal(delivered.get(a.id)?.at(-1), "Caught it.");
assert.equal(split.resolvePrivateVoice(a), false, "resolving twice is a no-op");

// Deep-floor Dispatch miscount
assert.equal(formatDeepDispatchMiscount(8, 3), null);
assert.equal(formatDeepDispatchMiscount(9, 3), "[DISPATCH] Floor 9 telemetry confirms 4 active lamps.");

console.log("privateVoiceLeak tests ok");
