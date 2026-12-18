import * as THREE from "three";
import { mulberry32, type Rng } from "@stratum/shared";

/**
 * Procedural 128x128 nearest-filter tiling textures. No external assets.
 * TextureSet owns every texture it creates; call dispose() on floor swap.
 */
export type TexKind =
  | "coal" | "timber" | "concrete" | "rust" | "copper"
  | "floor_dirt" | "floor_mud" | "floor_concrete" | "floor_graphite" | "floor_plate"
  | "ceil_rock" | "ceil_planks" | "ceil_concrete"
  | "crate" | "chalk" | "hatch" | "mirror" | "hazard" | "water_noise";

const S = 128;

/** Tileable value noise (wraps), returns [0,1] values, size S*S. */
function tileNoise(rng: Rng, cells: number, size = S): Float32Array {
  const lat = new Float32Array(cells * cells);
  for (let i = 0; i < lat.length; i++) lat[i] = rng();
  const out = new Float32Array(size * size);
  const sm = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells, y0 = Math.floor(fy), ty = sm(fy - y0);
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, x0 = Math.floor(fx), tx = sm(fx - x0);
      const a = lat[(y0 % cells) * cells + (x0 % cells)]!, b = lat[(y0 % cells) * cells + ((x0 + 1) % cells)]!;
      const c = lat[((y0 + 1) % cells) * cells + (x0 % cells)]!, d = lat[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)]!;
      out[y * size + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}
function fbm(rng: Rng, base: number, oct = 4): Float32Array {
  const out = new Float32Array(S * S);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const n = tileNoise(rng, base << o);
    for (let i = 0; i < out.length; i++) out[i]! += n[i]! * amp;
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i]! /= tot;
  return out;
}

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = c.height = S;
  return [c, c.getContext("2d", { willReadFrequently: true })!];
}
function fillFromFn(g: CanvasRenderingContext2D, fn: (x: number, y: number) => RGB, alpha = 255) {
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const c = fn(x, y), i = (y * S + x) * 4;
    img.data[i] = clamp8(c[0]); img.data[i + 1] = clamp8(c[1]); img.data[i + 2] = clamp8(c[2]); img.data[i + 3] = alpha;
  }
  g.putImageData(img, 0, 0);
}
/** wrap-aware draw: draws the same op at 9 offsets so strokes tile. */
function wrap(g: CanvasRenderingContext2D, draw: (ox: number, oy: number) => void) {
  for (let oy = -S; oy <= S; oy += S) for (let ox = -S; ox <= S; ox += S) draw(ox, oy);
}
function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, w: number, col: string) {
  wrap(g, (ox, oy) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x0 + ox, y0 + oy); g.lineTo(x1 + ox, y1 + oy); g.stroke(); });
}
function rect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, col: string) {
  wrap(g, (ox, oy) => { g.fillStyle = col; g.fillRect(x + ox, y + oy, w, h); });
}

const gen: Record<TexKind, (rng: Rng) => HTMLCanvasElement> = {
  coal(rng) {
    const [c, g] = canvas();
    const n1 = fbm(rng, 4), n2 = fbm(rng, 8, 3);
    const lo: RGB = [24, 24, 29], hi: RGB = [84, 82, 90];
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      const v = Math.pow(n1[i]!, 1.4) * 0.8 + n2[i]! * 0.35;
      const blocky = Math.floor(v * 7) / 7; // chunky seams
      return mix(lo, hi, blocky);
    });
    // glints (coal facets)
    for (let i = 0; i < 90; i++) rect(g, rng() * S | 0, rng() * S | 0, 1 + (rng() * 2 | 0), 1, `rgba(150,150,165,${0.12 + rng() * 0.3})`);
    // cracks
    for (let i = 0; i < 7; i++) {
      let x = rng() * S, y = rng() * S;
      for (let k = 0; k < 6; k++) { const nx = x + (rng() - 0.5) * 26, ny = y + (rng() - 0.3) * 22; line(g, x, y, nx, ny, 1, "rgba(0,0,0,0.75)"); x = nx; y = ny; }
    }
    return c;
  },
  timber(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 6, 3);
    const planks = 4;
    fillFromFn(g, (x, y) => {
      const pi = Math.floor(x / (S / planks));
      const tone = 0.55 + ((pi * 53) % 7) * 0.05;
      const grain = Math.sin((y * 0.35 + n[(y * S + x)]! * 14) + pi * 2.1) * 0.5 + 0.5;
      const v = (0.4 + n[y * S + x]! * 0.6) * tone * (0.75 + grain * 0.35);
      return [58 * v + 14, 38 * v + 10, 23 * v + 6];
    });
    for (let p = 0; p < planks; p++) rect(g, p * (S / planks), 0, 2, S, "rgba(5,3,2,0.9)");
    for (let i = 0; i < 12; i++) { const x = rng() * S, y = rng() * S; line(g, x, y, x + (rng() - 0.5) * 4, y + 8 + rng() * 24, 1, "rgba(0,0,0,0.5)"); }
    for (let i = 0; i < 8; i++) { const x = 3 + rng() * (S - 6), y = rng() * S; rect(g, x, y, 2, 2, "rgba(20,16,14,0.9)"); rect(g, x, y + 1, 1, 6, "rgba(70,40,20,0.5)"); } // nails + rust runs
    // splinter notches
    for (let i = 0; i < 9; i++) { const x = rng() * S, y = rng() * S; rect(g, x, y, 1, 4 + rng() * 6, "rgba(130,98,66,0.55)"); }
    return c;
  },
  concrete(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 5), m = fbm(rng, 16, 2);
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      const stain = Math.pow(n[i]!, 2);
      const v = 54 + n[i]! * 40 + m[i]! * 14 - stain * 22;
      const streak = Math.sin(x * 0.9 + n[i]! * 9) > 0.7 ? -10 : 0;
      return [v * 0.92 + streak, v * 0.97 + streak, v + streak + 2];
    });
    rect(g, 0, 0, S, 2, "rgba(10,10,12,0.8)");
    rect(g, 0, 0, 2, S, "rgba(10,10,12,0.8)");
    rect(g, S / 2 - 1, 0, 1, S, "rgba(20,20,22,0.45)");
    for (let i = 0; i < 4; i++) rect(g, 18 + (i % 2) * 74, 22 + ((i / 2) | 0) * 62, 4, 4, "rgba(8,8,10,0.85)"); // tie-holes
    for (let i = 0; i < 14; i++) { const x = rng() * S; rect(g, x, 0, 1 + (rng() * 2 | 0), 20 + rng() * 80, "rgba(8,18,22,0.28)"); } // wet streaks
    return c;
  },
  rust(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 6, 4);
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      const rib = Math.sin((y / S) * Math.PI * 2 * 8) * 0.5 + 0.5;
      const r = Math.pow(n[i]!, 1.2);
      const base: RGB = mix([46, 30, 22], [128, 62, 28], r);
      const dark = 0.65 + rib * 0.45;
      return [base[0] * dark, base[1] * dark, base[2] * dark];
    });
    for (let i = 0; i < 16; i++) { const x = rng() * S; rect(g, x, rng() * S, 1 + (rng() * 3 | 0), 12 + rng() * 40, "rgba(25,10,4,0.4)"); }
    for (let r = 0; r < 4; r++) for (let k = 0; k < 8; k++) rect(g, 6 + k * 16, 8 + r * 32, 3, 3, "rgba(20,12,8,0.85)"); // rivets
    for (let i = 0; i < 40; i++) rect(g, rng() * S, rng() * S, 2, 1, "rgba(180,100,50,0.5)");
    return c;
  },
  copper(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 4), v2 = fbm(rng, 10, 3);
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      const base = 12 + n[i]! * 38;
      return [base, base, base + 4 + v2[i]! * 4];
    });
    for (let k = 0; k < 4; k++) {
      let x = rng() * S, y = 0;
      for (let s = 0; s < 14; s++) {
        const nx = x + (rng() - 0.35) * 18, ny = y + 8 + rng() * 6;
        line(g, x, y, nx, ny, 3 + rng() * 2, "rgba(40,95,82,0.9)");
        line(g, x, y, nx, ny, 1.4, "rgba(200,110,60,0.95)");
        if (rng() < 0.4) rect(g, nx, ny, 2, 2, "rgba(120,235,195,0.8)");
        x = nx; y = ny;
      }
    }
    return c;
  },
  floor_dirt(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 5, 4), m = fbm(rng, 24, 1);
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      const v = 22 + n[i]! * 32 + (m[i]! > 0.82 ? 20 : 0);
      return [v * 1.15, v, v * 0.82];
    });
    for (let i = 0; i < 120; i++) rect(g, rng() * S, rng() * S, 1 + (rng() * 2 | 0), 1 + (rng() * 2 | 0), `rgba(${60 + rng() * 40 | 0},${52 + rng() * 30 | 0},${40 + rng() * 20 | 0},0.7)`);
    return c;
  },
  floor_mud(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 4, 4);
    fillFromFn(g, (x, y) => {
      const v = 14 + n[y * S + x]! * 26;
      return [v * 0.9, v * 1.05, v * 0.95];
    });
    for (let i = 0; i < 20; i++) rect(g, rng() * S, rng() * S, 6 + rng() * 10, 2, "rgba(60,80,76,0.35)");
    return c;
  },
  floor_concrete(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 6, 3);
    fillFromFn(g, (x, y) => {
      const v = 40 + n[y * S + x]! * 36;
      return [v, v, v + 3];
    });
    rect(g, 0, 0, S, 2, "rgba(6,6,8,0.9)"); rect(g, 0, 0, 2, S, "rgba(6,6,8,0.9)");
    for (let i = 0; i < 8; i++) { const x = rng() * S, y = rng() * S; line(g, x, y, x + rng() * 30 - 15, y + rng() * 30 - 15, 1, "rgba(0,0,0,0.6)"); }
    for (let i = 0; i < 5; i++) rect(g, rng() * S, rng() * S, 14 + rng() * 20, 6 + rng() * 10, "rgba(20,16,10,0.35)"); // oil stains
    return c;
  },
  floor_graphite(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 5, 3);
    fillFromFn(g, (x, y) => { const v = 20 + n[y * S + x]! * 30; return [v, v, v]; });
    g.lineCap = "round";
    for (let i = 0; i < 70; i++) { const x = rng() * S, y = rng() * S, a = rng() * Math.PI; line(g, x, y, x + Math.cos(a) * 16, y + Math.sin(a) * 16, 1, `rgba(${100 + rng() * 80 | 0},${100 + rng() * 80 | 0},${100 + rng() * 80 | 0},0.35)`); }
    return c;
  },
  floor_plate(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 6, 3);
    fillFromFn(g, (x, y) => { const v = 52 + n[y * S + x]! * 24; return [v * 0.95, v, v * 1.05]; });
    // diamond tread pattern
    g.strokeStyle = "rgba(15,15,18,0.8)"; g.lineWidth = 2;
    for (let y = 0; y < S; y += 16) for (let x = 0; x < S; x += 16) {
      const a = ((x + y) / 16) % 2 === 0;
      line(g, x + 2, y + (a ? 2 : 14), x + 14, y + (a ? 14 : 2), 2, "rgba(18,18,22,0.85)");
      line(g, x + 3, y + (a ? 3 : 13), x + 13, y + (a ? 13 : 3), 1, "rgba(150,150,160,0.25)");
    }
    return c;
  },
  ceil_rock(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 3, 4);
    fillFromFn(g, (x, y) => { const v = 8 + n[y * S + x]! * 26; return [v, v, v + 2]; });
    for (let i = 0; i < 6; i++) { const x = rng() * S, y = rng() * S; line(g, x, y, x + rng() * 34 - 17, y + rng() * 34 - 17, 2, "rgba(0,0,0,0.8)"); }
    return c;
  },
  ceil_planks(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 6, 3);
    fillFromFn(g, (x, y) => {
      const pi = Math.floor(y / 32);
      const grain = Math.sin(x * 0.2 + n[y * S + x]! * 12 + pi) * 0.5 + 0.5;
      const v = (0.3 + n[y * S + x]! * 0.5) * (0.7 + grain * 0.4);
      return [44 * v + 6, 28 * v + 4, 16 * v + 3];
    });
    for (let p = 0; p < 4; p++) rect(g, 0, p * 32, S, 2, "rgba(0,0,0,0.9)");
    return c;
  },
  ceil_concrete(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 5, 3);
    fillFromFn(g, (x, y) => { const v = 22 + n[y * S + x]! * 26; return [v, v, v + 2]; });
    rect(g, 0, 0, S, 3, "rgba(0,0,0,0.9)"); rect(g, 0, 0, 3, S, "rgba(0,0,0,0.9)");
    for (let i = 0; i < 6; i++) rect(g, rng() * S, rng() * S, 2, 20 + rng() * 40, "rgba(10,25,28,0.35)");
    return c;
  },
  crate(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 8, 3);
    fillFromFn(g, (x, y) => {
      const slat = Math.floor(y / 16);
      const grain = Math.sin(x * 0.3 + n[y * S + x]! * 10 + slat * 3) * 0.5 + 0.5;
      const v = (0.45 + n[y * S + x]! * 0.4) * (0.7 + grain * 0.4);
      return [76 * v + 12, 54 * v + 8, 30 * v + 4];
    });
    for (let s = 0; s < 8; s++) rect(g, 0, s * 16, S, 1, "rgba(0,0,0,0.9)");
    rect(g, 0, 0, 12, S, "rgba(36,24,12,0.9)"); rect(g, S - 12, 0, 12, S, "rgba(36,24,12,0.9)");
    for (let k = 0; k < 4; k++) { rect(g, 5, 10 + k * 32, 2, 2, "rgba(150,140,120,0.8)"); rect(g, S - 7, 10 + k * 32, 2, 2, "rgba(150,140,120,0.8)"); }
    return c;
  },
  chalk(rng) {
    // 2x2 atlas of chalk scribbles on transparent bg (each cell 64x64)
    const [c, g] = canvas();
    g.clearRect(0, 0, S, S);
    g.lineCap = "round"; g.lineJoin = "round";
    const stroke = (pts: [number, number][], w = 2, a = 0.85) => {
      g.strokeStyle = `rgba(235,232,215,${a})`; g.lineWidth = w; g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x + (rng() - 0.5), y + (rng() - 0.5)) : g.moveTo(x, y))); g.stroke();
    };
    // cell 0: tally marks + X
    for (let i = 0; i < 4; i++) stroke([[8 + i * 7, 8], [9 + i * 7, 30]]);
    stroke([[6, 26], [38, 10]]);
    stroke([[44, 8], [60, 28]], 3); stroke([[60, 8], [44, 28]], 3);
    stroke([[8, 44], [30, 40], [52, 46], [58, 58]], 2, 0.6);
    // cell 1: arrow + "NO"
    stroke([[72, 20], [120, 20]], 3); stroke([[108, 10], [122, 20], [108, 30]], 3);
    stroke([[74, 50], [74, 38], [86, 50], [86, 38]], 2); stroke([[96, 44], [100, 38], [108, 38], [112, 44], [108, 52], [100, 52], [96, 44]], 2);
    // cell 2: eyes (watching)
    for (let e = 0; e < 3; e++) {
      const ex = 16 + e * 20, ey = 84 + (e % 2) * 14;
      g.strokeStyle = "rgba(235,232,215,0.85)"; g.lineWidth = 1.6; g.beginPath(); g.ellipse(ex, ey, 8, 4.5, 0, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "rgba(235,232,215,0.9)"; g.beginPath(); g.arc(ex + (rng() - 0.5) * 3, ey, 2, 0, Math.PI * 2); g.fill();
    }
    // cell 3: spiral + numbers
    g.strokeStyle = "rgba(235,232,215,0.8)"; g.lineWidth = 2; g.beginPath();
    for (let t = 0; t < 22; t += 0.3) { const r = t * 1.2; const x = 96 + Math.cos(t) * r, y = 92 + Math.sin(t) * r; t ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
    stroke([[72, 120], [90, 120]], 2); stroke([[96, 112], [96, 124], [104, 124]], 2); stroke([[112, 112], [118, 124]], 2);
    return c;
  },
  hatch(rng) {
    const [c, g] = canvas();
    g.clearRect(0, 0, S, S);
    g.lineCap = "round";
    for (let i = 0; i < 55; i++) {
      const x = rng() * S, y = rng() * S, a = -0.8 + rng() * 0.35;
      const len = 14 + rng() * 26, w = 1.6 + rng() * 1.6;
      const col = `rgba(${150 + rng() * 80 | 0},${150 + rng() * 80 | 0},${150 + rng() * 80 | 0},${0.25 + rng() * 0.5})`;
      line(g, x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, w, col);
      if (rng() < 0.3) line(g, x + 3, y, x + 3 + Math.cos(a) * len * 0.8, y + Math.sin(a) * len * 0.8, w, col);
    }
    for (let k = 0; k < 3; k++) { // little ballpoint eyes
      const ex = rng() * S, ey = rng() * S; g.strokeStyle = "rgba(220,220,230,0.65)"; g.lineWidth = 1;
      wrap(g, (ox, oy) => { g.beginPath(); g.ellipse(ex + ox, ey + oy, 6, 3, 0, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(ex + ox, ey + oy, 1.4, 0, Math.PI * 2); g.stroke(); });
    }
    return c;
  },
  mirror(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 3, 3);
    fillFromFn(g, (x, y) => { const v = 14 + n[y * S + x]! * 30 + (y / S) * 20; return [v * 0.9, v, v * 1.08]; }, 255);
    for (let i = 0; i < 70; i++) { const x = rng() * S, y = rng() * S; line(g, x, y, x + (rng() - 0.5) * 60, y + (rng() - 0.5) * 60, 0.6 + rng() * 0.8, `rgba(200,210,220,${0.1 + rng() * 0.35})`); }
    return c;
  },
  hazard(rng) {
    const [c, g] = canvas();
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const stripe = ((x + y) >> 4) & 1;
      const w = 0.75 + rng() * 0.25;
      g.fillStyle = stripe ? `rgb(${190 * w | 0},${150 * w | 0},${20 * w | 0})` : `rgb(${14 * w | 0},${14 * w | 0},${14 * w | 0})`;
      g.fillRect(x, y, 1, 1);
    }
    for (let i = 0; i < 30; i++) rect(g, rng() * S, rng() * S, 3 + rng() * 10, 2, "rgba(60,50,40,0.5)");
    return c;
  },
  water_noise(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 6, 3);
    fillFromFn(g, (x, y) => { const v = 20 + n[y * S + x]! * 60; return [v * 0.6, v * 0.95, v]; });
    return c;
  },
};

/** Textures that are not tile/colour data (alpha decals) need clamp-friendly settings; all still Nearest. */
const DECALS = new Set<TexKind>(["chalk", "hatch"]);

export function generateTexture(kind: TexKind, seed = 1): THREE.CanvasTexture {
  let h = seed >>> 0;
  for (let i = 0; i < kind.length; i++) h = (Math.imul(h ^ kind.charCodeAt(i), 16777619)) >>> 0;
  const c = gen[kind](mulberry32(h));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapLinearFilter;
  t.wrapS = t.wrapT = DECALS.has(kind) ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 1;
  return t;
}

/** Lazy per-floor texture cache with ownership. */
export class TextureSet {
  private cache = new Map<TexKind, THREE.CanvasTexture>();
  constructor(private seed = 1) {}
  get(kind: TexKind): THREE.CanvasTexture {
    let t = this.cache.get(kind);
    if (!t) { t = generateTexture(kind, this.seed); this.cache.set(kind, t); }
    return t;
  }
  dispose() {
    for (const t of this.cache.values()) { t.dispose(); (t.image as HTMLCanvasElement).width = 1; }
    this.cache.clear();
  }
}
