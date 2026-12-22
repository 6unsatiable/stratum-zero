import { mulberry32, floorSeed, rngInt, rngShuffle, type Rng } from "./rng";
import { CAMPAIGN_FLOORS, CELL_SIZE, biomeForFloor, type Biome } from "./constants";
import { decorateLevel, type FloorFeatures } from "./features";

/** Cell kinds in the grid. */
export enum Cell {
  Wall = 0,
  Floor = 1,
  Spawn = 2,
  Exit = 3,
  Loot = 4,
  Alcove = 5,
}

export interface Room {
  kind: "spawn" | "exit" | "loot" | "alcove" | "secret" | "arena";
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Level {
  floor: number;
  seed: number;
  w: number;
  h: number;
  cells: Uint8Array; // row-major, y * w + x
  rooms: Room[];
  spawn: { x: number; y: number };
  exit: { x: number; y: number };
  /** BFS distance of the exit from spawn (in cells). */
  exitDistance: number;
  /** deterministic floor content (ore, doors, hazards, secrets...); attached by generateLevel */
  features?: FloorFeatures;
  /** bottom floor only: the muster room opened round the lift (client/src/world/musterBoard.ts) */
  hall?: { x: number; y: number; w: number; h: number };
}

/**
 * Hand-made set-piece arenas ("#" = pillar). The outer ring of each is open floor, so no pillar layout can cut a corridor off;
 * the centre cell is open for the boss (server/systems/setPiece.ts).
 */
export const ARENAS: Readonly<Record<number, readonly string[]>> = {
  // The Collapse Hall: fallen roof, scattered and lopsided
  5: [
    "........",
    ".##...#.",
    "....#...",
    "..#.....",
    ".....##.",
    ".#..#...",
    "........",
  ],
  // The Deep Foreman: a symmetric engine floor, four corner bays
  10: [
    ".........",
    ".##...##.",
    ".#.....#.",
    ".........",
    ".#.....#.",
    ".##...##.",
    ".........",
  ],
};

export function gridSizeForFloor(floor: number): number {
  return Math.min(24, 14 + Math.floor(((floor - 1) * 10) / 5));
}

const idx = (l: { w: number }, x: number, y: number) => y * l.w + x;
const DIRS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function isWalkable(level: Pick<Level, "w" | "h" | "cells">, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < level.w && y < level.h && level.cells[y * level.w + x] !== Cell.Wall;
}

/** BFS distances from (sx,sy); -1 = unreachable. */
export function bfs(level: Pick<Level, "w" | "h" | "cells">, sx: number, sy: number): Int32Array {
  const dist = new Int32Array(level.w * level.h).fill(-1);
  const queue: number[] = [sy * level.w + sx];
  dist[queue[0]!] = 0;
  for (let qi = 0; qi < queue.length; qi++) {
    const cur = queue[qi]!;
    const cx = cur % level.w;
    const cy = (cur / level.w) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!isWalkable(level, nx, ny)) continue;
      const ni = ny * level.w + nx;
      if (dist[ni] !== -1) continue;
      dist[ni] = dist[cur]! + 1;
      queue.push(ni);
    }
  }
  return dist;
}

function overlaps(a: Room, b: Room, margin: number): boolean {
  return a.x < b.x + b.w + margin && a.x + a.w + margin > b.x && a.y < b.y + b.h + margin && a.y + a.h + margin > b.y;
}

function carveRoom(l: Level, r: Room, cell: Cell) {
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) l.cells[idx(l, x, y)] = cell;
}

function carveCorridor(l: Level, ax: number, ay: number, bx: number, by: number, rng: Rng) {
  const horizFirst = rng() < 0.5;
  const set = (x: number, y: number) => {
    if (l.cells[idx(l, x, y)] === Cell.Wall) l.cells[idx(l, x, y)] = Cell.Floor;
  };
  const hLine = (y: number, x0: number, x1: number) => { for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) set(x, y); };
  const vLine = (x: number, y0: number, y1: number) => { for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) set(x, y); };
  if (horizFirst) { hLine(ay, ax, bx); vLine(bx, ay, by); } else { vLine(ax, ay, by); hLine(by, ax, bx); }
}

/** How each part of the mine is dug. Counts are shapes attempted per floor. */
const SHAPES: Readonly<Record<Biome, { stalls: number; caverns: number; halls: number }>> = {
  timber_shafts: { stalls: 9, caverns: 0, halls: 1 }, // room-and-pillar workings: short side cuts off the roads
  seepage: { stalls: 2, caverns: 4, halls: 0 }, // water-eaten chambers of no particular shape
  sub_basalt: { stalls: 1, caverns: 0, halls: 4 }, // cut halls standing round a single pillar
  scribble_core: { stalls: 7, caverns: 1, halls: 3 }, // roads that circle back on themselves, and stubs that go nowhere
};

/**
 * Give the roads their biome's shape. Only ever digs (so nothing connected can be cut off), and never within a cell of a room,
 * so entrances stay narrow enough to lock and lift rooms stay as built. Runs on its own PRNG stream.
 */
function shapeBiome(l: Level): void {
  const rng = mulberry32((l.seed ^ 0x5ba9e5) >>> 0);
  const plan = SHAPES[biomeForFloor(l.floor)];
  const open = (x: number, y: number) => isWalkable(l, x, y);
  const keep = new Set<number>(); // rock that stays
  const diggable = (x: number, y: number) =>
    !keep.has(idx(l, x, y)) && x >= 1 && y >= 1 && x < l.w - 1 && y < l.h - 1 && !open(x, y) && !l.rooms.some((r) => x >= r.x - 1 && x <= r.x + r.w && y >= r.y - 1 && y <= r.y + r.h);
  const dig = (x: number, y: number) => { l.cells[idx(l, x, y)] = Cell.Floor; };
  const roads = () => {
    const out: Array<[number, number]> = [];
    for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) if (l.cells[idx(l, x, y)] === Cell.Floor) out.push([x, y]);
    return rngShuffle(rng, out);
  };

  // the two longest tight roads stay tight: something has to be able to catch you in them
  const runs: Array<{ n: number; sides: number[] }> = [];
  for (const across of [false, true]) for (let a = 1; a < l.h - 1; a++) {
    let sides: number[] = [], n = 0;
    for (let b = 1; b < l.w; b++) {
      const [x, y] = across ? [a, b] : [b, a], [dx, dy] = across ? [1, 0] : [0, 1];
      if (l.cells[idx(l, x, y)] === Cell.Floor && !open(x - dx, y - dy) && !open(x + dx, y + dy)) {
        n++; sides.push(idx(l, x - dx, y - dy), idx(l, x + dx, y + dy));
        continue;
      }
      if (n >= 6) runs.push({ n, sides });
      sides = []; n = 0;
    }
  }
  for (const r of runs.sort((a, b) => b.n - a.n).slice(0, 2)) for (const i of r.sides) keep.add(i);

  // and two patches of deep rock stay whole, so there is still somewhere to hide a sealed room behind a cracked wall
  const sites: number[][] = [];
  for (const [x, y] of roads()) for (const [dx, dy] of DIRS) {
    const cells: number[] = [];
    let solid = true;
    for (let i = 1; i <= 3 && solid; i++) for (let j = -1; j <= 2 && solid; j++) {
      const cx = x + dx * i + (dy ? j : 0), cy = y + dy * i + (dx ? j : 0);
      solid = cx >= 1 && cy >= 1 && cx < l.w - 1 && cy < l.h - 1 && !open(cx, cy);
      cells.push(solid ? idx(l, cx, cy) : -1);
    }
    if (solid) sites.push(cells);
  }
  for (const s of sites.slice(0, 2)) for (const i of s) keep.add(i);

  // halls: the eight cells round a standing pillar, where a road already brushes the ring
  const pillars: Array<[number, number]> = [];
  const centres: Array<[number, number]> = [];
  for (let y = 2; y < l.h - 2; y++) for (let x = 2; x < l.w - 2; x++) if (!open(x, y)) centres.push([x, y]);
  rngShuffle(rng, centres);
  for (const [x, y] of centres) {
    if (pillars.length >= plan.halls) break;
    if (pillars.some(([a, b]) => Math.abs(a - x) < 4 && Math.abs(b - y) < 4)) continue;
    const ring: Array<[number, number]> = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) ring.push([x + dx, y + dy]);
    const roadCells = ring.filter(([a, b]) => open(a, b)).length;
    if (roadCells < 2 || roadCells > 5 || !ring.every(([a, b]) => open(a, b) || diggable(a, b))) continue;
    for (const [a, b] of ring) dig(a, b);
    pillars.push([x, y]);
  }
  const besidePillar = (x: number, y: number) => pillars.some(([a, b]) => Math.abs(a - x) + Math.abs(b - y) === 1 || (a === x && b === y));

  // caverns: ragged blobs eaten out from a road
  let caverns = 0;
  for (const [sx, sy] of roads()) {
    if (caverns >= plan.caverns) break;
    const blob: Array<[number, number]> = [[sx, sy]];
    const want = rngInt(rng, 4, 7);
    let dug = 0;
    for (let t = 0; t < 40 && dug < want; t++) {
      const [bx, by] = blob[rngInt(rng, 0, blob.length - 1)]!;
      const [dx, dy] = DIRS[rngInt(rng, 0, 3)]!;
      const x = bx + dx, y = by + dy;
      if (!diggable(x, y) || besidePillar(x, y)) continue;
      dig(x, y); blob.push([x, y]); dug++;
    }
    if (dug >= 3) caverns++;
  }

  // stalls: one cell cut into solid rock off a road, a dead end with something to find in it
  let stalls = 0;
  for (const [x, y] of roads()) {
    if (stalls >= plan.stalls) break;
    for (const [dx, dy] of rngShuffle(rng, DIRS.slice())) {
      const nx = x + dx, ny = y + dy;
      if (!diggable(nx, ny) || besidePillar(nx, ny)) continue;
      // rock on every other side, corners included, so it stays a dead end
      let solid = true;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (i * dx + j * dy >= 0 && (i || j) && open(nx + i, ny + j)) solid = false;
      }
      if (!solid) continue;
      dig(nx, ny); stalls++;
      break;
    }
  }
}

/** The muster room: a 7x7 hall round the bottom lift. Only rock is opened, so every path stays as it was. */
function openHall(l: Level): void {
  const clamp = (v: number) => Math.max(1, Math.min(l.w - 8, v - 3));
  const hall = { x: clamp(l.exit.x), y: clamp(l.exit.y), w: 7, h: 7 };
  for (let y = hall.y; y < hall.y + hall.h; y++) for (let x = hall.x; x < hall.x + hall.w; x++) if (l.cells[idx(l, x, y)] === Cell.Wall) l.cells[idx(l, x, y)] = Cell.Floor;
  l.hall = hall;
}

const center = (r: Room) => ({ x: r.x + (r.w >> 1), y: r.y + (r.h >> 1) });

function attempt(floor: number, seed: number, rng: Rng): Level | null {
  const size = gridSizeForFloor(floor);
  const l: Level = {
    floor, seed, w: size, h: size, cells: new Uint8Array(size * size),
    rooms: [], spawn: { x: 0, y: 0 }, exit: { x: 0, y: 0 }, exitDistance: 0,
  };

  const tryPlace = (kind: Room["kind"], w: number, h: number): Room | null => {
    for (let t = 0; t < 60; t++) {
      const r: Room = { kind, w, h, x: rngInt(rng, 1, size - w - 1), y: rngInt(rng, 1, size - h - 1) };
      if (!l.rooms.some((o) => overlaps(r, o, 2))) { l.rooms.push(r); return r; }
    }
    return null;
  };

  const spawn = tryPlace("spawn", 2, 2);
  if (!spawn) return null;
  carveRoom(l, spawn, Cell.Spawn);

  const plan = ARENAS[floor];
  const arena = plan ? tryPlace("arena", plan[0]!.length, plan.length) : null;
  if (plan && !arena) return null;
  if (arena) carveRoom(l, arena, Cell.Floor);

  const lootCount = rngInt(rng, 3, 6);
  for (let i = 0; i < lootCount; i++) {
    const r = tryPlace("loot", rng() < 0.5 ? 2 : 2, rng() < 0.5 ? 2 : 3);
    if (r) carveRoom(l, r, Cell.Loot);
  }
  const alcoveCount = rngInt(rng, 2, 4);
  for (let i = 0; i < alcoveCount; i++) {
    const r = tryPlace("alcove", 1, 2);
    if (r) carveRoom(l, r, Cell.Alcove);
  }

  // Connect rooms: chain in shuffled order for a spanning tree, then add loops.
  const order = rngShuffle(rng, l.rooms.slice());
  const si = order.indexOf(spawn);
  [order[0], order[si]] = [order[si]!, order[0]!];
  for (let i = 1; i < order.length; i++) {
    const a = center(order[i - 1]!), b = center(order[i]!);
    carveCorridor(l, a.x, a.y, b.x, b.y, rng);
  }
  const extra = Math.max(1, Math.round(l.rooms.length * (0.2 + rng() * 0.1)));
  for (let i = 0; i < extra; i++) {
    const a = center(l.rooms[rngInt(rng, 0, l.rooms.length - 1)]!);
    const b = center(l.rooms[rngInt(rng, 0, l.rooms.length - 1)]!);
    carveCorridor(l, a.x, a.y, b.x, b.y, rng);
  }

  shapeBiome(l); // before the exit is picked, so it is the farthest point of the finished floor

  // pillars go in after the corridors, which would otherwise tunnel through them
  if (plan && arena) plan.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === "#") l.cells[idx(l, arena.x + x, arena.y + y)] = Cell.Wall; });

  // Exit: farthest reachable cell (by BFS) that fits a 3x3 stamp inside the border.
  const sc = center(spawn);
  l.spawn = sc;
  const dist = bfs(l, sc.x, sc.y);
  let best = -1, bx = 0, by = 0, bestClean = false;
  for (let y = 2; y < size - 2; y++) for (let x = 2; x < size - 2; x++) {
    const d = dist[idx(l, x, y)]!;
    if (d < 0) continue;
    const box: Room = { kind: "exit", x: x - 1, y: y - 1, w: 3, h: 3 };
    const clean = !l.rooms.some((o) => overlaps(box, o, 0));
    if ((clean && !bestClean) || (clean === bestClean && d > best)) { best = d; bx = x; by = y; bestClean = clean; }
  }
  if (best < 4) return null;
  const exitRoom: Room = { kind: "exit", x: bx - 1, y: by - 1, w: 3, h: 3 };
  carveRoom(l, exitRoom, Cell.Exit);
  l.rooms.push(exitRoom);
  l.exit = { x: bx, y: by };
  l.exitDistance = best;
  if (floor === CAMPAIGN_FLOORS) openHall(l);

  // Validate connectivity.
  const d2 = bfs(l, sc.x, sc.y);
  if (d2[idx(l, bx, by)]! < 0) return null;
  const loot = l.rooms.filter((r) => r.kind === "loot");
  if (loot.length < 3) return null;
  const reachable = loot.filter((r) => { const c = center(r); return d2[idx(l, c.x, c.y)]! >= 0; }).length;
  if (reachable / loot.length < 0.8) return null;
  return l;
}

/** Deterministic floor generation. Same (runSeed, floor) => identical level everywhere. */
export function generateLevel(runSeed: number, floor: number): Level {
  const base = floorSeed(runSeed, floor);
  for (let a = 0; a < 50; a++) {
    const s = (base + a * 104729) >>> 0;
    const lvl = attempt(floor, s, mulberry32(s));
    if (lvl) { decorateLevel(lvl); return lvl; }
  }
  throw new Error(`levelGen failed for runSeed=${runSeed} floor=${floor}`);
}

/**
 * Yaw (forward = -z at 0) with the longest clear view from a world position, so a player never starts a floor nose to a wall.
 * `solid` adds world-space blockers (doors, tall props). A few parallel rays keep slivers between posts from counting as a view.
 */
export function openViewYaw(level: Pick<Level, "w" | "h" | "cells">, x: number, z: number, solid: (x: number, z: number) => boolean = () => false): number {
  const N = 72, STEP = 0.15, MAX = 48;
  const clear: number[] = [];
  for (let i = 0; i < N; i++) {
    const yaw = (i / N) * Math.PI * 2, dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    let d = MAX;
    for (let side = -0.45; side <= 0.46; side += 0.15) { // spaced closer than a lift post is wide
      let t = 0;
      while (t < d) {
        const px = x + dx * (t + STEP) - dz * side, pz = z + dz * (t + STEP) + dx * side;
        if (!isWalkable(level, Math.floor(px / CELL_SIZE), Math.floor(pz / CELL_SIZE)) || solid(px, pz)) break;
        t += STEP;
      }
      d = Math.min(d, t);
    }
    clear.push(d);
  }
  // prefer the middle of a wide opening over a grazing line along one wall
  let best = 0, score = -1;
  for (let i = 0; i < N; i++) {
    let s = clear[i]! * 2;
    for (let k = 1; k <= 3; k++) s += Math.min(clear[i]!, clear[(i + k) % N]!) + Math.min(clear[i]!, clear[(i + N - k) % N]!);
    if (s > score) { score = s; best = i; }
  }
  return (best / N) * Math.PI * 2;
}

export function renderAscii(l: Level): string {
  const ch = ["#", ".", "S", "E", "L", "a"];
  const rows: string[] = [];
  for (let y = 0; y < l.h; y++) {
    let row = "";
    for (let x = 0; x < l.w; x++) row += ch[l.cells[idx(l, x, y)]!];
    rows.push(row);
  }
  return rows.join("\n");
}
