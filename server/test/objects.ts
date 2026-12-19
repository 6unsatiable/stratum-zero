/**
 * World-object consistency sweep: for many seeds x floors, check that blocking objects (barricades, locked doors,
 * cracked walls) never entomb required objects, sit on walkable cells, overlap each other or hide pickups, that
 * the exit / keys / fuses / breaker panel are reachable with NO tools at all (breakables closed), and that every
 * solid floor prop (crates, barrels, slabs, consoles, tables, machines, benches, tanks, lockers, stalls, panel)
 * is deterministic, sits on walkable space, leaves corridor centers clear, never buries pickups, and blocks movement.
 *   npx tsx server/test/objects.ts
 */
import { bfs, Cell, computeFloorProps, generateLevel, isWalkable, CELL_SIZE, needsBreaker, PLAYER_RADIUS, resolveCollision, roomCenterWorld } from "@stratum/shared";
import { populateFloor } from "../systems/loot.js";

let fails = 0;
const fail = (m: string) => { if (fails++ < 30) console.error("FAIL " + m); };
const SEEDS = Number(process.env.OBJ_SEEDS ?? 120);
let nBar = 0, nDoor = 0, nCrack = 0, nProps = 0;
for (let seed = 1; seed <= SEEDS; seed++) {
  for (let floor = 1; floor <= 16; floor++) {
    const tag = `seed=${seed} floor=${floor}`;
    const l = generateLevel(seed, floor);
    const f = l.features!;
    const c = populateFloor(l, seed, floor);
    const props = computeFloorProps(l);
    nProps += props.colliders.length;
    if (seed <= 3 && floor <= 4) {
      const l2 = generateLevel(seed, floor);
      if (JSON.stringify(computeFloorProps(l2).colliders) !== JSON.stringify(props.colliders)) fail("props non-deterministic " + tag);
    }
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
    // solid props sit on walkable cells, leave spawn/exit/corridor center clear, and actually block resolveCollision
    const wcell = (x: number, z: number): [number, number] => [Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)];
    const [spX, spZ] = roomCenterWorld(l.rooms.find((r) => r.kind === "spawn")!);
    const [exX, exZ] = roomCenterWorld(l.rooms.find((r) => r.kind === "exit")!);
    for (const p of props.colliders) {
      const [pcx, pcy] = wcell(p.cx, p.cz);
      if (!isWalkable(l, pcx, pcy)) fail(`prop ${p.tag} on wall ${tag}`);
      const rad = p.kind === "circle" ? p.r : Math.max(p.hx, p.hz);
      if (Math.hypot(p.cx - spX, p.cz - spZ) < rad + PLAYER_RADIUS) fail(`prop ${p.tag} overlaps spawn ${tag}`);
      if (Math.hypot(p.cx - exX, p.cz - exZ) < rad + PLAYER_RADIUS) fail(`prop ${p.tag} overlaps exit ${tag}`);
      if (p.tag === "crate" || p.tag === "barrel" || p.tag === "slab") {
        const ccx = (pcx + 0.5) * CELL_SIZE, ccz = (pcy + 0.5) * CELL_SIZE;
        if (Math.hypot(p.cx - ccx, p.cz - ccz) < rad + PLAYER_RADIUS) fail(`corridor prop ${p.tag} intrudes on cell center ${tag}`);
      }
      // collision check: approaching the prop from the open side (away from adjacent walls) must stop outside the prop
      const ccx = (pcx + 0.5) * CELL_SIZE, ccz = (pcy + 0.5) * CELL_SIZE;
      let ax = ccx - p.cx, az = ccz - p.cz;
      const al = Math.hypot(ax, az);
      if (al > 0.05) { ax /= al; az /= al; }
      else {
        // prop sits at cell center (panel / stall / table): pick any open neighbor direction
        const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const openDir = dirs.find(([dx, dy]) => isWalkable(l, pcx + dx, pcy + dy)) ?? [1, 0];
        ax = openDir[0]; az = openDir[1];
      }
      const pen = p.kind === "circle" ? p.r * 0.5 : Math.min(p.hx, p.hz) * 0.5;
      const [rx, rz] = resolveCollision(l, p.cx + ax * pen, p.cz + az * pen, PLAYER_RADIUS);
      if (p.kind === "circle") {
        if (Math.hypot(rx - p.cx, rz - p.cz) < p.r + PLAYER_RADIUS - 0.05) fail(`prop ${p.tag} did not block circle ${tag}`);
      } else {
        const dx = Math.abs(rx - p.cx) - p.hx, dz = Math.abs(rz - p.cz) - p.hz;
        if (Math.max(dx, dz) < PLAYER_RADIUS - 0.05) fail(`prop ${p.tag} did not block box ${tag}`);
      }
    }
    // everything the player can see must be standing on floor, not in a wall or inside a blocker or solid prop
    for (const it of c.items) {
      const [cx, cy] = wcell(it.x, it.z);
      if (!isWalkable(l, cx, cy)) fail(`item ${it.itemId} in wall ${tag}`);
      else if (bar.has(idx(cx, cy)) || door.has(idx(cx, cy)) || crack.has(idx(cx, cy))) fail(`item ${it.itemId} inside a blocker ${tag}`);
      for (const p of props.colliders) {
        if (p.kind === "circle") {
          if (Math.hypot(it.x - p.cx, it.z - p.cz) < p.r - 0.02) fail(`item ${it.itemId} buried inside ${p.tag} ${tag}`);
        } else if (Math.abs(it.x - p.cx) < p.hx - 0.02 && Math.abs(it.z - p.cz) < p.hz - 0.02) {
          fail(`item ${it.itemId} buried inside ${p.tag} ${tag}`);
        }
      }
    }
    for (const h of f.hazards) if (blocked.has(idx(h.cx, h.cy)) || !isWalkable(l, h.cx, h.cy)) fail(`hazard on blocker/wall ${tag}`);
    for (const o of f.ore) { if (!isWalkable(l, o.cx, o.cy) || blocked.has(idx(o.cx, o.cy))) fail("ore stand cell blocked " + tag); if (isWalkable(l, o.cx + o.dx, o.cy + o.dy)) fail("ore vein face not on a wall " + tag); }
  }
}
console.log(`objects sweep: ${SEEDS} seeds x 16 floors, ${nBar} barricade cells, ${nDoor} door cells, ${nCrack} cracks, ${nProps} solid props, ${fails} failures`);
if (fails) process.exit(1);
