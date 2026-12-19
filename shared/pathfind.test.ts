import { Cell, generateLevel, type Level } from "./levelGen";
import { CELL_SIZE } from "./constants";
import { findPath, guideCostFn, guideRoute, pathCrumbs, pathWaypoint, routeMeters } from "./pathfind";
import { hasLineOfSight } from "./movement";

let fails = 0;
const fail = (m: string) => { if (fails++ < 25) console.error("FAIL " + m); };
const ok = (c: boolean, m: string) => { if (!c) fail(m); };

/** tiny hand-made level from ASCII: # wall, . floor */
function mk(rows: string[], extra: Partial<NonNullable<Level["features"]>> = {}): Level {
  const h = rows.length, w = rows[0]!.length;
  const cells = new Uint8Array(w * h);
  rows.forEach((r, y) => [...r].forEach((ch, x) => { cells[y * w + x] = ch === "#" ? Cell.Wall : Cell.Floor; }));
  const features = { variants: [], ore: [], doors: [], keys: [], fuses: [], panel: null, secrets: [], hazards: [], ambush: null, flood: new Uint8Array(w * h), doorRooms: [], ...extra };
  return { floor: 1, seed: 1, w, h, cells, rooms: [], spawn: { x: 1, y: 1 }, exit: { x: w - 2, y: 1 }, exitDistance: 0, features } as unknown as Level;
}
const I = (l: Level, x: number, y: number) => y * l.w + x;

// 1) corridor around a wall: the target is 2 cells east but the route starts south
{
  const l = mk([
    "#########",
    "#.#.....#",
    "#.#####.#",
    "#.......#",
    "#########",
  ]);
  const p = findPath(l, 1, 1, 3, 1, guideCostFn(l));
  ok(!!p && p.cells.length > 12, "round-the-wall path exists and is long");
  if (p) {
    const x0 = 1.5 * CELL_SIZE, z0 = 1.5 * CELL_SIZE;
    const [wx, wz] = pathWaypoint(l, p.cells, x0, z0);
    ok(wz - z0 > 3 && Math.abs(wx - x0) < 1, `waypoint heads south around the wall, not at the target (${wx.toFixed(1)},${wz.toFixed(1)})`);
    ok(hasLineOfSight(l, x0, z0, wx, wz), "waypoint is in line of sight");
    const d = Math.hypot(wx - x0, wz - z0);
    ok(d >= 3.9 && d <= 8.1, `waypoint 4-8 m ahead (${d.toFixed(1)})`);
    ok(routeMeters(p.cells, l.w, x0, z0) > 40, "route meters counts the detour");
  }
}

// 1b) breadcrumbs: evenly spaced, capped near 12 m, start ahead of the player
{
  const l = mk(["###########", "#.........#", "###########"]);
  const p = findPath(l, 1, 1, 9, 1, guideCostFn(l))!;
  const c = pathCrumbs(p.cells, l.w);
  ok(c.length >= 7 && c.length <= 9, `crumb count ~12 m / 1.5 m (${c.length})`);
  ok(Math.abs(c[1]![0] - c[0]![0] - 1.5) < 1e-6, "crumb spacing is 1.5 m");
  ok(pathCrumbs([p.cells[0]!], l.w).length === 0, "single-cell route has no crumbs");
}

// 2) locked door: blocked without the key, open with it; unreachable target routes to the key instead
{
  const l = mk(["#######", "#.K.D.#", "#######"], {
    doors: [{ id: "d1", cx: 4, cy: 1, lock: "rust", room: 0 }],
    keys: [{ id: "k1", lock: "rust", cx: 2, cy: 1 }],
  });
  ok(findPath(l, 1, 1, 5, 1, guideCostFn(l)) === null, "locked door blocks without key");
  ok(!!findPath(l, 1, 1, 5, 1, guideCostFn(l, { keys: new Set(["rust"]) })), "key opens the door");
  ok(!!findPath(l, 1, 1, 5, 1, guideCostFn(l, { ignoreLocks: true })), "ignoreLocks passes");
  const r = guideRoute(l, [1, 1], [5, 1], {});
  ok(!!r && r.viaKey?.lock === "rust" && r.viaKey.cx === 2, "route falls back to the key behind the lock");
  ok(guideRoute(l, [1, 1], [5, 1], { keys: new Set(["rust"]) })?.viaKey === undefined, "no key detour once the key is held");
}

// 3) barricade costs: crossed with a pickaxe when the detour is long, detour taken without one
{
  const l = mk([
    "#############",
    "#...........#",
    "#.#########.#",
    "#.#########.#",
    "#.#########.#",
    "#.#########.#",
    "#...........#",
    "#############",
  ]);
  const blockers = new Set([I(l, 6, 1)]);
  const p1 = findPath(l, 1, 1, 11, 1, guideCostFn(l, { blockers, hasPickaxe: true }));
  ok(!!p1 && p1.cells.includes(I(l, 6, 1)), "pickaxe: crosses the barricade (cost 8 < detour)");
  const p2 = findPath(l, 1, 1, 11, 1, guideCostFn(l, { blockers, hasPickaxe: false }));
  ok(!!p2 && !p2.cells.includes(I(l, 6, 1)), "no pickaxe: takes the long way round");
  const solo = mk(["#####", "#...#", "#####"]);
  ok(!!findPath(solo, 1, 1, 3, 1, guideCostFn(solo, { blockers: new Set([I(solo, 2, 1)]) })), "barricade in a dead-end corridor is still passable at a cost");
}

// 4) unreachable target -> null (the arrow falls back to a straight direction with label 'no route')
{
  const l = mk(["#######", "#..#..#", "#######"]);
  ok(findPath(l, 1, 1, 5, 1, guideCostFn(l)) === null, "walled-off target is unreachable");
  ok(guideRoute(l, [1, 1], [5, 1], {}) === null, "guideRoute null when unreachable");
}

// 5) secrets are never routed through
{
  const l = mk(["#####", "#...#", "#####"], { secrets: [{ id: "s", cx: 2, cy: 1, room: 0 }] });
  l.rooms = [{ kind: "secret", x: 3, y: 1, w: 1, h: 1 }];
  ok(findPath(l, 1, 1, 3, 1, guideCostFn(l)) === null, "secret room cells are impassable");
}

// 6) determinism + sweep: 60 seeds x floors 1-12, spawn reaches exit, fuses, panel (all keys held) and every key (no keys)
let routes = 0, viaKey = 0;
for (let seed = 1; seed <= 60; seed++) {
  for (let floor = 1; floor <= 12; floor++) {
    const tag = `seed=${seed} floor=${floor}`;
    const l = generateLevel(seed, floor), f = l.features!;
    const all = new Set<string>(f.doors.map((d) => d.lock));
    const cost = guideCostFn(l, { keys: all });
    const targets: Array<[string, number, number]> = [["exit", l.exit.x, l.exit.y]];
    for (const fu of f.fuses) targets.push(["fuse", fu.cx, fu.cy]);
    if (f.panel) targets.push(["panel", f.panel.cx, f.panel.cy]);
    for (const [name, x, y] of targets) {
      const p = findPath(l, l.spawn.x, l.spawn.y, x, y, cost);
      if (!p) { fail(`${name} unreachable ${tag}`); continue; }
      routes++;
      const q = findPath(l, l.spawn.x, l.spawn.y, x, y, cost);
      if (!q || q.cells.join() !== p.cells.join()) fail(`nondeterministic ${tag}`);
      // waypoint from spawn centre is in LOS and within range
      const px = (l.spawn.x + 0.5) * CELL_SIZE, pz = (l.spawn.y + 0.5) * CELL_SIZE;
      const [wx, wz] = pathWaypoint(l, p.cells, px, pz);
      if (p.cells.length > 1 && !hasLineOfSight(l, px, pz, wx, wz) && Math.hypot(wx - px, wz - pz) > 6) fail(`waypoint through rock ${tag}`);
    }
    // keys are reachable with no keys at all; routes behind locks resolve to a key
    for (const k of f.keys) if (!findPath(l, l.spawn.x, l.spawn.y, k.cx, k.cy, guideCostFn(l))) fail(`key unreachable ${tag}`);
    for (const [name, x, y] of targets) {
      const r = guideRoute(l, [l.spawn.x, l.spawn.y], [x, y], {});
      if (!r) fail(`no route/key fallback for ${name} ${tag}`); else if (r.viaKey) viaKey++;
    }
    // secret room cells never on any route
    const sec = new Set<number>();
    for (const s of f.secrets) { sec.add(s.cy * l.w + s.cx); const r = l.rooms[s.room]!; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) sec.add(y * l.w + x); }
    for (const [, x, y] of targets) { const p = findPath(l, l.spawn.x, l.spawn.y, x, y, cost); if (p && p.cells.some((c) => sec.has(c))) fail(`route through secret ${tag}`); }
  }
}
ok(routes > 600, `sweep covered routes (${routes})`);

if (fails) { console.error(`pathfind: ${fails} failures`); process.exit(1); }
console.log(`pathfind ok (${routes} routes, ${viaKey} via-key)`);
