import * as THREE from "three";
import { mulberry32, type Rng } from "@stratum/shared";
import { quality } from "../fx/quality";

/**
 * Tunnel-shell materials (walls, floors, ceilings): 256px tiling albedo + normal map built from one height field, so cracks,
 * boards and pits catch the headlamp. One wall tile spans CEILING_HEIGHT in both directions (canvas top = ceiling).
 */
export type SurfaceKind =
  | "rock" | "rock_wet" | "rock_graphite" | "planks" | "concrete" | "block" | "rust" | "slate"
  | "dirt" | "mud" | "slab" | "flags"
  | "roof_rock" | "roof_planks" | "roof_concrete";

export const SURFACE_SIZE = 256;
const S = SURFACE_SIZE;
type RGB = [number, number, number];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const wrapi = (i: number) => ((i % S) + S) % S;

/** Tileable value noise with cx × cy lattice cells, values 0..1. */
function noise(rng: Rng, cx: number, cy = cx): Float32Array {
  const lat = new Float32Array(cx * cy);
  for (let i = 0; i < lat.length; i++) lat[i] = rng();
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const fy = (y / S) * cy, y0 = fy | 0, ty = smooth(0, 1, fy - y0), r0 = y0 * cx, r1 = ((y0 + 1) % cy) * cx;
    for (let x = 0; x < S; x++) {
      const fx = (x / S) * cx, x0 = fx | 0, tx = smooth(0, 1, fx - x0), x1 = (x0 + 1) % cx;
      const top = lat[r0 + x0]! + (lat[r0 + x1]! - lat[r0 + x0]!) * tx, bot = lat[r1 + x0]! + (lat[r1 + x1]! - lat[r1 + x0]!) * tx;
      out[y * S + x] = top + (bot - top) * ty;
    }
  }
  return out;
}
function fbm(rng: Rng, cx: number, cy = cx, oct = 4): Float32Array {
  const out = new Float32Array(S * S);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const n = noise(rng, cx << o, cy << o);
    for (let i = 0; i < out.length; i++) out[i]! += n[i]! * amp;
    tot += amp; amp *= 0.55;
  }
  for (let i = 0; i < out.length; i++) out[i]! /= tot;
  return out;
}

/** Tileable cracked-stone cells: distance to the nearest joint (px), a flat tilted facet per stone and a per-stone random. */
function stones(rng: Rng, cx: number, cy: number, warp: number, flat = 1) {
  const pts = Array.from({ length: cx * cy }, () => ({ x: 0.12 + rng() * 0.76, y: 0.12 + rng() * 0.76, tx: rng() - 0.5, ty: rng() - 0.5, r: rng() }));
  const wx = fbm(rng, 6, 6, 3), wy = fbm(rng, 6, 6, 3);
  const edge = new Float32Array(S * S), face = new Float32Array(S * S), id = new Float32Array(S * S);
  const cw = S / cx, ch = S / cy;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, px = x + (wx[i]! - 0.5) * warp, py = y + (wy[i]! - 0.5) * warp;
    const gx = Math.floor(px / cw), gy = Math.floor(py / ch);
    let d1 = 1e9, d2 = 1e9, best = pts[0]!, bx = 0, by = 0;
    for (let j = gy - 1; j <= gy + 1; j++) for (let k = gx - 1; k <= gx + 1; k++) {
      const p = pts[(((j % cy) + cy) % cy) * cx + (((k % cx) + cx) % cx)]!;
      const dx = px - (k + p.x) * cw, dy = py - (j + p.y) * ch, d = Math.sqrt(dx * dx + dy * dy * flat * flat);
      if (d < d1) { d2 = d1; d1 = d; best = p; bx = dx / cw; by = dy / ch; } else if (d < d2) d2 = d;
    }
    edge[i] = d2 - d1; face[i] = bx * best.tx + by * best.ty; id[i] = best.r;
  }
  return { edge, face, id };
}

interface Layers { h: Float32Array; c: Float32Array }
const layers = (): Layers => ({ h: new Float32Array(S * S), c: new Float32Array(S * S * 3) });
const put = (l: Layers, i: number, r: number, g: number, b: number) => { l.c[i * 3] = r; l.c[i * 3 + 1] = g; l.c[i * 3 + 2] = b; };
/** Blend a colour (and optionally add height) at a wrapped pixel. */
function dab(l: Layers, x: number, y: number, col: RGB, a: number, dh = 0) {
  const i = wrapi(y | 0) * S + wrapi(x | 0);
  for (let k = 0; k < 3; k++) l.c[i * 3 + k]! += (col[k]! - l.c[i * 3 + k]!) * a;
  l.h[i]! += dh;
}
/** A wandering crack that cuts into the height field. */
function crack(l: Layers, rng: Rng, x: number, y: number, ang: number, len: number, depth = 0.35) {
  for (let s = 0; s < len; s++) {
    ang += (rng() - 0.5) * 0.7;
    x += Math.cos(ang); y += Math.sin(ang);
    const taper = 1 - s / len;
    dab(l, x, y, [6, 5, 6], 0.75 * taper + 0.15, -depth * taper);
    if (taper > 0.5) dab(l, x + 1, y, [8, 7, 8], 0.5, -depth * 0.5);
  }
}
/** Dark wet runs falling from the top of a wall tile. */
function seeps(l: Layers, rng: Rng, n: number, col: RGB, a: number) {
  for (let k = 0; k < n; k++) {
    let x = rng() * S;
    const len = 40 + rng() * 150, w = 2 + rng() * 8;
    for (let y = 0; y < len; y++) {
      x += (rng() - 0.5) * 0.6;
      const t = 1 - y / len, ww = w * (0.35 + t * 0.65);
      for (let d = -ww / 2; d <= ww / 2; d++) dab(l, x + d, y, col, a * Math.min(1, t * 2) * (1 - Math.abs(d) / (ww / 2 + 1)));
    }
  }
}
function bolt(l: Layers, x: number, y: number, r: number, col: RGB) {
  for (let dy = -r - 2; dy <= r + 2; dy++) for (let dx = -r - 2; dx <= r + 2; dx++) {
    const d = Math.hypot(dx, dy);
    if (d <= r) dab(l, x + dx, y + dy, col, 0.85, 0.5 * Math.sqrt(1 - (d / r) ** 2) + 0.15);
    else if (d <= r + 2) dab(l, x + dx, y + dy, [6, 5, 5], 0.6, -0.1);
  }
}

// ───────────────────────── generators ─────────────────────────

/** Broken, bedded rock: flat slabs split along their beds, with hard shadowed ledges. */
function rockLayers(rng: Rng, lo: RGB, hi: RGB, cells: [number, number]): Layers {
  const l = layers();
  const big = stones(rng, cells[0], cells[1], 34, 2.6), small = stones(rng, cells[0] * 3, cells[1] * 2, 20, 1.8);
  // joints open and close along their length, so blocks merge into one another instead of reading as cobbles
  const open = fbm(rng, 5, 5, 3), grain = fbm(rng, 40, 40, 2), mass = fbm(rng, 3, 3, 4);
  for (let i = 0; i < S * S; i++) {
    const gape = smooth(0.36, 0.56, open[i]!);
    const joint = 1 - (1 - smooth(0.4, 3.6, big.edge[i]!)) * (0.35 + gape * 0.65), fine = 1 - (1 - smooth(0.2, 1.8, small.edge[i]!)) * (1 - gape);
    l.h[i] = joint * 1.3 + big.face[i]! * 2.4 + fine * 0.35 + small.face[i]! * 0.8 + mass[i]! * 0.8 + grain[i]! * 0.3;
    const t = clamp01(0.45 + (big.id[i]! - 0.5) * 0.75 + (small.id[i]! - 0.5) * 0.35 + (mass[i]! - 0.5) * 0.6 + (grain[i]! - 0.5) * 0.9);
    const k = (0.3 + joint * 0.7) * (0.75 + fine * 0.25);
    put(l, i, (lo[0] + (hi[0] - lo[0]) * t) * k, (lo[1] + (hi[1] - lo[1]) * t) * k, (lo[2] + (hi[2] - lo[2]) * t) * k);
  }
  for (let k = 0; k < 200; k++) { const x = rng() * S, y = rng() * S, v = 80 + rng() * 90; dab(l, x, y, [v, v, v + 12], 0.35 + rng() * 0.4, 0.12); }
  return l;
}

/** Upright boards with rounded edges, knots and nailed cross rails. */
function boardLayers(rng: Rng, o: { boards: number; lo: RGB; hi: RGB; rails: boolean }): Layers {
  const l = layers();
  const widths = Array.from({ length: o.boards }, () => 0.7 + rng() * 0.6);
  const sum = widths.reduce((a, b) => a + b, 0);
  const starts: number[] = [0];
  for (const w of widths) starts.push(starts[starts.length - 1]! + (w / sum) * S);
  starts[o.boards] = S;
  const tone = widths.map(() => ({ t: rng(), off: rng() * 40, warp: rng() * 6, gap: rng() < 0.3 ? 3.5 : 1.8 }));
  const grain = fbm(rng, 24, 3, 3), wob = fbm(rng, 6, 6, 3), fuzz = fbm(rng, 64, 64, 2), rot = fbm(rng, 4, 4, 4);
  for (let y = 0; y < S; y++) for (let x = 0, b = 0; x < S; x++) {
    while (x >= starts[b + 1]!) b++;
    const i = y * S + x, p = tone[b]!, px = x - starts[b]!, w = starts[b + 1]! - starts[b]!;
    const edge = smooth(p.gap * 0.4, p.gap + 3, Math.min(px, w - px) + (wob[i]! - 0.5) * 3);
    const ring = Math.abs(Math.sin((px * 0.34 + wob[i]! * 16 + p.warp) + grain[i]! * 7));
    l.h[i] = edge * 1.3 + ring * 0.22 + grain[i]! * 0.3 + fuzz[i]! * 0.12;
    const t = clamp01(p.t * 0.55 + grain[i]! * 0.7 - 0.2 + (ring - 0.6) * 0.35 + (fuzz[i]! - 0.5) * 0.5);
    const decay = smooth(0.52, 0.72, rot[i]!);
    const k = (0.22 + edge * 0.78) * (1 - decay * 0.45);
    put(l, i, (o.lo[0] + (o.hi[0] - o.lo[0]) * t) * k, (o.lo[1] + (o.hi[1] - o.lo[1]) * t) * k + decay * 4, (o.lo[2] + (o.hi[2] - o.lo[2]) * t) * k + decay * 3);
  }
  for (let k = 0; k < o.boards; k++) { // knots and end splits
    const x = starts[k]! + 8 + rng() * Math.max(1, starts[k + 1]! - starts[k]! - 16), y = rng() * S;
    for (let dy = -9; dy <= 9; dy++) for (let dx = -5; dx <= 5; dx++) { const d = Math.hypot(dx / 5, dy / 9); if (d < 1) dab(l, x + dx, y + dy, [14, 9, 6], (1 - d) * 0.9, -0.3 * (1 - d)); }
    if (rng() < 0.8) crack(l, rng, starts[k]! + 6 + rng() * 12, rng() * S, Math.PI / 2, 30 + rng() * 50, 0.3);
  }
  if (o.rails) for (const ry of [Math.round(S * 0.17), Math.round(S * 0.8)]) {
    for (let y = -11; y <= 11; y++) for (let x = 0; x < S; x++) {
      const i = wrapi(ry + y) * S + x, lip = smooth(0, 4, 11 - Math.abs(y));
      const t = grain[wrapi(x) * S + wrapi(ry + y)]!; // rotated lookup: grain runs along the rail
      l.h[i] = 1.6 + lip * 0.9 + t * 0.3;
      const k = 0.35 + lip * 0.6;
      put(l, i, (o.lo[0] + (o.hi[0] - o.lo[0]) * t) * k, (o.lo[1] + (o.hi[1] - o.lo[1]) * t) * k, (o.lo[2] + (o.hi[2] - o.lo[2]) * t) * k);
    }
    for (let x = 0; x < S; x++) dab(l, x, ry + 13, [3, 2, 2], 0.7);
    for (let k = 0; k < o.boards; k++) bolt(l, starts[k]! + 10, ry, 3, [70, 56, 48]);
  }
  return l;
}

/** Poured panels (or blockwork): recessed joints, tie holes, pitting, water stains. */
function panelLayers(rng: Rng, o: { cols: number; rows: number; base: number; tint: RGB; stagger: boolean; ties: boolean }): Layers {
  const l = layers();
  const mass = fbm(rng, 4, 4, 5), grain = fbm(rng, 48, 48, 2), stain = fbm(rng, 6, 2, 4);
  const pw = S / o.cols, ph = S / o.rows;
  const tones = Array.from({ length: o.cols * o.rows }, () => 0.86 + rng() * 0.28);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, row = Math.floor(y / ph), sx = wrapi(x + (o.stagger && row % 2 ? Math.round(pw / 2) : 0)), col = Math.floor(sx / pw);
    const ex = Math.min(sx - col * pw, (col + 1) * pw - sx), ey = Math.min(y - row * ph, (row + 1) * ph - y);
    const joint = smooth(0.6, 4.5, Math.min(ex, ey) + (mass[i]! - 0.5) * 4);
    l.h[i] = joint * 0.9 + mass[i]! * 0.55 + grain[i]! * 0.2;
    const wet = smooth(0.5, 0.75, stain[i]!);
    const v = o.base * tones[row * o.cols + col]! * (0.62 + mass[i]! * 0.76) * (0.9 + grain[i]! * 0.2) * (0.45 + joint * 0.55) * (1 - wet * 0.35);
    put(l, i, v * o.tint[0], v * o.tint[1], v * o.tint[2]);
  }
  for (let k = 0; k < 140; k++) { // pits
    const x = rng() * S, y = rng() * S, r = rng() < 0.97 ? 1 : 2;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r) dab(l, x + dx, y + dy, [10, 10, 12], 0.5, -0.25);
  }
  if (o.ties) for (let row = 0; row < o.rows; row++) for (let col = 0; col < o.cols; col++) for (const fx of [0.18, 0.82]) {
    const x = (col + fx) * pw, y = (row + 0.5) * ph;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (dx * dx + dy * dy <= 10) dab(l, x + dx, y + dy, [14, 14, 16], 0.7, -0.5);
    if (rng() < 0.5) for (let s = 4; s < 14 + rng() * 36; s++) dab(l, x, y + s, [58, 32, 16], 0.5 * (1 - s / 52));
  }
  for (let k = 0; k < 5; k++) crack(l, rng, rng() * S, rng() * S, rng() * 6.28, 40 + rng() * 110);
  return l;
}

/** Riveted, ribbed steel plate eaten by rust. */
function rustLayers(rng: Rng): Layers {
  const l = layers();
  const ox = fbm(rng, 4, 4, 5), grain = fbm(rng, 40, 40, 2);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, rib = smooth(-0.5, 0.5, Math.sin((x / S) * Math.PI * 16)), seam = smooth(1, 4, Math.min(y % 128, 128 - (y % 128)));
    const r = smooth(0.42, 0.66, ox[i]! + (grain[i]! - 0.5) * 0.4);
    l.h[i] = rib * 0.8 + seam * 0.8 + r * 0.25 + grain[i]! * r * 0.5;
    const k = (0.45 + seam * 0.55) * (0.8 + rib * 0.25) * (0.75 + grain[i]! * 0.5);
    put(l, i, (48 + r * 38) * k, (53 - r * 8) * k, (60 - r * 34) * k);
  }
  for (const y of [8, 120, 136, 248]) for (let x = 16; x < S; x += 32) bolt(l, x, y, 3, [88, 74, 64]);
  seeps(l, rng, 14, [70, 30, 10], 0.45);
  return l;
}

/** Packed earth / mud with stones bedded in it. */
function groundLayers(rng: Rng, o: { base: RGB; stone: RGB; pebbles: number; puddle: number }): Layers {
  const l = layers();
  const mass = fbm(rng, 4, 4, 5), grain = fbm(rng, 40, 40, 2), pool = fbm(rng, 3, 3, 4);
  for (let i = 0; i < S * S; i++) {
    const wet = smooth(0.54, 0.6, pool[i]!) * o.puddle;
    l.h[i] = (mass[i]! * 1.4 + grain[i]! * 0.45) * (1 - wet) + 0.55 * wet;
    const k = (0.45 + mass[i]! * 0.9) * (0.75 + grain[i]! * 0.5) * (1 - wet * 0.55);
    put(l, i, o.base[0] * k, o.base[1] * k, o.base[2] * k + wet * 4);
  }
  const lumpy = fbm(rng, 20, 20, 2);
  for (let k = 0; k < o.pebbles; k++) {
    const x = rng() * S, y = rng() * S, rx = 1.5 + rng() ** 3 * 9, ry = rx * (0.55 + rng() * 0.45), tone = 0.55 + rng() * 0.7;
    for (let dy = -ry - 2; dy <= ry + 2; dy++) for (let dx = -rx - 2; dx <= rx + 2; dx++) {
      const warp = lumpy[wrapi((y + dy) | 0) * S + wrapi((x + dx) | 0)]!; // ragged outline: broken stone, not beads
      const d = ((dx / rx) ** 2 + (dy / ry) ** 2) * (0.35 + warp * 1.35);
      if (d < 1) dab(l, x + dx, y + dy, [o.stone[0] * tone, o.stone[1] * tone, o.stone[2] * tone], 0.85, Math.sqrt(1 - d) * Math.min(0.7, rx * 0.12));
      else if (d < 1.7 && dy > 0) dab(l, x + dx, y + dy, [4, 3, 3], 0.45);
    }
  }
  return l;
}

/** Big worn flagstones / slabs. */
function flagLayers(rng: Rng, o: { cells: number; base: RGB; warp: number; scratches: number }): Layers {
  const l = layers();
  const st = stones(rng, o.cells, o.cells, o.warp), mass = fbm(rng, 5, 5, 5), grain = fbm(rng, 48, 48, 2);
  for (let i = 0; i < S * S; i++) {
    const joint = smooth(0.5, 6, st.edge[i]!);
    l.h[i] = joint * 1.1 + st.face[i]! * 0.5 + mass[i]! * 0.6 + grain[i]! * 0.2;
    const k = (0.6 + mass[i]! * 0.8) * (0.85 + st.id[i]! * 0.3) * (0.86 + grain[i]! * 0.28) * (0.3 + joint * 0.7);
    put(l, i, o.base[0] * k, o.base[1] * k, o.base[2] * k);
  }
  for (let k = 0; k < o.scratches; k++) {
    let x = rng() * S, y = rng() * S;
    const a = rng() * Math.PI, v = 80 + rng() * 60;
    for (let s = 0; s < 8 + rng() * 26; s++) { x += Math.cos(a); y += Math.sin(a); dab(l, x, y, [v, v, v + 4], 0.28, -0.08); }
  }
  for (let k = 0; k < 4; k++) crack(l, rng, rng() * S, rng() * S, rng() * 6.28, 30 + rng() * 80);
  return l;
}

const GEN: Record<SurfaceKind, (rng: Rng) => Layers> = {
  rock: (r) => { const l = rockLayers(r, [17, 16, 19], [80, 72, 72], [3, 8]); seeps(l, r, 7, [9, 4, 3], 0.6); return l; },
  rock_wet: (r) => { const l = rockLayers(r, [12, 19, 20], [60, 76, 72], [3, 8]); seeps(l, r, 12, [6, 26, 22], 0.65); seeps(l, r, 5, [96, 140, 124], 0.2); return l; },
  rock_graphite: (r) => { const l = rockLayers(r, [12, 12, 13], [60, 59, 58], [2, 7]); seeps(l, r, 6, [3, 3, 3], 0.7); return l; },
  planks: (r) => { const l = boardLayers(r, { boards: 9, lo: [22, 14, 9], hi: [92, 62, 38], rails: true }); seeps(l, r, 5, [8, 4, 2], 0.6); return l; },
  concrete: (r) => { const l = panelLayers(r, { cols: 2, rows: 3, base: 74, tint: [0.92, 0.96, 1.04], stagger: false, ties: true }); seeps(l, r, 9, [20, 24, 30], 0.45); return l; },
  block: (r) => { const l = panelLayers(r, { cols: 3, rows: 7, base: 46, tint: [1, 0.99, 0.97], stagger: true, ties: false }); seeps(l, r, 6, [5, 5, 5], 0.6); return l; },
  rust: rustLayers,
  slate: (r) => {
    const l = rockLayers(r, [10, 15, 18], [44, 56, 60], [2, 9]);
    for (let k = 0; k < 4; k++) { // copper veins
      let x = r() * S;
      for (let y = 0; y < S; y++) { x += (r() - 0.45) * 2.4; for (let d = -3; d <= 3; d++) dab(l, x + d, y, [36, 96, 80], 0.5 * (1 - Math.abs(d) / 4)); dab(l, x, y, [112, 74, 46], 0.7, 0.2); }
    }
    seeps(l, r, 8, [8, 30, 28], 0.55);
    return l;
  },
  dirt: (r) => groundLayers(r, { base: [42, 34, 26], stone: [68, 57, 45], pebbles: 420, puddle: 0 }),
  mud: (r) => groundLayers(r, { base: [20, 30, 29], stone: [32, 44, 42], pebbles: 130, puddle: 1 }),
  slab: (r) => { const l = panelLayers(r, { cols: 2, rows: 2, base: 54, tint: [0.98, 0.99, 1.03], stagger: true, ties: false }); seeps(l, r, 4, [14, 12, 9], 0.5); return l; },
  flags: (r) => flagLayers(r, { cells: 4, base: [38, 38, 40], warp: 60, scratches: 110 }),
  roof_rock: (r) => rockLayers(r, [6, 6, 8], [42, 40, 42], [4, 4]),
  roof_planks: (r) => boardLayers(r, { boards: 7, lo: [9, 6, 4], hi: [52, 35, 22], rails: false }),
  roof_concrete: (r) => { const l = panelLayers(r, { cols: 2, rows: 2, base: 38, tint: [0.94, 0.97, 1.03], stagger: false, ties: true }); seeps(l, r, 7, [8, 16, 18], 0.5); return l; },
};

/** Bake relief into the colour (crevices dark, upper edges lit) so form survives even without the normal map. */
export function paintSurface(kind: SurfaceKind, seed: number, gain = 1): { albedo: Uint8ClampedArray; normal: Uint8ClampedArray } {
  let h0 = seed >>> 0;
  for (let i = 0; i < kind.length; i++) h0 = Math.imul(h0 ^ kind.charCodeAt(i), 16777619) >>> 0;
  const l = GEN[kind](mulberry32(h0));
  const albedo = new Uint8ClampedArray(S * S * 4), normal = new Uint8ClampedArray(S * S * 4);
  const h = l.h;
  for (let y = 0; y < S; y++) {
    const row = y * S, up = wrapi(y - 1) * S, dn = wrapi(y + 1) * S, up4 = wrapi(y - 4) * S, dn4 = wrapi(y + 4) * S;
    for (let x = 0; x < S; x++) {
      const i = row + x, xl = wrapi(x - 1), xr = wrapi(x + 1);
      const cavity = h[i]! - (h[up4 + x]! + h[dn4 + x]! + h[row + wrapi(x - 4)]! + h[row + wrapi(x + 4)]!) / 4;
      const topLit = h[dn + x]! - h[up + x]!; // surface facing up (towards the roof lamps)
      const k = gain * Math.max(0.45, Math.min(1.5, 1 + cavity * 0.45 + topLit * 0.3));
      albedo[i * 4] = l.c[i * 3]! * k; albedo[i * 4 + 1] = l.c[i * 3 + 1]! * k; albedo[i * 4 + 2] = l.c[i * 3 + 2]! * k; albedo[i * 4 + 3] = 255;
      const nx = (h[row + xl]! - h[row + xr]!) * 2.2, ny = (h[dn + x]! - h[up + x]!) * 2.2, len = Math.hypot(nx, ny, 1);
      normal[i * 4] = 128 + (127 * nx) / len; normal[i * 4 + 1] = 128 + (127 * ny) / len; normal[i * 4 + 2] = 128 + 127 / len; normal[i * 4 + 3] = 255;
    }
  }
  return { albedo, normal };
}

function toTexture(data: Uint8ClampedArray, srgb: boolean): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const img = new ImageData(S, S);
  img.data.set(data);
  c.getContext("2d")!.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter; // rock an arm's length away must not break into square blocks
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = quality.level === "high" ? 8 : quality.level === "medium" ? 4 : 1;
  return t;
}

/** Painting costs tens of milliseconds a surface, so each is painted once per session and only re-uploaded per floor. */
const painted = new Map<SurfaceKind, ReturnType<typeof paintSurface>>();
function cachedPaint(kind: SurfaceKind) {
  let p = painted.get(kind);
  if (!p) painted.set(kind, (p = paintSurface(kind, 424242)));
  return p;
}

/** A plain rock skin for loose stone (cave-ins, rubble), so it matches the tunnel walls. Caller owns the texture; null without a DOM. */
export function rockSkin(): THREE.CanvasTexture | null {
  return typeof document === "undefined" ? null : toTexture(cachedPaint("rock").albedo, true);
}

/** Per-floor textures with ownership (dispose on floor swap). Low quality skips the normal maps. */
export class SurfaceSet {
  private cache = new Map<string, { map: THREE.Texture; normalMap?: THREE.Texture }>();
  get(kind: SurfaceKind): { map: THREE.Texture; normalMap?: THREE.Texture } {
    let s = this.cache.get(kind);
    if (!s) {
      const p = cachedPaint(kind);
      s = { map: toTexture(p.albedo, true), normalMap: quality.level === "low" ? undefined : toTexture(p.normal, false) };
      this.cache.set(kind, s);
    }
    return s;
  }
  dispose() {
    for (const s of this.cache.values()) for (const t of [s.map, s.normalMap]) if (t) { t.dispose(); (t.image as HTMLCanvasElement).width = 1; }
    this.cache.clear();
  }
}
