/**
 * Horror set dressing: what has been growing in the mine. Visual only: nothing here has a collider, and everything either hugs a
 * wall, hangs above head height or lies flat on the floor, so routes, pickups and enemy sightlines are unchanged.
 * Deterministic per level (cell-seeded PRNG), merged into the floor mesh's per-chunk builders.
 */
import * as THREE from "three";
import { Cell, CELL_SIZE, computeDens, midrunCells, type Biome, type Level, type Rng, type Room, type Vec3 } from "@stratum/shared";

const C = CELL_SIZE;

export type DressKey = "flesh" | "bone" | "sac" | "cloth" | "gore";
export interface Face { cx: number; cy: number; side: number }

export interface DressCtx {
  level: Level;
  biome: Biome;
  H: number;
  wallFaces: Face[];
  faceCenter(f: Face, inset?: number): { p: Vec3; n: Vec3; u: Vec3 };
  cellRng(cx: number, cy: number, salt: number): Rng;
  /** Append a primitive to the merged mesh for `key` (no shadows, not reflected). */
  add(key: DressKey, geo: THREE.BufferGeometry, pos: Vec3, scale: Vec3, rot?: Vec3): void;
  /** Append a textured quad from the gore atlas. o = bottom-left corner, u = width edge, v = height edge. */
  decal(o: Vec3, u: Vec3, v: Vec3, cell: number): void;
  lamp(pos: Vec3, color: number, intensity: number, distance: number, flick?: (t: number) => number): void;
}

/** gore atlas cells */
const CLAWS = 0, HANDS = 1, SMEAR = 2, FIGURE = 3;

const LIMB = new THREE.CylinderGeometry(0.62, 1, 1, 4); // tapered strut: roots, ribs, tendrils, chains
const SPIKE = new THREE.ConeGeometry(1, 1, 4);
const LUMP = new THREE.IcosahedronGeometry(1, 0);
const BOX = new THREE.BoxGeometry(1, 1, 1);

export function dressFloor(ctx: DressCtx): void {
  const { level, biome, H, wallFaces, faceCenter, cellRng, add, decal, lamp } = ctx;

  /** a strut from a to b */
  const strut = (key: DressKey, a: Vec3, b: Vec3, r: number) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-3) return;
    add(key, LIMB, [a[0] + dx / 2, a[1] + dy / 2, a[2] + dz / 2], [r, len * 1.08, r], [Math.acos(dy / len), Math.atan2(dx, dz), 0]);
  };
  /** jagged, jointed growth: a polyline that thins as it goes */
  const creep = (key: DressKey, pts: Vec3[], r0: number) => {
    for (let i = 0; i + 1 < pts.length; i++) strut(key, pts[i]!, pts[i + 1]!, r0 * (1 - (i / pts.length) * 0.75));
  };

  // Faces that must stay readable: secrets, doors, the breaker, lockers, stations, and both lift rooms.
  const clear = new Set<number>();
  const mark = (cx: number, cy: number) => clear.add(cy * level.w + cx);
  const f = level.features;
  for (const d of f?.doors ?? []) mark(d.cx, d.cy);
  for (const s of f?.secrets ?? []) mark(s.cx, s.cy);
  if (f?.panel) mark(f.panel.cx, f.panel.cy);
  for (const d of computeDens(level, midrunCells(level))) mark(d.cx, d.cy);
  for (const r of level.rooms) if (r.kind === "exit" || r.kind === "spawn") {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) mark(x, y);
  }

  /** wall-local point: s = metres along the face (-2..2), y = height, out = metres off the wall */
  const on = (face: Face, s: number, y: number, out = 0.12): Vec3 => {
    const fc = faceCenter(face, out);
    return [fc.p[0] + fc.u[0] * s, y, fc.p[2] + fc.u[2] * s];
  };
  const wallDecal = (face: Face, cell: number, s: number, y: number, w: number, h: number) => {
    const fc = faceCenter(face, 0.06);
    const o = on(face, s - w / 2, y, 0.06);
    decal(o, [fc.u[0] * w, 0, fc.u[2] * w], [0, h, 0], cell);
  };
  const floorDecal = (cell: number, x: number, z: number, w: number, len: number, yaw: number) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const ux = c * w, uz = -s * w, vx = -s * len, vz = -c * len; // u x v points up
    decal([x - (ux + vx) / 2, 0.035, z - (uz + vz) / 2], [ux, 0, uz], [vx, 0, vz], cell);
  };

  // How much of each thing this biome gets.
  const mix = {
    timber_shafts: { growth: 0.3, claws: 0.2, hands: 0.08, smear: 0.16, figure: 0.05, growthKey: "flesh" as DressKey },
    seepage: { growth: 0.36, claws: 0.08, hands: 0.22, smear: 0.1, figure: 0.06, growthKey: "bone" as DressKey },
    sub_basalt: { growth: 0.22, claws: 0.18, hands: 0.18, smear: 0.28, figure: 0.06, growthKey: "flesh" as DressKey },
    scribble_core: { growth: 0.34, claws: 0.2, hands: 0.08, smear: 0.1, figure: 0.26, growthKey: "flesh" as DressKey },
  }[biome];

  // ── walls ──
  for (const face of wallFaces) {
    if (clear.has(face.cy * level.w + face.cx)) continue;
    const r = cellRng(face.cx, face.cy, 40 + face.side);
    const rnd = (a: number, b: number) => a + r() * (b - a);

    if (r() < mix.growth) {
      // a starved black (or bloodless) limb of growth: up the wall, then clawing across the ceiling
      const s = rnd(-1.6, 1.6);
      const fingers = 2 + Math.floor(r() * 3);
      for (let k = 0; k < fingers; k++) {
        const s2 = s + rnd(-0.9, 0.9);
        const top = rnd(1.6, H - 0.15);
        const pts: Vec3[] = [on(face, s + rnd(-0.15, 0.15), 0, 0.14), on(face, (s + s2) / 2 + rnd(-0.35, 0.35), top * 0.5, rnd(0.08, 0.26)), on(face, s2, top, 0.1)];
        if (top > H - 0.9) pts.push(on(face, s2 + rnd(-0.4, 0.4), H - 0.08, 0.3), on(face, s2 + rnd(-0.7, 0.7), H - rnd(0.15, 0.55), rnd(0.7, 1.3)));
        creep(mix.growthKey, pts, rnd(0.09, 0.2));
      }
      if (r() < 0.45) for (let k = 0; k < 4; k++) { // clutch of pale sacs where the growth knots
        const rad = rnd(0.07, 0.19);
        add("sac", LUMP, on(face, s + rnd(-0.4, 0.4), H - rnd(0.25, 0.8), 0.14), [rad, rad * rnd(1.1, 1.7), rad], [r() * 3, r() * 3, 0]);
      }
    }
    if (r() < mix.claws) wallDecal(face, CLAWS, rnd(-0.9, 0.9), rnd(0.5, 1.4), rnd(1.5, 2.3), rnd(1.6, 2.4));
    if (r() < mix.hands) wallDecal(face, HANDS, rnd(-1, 1), rnd(0.4, 1.1), 1.9, 1.9);
    if (r() < mix.figure) wallDecal(face, FIGURE, rnd(-1, 1), 0, rnd(1.2, 1.6), rnd(2.7, H - 0.1));
  }

  // ── floor and ceiling, corridor by corridor ──
  for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
    const i = cy * level.w + cx;
    const t = level.cells[i] as Cell;
    if (t === Cell.Wall || clear.has(i)) continue;
    const r = cellRng(cx, cy, 50);
    const rnd = (a: number, b: number) => a + r() * (b - a);
    const x = cx * C + C / 2, z = cy * C + C / 2;
    if (r() < mix.smear) floorDecal(SMEAR, x + rnd(-0.8, 0.8), z + rnd(-0.8, 0.8), rnd(1.6, 2.4), rnd(2.8, 4.2), rnd(0, Math.PI * 2));

    // a corridor the growth has swallowed: jointed ribs up both walls and across the roof, so the tunnel reads as a throat
    const open = (dx: number, dy: number) => { const nx = cx + dx, ny = cy + dy; return nx >= 0 && ny >= 0 && nx < level.w && ny < level.h && level.cells[ny * level.w + nx] !== Cell.Wall; };
    const ew = !open(0, -1) && !open(0, 1) && open(-1, 0) && open(1, 0);
    const ns = !open(-1, 0) && !open(1, 0) && open(0, -1) && open(0, 1);
    if (t === Cell.Floor && (ew || ns) && r() < 0.34) {
      const ribs = 2 + Math.floor(r() * 2);
      for (let k = 0; k < ribs; k++) {
        const s = -1.2 + k * 1.1 + rnd(-0.25, 0.25);
        const p = (across: number, y: number, along: number): Vec3 => (ew ? [x + along, y, z + across] : [x + across, y, z + along]);
        const pts: Vec3[] = [
          p(-1.86, 0, s), p(-1.66, rnd(1, 1.5), s + rnd(-0.25, 0.25)), p(rnd(-1.6, -1.3), rnd(2.5, 2.8), s + rnd(-0.3, 0.3)),
          p(rnd(-0.5, 0.5), H - rnd(0.08, 0.45), s + rnd(-0.5, 0.5)),
          p(rnd(1.3, 1.6), rnd(2.5, 2.8), s + rnd(-0.3, 0.3)), p(1.66, rnd(1, 1.5), s + rnd(-0.25, 0.25)), p(1.86, 0, s),
        ];
        const thick = rnd(0.1, 0.17);
        for (let j = 0; j + 1 < pts.length; j++) strut(mix.growthKey, pts[j]!, pts[j + 1]!, thick * (j === 2 || j === 3 ? 0.7 : 1));
        for (let j = 2; j <= 4; j++) { const q = pts[j]!, len = rnd(0.2, 0.6); add(mix.growthKey, SPIKE, [q[0], q[1] - len / 2, q[2]], [0.06, len, 0.06], [Math.PI + rnd(-0.4, 0.4), 0, rnd(-0.4, 0.4)]); }
      }
    }

    if (biome === "timber_shafts") {
      if (r() < 0.12) { // splintered roof boards driven down
        for (let k = 0; k < 3; k++) { const len = rnd(0.35, 0.95); add("cloth", SPIKE, [x + rnd(-1.4, 1.4), H - len / 2, z + rnd(-1.4, 1.4)], [0.09, len, 0.04], [Math.PI + rnd(-0.3, 0.3), rnd(0, 3), 0]); }
      }
      if (r() < 0.07) { // a lost miner's helmet on a fraying rope
        const px = x + (r() < 0.5 ? -1.45 : 1.45), pz = z + rnd(-1, 1), y = rnd(2.2, 2.6);
        strut("cloth", [px, H, pz], [px, y, pz], 0.018);
        add("bone", LUMP, [px, y - 0.1, pz], [0.19, 0.13, 0.19], [rnd(-0.5, 0.5), rnd(0, 6), rnd(-0.5, 0.5)]);
      }
    } else if (biome === "seepage") {
      if (r() < 0.3) { // wet strands hanging like hair
        const n = 6 + Math.floor(r() * 7), hx = x + rnd(-1.3, 1.3), hz = z + rnd(-1.3, 1.3);
        for (let k = 0; k < n; k++) {
          const px = hx + rnd(-0.35, 0.35), pz = hz + rnd(-0.35, 0.35);
          creep("cloth", [[px, H, pz], [px + rnd(-0.08, 0.08), H - rnd(0.3, 0.6), pz], [px + rnd(-0.15, 0.15), H - rnd(0.7, 1.15), pz + rnd(-0.1, 0.1)]], 0.022);
        }
      }
    } else if (biome === "sub_basalt") {
      if (r() < 0.12) { // meat hooks on long chains, off to one side of the lane
        const px = x + (r() < 0.5 ? -1.3 : 1.3), pz = z + rnd(-1.2, 1.2), y = rnd(2.15, 2.6);
        strut("flesh", [px, H, pz], [px, y, pz], 0.03);
        creep("bone", [[px, y, pz], [px, y - 0.22, pz], [px + 0.14, y - 0.3, pz], [px + 0.2, y - 0.14, pz]], 0.035);
      }
    } else if (r() < 0.22) { // graphite thorns bristling out of the ceiling
      for (let k = 0; k < 7; k++) { const len = rnd(0.3, 1.1); add("flesh", SPIKE, [x + rnd(-1.6, 1.6), H - len / 2, z + rnd(-1.6, 1.6)], [0.05, len, 0.05], [Math.PI + rnd(-0.5, 0.5), rnd(0, 6), rnd(-0.5, 0.5)]); }
    }
    if (r() < 0.05) { // old bones kicked against the edge of the floor
      const bx = x + (r() < 0.5 ? -1.5 : 1.5), bz = z + rnd(-1.2, 1.2);
      if (t === Cell.Floor || t === Cell.Loot) {
        for (let k = 0; k < 5; k++) { const a = rnd(0, 6), l = rnd(0.2, 0.45), qx = bx + rnd(-0.3, 0.3), qz = bz + rnd(-0.3, 0.3); strut("bone", [qx, 0.05, qz], [qx + Math.cos(a) * l, 0.07 + r() * 0.08, qz + Math.sin(a) * l], 0.035); }
        add("bone", LUMP, [bx, 0.11, bz], [0.14, 0.12, 0.16], [r(), rnd(0, 6), r()]);
      }
    }
  }

  // ── landmarks: one great thing in up to three of the loot rooms, lit so it can be spotted from the tunnel ──
  const rooms = level.rooms.filter((q) => q.kind === "loot").slice(0, 3);
  rooms.forEach((room, n) => landmark(room, n));

  function landmark(room: Room, n: number) {
    const r = cellRng(room.x, room.y, 60);
    const rnd = (a: number, b: number) => a + r() * (b - a);
    const x0 = room.x * C, z0 = room.y * C, w = room.w * C, d = room.h * C;
    const mx = x0 + w / 2, mz = z0 + d / 2;
    const glow = (color: number, power: number) => lamp([mx, H - 1.1, mz], color, power, 14, (t) => 0.7 + 0.3 * Math.sin(t * 1.3 + n * 2) ** 2);
    for (let k = 0; k < 3; k++) floorDecal(SMEAR, mx + rnd(-1.5, 1.5), mz + rnd(-1.5, 1.5), rnd(1.4, 2.2), rnd(2.4, 3.6), rnd(0, 6));

    if (biome === "seepage") {
      // the ribs of something far too large, arching over the room
      for (let k = 0; k < 4; k++) {
        const z = z0 + 0.7 + (k * (d - 1.4)) / 3;
        for (const side of [-1, 1]) {
          const ex = mx + side * (w / 2 - 0.2);
          creep("bone", [[ex, 0, z], [ex - side * 0.05, 1.7, z], [ex - side * 0.6, H - 0.45, z], [mx + side * 0.35, H - 0.12, z]], 0.17);
        }
      }
      strut("bone", [mx, H - 0.14, z0], [mx, H - 0.14, z0 + d], 0.16);
      glow(0x58ffc0, 9);
    } else if (biome === "sub_basalt") {
      // cocoons webbed to the roof in rows, all above head height
      for (let k = 0; k < 9; k++) {
        const px = x0 + rnd(0.8, w - 0.8), pz = z0 + rnd(0.8, d - 0.8), y = rnd(2.55, 2.75);
        for (let q = 0; q < 3; q++) { const a = (q / 3) * Math.PI * 2 + rnd(0, 1); strut("flesh", [px + Math.cos(a) * 0.45, H, pz + Math.sin(a) * 0.45], [px, y + 0.2, pz], 0.022); }
        add("cloth", LUMP, [px, y, pz], [rnd(0.18, 0.28), rnd(0.36, 0.5), rnd(0.16, 0.24)], [rnd(-0.25, 0.25), rnd(0, 6), rnd(-0.25, 0.25)]);
      }
      glow(0xff2a1c, 12);
    } else {
      // the nest (timber) / the unfinished eye (scribble): a knot in the roof with limbs reaching down the walls
      const eye = biome === "scribble_core";
      for (let k = 0; k < 18; k++) {
        const a = (k / 18) * Math.PI * 2 + rnd(-0.15, 0.15);
        const ex = Math.max(x0 + 0.15, Math.min(x0 + w - 0.15, mx + Math.cos(a) * w)), ez = Math.max(z0 + 0.15, Math.min(z0 + d - 0.15, mz + Math.sin(a) * d));
        const half: Vec3 = [(mx + ex) / 2 + rnd(-0.6, 0.6), H - rnd(0.05, 0.5), (mz + ez) / 2 + rnd(-0.6, 0.6)];
        creep("flesh", [[mx, H - 0.25, mz], half, [ex, H - 0.3, ez], [ex, rnd(1.4, 2.4), ez]], rnd(0.11, 0.2));
      }
      add(eye ? "bone" : "flesh", LUMP, [mx, H - 0.35, mz], [0.75, 0.4, 0.75], [0, rnd(0, 6), 0]);
      if (eye) add("flesh", BOX, [mx, H - 0.72, mz], [0.16, 0.12, 0.62], [0, rnd(0, 6), 0]); // slit pupil
      else for (let k = 0; k < 14; k++) { const rad = rnd(0.07, 0.16); add("sac", LUMP, [mx + rnd(-0.9, 0.9), H - rnd(0.45, 0.85), mz + rnd(-0.9, 0.9)], [rad, rad * 1.4, rad], [r() * 3, r() * 3, 0]); }
      glow(eye ? 0xb8c0ff : 0xff6a20, 10);
    }
  }
}
