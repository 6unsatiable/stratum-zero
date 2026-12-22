/**
 * Walkers must get past the solid props the cell grid does not know about. Each case is a spot where one wedged for good:
 * a wide body beside a table in a one-cell passage, or a waypoint underneath the event room's cart.
 */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, ENEMY_STATS, TICK_MS } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";

const CASES = [
  ["weight", 3, 11, 71.12, 43.2, 70.05, 46.49],
  ["weight", 5, 3, 28.88, 27.19, 39.05, 46.36],
  ["weight", 30, 2, 54.83, 17.07, 5.59, 10.52],
  ["hollow_miner", 26, 7, 10.22, 57.02, 9.98, 72.62],
  ["static_husk", 31, 11, 29.31, 53.08, 85.75, 14.89],
] as const;

for (const [arch, seed, floor, x, z, gx, gz] of CASES) {
  const room = new GameRoom("CHASE");
  const p = room.join({ readyState: 1, OPEN: 1, send() {} } as never, { roomCode: "CHASE", name: "T", character: DEFAULT_CHARACTER })!;
  room.handleMessage(p, { t: "start", mode: "endless" });
  room.runSeed = seed;
  room.testJumpToFloor(floor);
  room.barricades.clear(); room.world.doors.clear(); room.world.cracks.clear(); room.world.rubble.clear();
  const e = room.enemies.make(arch, 1, 1) as any;
  e.x = x; e.z = z;
  const speed = ENEMY_STATS[arch].speed;
  let left = Infinity;
  for (let i = 0; i < 6000 && left >= e.radius + 0.9; i++) left = e.walkTo(room, gx, gz, speed, TICK_MS / 1000);
  assert.ok(left < e.radius + 0.9, `${arch} seed ${seed} floor ${floor} never arrived (${left.toFixed(1)} m short, at ${e.x.toFixed(1)},${e.z.toFixed(1)})`);
}
console.log("chase: ok");
process.exit(0);
