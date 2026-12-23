// Keeps a drawn monster out of walls and props. The server only knows a small collision circle; meshes are far wider, and the
// renderer also holds melee monsters off the lens. This fits the drawn footprint into the world, shrinking it only if it cannot fit.
import { CELL_SIZE } from "../../../shared/constants";
import { Cell, type Level } from "../../../shared/levelGen";
import { propCollidersAt, type PropCollider } from "../../../shared/props";
import type { ModelId } from "./monsterModelPlan";

export interface World { level: Level; blocked?: (cx: number, cy: number) => boolean }
/** Local footprint, metres: [minX, maxX, minZ, maxZ]. Front is -Z. */
export type Foot = [number, number, number, number];

/** Measured from the .glb files over every frame of each clip (standing clips; `*` covers the rest). */
const F: Partial<Record<ModelId, Record<string, Foot>>> = {
  alpha_spiral: { "*": [-0.73, 0.78, -1.4, 1.22], death: [-1.25, 0.92, -1.4, 1.48], howl: [-0.69, 0.71, -1.4, 1.22], run: [-0.75, 0.78, -1.34, 1.62], stagger: [-0.75, 0.69, -1.34, 1.22], strike: [-0.79, 0.79, -2.27, 1.78], tell: [-0.79, 0.79, -1.4, 1.78] },
  eye_cluster: { "*": [-0.94, 0.97, -0.34, 0.3], emerge: [-0.94, 0.97, -0.32, 0.46], death: [-0.94, 0.97, -0.32, 0.76] },
  foreman: { "*": [-1.01, 1.02, -0.96, 1.22], walk: [-1.12, 1.11, -1.5, 1.15], run: [-1.1, 1.08, -1.58, 1.05], roar: [-2.54, 2.63, -0.96, 1.43], stagger: [-1.46, 1.49, -1.37, 1.26], tell: [-1.12, 2.86, -2.35, 2.16], strike: [-1.75, 2.78, -3.28, 2.16] },
  grinning_man: { "*": [-0.68, 0.68, -0.66, 0.46], run: [-0.68, 0.68, -0.89, 0.46], freeze: [-0.68, 0.6, -0.87, 0.46], peek: [-1.17, 0.64, -0.57, 0.46], strike: [-0.76, 0.76, -1.51, 0.46], death: [-0.71, 0.81, -0.73, 0.46] },
  hollow_miner: { "*": [-0.48, 0.54, -0.61, 0.51], death: [-0.44, 0.51, -0.33, 2.07], stagger: [-0.63, 0.63, -0.7, 0.48], strike: [-0.5, 0.51, -1.4, 0.23], tell: [-0.52, 0.52, -1.05, 0.23], unmask: [-0.52, 0.52, -1.05, 0.23] },
  lamp_eater: { "*": [-0.66, 0.66, -0.98, 0.98], inhale: [-0.75, 0.74, -0.8, 0.82], tell: [-0.75, 0.74, -0.8, 0.82], snuff: [-0.63, 0.61, -1.7, 0.82], strike: [-0.62, 0.61, -1.56, 0.82], death: [-1.03, 0.97, -0.94, 0.82] },
  matron_static: { "*": [-0.99, 1, -1.08, 0.77], howl: [-2.12, 2.11, -0.6, 0.92], stagger: [-1.18, 1.5, -1.57, 1], tell: [-2.17, 2.17, -0.7, 0.94], strike: [-1.7, 1.7, -2.86, 0.92], death: [-1.7, 0.83, -3.23, 1.62] },
  mimic: { "*": [-0.8, 0.8, -0.94, 0.98], drop: [-0.8, 1.24, -0.79, 0.82], tell: [-0.94, 0.94, -0.77, 0.86], strike: [-0.94, 0.94, -1.26, 0.86] },
  occupant: { "*": [-0.44, 0.44, -0.74, 0.39], stagger: [-0.51, 0.54, -1.26, 0.63], jolt: [-0.44, 0.44, -2.58, 0.39], retreat: [-0.44, 0.44, -1.8, 0.39] },
  scrivener: { "*": [-0.53, 0.6, -0.85, 0.71], death: [-0.63, 0.84, -0.76, 0.67], stagger: [-0.57, 0.58, -0.63, 0.8], strike: [-0.66, 0.68, -1.08, 0.7], tell: [-0.67, 0.75, -1.14, 0.73], write_floor: [-0.67, 0.75, -1.14, 0.73], write_wall: [-0.46, 0.6, -1.19, 0.7] },
  shadow_tall: { "*": [-0.43, 0.43, -0.58, 0.45], peek: [-0.86, 1.09, -1.21, 0.37], retreat: [-0.43, 0.43, -0.85, 0.55], stagger: [-0.92, 0.92, -1.35, 0.67], tell: [-0.49, 0.5, -1.38, 0.44], strike: [-0.49, 0.49, -2.52, 0.38], death: [-1.04, 1.07, -1.19, 0.41] },
  shadowcaster: { "*": [-0.5, 0.5, -0.82, 0.7], lens_break: [-0.57, 0.46, -0.82, 0.49], strike: [-0.48, 0.46, -1.2, 0.47], death: [-0.73, 0.73, -0.73, 1.75] },
  spiral_hound: { "*": [-0.52, 0.56, -1, 0.87], death: [-0.89, 0.6, -1, 1.05], howl: [-0.52, 0.47, -1, 0.87], run: [-0.53, 0.56, -0.96, 1.16], stagger: [-0.55, 0.47, -0.96, 0.87], strike: [-0.56, 0.56, -1.62, 1.27], tell: [-0.56, 0.56, -1, 1.27] },
  static_husk: { "*": [-0.71, 0.71, -0.77, 0.56], howl: [-1.51, 1.51, -0.43, 0.56], stagger: [-0.84, 1.07, -1.12, 0.72], tell: [-1.55, 1.55, -0.5, 0.67], strike: [-1.21, 1.21, -2.04, 0.66], death: [-1.21, 0.59, -2.31, 1.16] },
  surveyor: { "*": [-0.56, 0.56, -0.83, 0.88], align: [-0.68, 0.81, -0.62, 0.87], stagger: [-0.66, 0.68, -0.83, 0.88], tell: [-0.56, 0.56, -1.24, 1.09], strike: [-0.56, 0.56, -6.12, 1.08], thrust: [-0.56, 0.56, -6.12, 1.08], death: [-0.97, 0.97, -1.29, 1.14] },
  tessellate: { "*": [-0.88, 0.93, -0.97, 0.97], folded: [-1.34, 1.32, -0.37, 0.18], mirror_step_R: [-1.05, 1.08, -0.71, 0.71], tell: [-1.08, 1.02, -0.94, 0.8], strike: [-0.86, 0.86, -1.66, 0.8], unfold: [-1.73, 1.32, -1.01, 0.88], death: [-1.67, 1.26, -1.4, 1.29] },
  tick_heap: { "*": [-0.62, 0.65, -0.7, 0.66], strike: [-0.51, 0.52, -1.55, 0.51], death: [-0.85, 0.79, -0.93, 0.94] },
  weight: { "*": [-1.09, 1.09, -1.04, 1.04], death: [-1.21, 1.2, -1.14, 1.13] },
};
export const footOf = (id: ModelId, clip: string): Foot | undefined => F[id]?.[clip] ?? F[id]?.["*"];

/** Gap left for trim, pipes and posters that stand proud of the wall face. */
const SKIN = 0.1;
const STEP = 0.2, MIN_FIT = 0.3;

interface Box { x: number; z: number; hx: number; hz: number; cell: boolean; ix: number; iy: number }
const solid = (w: World, ix: number, iy: number) =>
  ix < 0 || iy < 0 || ix >= w.level.w || iy >= w.level.h || w.level.cells[iy * w.level.w + ix] === Cell.Wall || !!w.blocked?.(ix, iy);

function boxesNear(w: World, x: number, z: number, reach: number): Box[] {
  const out: Box[] = [], seen = new Set<PropCollider>();
  for (let iy = Math.floor((z - reach) / CELL_SIZE); iy <= Math.floor((z + reach) / CELL_SIZE); iy++)
    for (let ix = Math.floor((x - reach) / CELL_SIZE); ix <= Math.floor((x + reach) / CELL_SIZE); ix++) {
      if (solid(w, ix, iy)) out.push({ x: (ix + 0.5) * CELL_SIZE, z: (iy + 0.5) * CELL_SIZE, hx: CELL_SIZE / 2, hz: CELL_SIZE / 2, cell: true, ix, iy });
      for (const p of propCollidersAt(w.level, ix, iy) ?? []) {
        if (seen.has(p)) continue;
        seen.add(p);
        out.push({ x: p.cx, z: p.cz, hx: p.kind === "circle" ? p.r : p.hx, hz: p.kind === "circle" ? p.r : p.hz, cell: false, ix, iy });
      }
    }
  return out;
}

/** Smallest move that takes the footprint (centre `px,pz`, facing `yaw`) out of one box, or null if they do not overlap. */
function pushOut(w: World, b: Box, px: number, pz: number, yaw: number, f: Foot): [number, number] | null {
  const c = Math.cos(yaw), s = Math.sin(yaw), lx = (f[0] + f[1]) / 2, lz = (f[2] + f[3]) / 2, ex = (f[1] - f[0]) / 2 + SKIN, ez = (f[3] - f[2]) / 2 + SKIN;
  const dx = px + lx * c + lz * s - b.x, dz = pz - lx * s + lz * c - b.z;
  let best: [number, number] | null = null, bd = Infinity;
  for (const [ax, az] of [[1, 0], [0, 1], [c, -s], [s, c]] as const) {
    const r = ex * Math.abs(ax * c - az * s) + ez * Math.abs(ax * s + az * c) + b.hx * Math.abs(ax) + b.hz * Math.abs(az), d = dx * ax + dz * az;
    if (Math.abs(d) >= r - 1e-6) return null; // a separating axis: no overlap
    for (const sign of [1, -1]) {
      const m = r - sign * d, nx = ax * sign, nz = az * sign;
      // never push out through a face that is covered by the next wall cell
      if (b.cell && ((Math.abs(nx) > 0.5 && solid(w, b.ix + Math.sign(nx), b.iy)) || (Math.abs(nz) > 0.5 && solid(w, b.ix, b.iy + Math.sign(nz))))) continue;
      if (m < bd) { bd = m; best = [nx * m, nz * m]; }
    }
  }
  return best;
}

/** Move a footprint clear of everything near it; null when it is wedged and cannot get clear. */
function settle(w: World, x: number, z: number, yaw: number, f: Foot, boxes: Box[]): [number, number] | null {
  for (let pass = 0; pass < 12; pass++) {
    let hit = false;
    for (const b of boxes) {
      const m = pushOut(w, b, x, z, yaw, f);
      if (m && Math.hypot(m[0], m[1]) > 0.004) { x += m[0] * 1.01; z += m[1] * 1.01; hit = true; }
    }
    if (!hit) return [x, z];
  }
  return null;
}

/** The pushes ping-pong in a tight corner: look for the nearest clear spot that is in sight of the server position. */
function search(w: World, x: number, z: number, yaw: number, f: Foot, boxes: Box[], far: number): [number, number] | null {
  for (let r = 0.2; r <= far; r += 0.2)
    for (let i = 0; i < 16; i++) {
      const qx = x + Math.cos(i * Math.PI / 8) * r, qz = z + Math.sin(i * Math.PI / 8) * r;
      if (boxes.some((b) => pushOut(w, b, qx, qz, yaw, f))) continue;
      if ([0.25, 0.5, 0.75, 1].some((t) => solid(w, Math.floor((x + (qx - x) * t) / CELL_SIZE), Math.floor((z + (qz - z) * t) / CELL_SIZE)))) continue;
      return [qx, qz];
    }
  return null;
}

/**
 * Where to draw a footprint that stands at `from` (the server position) and would like to be drawn at `to`.
 * It walks from one to the other, sliding along whatever it meets, so it never comes out on the far side of a wall.
 * `scale` is below 1 only where the body is too wide for the space.
 */
export function fitMonster(w: World, from: [number, number], to: [number, number], yaw: number, foot: Foot): { x: number; z: number; scale: number } {
  const dist = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const reach = Math.max(dist, 8.5) + Math.max(...foot.map(Math.abs)) * 1.5 + 1;
  const boxes = boxesNear(w, from[0], from[1], reach);
  for (let scale = 1; ; scale *= 0.85) {
    const f = foot.map((v) => v * scale) as Foot;
    const far = scale < 0.4 ? 8 : scale < 0.6 ? 3.2 : 1.6; // a body shrinks before it is moved far from where it really is
    const off = (q: [number, number] | null) => !q || Math.hypot(q[0] - from[0], q[1] - from[1]) > far;
    let p = settle(w, from[0], from[1], yaw, f, boxes);
    if (off(p)) p = search(w, from[0], from[1], yaw, f, boxes, far);
    if (p) {
      const n = Math.ceil(dist / STEP);
      for (let i = 0; i < n; i++) {
        const q: [number, number] | null = settle(w, p![0] + (to[0] - from[0]) / n, p![1] + (to[1] - from[1]) / n, yaw, f, boxes);
        if (!q || Math.hypot(q[0] - p![0], q[1] - p![1]) > STEP * 2) break;
        p = q;
      }
      return { x: p![0], z: p![1], scale };
    }
    if (scale < MIN_FIT) return { x: from[0], z: from[1], scale };
  }
}

/** Test helper: how far a footprint sits inside walls or props (0 = clear, ignoring the skin). */
export function footOverlap(w: World, x: number, z: number, yaw: number, foot: Foot): number {
  let worst = 0;
  for (const b of boxesNear(w, x, z, Math.max(...foot.map(Math.abs)) * 1.5 + 1)) {
    const m = pushOut(w, b, x, z, yaw, foot);
    if (m) worst = Math.max(worst, Math.hypot(m[0], m[1]) - SKIN);
  }
  return worst;
}
