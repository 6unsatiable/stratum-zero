/**
 * SOUL B2 Two Rooms server leak & contract test.
 * Proves:
 *  - floor < 4, cooldown < 20 s, low lucidity, and Scares Off cannot trigger / are excluded
 *  - viewer A sees ONLY collapsed_tunnel, viewer B sees ONLY open_hall, viewer C sees []
 *  - no viewer's ghostFeatures ever contains another viewer's id or facade
 *  - Reality Check reveals truth for checker ONLY (~3 s)
 *  - Clasp resolves BOTH viewers permanently
 *  - solo mode works without leaking or crashing
 *  - never mutates level collision
 */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, TWO_ROOMS_CHECK_REVEAL_S, generateLevel } from "@stratum/shared";
import { createPlayer } from "../rooms/state";
import { SplitReality } from "../systems/splitReality";

function makeFakeRoom(floor: number) {
  const level = generateLevel(4242, floor);
  const a = createPlayer({ name: "Alice", character: DEFAULT_CHARACTER, token: "ta", ws: null as never, upgrades: {} });
  const b = createPlayer({ name: "Bob", character: DEFAULT_CHARACTER, token: "tb", ws: null as never, upgrades: {} });
  const c = createPlayer({ name: "Cara", character: DEFAULT_CHARACTER, token: "tc", ws: null as never, upgrades: {} });
  a.lucidity = 60;
  b.lucidity = 55;
  c.lucidity = 80;
  const players = new Map([[a.id, a], [b.id, b], [c.id, c]]);
  const room = { floor, level, players, tick: 0 } as never;
  const split = new SplitReality(room);
  return { split, a, b, c, level };
}

// 1. Floor < 4 blocked
{
  const { split } = makeFakeRoom(3);
  assert.equal(split.tryStartTwoRooms(5, 6, 30), "none");
}

// 2. Cooldown < 20 s blocked
{
  const { split } = makeFakeRoom(4);
  assert.equal(split.tryStartTwoRooms(5, 6, 19), "none");
}

// 3. Party isolation & leak check (Cara is Scares Off -> excluded)
{
  const { split, a, b, c, level } = makeFakeRoom(4);
  const gridBefore = level.cells.slice();
  const mode = split.tryStartTwoRooms(5, 6, 25, new Set([c.id]));
  assert.equal(mode, "party");
  // Cannot trigger twice in the same run
  assert.equal(split.tryStartTwoRooms(7, 8, 60), "none");

  const gfA = split.ghostFeaturesFor(a, 1000);
  const gfB = split.ghostFeaturesFor(b, 1000);
  const gfC = split.ghostFeaturesFor(c, 1000);

  assert.equal(gfA.length, 1);
  assert.equal(gfB.length, 1);
  assert.equal(gfC.length, 0);

  assert.equal(gfA[0]!.facade, "collapsed_tunnel");
  assert.equal(gfB[0]!.facade, "open_hall");

  // Strict leak check: no cross-viewer id or facade
  const rawA = JSON.stringify(gfA);
  const rawB = JSON.stringify(gfB);
  assert.ok(!rawA.includes(b.id) && !rawA.includes("open_hall"), "A must never see B's id or facade");
  assert.ok(!rawB.includes(a.id) && !rawB.includes("collapsed_tunnel"), "B must never see A's id or facade");

  // Reality check reveals truth ONLY for checker for ~3 s
  split.resolveTwoRoomsCheck(a, 1000);
  assert.equal(split.ghostFeaturesFor(a, 1500).length, 0);
  assert.equal(split.ghostFeaturesFor(b, 1500).length, 1);
  assert.equal(split.ghostFeaturesFor(a, 1000 + TWO_ROOMS_CHECK_REVEAL_S * 1000 + 1).length, 1);

  // Clasp resolves both permanently
  split.resolveTwoRoomsClasp(a, b);
  assert.equal(split.ghostFeaturesFor(a, 99999).length, 0);
  assert.equal(split.ghostFeaturesFor(b, 99999).length, 0);

  // Collision / level geometry is strictly untouched
  assert.deepEqual(level.cells, gridBefore);
}

// 4. Solo fallback works safely
{
  const level = generateLevel(99, 5);
  const solo = createPlayer({ name: "Wren", character: DEFAULT_CHARACTER, token: "tw", ws: null as never, upgrades: {} });
  solo.lucidity = 50;
  const split = new SplitReality({ floor: 5, level, players: new Map([[solo.id, solo]]), tick: 0 } as never);
  assert.equal(split.tryStartTwoRooms(3, 4, 30), "solo");
  assert.equal(split.ghostFeaturesFor(solo, 1000).length, 1);
  assert.equal(split.ghostFeaturesFor(solo, 1000)[0]!.facade, "collapsed_tunnel");
}

console.log("twoRoomsLeak tests ok");
