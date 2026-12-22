import { CELL_SIZE, isWalkable, resolveCollision, type Level } from "@stratum/shared";

export type Blocked = (cx: number, cy: number) => boolean;

const DIRS4: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const cellCenter = (cx: number, cy: number): [number, number] => [(cx + 0.5) * CELL_SIZE, (cy + 0.5) * CELL_SIZE];

function open(level: Level, cx: number, cy: number, blocked?: Blocked): boolean {
  return isWalkable(level, cx, cy) && !(blocked && blocked(cx, cy));
}

export interface PathField {
  /** BFS distance in cells from the source; -1 unreachable. */
  dist: Int32Array;
  /** Parent cell index (towards source); -1 for the source / unreachable. */
  parent: Int32Array;
  sx: number; sy: number;
}

/** Full BFS flood from a source cell with parent pointers. Reusable for any enemy needing "nearest of N targets". */
export function floodFrom(level: Level, sx: number, sy: number, blocked?: Blocked): PathField {
  const n = level.w * level.h;
  const dist = new Int32Array(n).fill(-1);
  const parent = new Int32Array(n).fill(-1);
  if (!isWalkable(level, sx, sy)) return { dist, parent, sx, sy };
  const queue: number[] = [sy * level.w + sx];
  dist[queue[0]!] = 0;
  for (let qi = 0; qi < queue.length; qi++) {
    const cur = queue[qi]!;
    const cx = cur % level.w, cy = (cur / level.w) | 0;
    for (const [dx, dy] of DIRS4) {
      const nx = cx + dx, ny = cy + dy;
      if (!open(level, nx, ny, blocked)) continue;
      const ni = ny * level.w + nx;
      if (dist[ni] !== -1) continue;
      dist[ni] = dist[cur]! + 1;
      parent[ni] = cur;
      queue.push(ni);
    }
  }
  return { dist, parent, sx, sy };
}

/** Path of cell coordinates from the flood source to (tx,ty), inclusive of both; empty if unreachable. */
export function pathFromField(level: Level, field: PathField, tx: number, ty: number): Array<[number, number]> {
  let cur = ty * level.w + tx;
  if (tx < 0 || ty < 0 || tx >= level.w || ty >= level.h || field.dist[cur]! < 0) return [];
  const out: Array<[number, number]> = [];
  while (cur !== -1) {
    out.push([cur % level.w, (cur / level.w) | 0]);
    cur = field.parent[cur]!;
  }
  return out.reverse();
}

/** A* (4-neighbour, Manhattan heuristic). Returns cells from start to goal inclusive; [] if no path. */
export function findPath(level: Level, sx: number, sy: number, gx: number, gy: number, blocked?: Blocked): Array<[number, number]> {
  if (!open(level, gx, gy, blocked) || !isWalkable(level, sx, sy)) return [];
  const w = level.w;
  const n = w * level.h;
  const g = new Float32Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const start = sy * w + sx, goal = gy * w + gx;
  g[start] = 0;
  // Small binary-heap-free open list: grids are <= 24x24 so a linear scan is cheap.
  const openList: number[] = [start];
  const h = (i: number) => Math.abs((i % w) - gx) + Math.abs(((i / w) | 0) - gy);
  while (openList.length) {
    let bi = 0;
    for (let i = 1; i < openList.length; i++) if (g[openList[i]!]! + h(openList[i]!) < g[openList[bi]!]! + h(openList[bi]!)) bi = i;
    const cur = openList[bi]!;
    openList[bi] = openList[openList.length - 1]!;
    openList.pop();
    if (cur === goal) {
      const out: Array<[number, number]> = [];
      let c = cur;
      while (c !== -1) { out.push([c % w, (c / w) | 0]); c = came[c]!; }
      return out.reverse();
    }
    closed[cur] = 1;
    const cx = cur % w, cy = (cur / w) | 0;
    for (const [dx, dy] of DIRS4) {
      const nx = cx + dx, ny = cy + dy;
      if (!open(level, nx, ny, blocked)) continue;
      const ni = ny * w + nx;
      if (closed[ni]) continue;
      const ng = g[cur]! + 1;
      if (ng < g[ni]!) {
        g[ni] = ng; came[ni] = cur;
        if (!openList.includes(ni)) openList.push(ni);
      }
    }
  }
  return [];
}

/** Cheap wall-aware reachability helper: walkable cells within `radiusCells` BFS steps. */
export function cellsWithin(level: Level, sx: number, sy: number, radiusCells: number, blocked?: Blocked): Array<[number, number]> {
  const f = floodFrom(level, sx, sy, blocked);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < f.dist.length; i++) if (f.dist[i]! >= 0 && f.dist[i]! <= radiusCells) out.push([i % level.w, (i / level.w) | 0]);
  return out;
}

const FINE = 0.5, REACH = 20; // metres per step, steps searched each way (10 m)

/**
 * Points leading a body of radius `r` from (x,z) towards (gx,gz) through the solid things the cell grid does not know about (a table and a
 * cart across one passage, a waypoint under a vault). Searches a small fine grid round the walker and returns the way to the reachable spot
 * nearest the target; [] if nowhere is nearer. Only for walkers that are stuck: it costs a few thousand collision tests.
 */
export function localRoute(level: Level, x: number, z: number, gx: number, gz: number, r: number, blocked?: Blocked): Array<[number, number]> {
  const W = REACH * 2 + 1, from = new Int32Array(W * W).fill(-1), start = REACH * W + REACH;
  const at = (i: number): [number, number] => [x + ((i % W) - REACH) * FINE, z + (((i / W) | 0) - REACH) * FINE];
  const free = (px: number, pz: number) => { const [a, b] = resolveCollision(level, px, pz, r, blocked); return Math.abs(a - px) + Math.abs(b - pz) < 0.03; };
  const queue = [start];
  from[start] = start;
  let best = start, bestD = Math.hypot(gx - x, gz - z);
  for (let q = 0; q < queue.length && bestD > 0.75; q++) {
    const cur = queue[q]!, cx = cur % W, cy = (cur / W) | 0;
    for (const [dx, dy] of DIRS4) {
      const nx = cx + dx, ny = cy + dy, n = ny * W + nx;
      if (nx < 0 || ny < 0 || nx >= W || ny >= W || from[n] !== -1) continue;
      const [px, pz] = at(n);
      if (!free(px, pz)) continue;
      from[n] = cur; queue.push(n);
      const d = Math.hypot(gx - px, gz - pz);
      if (d < bestD) { bestD = d; best = n; }
    }
  }
  const out: Array<[number, number]> = [];
  for (let i = best; i !== start; i = from[i]!) out.push(at(i));
  return out.reverse();
}
