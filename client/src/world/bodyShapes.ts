/**
 * Lofted body shapes for the miner (lobby, teammates, mirrors, mimics): rounded-rectangle rings stacked along y, so limbs
 * taper, chests swell and heads have a jaw instead of being stacked boxes. Geometry is owned by the caller's Kit.
 */
import * as THREE from "three";

/** one ring: height, half width, half depth, depth offset (negative z is the front) */
export type Ring = readonly [y: number, hw: number, hd: number, z?: number];

/** `square` is the superellipse exponent of the cross-section: 2 = round, 4 = a soft box with a nearly flat front. */
export function loft(rings: readonly Ring[], square = 2.6, seg = 14): THREE.BufferGeometry {
  const sorted = [...rings].sort((a, b) => a[0] - b[0]);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const e = 2 / square;
  const lo = sorted[0]![0], span = sorted[sorted.length - 1]![0] - lo || 1;
  for (const [y, hw, hd, z = 0] of sorted) {
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(Math.sign(c) * Math.abs(c) ** e * hw, y, Math.sign(s) * Math.abs(s) ** e * hd + z);
      uv.push((i / seg) * 4, ((y - lo) / span) * Math.max(1, span * 3));
    }
  }
  const w = seg + 1;
  for (let j = 0; j + 1 < sorted.length; j++) for (let i = 0; i < seg; i++) {
    const a = j * w + i;
    idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
  }
  // flat caps, with their own vertices so the rim stays crisp
  for (const [j, up] of [[0, false], [sorted.length - 1, true]] as const) {
    const [y, , , z = 0] = sorted[j]!;
    const c = pos.length / 3;
    pos.push(0, y, z); uv.push(0.5, 0.5);
    for (let i = 0; i <= seg; i++) { const k = (j * w + i) * 3; pos.push(pos[k]!, y, pos[k + 2]!); uv.push(0.5, 0.5); }
    for (let i = 0; i < seg; i++) idx.push(...(up ? [c, c + 2 + i, c + 1 + i] : [c, c + 1 + i, c + 2 + i]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A limb segment hanging from y = top to y = bottom; `bulge` swells the muscle below the joint. Rounded at both ends. */
export function limb(top: number, bottom: number, rTop: number, rBottom: number, depth = 1.08, bulge = 1.08): THREE.BufferGeometry {
  const len = top - bottom;
  const r = (t: number) => (rTop + (rBottom - rTop) * t) * (1 + (bulge - 1) * Math.sin(Math.PI * Math.min(1, t * 1.6)));
  return loft([0, 0.05, 0.14, 0.32, 0.5, 0.72, 0.93, 1].map((t): Ring => {
    const k = t === 0 ? 0.62 : t === 1 ? 0.8 : t === 0.05 ? 0.92 : 1;
    return [top - t * len, r(t) * k, r(t) * k * depth];
  }));
}

/** Chest and back: waist at y0, swelling to the shoulders, which slope in to the neck at y1. */
export function chest(width: number, y0: number, y1: number, hd: number): THREE.BufferGeometry {
  const h = y1 - y0, w = width / 2;
  const at = (t: number, kw: number, kd: number): Ring => [y0 + t * h, w * kw, hd * kd];
  return loft([at(0, 0.9, 0.92), at(0.22, 0.88, 0.93), at(0.5, 0.98, 1), at(0.74, 1.08, 1.03), at(0.88, 1.08, 0.96), at(0.96, 0.88, 0.84), at(1, 0.5, 0.62)], 3.6, 18);
}

/** A coat shell or skirt: nearly straight walls that may flare toward the hem. */
export function coat(width: number, y0: number, y1: number, depth: number, flare = 1, top = 0.94): THREE.BufferGeometry {
  const w = width / 2, d = depth / 2, h = y1 - y0;
  const at = (t: number, k: number): Ring => [y0 + t * h, w * k, d * k];
  return loft([at(0, flare * 0.98), at(0.04, flare), at(0.5, (1 + flare) / 2), at(0.9, 1), at(1, top)], 3.6, 18);
}

/** Skull, cheeks and jaw, centred on the head joint; the face stays nearly flat at z = -hd so eyes and marks sit on it. */
export function head(hw: number, hd: number, jaw: number, crown: number): THREE.BufferGeometry {
  return loft([
    [0.005, hw * jaw * 0.6, hd * 0.6, -hd * 0.22], [0.035, hw * jaw * 0.92, hd * 0.88, -hd * 0.1],
    [0.1, hw * 0.96, hd], [0.17, hw, hd], [0.23, hw * 0.98, hd * 0.99], [0.265, hw * crown, hd * crown], [0.29, hw * crown * 0.55, hd * crown * 0.6],
  ], 3.2, 18);
}

/** Boot or shoe: a rounded sole plate rising to an ankle set back from the toe. */
export function boot(width: number, height: number, length: number): THREE.BufferGeometry {
  const w = width / 2, l = length / 2, h = height / 2;
  return loft([
    [-h, w * 0.94, l * 0.95], [-h * 0.6, w, l], [h * 0.1, w * 0.96, l * 0.94, l * 0.04], [h * 0.7, w * 0.9, l * 0.68, l * 0.28], [h, w * 0.82, l * 0.56, l * 0.36],
  ], 2.8, 14);
}
