/**
 * Den placement (P1): deterministic hiding places (lockers / ceiling vents / doorways) for the Occupant.
 * Both the client (renders ALL dens as props, so decoys leak nothing) and the server (arms a hidden subset) call computeDens.
 * Pure: seeded by level.seed only. No Math.random.
 */
import { Cell, bfs, type Level } from "./levelGen";
import { mulberry32, rngShuffle } from "./rng";

export type DenKind = "locker" | "vent" | "doorway";
export interface Den {
  id: number;
  kind: DenKind;
  cx: number;
  cy: number;
  /** yaw the door / grate faces (yaw 0 looks toward -Z, see movement.ts) */
  face: number;
  deadEnd: boolean;
}

export const DEN_MIN_SPACING = 5;
export const DEN_MIN_BFS = 6;
export const DEN_EXCLUDE_RADIUS = 3;
export const denCount = (floor: number): number => Math.min(8, 3 + Math.floor(floor / 3));

const DIRS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const yawToward = (dx: number, dy: number): number => Math.atan2(-dx, -dy);

const cache = new WeakMap<Level, Map<string, Den[]>>();

/**
 * @param exclude cells (e.g. trader / bench spots from generateFeatures) that dens must stay away from
 *                (within DEN_EXCLUDE_RADIUS cells); client and server must pass the same list.
 */
export function computeDens(level: Level, exclude?: ReadonlyArray<readonly [number, number]>): Den[] {
  const key = exclude && exclude.length ? exclude.map((e) => e[0] + "," + e[1]).join(";") : "";
  let byKey = cache.get(level);
  if (!byKey) { byKey = new Map(); cache.set(level, byKey); }
  const hit = byKey.get(key);
  if (hit) return hit;
  const dens = build(level, exclude ?? []);
  byKey.set(key, dens);
  return dens;
}

function build(level: Level, exclude: ReadonlyArray<readonly [number, number]>): Den[] {
  const { w, h, cells } = level;
  const rng = mulberry32((level.seed ^ 0xd3a5e1) >>> 0);
  const walk = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && cells[y * w + x] !== Cell.Wall;
  const fromSpawn = bfs(level, level.spawn.x, level.spawn.y);
  const fromExit = bfs(level, level.exit.x, level.exit.y);
  const feats = level.features;

  const secretRoomIdx = new Set<number>();
  level.rooms.forEach((r, i) => { if (r.kind === "secret") secretRoomIdx.add(i); });
  for (const s of feats?.secrets ?? []) secretRoomIdx.add(s.room);
  const inRect = (r: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
  const roomOf = (x: number, y: number): number => level.rooms.findIndex((r) => inRect(r, x, y));
  const blocked = new Set<number>();
  for (const s of feats?.secrets ?? []) blocked.add(s.cy * w + s.cx);
  for (const d of feats?.doors ?? []) blocked.add(d.cy * w + d.cx);
  for (const d of feats?.doorRooms ?? []) secretRoomIdx.add(d);

  const ok = (x: number, y: number): boolean => {
    const i = y * w + x;
    if (!walk(x, y) || blocked.has(i)) return false;
    const a = fromSpawn[i]!, b = fromExit[i]!;
    if (a < DEN_MIN_BFS || b < DEN_MIN_BFS) return false; // also rejects unreachable (-1)
    const c = cells[i];
    if (c === Cell.Spawn || c === Cell.Exit) return false;
    const ri = roomOf(x, y);
    if (ri >= 0 && secretRoomIdx.has(ri)) return false;
    for (const [ex, ey] of exclude) if (Math.hypot(ex - x, ey - y) <= DEN_EXCLUDE_RADIUS) return false;
    return true;
  };
  const nbrs = (x: number, y: number): Array<readonly [number, number]> => DIRS.filter(([dx, dy]) => walk(x + dx, y + dy));

  const lockers: Den[] = [], vents: Den[] = [], doors: Den[] = [];
  const mk = (kind: DenKind, cx: number, cy: number, face: number, deadEnd: boolean): Den => ({ id: 0, kind, cx, cy, face, deadEnd });

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!ok(x, y)) continue;
      const n = nbrs(x, y);
      const ri = roomOf(x, y);
      if (n.length === 1) {
        lockers.push(mk("locker", x, y, yawToward(n[0]![0], n[0]![1]), true));
      } else if (n.length === 2 && n[0]![0] === -n[1]![0] && n[0]![1] === -n[1]![1] && ri < 0) {
        const [a, b] = n as [readonly [number, number], readonly [number, number]];
        const ra = roomOf(x + a[0], y + a[1]), rb = roomOf(x + b[0], y + b[1]);
        const intoRoom = ra >= 0 && !secretRoomIdx.has(ra) ? a : rb >= 0 && !secretRoomIdx.has(rb) ? b : null;
        if (intoRoom) doors.push(mk("doorway", x, y, yawToward(intoRoom[0], intoRoom[1]), false));
        else vents.push(mk("vent", x, y, yawToward(a[0], a[1]), false));
      }
    }
  }
  // alcove rooms: one locker cell facing the opening
  level.rooms.forEach((r, i) => {
    if (r.kind !== "alcove" || secretRoomIdx.has(i)) return;
    let best: Den | null = null, bestScore = -1;
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (!ok(x, y)) continue;
        const out = nbrs(x, y).find(([dx, dy]) => !inRect(r, x + dx, y + dy));
        if (!out) continue;
        // prefer the cell furthest from the opening so the locker sits at the back
        const score = Math.abs(x - (x + out[0])) + Math.abs(y - (y + out[1])) + fromSpawn[y * w + x]! * 0.001;
        if (score > bestScore) { bestScore = score; best = mk("locker", x, y, yawToward(out[0], out[1]), nbrs(x, y).length === 1); }
      }
    }
    if (best) lockers.push(best);
  });

  rngShuffle(rng, lockers); rngShuffle(rng, vents); rngShuffle(rng, doors);
  const pools: Record<DenKind, Den[]> = { locker: lockers, vent: vents, doorway: doors };
  const order: DenKind[] = rngShuffle(rng, ["locker", "vent", "doorway"] as DenKind[]);
  const want = denCount(level.floor);
  const chosen: Den[] = [];
  const far = (d: Den) => chosen.every((c) => Math.hypot(c.cx - d.cx, c.cy - d.cy) >= DEN_MIN_SPACING);
  let progress = true;
  // round-robin across kinds for variety; kinds that run dry are skipped
  while (chosen.length < want && progress) {
    progress = false;
    for (const k of order) {
      if (chosen.length >= want) break;
      const pool = pools[k];
      while (pool.length) {
        const d = pool.pop()!;
        if (far(d)) { chosen.push(d); progress = true; break; }
      }
    }
  }
  chosen.sort((a, b) => a.cy * w + a.cx - (b.cy * w + b.cx));
  chosen.forEach((d, i) => { d.id = i; });
  return chosen;
}
