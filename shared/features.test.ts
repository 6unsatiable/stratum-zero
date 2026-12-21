import { Cell, bfs, generateLevel, isWalkable, type Level } from "./levelGen";
import { needsBreaker, fusesNeeded, tuningFor, TICK_RATE } from "./constants";
import { entranceCells, isFlooded, veinWorld } from "./features";
import { stepPlayer, cellToWorldCenter } from "./movement";

let fails = 0;
const fail = (m: string) => { if (fails++ < 25) console.error("FAIL " + m); };
const idx = (l: Level, x: number, y: number) => y * l.w + x;
const stats = { doors: 0, keys: 0, fuses: 0, secrets: 0, ore: 0, cave: 0, gas: 0, timber: 0, ambush: 0, flood: 0, variants: new Set<string>() };

for (let seed = 1; seed <= 150; seed++) {
  for (let floor = 1; floor <= 14; floor++) {
    const tag = `seed=${seed} floor=${floor}`;
    const a = generateLevel(seed, floor), b = generateLevel(seed, floor);
    const f = a.features!;
    if (!f) { fail("no features " + tag); continue; }
    if (JSON.stringify({ ...f, flood: [...f.flood] }) !== JSON.stringify({ ...b.features!, flood: [...b.features!.flood] }) || a.cells.join() !== b.cells.join()) fail("non-deterministic " + tag);
    // all non-wall cells reachable from spawn (cracks are floor cells in the grid; doors/rubble are runtime blockers)
    const d = bfs(a, a.spawn.x, a.spawn.y);
    for (let i = 0; i < a.cells.length; i++) if (a.cells[i] !== Cell.Wall && d[i]! < 0) { fail("orphan " + tag); break; }
    // doors: sealed rooms stay reachable from the key; keys and fuses are reachable WITHOUT passing any door
    const doorCells = new Set(f.doors.map((x) => idx(a, x.cx, x.cy)));
    const open = bfs({ w: a.w, h: a.h, cells: a.cells.map((c, i) => (doorCells.has(i) ? Cell.Wall : c)) as unknown as Uint8Array }, a.spawn.x, a.spawn.y);
    for (const k of f.keys) if (open[idx(a, k.cx, k.cy)]! < 0) fail("key behind its own door " + tag);
    const doorRoomRects = f.doorRooms.map((i) => a.rooms[i]!);
    const inDoorRoom = (x: number, y: number) => doorRoomRects.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    for (const fu of f.fuses) if (open[idx(a, fu.cx, fu.cy)]! < 0 && !inDoorRoom(fu.cx, fu.cy)) fail("fuse unreachable " + tag);
    for (const dr of f.doors) { if (!isWalkable(a, dr.cx, dr.cy)) fail("door on wall " + tag); }
    for (const ri of f.doorRooms) {
      const ents = entranceCells(a, a.rooms[ri]!);
      for (const [x, y] of ents) if (!doorCells.has(idx(a, x, y))) fail("door room has an open entrance " + tag);
      if (!f.keys.length) fail("door without key " + tag);
    }
    // nothing but the door itself occupies a doorway cell
    for (const h of f.hazards) if (doorCells.has(idx(a, h.cx, h.cy))) fail("hazard inside a doorway " + tag);
    for (const k of f.keys) if (doorCells.has(idx(a, k.cx, k.cy))) fail("key inside a doorway " + tag);
    // keys/fuses never sit on a room entrance (a barricade could entomb them)
    const entr = new Set<number>(); for (const r of a.rooms) if (r.kind === "loot") for (const [x, y] of entranceCells(a, r)) entr.add(idx(a, x, y));
    for (const k of f.keys) if (entr.has(idx(a, k.cx, k.cy))) fail("key on a room entrance " + tag);
    for (const fu of f.fuses) if (entr.has(idx(a, fu.cx, fu.cy))) fail("fuse on a room entrance " + tag);
    // keys match door colours
    for (const dr of f.doors) if (!f.keys.some((k) => k.lock === dr.lock)) fail("no key for lock " + tag);
    // breaker only on deep even floors
    if (needsBreaker(floor)) {
      if (f.fuses.length !== fusesNeeded(floor) || !f.panel) fail(`breaker content missing ${tag} fuses=${f.fuses.length}`);
    } else if (f.fuses.length || f.panel) fail("breaker content on a floor that does not need it " + tag);
    // secrets: crack is a floor cell with exactly one walkable neighbour; room is sealed otherwise
    for (const s of f.secrets) {
      const room = a.rooms[s.room]!;
      if (room.kind !== "secret") fail("secret room kind " + tag);
      let n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) if (isWalkable(a, s.cx + dx, s.cy + dy)) n++;
      if (n !== 2) fail(`secret crack should join corridor + room (got ${n}) ${tag}`); // corridor side + room side
      const sealed = new Set([idx(a, s.cx, s.cy)]);
      const cells = a.cells.slice();
      cells[idx(a, s.cx, s.cy)] = Cell.Wall;
      const dd = bfs({ w: a.w, h: a.h, cells: cells as unknown as Uint8Array }, a.spawn.x, a.spawn.y);
      for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (dd[idx(a, x, y)]! >= 0) fail("secret room reachable without breaking the wall " + tag);
      void sealed;
    }
    // ore on real wall faces next to floor
    for (const o of f.ore) {
      if (!isWalkable(a, o.cx, o.cy) || isWalkable(a, o.cx + o.dx, o.cy + o.dy)) fail("ore vein not on a wall face " + tag);
      if (f.doors.some((d) => d.cx === o.cx && d.cy === o.cy)) fail("ore vein sits inside a locked doorway (unreachable) " + tag);
      const w = veinWorld(o);
      if (!Number.isFinite(w.x)) fail("vein world pos " + tag);
    }
    // hazards on walkable, non-protected cells, away from spawn
    for (const h of f.hazards) {
      const c = a.cells[idx(a, h.cx, h.cy)];
      if (c === Cell.Wall || c === Cell.Spawn || c === Cell.Exit) fail(`hazard on protected cell ${tag}`);
      if (d[idx(a, h.cx, h.cy)]! < 4) fail("hazard too close to spawn " + tag);
    }
    if (f.ambush) for (const [x, y] of [[f.ambush.x0, f.ambush.y0], [f.ambush.x1, f.ambush.y1], [f.ambush.tx, f.ambush.ty]]) if (!isWalkable(a, x!, y!)) fail("ambush off-map " + tag);
    for (const [k, n] of [["doors", f.doors.length], ["keys", f.keys.length], ["fuses", f.fuses.length], ["secrets", f.secrets.length], ["ore", f.ore.length], ["ambush", f.ambush ? 1 : 0]] as const) stats[k] += n;
    stats.cave += f.hazards.filter((h) => h.kind === "cave_in").length; stats.gas += f.hazards.filter((h) => h.kind === "gas").length; stats.timber += f.hazards.filter((h) => h.kind === "timber").length;
    stats.flood += f.flood.reduce((x, y) => x + y, 0);
    f.variants.forEach((v) => stats.variants.add(v));
  }
}

// spawn rooms, exits, floor-1 content sanity
const l1 = generateLevel(7, 1);
if (l1.features!.doors.length || l1.features!.secrets.length) fail("floor 1 should have no doors/secrets");
if (l1.features!.fuses.length !== 1 || !l1.features!.panel) fail("floor 1 has exactly one fuse and a breaker panel (the exit objective)");
if (tuningFor(1).cave_in !== 0 || !l1.features!.ore.length) fail("floor 1 tuning / ore");

// breaker panel sits in the alcove closest to the exit (ties -> first in room list)
{
  let checked = 0;
  for (let seed = 1; seed <= 20; seed++) for (const floor of [2, 4, 6]) {
    const l = generateLevel(seed, floor), f = l.features!;
    if (!f.panel) continue;
    const d = bfs(l, l.spawn.x, l.spawn.y);
    const inSecret = (x: number, y: number) => f.secrets.some((s) => {
      const r = l.rooms[s.room]!;
      return (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) || (s.cx === x && s.cy === y);
    });
    const prot = (x: number, y: number) => { const c = l.cells[idx(l, x, y)]; return c === Cell.Spawn || c === Cell.Exit; };
    const alcoves = l.rooms.filter((r) => r.kind === "alcove" && d[idx(l, r.x, r.y)]! >= 0 && !inSecret(r.x, r.y) && !prot(r.x, r.y));
    if (!alcoves.length) continue;
    let best = alcoves[0]!;
    for (const r of alcoves) if ((r.x - l.exit.x) ** 2 + (r.y - l.exit.y) ** 2 < (best.x - l.exit.x) ** 2 + (best.y - l.exit.y) ** 2) best = r;
    // the nearest alcove, unless that one is past the low-fuse distance cap (then the panel moves to a floor cell within the cap)
    const capM = fusesNeeded(floor) <= 1 ? 30 : fusesNeeded(floor) === 2 ? 40 : 52;
    const bestM = Math.hypot((best.x - l.exit.x) * 4, (best.y - l.exit.y) * 4);
    const panelM = Math.hypot((f.panel.cx - l.exit.x) * 4, (f.panel.cy - l.exit.y) * 4);
    const atBest = f.panel.cx === best.x && f.panel.cy === best.y;
    if (!atBest && !(bestM > capM - 4 && panelM <= capM + 2)) fail(`panel not at the alcove closest to the exit seed=${seed} floor=${floor}`);
    checked++;
  }
  if (!checked) fail("no breaker panel/alcove cases checked");
}

// flooded cells slow the player (shared movement sim, identical on client prediction)
{
  let found: { l: Level; x: number; y: number } | null = null;
  for (let seed = 1; seed < 80 && !found; seed++) {
    const l = generateLevel(seed, 3);
    for (let y = 1; y < l.h - 1 && !found; y++) for (let x = 1; x < l.w - 1; x++) {
      if (isFlooded(l, x, y) && isWalkable(l, x + 1, y) && !isFlooded(l, x + 1, y)) { found = { l, x, y }; break; }
    }
  }
  if (!found) fail("no flooded test cell found");
  else {
    const { l, x, y } = found;
    const [wx, wz] = cellToWorldCenter(x, y), [dx, dz] = cellToWorldCenter(x + 1, y);
    const input = { move: [0, 1] as [number, number], yaw: 0, sprint: false, crouch: false };
    const wet = stepPlayer(l, wx, wz, input, 0.05, 1), dry = stepPlayer(l, dx, dz, input, 0.05, 1);
    const wetD = Math.hypot(wet[0] - wx, wet[1] - wz), dryD = Math.hypot(dry[0] - dx, dry[1] - dz);
    if (!(wetD > 0 && wetD < dryD * 0.8)) fail(`flood should slow movement (wet ${wetD.toFixed(3)} dry ${dryD.toFixed(3)})`);
  }
}

// feature coverage across the sample (guards against a generator that silently produces nothing)
for (const k of ["doors", "keys", "fuses", "secrets", "ore", "cave", "gas", "timber", "ambush", "flood"] as const) if (!(stats[k] > 0)) fail(`generator never produced ${k}`);
if (stats.variants.size < 6) fail("room variants not diverse: " + [...stats.variants].join(","));
void TICK_RATE;
if (fails) { console.error(`${fails} failures`); process.exit(1); }
console.log(`features OK: 150 seeds x 14 floors | doors ${stats.doors} keys ${stats.keys} fuses ${stats.fuses} secrets ${stats.secrets} ore ${stats.ore} cave ${stats.cave} gas ${stats.gas} timber ${stats.timber} ambush ${stats.ambush} variants ${[...stats.variants].join("/")}`);
