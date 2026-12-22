/**
 * Pure maths for the tunnel shell (no THREE): rock relief that stays watertight, and baked ambient occlusion plus large-scale
 * tone variation. Everything is a function of world position, so neighbouring cells always agree and no seams show.
 * Visual only: relief goes INTO the rock (away from the room), so collision and wall-mounted things are unaffected.
 */
export interface ShellGrid {
  cellSize: number;
  height: number;
  walkable(cx: number, cy: number): boolean;
}

const smooth = (t: number) => { const c = t < 0 ? 0 : t > 1 ? 1 : t; return c * c * (3 - 2 * c); };

function lattice(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** 3D value noise, 0..1. */
export function noise3(x: number, y: number, z: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const tx = smooth(x - x0), ty = smooth(y - y0), tz = smooth(z - z0);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const plane = (zz: number) => l(l(lattice(x0, y0, zz), lattice(x0 + 1, y0, zz), tx), l(lattice(x0, y0 + 1, zz), lattice(x0 + 1, y0 + 1, zz), tx), ty);
  return l(plane(z0), plane(z0 + 1), tz);
}

/** Distance (m, capped at 4) from a floor-plan point to the nearest solid cell. */
export function wallDistance(g: ShellGrid, x: number, z: number): number {
  const C = g.cellSize, cx = Math.floor(x / C), cy = Math.floor(z / C);
  let best = C;
  for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
    if (g.walkable(i, j)) continue;
    const dx = Math.max(i * C - x, 0, x - (i + 1) * C), dz = Math.max(j * C - z, 0, z - (j + 1) * C);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}

/** One wall face, described by its cell and side (0=N 1=S 2=W 3=E). `t` runs 0..1 along the face in the mesh's u direction. */
export interface WallSpan { cx: number; cy: number; side: number }
const SIDE_N: readonly (readonly [number, number])[] = [[0, -1], [0, 1], [-1, 0], [1, 0]];
const SIDE_U: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, -1], [0, 1]];

export type EndKind = "straight" | "inner" | "outer";
/** What the wall does past an end of this face (dir -1 = start, +1 = end). */
export function wallEnd(g: ShellGrid, f: WallSpan, dir: -1 | 1): EndKind {
  const [ux, uy] = SIDE_U[f.side]!, [nx, ny] = SIDE_N[f.side]!;
  const ax = f.cx + ux * dir, ay = f.cy + uy * dir;
  if (!g.walkable(ax, ay)) return "inner";
  return g.walkable(ax + nx, ay + ny) ? "outer" : "straight";
}

/** How far (m) a wall vertex sinks into the rock. Zero along floor, roof and corners so the shell never opens up. */
export function wallRelief(g: ShellGrid, x: number, y: number, z: number, t: number, start: EndKind, end: EndKind, amp: number): number {
  if (!amp) return 0;
  const pin = smooth(Math.min(y, g.height - y) / 0.7)
    * (start === "straight" ? 1 : smooth((t * g.cellSize) / 0.9))
    * (end === "straight" ? 1 : smooth(((1 - t) * g.cellSize) / 0.9));
  // rounded masses plus horizontal ledges
  const n = noise3(x * 0.8, y * 1.1, z * 0.8) * 0.75 + noise3(x * 1.9 + 7, y * 3.2, z * 1.9) * 0.35;
  return amp * pin * Math.min(1, n);
}

/** How high the rough rock roof is raised above the flat ceiling plane at a floor-plan point. Hanging things must reach it. */
export function ceilingLift(g: ShellGrid, biome: string, x: number, z: number): number {
  const rough = biome === "sub_basalt" ? 0.02 : biome === "timber_shafts" ? 0.14 : 0.34;
  return noise3(x * 0.9, 0, z * 0.9) * rough * Math.min(1, wallDistance(g, x, z) / 0.9);
}

/** Slow light/dark patches, so a tiled material never reads as a repeat. */
export function macroTone(x: number, y: number, z: number): number {
  const big = noise3(x * 0.21 + 11, y * 0.3, z * 0.21), mid = noise3(x * 0.6, y * 0.7 + 5, z * 0.6);
  return 0.7 + big * 0.5 + mid * 0.22;
}

/** Baked occlusion for a wall point: the foot, the roof line and inside corners fall into shadow. */
export function wallShade(g: ShellGrid, x: number, y: number, z: number, t: number, start: EndKind, end: EndKind): number {
  let s = (1 - 0.6 * Math.exp(-y / 0.4)) * (1 - 0.45 * Math.exp(-(g.height - y) / 0.45));
  if (start === "inner") s *= 1 - 0.45 * Math.exp(-(t * g.cellSize) / 0.45);
  if (end === "inner") s *= 1 - 0.45 * Math.exp(-((1 - t) * g.cellSize) / 0.45);
  return s * macroTone(x, y, z);
}

/** Baked occlusion for a floor or ceiling point. */
export function flatShade(g: ShellGrid, x: number, y: number, z: number): number {
  return (1 - 0.55 * Math.exp(-wallDistance(g, x, z) / 0.55)) * macroTone(x, y, z);
}

/**
 * Smooth vertex normals shared by every vertex at the same spot with the same orientation, across separate meshes, so chunk and
 * cell borders do not crease. `keys[i]` identifies the spot+orientation of vertex i in `positions`.
 */
export function weldedNormals(meshes: { positions: number[]; index: number[]; keys: string[]; normals: number[] }[]): void {
  const sum = new Map<string, [number, number, number]>();
  for (const m of meshes) {
    const p = m.positions;
    for (let t = 0; t < m.index.length; t += 3) {
      const a = m.index[t]! * 3, b = m.index[t + 1]! * 3, c = m.index[t + 2]! * 3;
      const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
      const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (let k = 0; k < 3; k++) {
        const key = m.keys[m.index[t + k]!]!;
        let s = sum.get(key);
        if (!s) sum.set(key, (s = [0, 0, 0]));
        s[0] += nx; s[1] += ny; s[2] += nz;
      }
    }
  }
  for (const m of meshes) m.keys.forEach((key, i) => {
    const s = sum.get(key);
    if (!s) return;
    const len = Math.hypot(s[0], s[1], s[2]) || 1;
    m.normals[i * 3] = s[0] / len; m.normals[i * 3 + 1] = s[1] / len; m.normals[i * 3 + 2] = s[2] / len;
  });
}
