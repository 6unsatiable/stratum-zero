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
  | "crate" | "gore" | "chalk" | "hatch" | "mirror" | "hazard" | "water_noise";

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
    const n1 = fbm(rng, 4), n2 = fbm(rng, 8, 3), n3 = fbm(rng, 16, 2);
    const lo: RGB = [19, 19, 24], hi: RGB = [76, 74, 82]; // between the old (24..84) and Gemini's (14..62): keeps the strata, stays readable in a dark biome
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      // organic sedimentary strata + fractured coal seams (seamless tiling, no loud repeating squiggles)
      const strata = Math.sin((y / S) * Math.PI * 2 * 3 + n1[i]! * 6.5) * 0.5 + 0.5;
      const v = Math.pow(n1[i]!, 1.35) * 0.58 + n2[i]! * 0.28 + strata * 0.14 + (n3[i]! - 0.5) * 0.12;
      const clamped = Math.max(0, Math.min(1, v));
      const blocky = Math.floor(clamped * 9) / 9;
      const facet = n3[i]! > 0.78 ? 10 : 0;
      const col = mix(lo, hi, blocky);
      return [col[0] + facet, col[1] + facet, col[2] + facet + 2];
    });
    // subtle glossy coal facets & mineral flecks
    for (let i = 0; i < 85; i++) rect(g, rng() * S | 0, rng() * S | 0, 1 + (rng() * 2 | 0), 1, `rgba(140,145,165,${0.09 + rng() * 0.22})`);
    // fine bedding fissures (horizontal-biased, softer alpha so they don't stamp a grid)
    for (let i = 0; i < 14; i++) {
      let x = rng() * S, y = rng() * S;
      for (let k = 0; k < 4; k++) {
        const nx = x + 6 + rng() * 16, ny = y + (rng() - 0.5) * 7;
        line(g, x, y, nx, ny, 1, `rgba(4,4,6,${0.35 + rng() * 0.35})`);
        x = nx; y = ny;
      }
    }
    return c;
  },
  timber(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 6, 3);
    const planks = 4;
    const pw = S / planks;
    fillFromFn(g, (x, y) => {
      const pi = Math.floor(x / pw);
      const px = x - pi * pw;
      const tone = 0.58 + ((pi * 53) % 7) * 0.05;
      const bevel = px < 2 ? 0.45 : px < 4 ? 1.12 : px >= pw - 2 ? 0.65 : 1.0;
      const grain = Math.sin((y * 0.28 + n[y * S + x]! * 12) + pi * 2.1) * 0.5 + 0.5;
      const v = (0.42 + n[y * S + x]! * 0.55) * tone * (0.76 + grain * 0.32) * bevel;
      return [62 * v + 12, 40 * v + 8, 24 * v + 5];
    });
    for (let p = 0; p < planks; p++) rect(g, p * pw, 0, 1, S, "rgba(6,4,2,0.88)");
    for (let i = 0; i < 14; i++) { const x = rng() * S, y = rng() * S; line(g, x, y, x + (rng() - 0.5) * 3, y + 10 + rng() * 24, 1, "rgba(8,5,3,0.42)"); }
    for (let i = 0; i < 8; i++) { const x = 4 + (i % planks) * pw + rng() * (pw - 8), y = rng() * S; rect(g, x, y, 2, 2, "rgba(18,14,12,0.85)"); rect(g, x, y + 2, 1, 5, "rgba(60,34,18,0.42)"); } // nails + rust runs
    // subtle weathered grain ridges (warm muted tone, no bright white dashes)
    for (let i = 0; i < 10; i++) { const x = rng() * S, y = rng() * S; rect(g, x, y, 1, 5 + rng() * 8, "rgba(104,76,48,0.28)"); }
    return c;
  },
  concrete(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 5), m = fbm(rng, 16, 2);
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      const stain = Math.pow(n[i]!, 2.2);
      const v = 54 + n[i]! * 38 + m[i]! * 14 - stain * 21; // brightness kept near the original (the darker take lost wall detail on phones)
      const streak = Math.sin(x * 0.45 + n[i]! * 8) > 0.78 ? -7 : 0;
      // subtle formwork bevel along top/left slab seams
      const seamHi = (y === 2 || x === 2) ? 7 : 0;
      return [v * 0.92 + streak + seamHi, v * 0.96 + streak + seamHi, v + streak + seamHi + 2];
    });
    rect(g, 0, 0, S, 2, "rgba(12,13,16,0.65)");
    rect(g, 0, 0, 2, S, "rgba(12,13,16,0.65)");
    rect(g, S / 2 - 1, 0, 1, S, "rgba(16,18,22,0.35)");
    // recessed formwork tie-holes with soft mineral/rust drip (subtler than solid black squares)
    for (let i = 0; i < 4; i++) {
      const tx = 18 + (i % 2) * 74, ty = 24 + ((i / 2) | 0) * 62;
      rect(g, tx - 1, ty - 1, 5, 5, "rgba(18,20,24,0.35)");
      rect(g, tx, ty, 3, 3, "rgba(10,11,13,0.68)");
      rect(g, tx + 1, ty + 3, 1, 10 + (i * 3), "rgba(32,26,20,0.32)");
    }
    for (let i = 0; i < 12; i++) { const x = rng() * S; rect(g, x, 0, 1 + (rng() * 2 | 0), 18 + rng() * 64, "rgba(10,18,22,0.22)"); } // damp streaks
    return c;
  },
  rust(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 5, 4), m = fbm(rng, 14, 2);
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      // vertical corrugated industrial steel ribs + oxidized iron patches
      const rib = Math.sin((x / S) * Math.PI * 2 * 6) * 0.5 + 0.5;
      const ox = Math.max(0, Math.min(1, Math.pow(n[i]!, 1.15) * 1.15 + (m[i]! - 0.5) * 0.25));
      const steel: RGB = [48, 52, 58];
      const oxide: RGB = [112, 54, 26];
      const base: RGB = mix(steel, oxide, ox);
      const shade = 0.72 + rib * 0.34;
      return [base[0] * shade, base[1] * shade, base[2] * shade];
    });
    // horizontal plate seam + vertical rust runs
    rect(g, 0, S / 2 - 1, S, 2, "rgba(12,10,10,0.75)");
    rect(g, 0, S / 2 + 1, S, 1, "rgba(140,120,105,0.25)");
    for (let i = 0; i < 18; i++) { const x = rng() * S; rect(g, x, rng() * S, 1 + (rng() * 2 | 0), 14 + rng() * 44, "rgba(32,14,6,0.38)"); }
    for (let k = 0; k < 8; k++) { rect(g, 6 + k * 16, S / 2 - 5, 2, 2, "rgba(16,14,14,0.8)"); rect(g, 6 + k * 16, S / 2 + 4, 2, 2, "rgba(16,14,14,0.8)"); } // seam rivets
    for (let i = 0; i < 32; i++) rect(g, rng() * S, rng() * S, 2, 1, "rgba(155,86,44,0.35)");
    return c;
  },
  copper(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 4), v2 = fbm(rng, 10, 3);
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      const base = 14 + n[i]! * 34;
      // damp dark slate with subtle verdigris mineral wash
      const verd = Math.max(0, v2[i]! - 0.56) * 2.1;
      return [base * 0.92 + verd * 6, base * 0.98 + verd * 26, base + 4 + verd * 24];
    });
    // subtle damp mineral seepage runs
    for (let i = 0; i < 12; i++) {
      const x = rng() * S;
      rect(g, x, rng() * S, 2 + (rng() * 3 | 0), 18 + rng() * 52, "rgba(22,52,48,0.28)");
    }
    // finer, more organic oxidized copper veins (no neon lightning bolts)
    for (let k = 0; k < 3; k++) {
      let x = rng() * S, y = 0;
      for (let s = 0; s < 14; s++) {
        const nx = x + (rng() - 0.45) * 14, ny = y + 8 + rng() * 5;
        line(g, x, y, nx, ny, 2.2 + rng() * 1.4, "rgba(34,76,66,0.65)");
        line(g, x, y, nx, ny, 1.0, "rgba(158,92,50,0.82)");
        if (rng() < 0.25) rect(g, nx, ny, 1, 2, "rgba(96,170,148,0.55)");
        x = nx; y = ny;
      }
    }
    return c;
  },
  floor_dirt(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 5, 4), m = fbm(rng, 20, 2);
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      const rut = Math.sin((x / S) * Math.PI * 2 * 2 + n[i]! * 2.5) * 4;
      const v = 20 + n[i]! * 30 + (m[i]! > 0.78 ? 14 : 0) + rut;
      return [v * 1.14, v * 0.98, v * 0.8];
    });
    for (let i = 0; i < 150; i++) {
      const v = 38 + rng() * 44 | 0;
      rect(g, rng() * S, rng() * S, 1 + (rng() * 2 | 0), 1 + (rng() * 2 | 0), `rgba(${v + 12},${v + 4},${Math.max(0, v - 8)},0.65)`);
    }
    for (let i = 0; i < 14; i++) { const x = rng() * S, y = rng() * S; rect(g, x, y, 4 + rng() * 8, 2, "rgba(12,10,8,0.35)"); }
    return c;
  },
  floor_mud(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 4, 4), m = fbm(rng, 14, 2);
    fillFromFn(g, (x, y) => {
      const i = y * S + x;
      const v = 12 + n[i]! * 24 + (m[i]! > 0.72 ? 6 : 0);
      return [v * 0.78, v * 1.04, v * 1.06];
    });
    for (let i = 0; i < 28; i++) rect(g, rng() * S, rng() * S, 5 + rng() * 12, 2, "rgba(42,68,70,0.35)");
    for (let i = 0; i < 36; i++) rect(g, rng() * S, rng() * S, 2, 2, "rgba(10,16,18,0.45)");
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
    fillFromFn(g, (x, y) => { const v = 18 + n[y * S + x]! * 28; return [v, v, v + 2]; });
    g.lineCap = "round";
    for (let i = 0; i < 80; i++) {
      const x = rng() * S, y = rng() * S, a = rng() * Math.PI, v = (95 + rng() * 85) | 0;
      line(g, x, y, x + Math.cos(a) * (10 + rng() * 14), y + Math.sin(a) * (10 + rng() * 14), 1, `rgba(${v},${v},${v + 4},0.32)`);
    }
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
    const n = fbm(rng, 8, 3), grime = fbm(rng, 4, 3);
    fillFromFn(g, (x, y) => {
      const slat = Math.floor(y / 21);
      const sy = y - slat * 21;
      const bevel = sy < 3 ? 1.2 : sy > 17 ? 0.6 : 1.0;
      const grain = Math.sin(y * 0.9 + n[y * S + x]! * 14 + slat * 3.1) * 0.5 + 0.5;
      const v = (0.42 + n[y * S + x]! * 0.4) * (0.76 + grain * 0.3) * bevel * (0.82 + ((slat * 37) % 5) * 0.07) * (1.15 - grime[y * S + x]! * 0.5);
      return [70 * v + 10, 49 * v + 7, 28 * v + 4];
    });
    for (let s = 0; s < 7; s++) rect(g, 0, s * 21, S, 2, "rgba(8,5,2,0.92)");
    // diagonal brace board with a lit top edge and a shadow under it (the frame around the face is real geometry)
    g.lineCap = "butt";
    for (const [off, w, col] of [[5, 16, "rgba(8,5,2,0.55)"], [0, 15, "rgba(78,55,32,0.96)"], [-7, 2, "rgba(140,108,70,0.7)"], [7, 2, "rgba(20,12,6,0.9)"]] as const) {
      g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(2, S - 2 + off); g.lineTo(S - 2, 2 + off); g.stroke();
    }
    for (const [x, y] of [[16, S - 20], [S - 20, 16], [14, 10], [S - 16, 10], [14, S - 9], [S - 16, S - 9]] as const) { // nail heads with rust weeping below
      rect(g, x, y, 3, 3, "rgba(150,140,122,0.85)"); rect(g, x, y + 3, 2, 8, "rgba(96,46,18,0.5)");
    }
    // stencilled lot number, mostly scraped away
    g.fillStyle = "rgba(200,190,160,0.34)";
    for (const [x, y, w, h] of [[30, 32, 3, 14], [36, 32, 10, 3], [36, 43, 10, 3], [43, 35, 3, 8], [51, 32, 3, 14], [57, 32, 9, 3], [57, 38, 8, 3], [57, 43, 9, 3]] as const) g.fillRect(x, y, w, h);
    for (let i = 0; i < 40; i++) rect(g, rng() * S, rng() * S, 2 + rng() * 6, 1, "rgba(8,5,2,0.45)"); // scrapes
    return c;
  },
  gore(rng) {
    // 2x2 atlas on transparent bg (64x64 cells): claw gouges, dragging handprints, drag smear, tall thin watcher
    const [c, g] = canvas();
    g.clearRect(0, 0, S, S);
    g.lineCap = "round"; g.lineJoin = "round";
    const stroke = (pts: number[], w: number, col: string) => {
      g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(pts[0]!, pts[1]!);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i]!, pts[i + 1]!);
      g.stroke();
    };
    const blob = (x: number, y: number, r: number, col: string) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
    // claws: four raking furrows with a pale scraped edge
    for (let i = 0; i < 4; i++) {
      const x = 10 + i * 11 + rng() * 4, y = 5 + rng() * 7;
      const pts = [x, y, x + 6 + rng() * 3, y + 9, x + 8 + rng() * 2, y + 17, x + 6 + rng() * 5, y + 27, x + 9 + rng() * 6, y + 34 + rng() * 14];
      stroke(pts.map((v, k) => (k % 2 ? v : v + 1.6)), 2, "rgba(215,196,170,0.85)");
      stroke(pts.slice(0, 6), 3.6, "rgba(8,4,4,0.95)"); stroke(pts.slice(4), 2.2, "rgba(8,4,4,0.95)");
    }
    // handprints that slide downward
    for (const [hx, hy] of [[84, 18], [106, 30]] as const) {
      const col = "rgba(122,14,10,0.95)";
      blob(hx, hy + 10, 6, col);
      for (let f = 0; f < 4; f++) stroke([hx - 5 + f * 3.4, hy + 6, hx - 8 + f * 5, hy - 6 - (f === 1 || f === 2 ? 3 : 0)], 2.4, col);
      stroke([hx - 5, hy + 12, hx - 12, hy + 6], 2.6, col);
      for (let f = 0; f < 3; f++) stroke([hx - 4 + f * 4, hy + 14, hx - 4 + f * 4 + rng() * 2, hy + 24 + rng() * 9], 2, "rgba(70,8,6,0.55)");
    }
    // drag smear: ragged dried streaks (cell is stretched along the floor)
    for (let i = 0; i < 26; i++) {
      const x = 20 + rng() * 24, y = 68 + rng() * 40;
      stroke([x, y, x + rng() * 6 - 3, Math.min(125, y + 8 + rng() * 22)], 1.5 + rng() * 4, `rgba(${74 + (rng() * 46 | 0)},8,6,${0.5 + rng() * 0.45})`);
    }
    for (let i = 0; i < 22; i++) blob(12 + rng() * 40, 68 + rng() * 56, 0.8 + rng() * 1.8, "rgba(60,7,5,0.8)");
    // the watcher: starved, too tall, scratched over and over
    const ink = "rgba(4,3,4,0.9)";
    for (let k = 0; k < 4; k++) {
      const j = () => (rng() - 0.5) * 2.6;
      stroke([96 + j(), 76 + j(), 95 + j(), 98 + j()], 2.6, ink); // spine
      stroke([95 + j(), 98, 88 + j(), 112, 86 + j(), 127], 1.6, ink); stroke([95 + j(), 98, 102 + j(), 112, 103 + j(), 127], 1.6, ink);
      stroke([96, 79, 85 + j(), 92, 80 + j(), 112, 77 + j(), 117], 1.3, ink); stroke([96, 79, 108 + j(), 93, 111 + j(), 113, 115 + j(), 118], 1.3, ink);
      blob(96 + j(), 72 + j(), 5.5, ink);
    }
    blob(93.8, 71.5, 1.1, "rgba(235,232,220,1)"); blob(98.4, 71.5, 1.1, "rgba(235,232,220,1)");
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
    // monochrome charcoal / graphite / chalk scribble strokes (single scalar v per stroke — never RGB rainbow)
    for (let i = 0; i < 82; i++) {
      const x = rng() * S, y = rng() * S;
      const cross = rng() < 0.26;
      const a = cross ? 0.55 + rng() * 0.4 : -0.85 + rng() * 0.35;
      const len = 12 + rng() * 26, w = 0.85 + rng() * 1.05;
      const v = (145 + rng() * 85) | 0;
      const col = `rgba(${v},${v},${Math.min(255, v + 6)},${0.22 + rng() * 0.45})`;
      line(g, x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, w, col);
      if (rng() < 0.32) line(g, x + 2.5, y, x + 2.5 + Math.cos(a) * len * 0.82, y + Math.sin(a) * len * 0.82, w * 0.85, col);
    }
    for (let k = 0; k < 3; k++) { // little ballpoint eyes
      const ex = rng() * S, ey = rng() * S; g.strokeStyle = "rgba(218,220,226,0.7)"; g.lineWidth = 1;
      wrap(g, (ox, oy) => { g.beginPath(); g.ellipse(ex + ox, ey + oy, 6, 3, 0, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(ex + ox, ey + oy, 1.4, 0, Math.PI * 2); g.stroke(); });
    }
    return c;
  },
  mirror(rng) {
    const [c, g] = canvas();
    const n = fbm(rng, 3, 3);
    fillFromFn(g, (x, y) => {
      // tarnished silvered glass: darker towards the frame edges (foxing) so center reflection reads clearly
      const ex = Math.abs((x / S) * 2 - 1), ey = Math.abs((y / S) * 2 - 1);
      const fox = Math.max(ex, ey) > 0.78 ? 0.45 : 1;
      const v = (10 + n[y * S + x]! * 22 + (y / S) * 14) * fox;
      return [v * 0.88, v * 0.96, v * 1.06];
    }, 255);
    for (let i = 0; i < 48; i++) { const x = rng() * S, y = rng() * S; line(g, x, y, x + (rng() - 0.5) * 48, y + (rng() - 0.5) * 48, 0.5 + rng() * 0.6, `rgba(180,192,202,${0.08 + rng() * 0.22})`); }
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
const DECALS = new Set<TexKind>(["chalk", "gore", "hatch"]);

const WALL_KINDS = new Set<TexKind>(["coal", "timber", "concrete", "rust", "copper"]);
/** Bake ambient-occlusion-style darkening into wall tiles (floor/ceiling seam strongest) so lit walls show form, not a slab. */
function edgeShade(c: HTMLCanvasElement, rng: Rng) {
  const g = c.getContext("2d"); if (!g) return;
  const w = c.width, h = c.height;
  // rot: black seep running down from the roof, and thin veins crawling up from the floor
  g.lineCap = "round";
  for (let i = 0; i < 7; i++) {
    const x = rng() * w, len = 18 + rng() * 60;
    rect(g, x, 0, 1 + (rng() * 3 | 0), len, "rgba(6,3,3,0.45)");
    rect(g, x, len, 1, 4 + rng() * 14, "rgba(6,3,3,0.3)");
  }
  for (let i = 0; i < 4; i++) {
    let x = rng() * w, y = h;
    for (let s = 0; s < 7; s++) {
      const nx = x + (rng() - 0.5) * 16, ny = y - 4 - rng() * 9;
      line(g, x, y, nx, ny, 2.4 - s * 0.28, "rgba(14,3,5,0.7)");
      if (rng() < 0.4) line(g, nx, ny, nx + (rng() - 0.5) * 22, ny - rng() * 8, 1, "rgba(14,3,5,0.55)");
      x = nx; y = ny;
    }
  }
  let gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, "rgba(0,0,0,0.38)"); gr.addColorStop(0.14, "rgba(0,0,0,0)"); gr.addColorStop(0.8, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(0,0,0,0.5)");
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  gr = g.createLinearGradient(0, 0, w, 0);
  gr.addColorStop(0, "rgba(0,0,0,0.2)"); gr.addColorStop(0.07, "rgba(0,0,0,0)"); gr.addColorStop(0.93, "rgba(0,0,0,0)"); gr.addColorStop(1, "rgba(0,0,0,0.2)");
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
}

export function generateTexture(kind: TexKind, seed = 1): THREE.CanvasTexture {
  let h = seed >>> 0;
  for (let i = 0; i < kind.length; i++) h = (Math.imul(h ^ kind.charCodeAt(i), 16777619)) >>> 0;
  const c = gen[kind](mulberry32(h));
  if (WALL_KINDS.has(kind)) edgeShade(c, mulberry32(h ^ 0x5eeb));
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
