import { mulberry32, floorSeed, rngInt, rngShuffle, type Rng } from "./rng";
import { CELL_SIZE } from "./constants";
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
