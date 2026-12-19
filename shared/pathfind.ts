import { CELL_SIZE } from "./constants";
import type { Level } from "./levelGen";
import { isWalkable } from "./levelGen";
import { LOCK_COLORS, type LockColor } from "./items";
import { hasLineOfSight } from "./movement";

/**
 * Deterministic guide-arrow pathfinding on the floor grid. Uses only STATIC level features the client already has
 * (walls, locked doors, hazards, flooded cells) plus what the caller knows right now (keys held, nearby barricades).
 * It never routes through secret rooms / cracked walls, so a route can never hint at them. No Math.random.
 */
export const BARRICADE_COST_PICKAXE = 8;
export const BARRICADE_COST_NO_PICKAXE = 40;
export const HAZARD_COST = 6;
export const FLOOD_COST = 1;

export interface GuideCtx {
  /** lock colours the party holds, or has already used on this floor (those doors are open) */
  keys?: ReadonlySet<string>;
  /** cell indices (cy * w + cx) of known runtime blockers (barricades, rubble) */
  blockers?: ReadonlySet<number>;
  hasPickaxe?: boolean;
  /** treat every locked door as open (used to find out WHICH lock is in the way) */
  ignoreLocks?: boolean;
}

export interface PathResult {
  /** cell indices from the start cell to the target cell, inclusive */
  cells: number[];
  cost: number;
  /** approximate walking distance in meters (cell centres, starting from the exact start position when given) */
  meters: number;
  /** colour of the first locked door on the route that the party holds no key for (only with ignoreLocks) */
  lockBlock?: LockColor;
}

/** Per-cell extra cost for the guide: 0 = free, Infinity = impassable. Cell is assumed walkable in the base grid. */
export function guideCostFn(level: Level, ctx: GuideCtx = {}): (cx: number, cy: number) => number {
  const f = level.features;
  const w = level.w;
  const door = new Map<number, LockColor>();
  const secret = new Set<number>();
  const hazard = new Set<number>();
  if (f) {
    for (const d of f.doors) door.set(d.cy * w + d.cx, d.lock);
    for (const s of f.secrets) {
      secret.add(s.cy * w + s.cx);
      const r = level.rooms[s.room];
      if (r) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) secret.add(y * w + x);
    }
    for (const h of f.hazards) hazard.add(h.cy * w + h.cx);
  }
  const bc = ctx.hasPickaxe === false ? BARRICADE_COST_NO_PICKAXE : BARRICADE_COST_PICKAXE;
  return (cx, cy) => {
    const i = cy * w + cx;
    if (secret.has(i)) return Infinity;
    let c = 0;
    const lock = door.get(i);
    if (lock !== undefined) { if (!ctx.ignoreLocks && !ctx.keys?.has(lock)) return Infinity; }
    else if (ctx.blockers?.has(i)) c += bc;
    if (hazard.has(i)) c += HAZARD_COST;
    if (f && f.flood[i] === 1) c += FLOOD_COST;
    return c;
  };
}

class MinHeap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p]! < key || (k[p] === key && v[p]! <= val)) break; k[i] = k[p]!; v[i] = v[p]!; i = p; }
    k[i] = key; v[i] = val;
  }
  pop(): number {
    const k = this.k, v = this.v; const top = v[0]!; const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && (k[c + 1]! < k[c]! || (k[c + 1] === k[c] && v[c + 1]! < v[c]!))) c++;
        if (lk < k[c]! || (lk === k[c] && lv <= v[c]!)) break;
        k[i] = k[c]!; v[i] = v[c]!; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

const DX = [1, -1, 0, 0], DY = [0, 0, 1, -1];

/** Dijkstra over 4-connected walkable cells; ties break on cell index so the result is deterministic. Null = unreachable. */
export function findPath(level: Level, sx: number, sy: number, tx: number, ty: number, cost?: (cx: number, cy: number) => number): PathResult | null {
  const { w, h } = level;
  if (!isWalkable(level, sx, sy) || !isWalkable(level, tx, ty)) return null;
  const n = w * h, s = sy * w + sx, t = ty * w + tx;
  const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
  const heap = new MinHeap();
  dist[s] = 0; heap.push(0, s);
  while (heap.size) {
    const cur = heap.pop();
    if (cur === t) break;
    const cx = cur % w, cy = (cur / w) | 0, dc = dist[cur]!;
    for (let d = 0; d < 4; d++) {
      const nx = cx + DX[d]!, ny = cy + DY[d]!;
      if (!isWalkable(level, nx, ny)) continue;
      const extra = cost ? cost(nx, ny) : 0;
      if (extra === Infinity) continue;
      const ni = ny * w + nx, nd = dc + 1 + extra;
      if (nd < dist[ni]!) { dist[ni] = nd; prev[ni] = cur; heap.push(nd, ni); }
    }
  }
  if (dist[t] === Infinity) return null;
  const cells: number[] = [];
  for (let c = t; c !== -1; c = prev[c]!) cells.push(c);
  cells.reverse();
  return { cells, cost: dist[t]!, meters: (cells.length - 1) * CELL_SIZE };
}

export interface GuideRoute {
  path: PathResult;
  /** the route goes to a key because a locked door blocks the way to the real target */
  viaKey?: { lock: LockColor; cx: number; cy: number };
}

/**
 * Route from a cell to a target cell. With doors closed and no way round, finds which lock is in the way and routes
 * to that lock's key instead (if the key spot is reachable). Null = no route at all (the caller falls back to a straight arrow).
 */
export function guideRoute(level: Level, from: [number, number], to: [number, number], ctx: GuideCtx = {}): GuideRoute | null {
  const direct = findPath(level, from[0], from[1], to[0], to[1], guideCostFn(level, ctx));
  if (direct) return { path: direct };
  if (ctx.ignoreLocks || !level.features) return null;
  const open = findPath(level, from[0], from[1], to[0], to[1], guideCostFn(level, { ...ctx, ignoreLocks: true }));
  if (!open) return null;
  const doorAt = new Map<number, LockColor>();
  for (const d of level.features.doors) doorAt.set(d.cy * level.w + d.cx, d.lock);
  let lock: LockColor | undefined;
  for (const c of open.cells) { const l = doorAt.get(c); if (l !== undefined && !ctx.keys?.has(l)) { lock = l; break; } }
  if (!lock) return null;
  const key = level.features.keys.find((k) => k.lock === lock);
  if (!key) return null;
  const kp = findPath(level, from[0], from[1], key.cx, key.cy, guideCostFn(level, ctx));
  if (!kp) return null;
  return { path: { ...kp, lockBlock: lock }, viaKey: { lock, cx: key.cx, cy: key.cy } };
}

export const lockIndex = (c: LockColor) => LOCK_COLORS.indexOf(c);

/** Distance along the route (meters) from the exact position, via cell centres of cells[1..]. */
export function routeMeters(cells: readonly number[], w: number, px: number, pz: number): number {
  let m = 0, x = px, z = pz;
  for (let i = 1; i < cells.length; i++) {
    const c = cells[i]!, cx = ((c % w) + 0.5) * CELL_SIZE, cz = (((c / w) | 0) + 0.5) * CELL_SIZE;
    m += Math.hypot(cx - x, cz - z); x = cx; z = cz;
  }
  return m;
}

/**
 * The point the arrow should aim at: `maxD`..`minD` meters ahead along the route, backed off until it is in line of sight
 * (so corners are cut smoothly but never through rock). Returns the world [x,z]; the last cell centre when the route is short.
 */
export function pathWaypoint(level: Level, cells: readonly number[], px: number, pz: number, minD = 4, maxD = 8): [number, number] {
  const w = level.w;
  const pts: Array<[number, number]> = [[px, pz]];
  for (let i = 1; i < cells.length; i++) { const c = cells[i]!; pts.push([((c % w) + 0.5) * CELL_SIZE, (((c / w) | 0) + 0.5) * CELL_SIZE]); }
  if (pts.length === 1) return [px, pz];
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = cum[cum.length - 1]!;
  const at = (d: number): [number, number] => {
    if (d >= total) return pts[pts.length - 1]!;
    let i = 1; while (cum[i]! < d) i++;
    const f = (d - cum[i - 1]!) / Math.max(1e-6, cum[i]! - cum[i - 1]!);
    return [pts[i - 1]![0] + (pts[i]![0] - pts[i - 1]![0]) * f, pts[i - 1]![1] + (pts[i]![1] - pts[i - 1]![1]) * f];
  };
  for (let d = Math.min(maxD, total); d >= Math.min(minD, total); d -= 1) {
    const p = at(d);
    if (hasLineOfSight(level, px, pz, p[0], p[1])) return p;
  }
  // corner too tight for any look-ahead in view: aim at the next cell centre on the route
  return pts[1]!;
}

/** Evenly spaced points along the route from the start cell centre, up to `maxLen` meters (floor breadcrumb dots). */
export function pathCrumbs(cells: readonly number[], w: number, spacing = 1.5, maxLen = 12): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let carry = 0, x = 0, z = 0;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i]!, cx = ((c % w) + 0.5) * CELL_SIZE, cz = (((c / w) | 0) + 0.5) * CELL_SIZE;
    if (i > 0) {
      const seg = Math.hypot(cx - x, cz - z);
      for (let d = spacing - carry; d <= seg; d += spacing) {
        const f = d / seg; out.push([x + (cx - x) * f, z + (cz - z) * f]);
        if (out.length * spacing > maxLen) return out;
      }
      carry = (carry + seg) % spacing;
    }
    x = cx; z = cz;
  }
  return out;
}
