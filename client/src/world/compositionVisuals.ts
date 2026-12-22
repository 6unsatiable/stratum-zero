/**
 * The composed places of a floor (placement: shared/composition.ts). Solid parts batch into the floor's existing materials;
 * every glow (bulbs, halos, falling light) is one additive, vertex-coloured mesh for the whole floor. No collision.
 */
import * as THREE from "three";
import { CELL_SIZE, planComposition, type Biome, type Level, type Vec3 } from "@stratum/shared";
import type { Face } from "./horrorDressing";

const C = CELL_SIZE;

export interface ComposeCtx {
  level: Level;
  biome: Biome;
  H: number;
  faceCenter(f: Face, inset?: number): { p: Vec3; n: Vec3; u: Vec3 };
  box(key: "timber" | "dark" | "rust" | "hazard" | "chalk" | "plate", pos: Vec3, size: Vec3, rot?: Vec3): void;
  lamp(pos: Vec3, color: number, intensity: number, distance: number, flick?: (t: number) => number): void;
}

const LIGHT: Record<Biome, { vista: number; lantern: number; shaft: number }> = {
  timber_shafts: { vista: 0xff8a2a, lantern: 0xffb04a, shaft: 0x8fa6c8 },
  seepage: { vista: 0x38e8a8, lantern: 0x8fffd0, shaft: 0x6fb8d0 },
  sub_basalt: { vista: 0xff2a1c, lantern: 0xffc060, shaft: 0x9ab0e8 },
  scribble_core: { vista: 0xc8ccff, lantern: 0xf0e8d0, shaft: 0xd8d8ff },
};

export function composeFloor(ctx: ComposeCtx): THREE.Mesh | null {
  const { level, biome, H, faceCenter, box, lamp } = ctx;
  const plan = planComposition(level, biome);
  const light = LIGHT[biome];
  const pos: number[] = [], col: number[] = [];
  const tmp = new THREE.Color();

  const tri = (pts: Vec3[], color: number, gains: number[]) => {
    for (let i = 0; i < 3; i++) {
      pos.push(...pts[i]!);
      tmp.setHex(color).multiplyScalar(gains[i]!);
      col.push(tmp.r, tmp.g, tmp.b);
    }
  };
  /** a four-cornered glow, corners in order, each with its own strength */
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: number, g: [number, number, number, number]) => {
    tri([a, b, c], color, [g[0], g[1], g[2]]);
    tri([a, c, d], color, [g[0], g[2], g[3]]);
  };
  /** soft round halo in the plane of u and v */
  const halo = (o: Vec3, u: Vec3, v: Vec3, ru: number, rv: number, color: number, gain: number) => {
    const at = (i: number): Vec3 => {
      const a = (i / 12) * Math.PI * 2, s = Math.cos(a) * ru, t = Math.sin(a) * rv;
      return [o[0] + u[0] * s + v[0] * t, o[1] + u[1] * s + v[1] * t, o[2] + u[2] * s + v[2] * t];
    };
    for (let i = 0; i < 12; i++) tri([o, at(i), at(i + 1)], color, [gain, 0, 0]);
  };
  const flame = (phase: number) => (t: number) => 0.82 + 0.18 * Math.sin(t * 8.3 + phase) * Math.sin(t * 2.1 + phase);

  /** wall-local drawing: s along the face, y up, out off the wall */
  const wall = (f: Face) => {
    const fc = faceCenter(f, 0);
    const alongX = f.side < 2;
    const at = (s: number, y: number, out: number): Vec3 => [fc.p[0] + fc.u[0] * s + fc.n[0] * out, y, fc.p[2] + fc.u[2] * s + fc.n[2] * out];
    return {
      at, u: fc.u, n: fc.n,
      block: (key: Parameters<ComposeCtx["box"]>[0], s: number, y: number, out: number, w: number, h: number, d: number, tilt = 0) =>
        box(key, at(s, y, out), alongX ? [w, h, d] : [d, h, w], alongX ? [0, 0, tilt] : [tilt, 0, 0]),
      glowRect: (s: number, y: number, out: number, w: number, h: number, color: number, gain: number) =>
        quad(at(s - w / 2, y - h / 2, out), at(s + w / 2, y - h / 2, out), at(s + w / 2, y + h / 2, out), at(s - w / 2, y + h / 2, out), color, [gain, gain, gain, gain]),
      halo: (s: number, y: number, out: number, ru: number, rv: number, color: number, gain: number) => halo(at(s, y, out), fc.u, [0, 1, 0], ru, rv, color, gain),
    };
  };

  // ── the end of a long sightline: a way that goes on, but not for you ──
  plan.vistas.forEach((f, i) => {
    const w = wall(f);
    const c = light.vista;
    if (biome === "timber_shafts") { // a boarded adit under a lamp, something still lit behind the boards
      w.block("dark", 0, 1.35, 0.02, 2.2, 2.7, 0.04);
      w.glowRect(0, 1.2, 0.05, 1.9, 2.2, c, 0.07);
      for (const s of [-1.18, 1.18]) w.block("timber", s, 1.4, 0.1, 0.26, 2.8, 0.2);
      w.block("timber", 0, 2.88, 0.12, 2.9, 0.3, 0.24);
      w.block("timber", -0.05, 0.75, 0.13, 2.5, 0.22, 0.07, 0.11);
      w.block("timber", 0.04, 1.5, 0.15, 2.5, 0.2, 0.07, -0.17);
      w.block("timber", 0, 2.2, 0.13, 2.45, 0.18, 0.07, 0.05);
      w.glowRect(0, 2.6, 0.28, 0.2, 0.24, c, 1);
      w.halo(0, 2.5, 0.27, 1.5, 0.95, c, 0.3);
    } else if (biome === "seepage") { // an outflow grate, glowing from deep behind
      w.block("dark", 0, 1.45, 0.02, 2, 2.2, 0.04);
      w.halo(0, 1.3, 0.05, 1, 1.1, c, 0.5);
      for (let k = -4; k <= 4; k++) w.block("rust", k * 0.23, 1.45, 0.1, 0.06, 2.25, 0.06);
      for (const y of [0.32, 2.58]) w.block("rust", 0, y, 0.1, 2.2, 0.16, 0.16);
      w.block("rust", 0.1, 1.7, 0.14, 2.1, 0.08, 0.05, 0.08);
      w.halo(0, 0.04, 0.5, 1.4, 0.04, c, 0.12);
    } else if (biome === "sub_basalt") { // a sealed hatch under a red beacon
      w.block("rust", 0, 1.35, 0.05, 2.1, 2.7, 0.1);
      w.block("dark", 0, 1.3, 0.11, 1.7, 2.35, 0.05);
      for (const [s, y, ww, hh] of [[0, 1.75, 0.72, 0.09], [0, 1.15, 0.72, 0.09], [-0.34, 1.45, 0.09, 0.68], [0.34, 1.45, 0.09, 0.68], [0, 1.45, 0.66, 0.07], [0, 1.45, 0.07, 0.6]] as const) w.block("rust", s, y, 0.17, ww, hh, 0.05);
      w.block("hazard", 0, 2.56, 0.12, 2.1, 0.14, 0.03);
      w.glowRect(0, 2.88, 0.14, 0.34, 0.14, c, 1);
      w.halo(0, 2.8, 0.13, 1.7, 0.9, c, 0.4);
    } else { // a doorway someone drew, and drew again
      w.block("dark", 0, 1.3, 0.02, 1.35, 2.6, 0.03);
      for (const [k, gain] of [[0, 0.55], [1, 0.22], [2, 0.1]] as const) {
        const hw = 0.72 + k * 0.14, top = 2.66 + k * 0.13, lean = ((level.seed >>> (i + k)) % 3 - 1) * 0.04;
        w.glowRect(-hw + lean, top / 2, 0.06, 0.035, top, c, gain);
        w.glowRect(hw, top / 2, 0.06, 0.035, top, c, gain);
        w.glowRect(lean / 2, top, 0.06, hw * 2 + 0.1, 0.035, c, gain);
      }
      w.glowRect(0.34, 1.25, 0.07, 0.09, 0.09, c, 0.9); // the handle
      w.halo(0, 0.05, 0.3, 0.9, 0.05, c, 0.25);
    }
    lamp(w.at(0, 2.3, 0.9), c, 9, 11, flame(i * 1.7));
  });

  // ── shift lamps at the turns ──
  plan.lanterns.forEach((f, i) => {
    const w = wall(f);
    const s = 0.55 - (i % 2) * 1.1;
    w.block("rust", s, 2.34, 0.14, 0.07, 0.07, 0.28);
    w.block("dark", s, 2.24, 0.27, 0.22, 0.07, 0.22);
    w.block("dark", s, 1.9, 0.27, 0.2, 0.05, 0.2);
    for (const k of [-0.085, 0.085]) w.block("dark", s + k, 2.06, 0.35, 0.022, 0.32, 0.022);
    w.glowRect(s, 2.06, 0.3, 0.13, 0.22, light.lantern, 1);
    w.halo(s, 2.06, 0.06, 0.95, 0.95, light.lantern, 0.22);
    lamp(w.at(s, 2.05, 0.6), light.lantern, 7, 9, flame(i * 2.3));
  });

  // ── dead ends: someone stopped here ──
  plan.nooks.forEach((f, i) => {
    const w = wall(f);
    const s = (i % 2 ? -1 : 1) * 0.5;
    w.block("dark", s, 0.03, 0.3, 0.3, 0.06, 0.26);
    w.block("dark", s, 0.36, 0.3, 0.24, 0.05, 0.22);
    for (const k of [-0.1, 0.1]) w.block("rust", s + k, 0.2, 0.3, 0.03, 0.3, 0.03);
    w.glowRect(s, 0.2, 0.33, 0.17, 0.27, light.lantern, 1);
    w.halo(s, 0.22, 0.34, 0.42, 0.42, light.lantern, 0.45);
    w.halo(s, 0.55, 0.05, 1.4, 1.3, light.lantern, 0.24);
    w.halo(s, 0.04, 0.55, 0.8, 0.02, light.lantern, 0.2);
    // candle stubs, a pick left leaning, and a count scratched above them
    for (let k = 0; k < 3; k++) {
      const x = s - 0.45 - k * 0.17, h = 0.08 + ((i + k) % 3) * 0.05;
      w.block("plate", x, h / 2, 0.22 + (k % 2) * 0.14, 0.055, h, 0.055);
      w.glowRect(x, h + 0.035, 0.26 + (k % 2) * 0.14, 0.03, 0.06, light.lantern, 1);
    }
    w.block("timber", -s * 1.6, 0.55, 0.14, 0.06, 1.15, 0.06, 0.28);
    w.block("rust", -s * 1.6 - 0.15, 1.08, 0.15, 0.5, 0.07, 0.06, 0.28);
    for (let k = 0; k < 4 + (i % 3); k++) w.glowRect(s - 0.4 + k * 0.13, 1.5 + (k % 2) * 0.03, 0.03, 0.02, 0.24, 0xd8d0c0, 0.22);
    lamp(w.at(s, 0.6, 0.9), light.lantern, 4.5, 8, flame(i * 3.1));
  });

  // ── the roof has given way: a hole going up, light coming down ──
  plan.shafts.forEach((q, i) => {
    const x = q.cx * C + C / 2, z = q.cy * C + C / 2, c = light.shaft, dim = biome === "scribble_core" ? 0.7 : 1, R = 0.75, r = 0.55, top = H - 0.02;
    box("dark", [x, H - 0.012, z], [R * 2, 0.02, R * 2]);
    for (const [dx, dz, sx, sz, yaw] of [[0, -R, 2, 0.2, 0.12], [0, R, 1.9, 0.18, -0.08], [-R, 0, 0.2, 1.7, 0.1], [R, 0, 0.16, 1.9, -0.14]] as const)
      box("timber", [x + dx, H - 0.1, z + dz], [sx, 0.16, sz], [0, yaw, 0]);
    box("timber", [x + 0.35, H - 0.38, z - 0.5], [0.13, 0.8, 0.12], [0.3, 0.7, 0.5]); // a board that did not fall
    // the column: an open tapering tube, bright at the hole and gone before the floor
    const ring = (k: number, rad: number, y: number): Vec3 => { const a = (k / 8) * Math.PI * 2; return [x + Math.cos(a) * rad, y, z + Math.sin(a) * rad]; };
    for (let k = 0; k < 8; k++) quad(ring(k, r * 0.8, top), ring(k + 1, r * 0.8, top), ring(k + 1, r * 1.9, 0.05), ring(k, r * 1.9, 0.05), c, [dim * 0.11, dim * 0.11, 0, 0]);
    halo([x, top - 0.005, z], [1, 0, 0], [0, 0, 1], R * 0.75, R * 0.75, c, 0.75 * dim); // sky that cannot be there
    halo([x, 0.035, z], [1, 0, 0], [0, 0, 1], 1.5, 1.5, c, 0.26);
    lamp([x, H - 0.9, z], c, 11, 11, (t) => 0.9 + 0.1 * Math.sin(t * 0.7 + i * 2));
  });

  // ── ways into the loot rooms, framed ──
  for (const f of plan.portals) {
    const w = wall(f);
    const metal = biome === "sub_basalt";
    const key = metal ? "rust" : "timber";
    for (const s of [-C / 2 + 0.14, C / 2 - 0.14]) {
      w.block(key, s, (H - 0.3) / 2, 0.16, 0.26, H - 0.3, 0.3);
      w.block("dark", s, 0.14, 0.16, 0.32, 0.28, 0.36);
      w.block(key, s - Math.sign(s) * 0.3, H - 0.66, 0.16, 0.16, 0.8, 0.2, Math.sign(s) * (f.side === 1 || f.side === 2 ? -0.75 : 0.75));
    }
    w.block(key, 0, H - 0.3, 0.16, C - 0.02, 0.34, 0.34);
    w.block("hazard", 0, H - 0.52, 0.16, 0.9, 0.1, 0.06);
  }

  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  mesh.name = "composition-glow";
  mesh.renderOrder = 3;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
