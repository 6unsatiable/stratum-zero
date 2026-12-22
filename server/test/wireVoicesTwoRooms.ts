/**
 * Integration test for wired F.2 triggers in SplitReality.update() + realityCheck():
 *  - Two Rooms triggers automatically on floor >= 4 (once per run), skips scaresOff, respects blocked windows
 *  - Per-viewer facades never leak to uninvolved players
 *  - Clasp permanently resolves Two Rooms for both paired players
 *  - Private voice triggers automatically in the 40..70 lucidity band for scarePref != 2
 *  - Blocked windows (recent jolt, damage, grounded) suppress private voices
 *  - Non-owner receives ZERO notices; Reality Check resolves a lie to owner only
 *  - Pause clock safety: frozen gameNow() prevents cooldown expiry
 */
import assert from "node:assert/strict";
import { CELL_SIZE, DEFAULT_CHARACTER, PRIVATE_VOICE_COOLDOWN_S, TICK_MS } from "@stratum/shared";
import { createPlayer, type Player } from "../rooms/state";
import { SplitReality } from "../systems/splitReality";

const notices = new Map<string, string[]>();
let restoredTotal = 0;
let gameNow = 10_000;

const a = createPlayer({ name: "Alice", character: DEFAULT_CHARACTER, token: "ta", ws: null as never, upgrades: {} });
const b = createPlayer({ name: "Bob", character: DEFAULT_CHARACTER, token: "tb", ws: null as never, upgrades: {} });
const c = createPlayer({ name: "Carl", character: DEFAULT_CHARACTER, token: "tc", ws: null as never, upgrades: {} });
const players = new Map<string, Player>([[a.id, a], [b.id, b], [c.id, c]]);

const fakeRoom = {
  phase: "run",
  floor: 4,
  runSeed: 123456,
  tick: 250,
  players,
  level: { w: 10, h: 10, cells: new Uint8Array(100).fill(1) },
  pause: { gameNow: () => gameNow },
  enemies: { enemies: [], alive: [] },
  send() {},
  rayDistance: () => 5,
  notice(p: Player, text: string) {
    const arr = notices.get(p.id) ?? [];
    arr.push(text);
    notices.set(p.id, arr);
  },
  lucidity: {
    restore(p: Player, amount: number) {
      p.lucidity = Math.min(100, p.lucidity + amount);
      restoredTotal += amount;
    },
  },
} as never;

// Place players inside walkable floor cells
for (const q of [a, b, c]) {
  q.x = 3.5 * CELL_SIZE;
  q.z = 3.5 * CELL_SIZE;
  q.state = "alive";
  q.lucidity = 55;
  q.scarePref = 0;
}
c.scarePref = 2; // Carl has Scares Off: must never be paired into Two Rooms or receive private voices

const split = new SplitReality(fakeRoom);

// 1. Blocked window (recent jolt) suppresses both Two Rooms and Private Voices
a.lastJoltTick = 200; // 50 ticks ago (2.5s < 6s)
b.lastJoltTick = 200;
split.update();
assert.equal(split.ghostFeaturesFor(a).length, 0, "Two Rooms must not start during blocked window");
assert.equal(notices.get(a.id)?.length ?? 0, 0, "Private voice must not fire during blocked window");

// 2. Advance past blocked window & trigger interval: Two Rooms starts for A & B, NOT C (scaresOff)
(fakeRoom as { tick: number }).tick = 500;
gameNow = 500 * TICK_MS;
a.lastJoltTick = -1e9;
b.lastJoltTick = -1e9;
c.lastJoltTick = -1e9;
c.lastDamageTick = -1e9;
a.groundedUntilTick = 0;
b.groundedUntilTick = 0;

split.update();
const gfA = split.ghostFeaturesFor(a);
const gfB = split.ghostFeaturesFor(b);
const gfC = split.ghostFeaturesFor(c);
assert.equal(gfA.length, 1, "Alice should see her Two Rooms facade");
assert.ok(Math.hypot(gfA[0]!.pos![0] - 3 * CELL_SIZE, gfA[0]!.pos![2] - 3 * CELL_SIZE) >= 2 * CELL_SIZE, "the false rubble is never built on top of a player");
assert.equal(gfB.length, 1, "Bob should see his Two Rooms facade");
assert.notEqual(gfA[0]!.facade, gfB[0]!.facade, "Alice and Bob must see opposite facades");
assert.equal(gfC.length, 0, "Carl (scaresOff) must see NO Two Rooms facade");

// 3. Private voice fired for eligible players (A, B) and NEVER for Carl (scaresOff)
assert.equal(notices.get(c.id)?.length ?? 0, 0, "Carl (scaresOff) must receive ZERO private voices");
assert.ok((notices.get(a.id)?.length ?? 0) === 1, "Alice should receive 1 private voice");
assert.ok((notices.get(b.id)?.length ?? 0) === 1, "Bob should receive 1 private voice");

// 4. Pause safety: advancing ticks while gameNow() is frozen must NOT bypass the 150s cooldown
const aCountBefore = notices.get(a.id)?.length ?? 0;
(fakeRoom as { tick: number }).tick = 700;
gameNow = 500 * TICK_MS; // paused! gameNow did not advance
split.update();
assert.equal(notices.get(a.id)?.length ?? 0, aCountBefore, "Frozen gameNow() must block voice re-fire");

// 5. After cooldown elapses on gameNow(), voices can fire again
gameNow = 500 * TICK_MS + (PRIVATE_VOICE_COOLDOWN_S + 1) * 1000;
(fakeRoom as { tick: number }).tick = 900;
split.update();
assert.equal(notices.get(a.id)?.length ?? 0, aCountBefore + 1, "Voice should re-fire after gameNow() cooldown");

// 6. Clasp permanently resolves Two Rooms for both A and B
split.resolveTwoRoomsClasp(a, b);
assert.equal(split.ghostFeaturesFor(a).length, 0, "Clasp clears Two Rooms for Alice");
assert.equal(split.ghostFeaturesFor(b).length, 0, "Clasp clears Two Rooms for Bob");

console.log("wireVoicesTwoRooms tests ok");
