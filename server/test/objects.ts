/**
 * World-object consistency sweep: for many seeds x floors, check that blocking objects (barricades, locked doors,
 * cracked walls) never entomb required objects, sit on walkable cells, overlap each other or hide pickups, and that
 * the exit / keys / fuses / breaker panel are reachable with NO tools at all (breakables closed).
 *   npx tsx server/test/objects.ts
 */
import { bfs, Cell, generateLevel, isWalkable, CELL_SIZE, needsBreaker } from "@stratum/shared";
import { populateFloor } from "../systems/loot.js";

let fails = 0;
const fail = (m: string) => { if (fails++ < 30) console.error("FAIL " + m); };
const SEEDS = Number(process.env.OBJ_SEEDS ?? 120);
let nBar = 0, nDoor = 0, nCrack = 0;
for (let seed = 1; seed <= SEEDS; seed++) {
  for (let floor = 1; floor <= 16; floor++) {
    const tag = `seed=${seed} floor=${floor}`;
    const l = generateLevel(seed, floor);
    const f = l.features!;
    const c = populateFloor(l, seed, floor);
    const idx = (x: number, y: number) => y * l.w + x;
    const bar = new Set(c.barricades.map((b) => idx(b.cx, b.cy)));
    const door = new Set(f.doors.map((d) => idx(d.cx, d.cy)));
    const crack = new Set(f.secrets.map((s) => idx(s.cx, s.cy)));
    nBar += bar.size; nDoor += door.size; nCrack += crack.size;
    const blocked = new Set([...bar, ...door, ...crack]);
    const grid = { w: l.w, h: l.h, cells: Uint8Array.from(l.cells, (v, i) => (blocked.has(i) ? Cell.Wall : v)) } as unknown as typeof l;
    const d = bfs(grid, l.spawn.x, l.spawn.y);
    const reach = (x: number, y: number) => d[idx(x, y)]! >= 0;
    // blockers sit on walkable cells and never overlap one another
    for (const b of c.barricades) if (!isWalkable(l, b.cx, b.cy)) fail("barricade on wall " + tag);
    if (bar.size !== c.barricades.length) fail("two barricades share a cell " + tag);
    for (const k of bar) { if (door.has(k) || crack.has(k)) fail("barricade overlaps door/crack " + tag); }
    // required objects reachable with every breakable closed
    if (!reach(l.exit.x, l.exit.y)) fail("exit unreachable without tools " + tag);
    for (const k of f.keys) if (!reach(k.cx, k.cy)) fail("key unreachable without tools " + tag);
    for (const fu of f.fuses) {
      const inDoorRoom = f.doorRooms.some((ri) => { const r = l.rooms[ri]!; return fu.cx >= r.x && fu.cx < r.x + r.w && fu.cy >= r.y && fu.cy < r.y + r.h; });
      if (!reach(fu.cx, fu.cy) && !inDoorRoom) fail("fuse unreachable without tools " + tag);
      if (bar.has(idx(fu.cx, fu.cy))) fail("fuse under barricade " + tag);
    }
    if (needsBreaker(floor) && f.panel && !reach(f.panel.cx, f.panel.cy)) fail("panel unreachable without tools " + tag);
    // everything the player can see must be standing on floor, not in a wall or inside a blocker
    const wcell = (x: number, z: number): [number, number] => [Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)];
    for (const it of c.items) {
      const [cx, cy] = wcell(it.x, it.z);
      if (!isWalkable(l, cx, cy)) fail(`item ${it.itemId} in wall ${tag}`);
      else if (bar.has(idx(cx, cy)) || door.has(idx(cx, cy)) || crack.has(idx(cx, cy))) fail(`item ${it.itemId} inside a blocker ${tag}`);
    }
    for (const h of f.hazards) if (blocked.has(idx(h.cx, h.cy)) || !isWalkable(l, h.cx, h.cy)) fail(`hazard on blocker/wall ${tag}`);
    for (const o of f.ore) { if (!isWalkable(l, o.cx, o.cy) || blocked.has(idx(o.cx, o.cy))) fail("ore stand cell blocked " + tag); if (isWalkable(l, o.cx + o.dx, o.cy + o.dy)) fail("ore vein face not on a wall " + tag); }
  }
}
console.log(`objects sweep: ${SEEDS} seeds x 16 floors, ${nBar} barricade cells, ${nDoor} door cells, ${nCrack} cracks, ${fails} failures`);
if (fails) process.exit(1);
