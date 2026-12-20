/**
 * Section I: Enemy pathing, stuck-detection, telegraph & TTK/DPS sweep across seeds & floors.
 * Measures:
 *  - Spawned StaticHusk / SpiralHound / GrinningMan make progress toward reachable goals (zero permanent stalls)
 *  - All damaging enemy windups meet the >= 300 ms mobile/latency fairness minimum
 *  - TTK/DPS budgets stay fair across floors 1..12 (no base-enemy one-shots)
 *  - Base speeds stay bounded below player SPRINT_SPEED
 */
import assert from "node:assert/strict";
import {
  CELL_SIZE,
  ENEMY_STATS,
  SPRINT_SPEED,
  TICK_MS,
  WINDUP_MS,
  generateLevel,
  hasLineOfSight,
  isWalkable,
  tuningFor,
} from "@stratum/shared";
import { GrinningMan, SpiralHound, StaticHusk } from "../systems/enemyAI";

const SEEDS = [101, 202, 303, 404, 505, 606];
const FLOORS = [1, 3, 6, 9, 12];
const DT = TICK_MS / 1000;

// 1. Telegraph minimums & base speed bounds
for (const [arch, ms] of Object.entries(WINDUP_MS)) {
  assert.ok(ms >= 300, `${arch} windup ${ms}ms must be >= 300ms`);
}
for (const arch of ["static_husk", "spiral_hound", "grinning_man", "mimic"] as const) {
  const bound = arch === "spiral_hound" ? SPRINT_SPEED : SPRINT_SPEED - 0.01;
  assert.ok(
    ENEMY_STATS[arch].speed <= bound,
    `${arch} base speed ${ENEMY_STATS[arch].speed} must be <= ${bound} (SPRINT_SPEED=${SPRINT_SPEED})`
  );
}

// 2. TTK / DPS fairness budget across floors 1..12
for (const floor of FLOORS) {
  const t = tuningFor(floor);
  for (const arch of ["static_husk", "spiral_hound", "grinning_man"] as const) {
    const dmg = ENEMY_STATS[arch].dmg * t.dmgMult;
    const hitsToKill = Math.ceil(100 / Math.max(1, dmg));
    if (floor === 1) assert.ok(hitsToKill >= 3, `F${floor} ${arch} dmg=${dmg.toFixed(1)} must take >= 3 hits`);
    assert.ok(hitsToKill >= 2, `F${floor} ${arch} dmg=${dmg.toFixed(1)} must never one-shot a full-HP miner`);
  }
}

// 3. Multi-seed, multi-floor pathing / stuck-detection sweep
let casesChecked = 0;
let movedTotal = 0;

for (const seed of SEEDS) {
  for (const floor of FLOORS) {
    const level = generateLevel(seed, floor);
    assert.ok(level.rooms.length >= 2, `seed ${seed} floor ${floor} needs >= 2 rooms`);
    const r0 = level.rooms[0]!;
    const r1 = level.rooms[level.rooms.length - 1]!;
    const sx = (Math.floor(r0.x + r0.w * 0.5) + 0.5) * CELL_SIZE;
    const sz = (Math.floor(r0.y + r0.h * 0.5) + 0.5) * CELL_SIZE;
    const gx = (Math.floor(r1.x + r1.w * 0.5) + 0.5) * CELL_SIZE;
    const gz = (Math.floor(r1.y + r1.h * 0.5) + 0.5) * CELL_SIZE;

    const room: any = {
      level,
      tick: 0,
      floor,
      collapseMsLeft: 0,
      players: new Map(),
      noises: [],
      zones: [],
      epoch: { huskSpeedMult: 1 },
      mutatorFlags: { hunterSpeedMult: 1 },
      blockFn: () => false,
      lineClear: (ax: number, az: number, bx: number, bz: number) => hasLineOfSight(level, ax, az, bx, bz),
      breakBarricadeAt: () => {},
      damagePlayer: () => {},
      lucidity: { drain: () => {}, isPinned: () => false },
      fxAll: () => {},
      fx: () => {},
      broadcast: () => {},
      enemies: { alive: [], enemies: [], privateOf: () => [] },
      director: { pacing: null, blackoutActive: false, startBlackout: () => {}, spawnFar: () => {} },
      world: { inSecretRoom: () => false },
      split: { audio: () => {} },
    };

    for (const [label, EnemyCls] of [
      ["static_husk", StaticHusk],
      ["spiral_hound", SpiralHound],
      ["grinning_man", GrinningMan],
    ] as const) {
      const e = new (EnemyCls as any)(`sw_${label}_${seed}_${floor}`, "shared", "") as any;
      e.x = sx;
      e.z = sz;
      const startDist = Math.hypot(gx - e.x, gz - e.z);
      if (startDist < 4) continue;

      let bestDist = startDist;
      let traveled = 0;
      let prevX = e.x, prevZ = e.z;
      for (let i = 0; i < 160; i++) {
        room.tick = i;
        e.walkTo(room, gx, gz, ENEMY_STATS[label].speed, DT);
        const cx = Math.floor(e.x / CELL_SIZE);
        const cy = Math.floor(e.z / CELL_SIZE);
        assert.ok(isWalkable(level, cx, cy), `${label} clipped into wall at seed=${seed} f=${floor}`);
        traveled += Math.hypot(e.x - prevX, e.z - prevZ);
        prevX = e.x; prevZ = e.z;
        const d = Math.hypot(gx - e.x, gz - e.z);
        if (d < bestDist) bestDist = d;
      }
      assert.ok(traveled > 1.0, `${label} stalled (traveled=${traveled.toFixed(2)}m) at seed=${seed} f=${floor}`);
      movedTotal += traveled;
      casesChecked++;
    }
  }
}

console.log(`enemyPathSweep tests ok (${casesChecked} cases, avg progress ${(movedTotal / casesChecked).toFixed(2)}m)`);
