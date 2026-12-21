import { generateLevel } from "./levelGen";
import { computeFloorProps } from "./props";
import { CELL_SIZE } from "./constants";

let fails = 0;
for (let seed = 1; seed <= 15; seed++) for (const floor of [2, 4, 6]) {
  const level = generateLevel(seed, floor);
  const fp = computeFloorProps(level) as unknown as { colliders?: { cx: number; cz: number; tag?: string }[] };
  const list = fp.colliders ?? [];
  for (const c of list) {
    if (c.tag && /^(spawn_|exit_|panel|altar|trader|bench)/.test(c.tag)) continue;
    for (const r of level.rooms) {
      if (r.kind !== "exit" && r.kind !== "spawn") continue;
      if (c.cx >= r.x * CELL_SIZE && c.cx < (r.x + r.w) * CELL_SIZE && c.cz >= r.y * CELL_SIZE && c.cz < (r.y + r.h) * CELL_SIZE) { fails++; console.error(`FAIL seed ${seed} floor ${floor} prop in ${r.kind} room`, c); }
    }
  }
}
if (fails) process.exit(1);
console.log("props tests ok");
