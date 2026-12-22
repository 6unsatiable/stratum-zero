/**
 * Shared prop geometry: bevelled timber and steel, hooped barrels, jagged rock, I-beams, chains and soft contact shadows.
 * Everything is flat-shaded low-poly and built to be merged (per material) into the floor mesh or baked per item,
 * so a detailed prop costs triangles, not draw calls. Visual only: colliders stay in shared/props.ts.
 */
import * as THREE from "three";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mulberry32, type Vec3 } from "@stratum/shared";

const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = make()));
  return g;
}

/** 0..1 UVs per face from the dominant normal axis, so bevelled shapes take face textures (crates) like a BoxGeometry. */
function faceUv(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.computeBoundingBox();
  const bb = g.boundingBox!, p = g.attributes.position!, n = g.attributes.normal!;
  const size = bb.getSize(new THREE.Vector3());
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = (p.getX(i) - bb.min.x) / size.x, y = (p.getY(i) - bb.min.y) / size.y, z = (p.getZ(i) - bb.min.z) / size.z;
    const [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
    uv[i * 2] = u; uv[i * 2 + 1] = v;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

/** A box with chamfered edges, at real size (never scale it non-uniformly, or the bevel stretches). */
export function chamferBox(w: number, h: number, d: number, bevel = 0.03): THREE.BufferGeometry {
  const r = (v: number) => Math.round(v * 100) / 100;
  w = Math.max(0.02, r(w)); h = Math.max(0.02, r(h)); d = Math.max(0.02, r(d));
  const b = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
  return cached(`box${w},${h},${d},${b}`, () => {
    const pts: THREE.Vector3[] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const x = (sx * w) / 2, y = (sy * h) / 2, z = (sz * d) / 2;
      pts.push(new THREE.Vector3(x - sx * b, y - sy * b, z), new THREE.Vector3(x - sx * b, y, z - sz * b), new THREE.Vector3(x, y - sy * b, z - sz * b));
    }
    return faceUv(new ConvexGeometry(pts));
  });
}

/** Lathe a [radius, height] profile into a flat-shaded solid of revolution. */
export function lathe(key: string, profile: ReadonlyArray<readonly [number, number]>, seg = 12): THREE.BufferGeometry {
  return cached(`lathe${key}`, () => {
    const raw = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), seg);
    const g = raw.toNonIndexed(); raw.dispose();
    g.computeVertexNormals();
    return g;
  });
}

/** Hooped steel drum, 0.9 m tall, base at y = 0. Body and hoops are separate so they can take different materials. */
export const drumBody = () => lathe("drum", [
  [0, 0], [0.29, 0], [0.32, 0.04], [0.34, 0.3], [0.345, 0.45], [0.34, 0.6], [0.32, 0.86], [0.325, 0.9], [0.285, 0.9], [0.285, 0.86], [0, 0.87],
]);
export const drumHoops = () => lathe("hoops", [
  [0.3, 0.02], [0.34, 0.02], [0.345, 0.09], [0.31, 0.09],
]);
export const drumBand = () => lathe("band", [
  [0.335, 0], [0.357, 0.012], [0.357, 0.058], [0.335, 0.07],
]);

/** A broken lump of stone, radius about 1. `v` picks one of six shapes. */
export function rock(v: number): THREE.BufferGeometry {
  const k = ((v % 6) + 6) % 6;
  return cached(`rock${k}`, () => {
    const rng = mulberry32(1009 + k * 7919);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 18; i++) {
      const u = rng() * 2 - 1, a = rng() * Math.PI * 2, s = Math.sqrt(1 - u * u), rad = 0.7 + rng() * 0.45;
      pts.push(new THREE.Vector3(Math.cos(a) * s * rad, u * rad, Math.sin(a) * s * rad));
    }
    return faceUv(new ConvexGeometry(pts));
  });
}

export const torus = (r: number, tube: number, seg = 10) => cached(`torus${r},${tube},${seg}`, () => new THREE.TorusGeometry(r, tube, 4, seg));
export const cyl = (top: number, bottom: number, len: number, seg = 8) => cached(`cyl${top},${bottom},${len},${seg}`, () => new THREE.CylinderGeometry(top, bottom, len, seg));

/** One placed part: geometry, material key, position, rotation (radians, YXZ). */
export type Put<K> = (key: K, geo: THREE.BufferGeometry, pos: Vec3, rot?: Vec3) => void;

/** A hanging chain of alternating links from `top` downwards. */
export function chain<K>(put: Put<K>, key: K, top: Vec3, len: number): void {
  const n = Math.round(len / 0.11);
  for (let i = 0; i < n; i++) put(key, torus(0.055, 0.016, 6), [top[0], top[1] - 0.06 - i * 0.11, top[2]], [0, i % 2 ? Math.PI / 2 : 0, 0]);
}

/** Vertical I-section column: two flanges and a web, with a base plate and bolts. */
export function ibeam<K>(put: Put<K>, key: K, trim: K, x: number, z: number, h: number, w: number): void {
  const f = w * 0.22;
  for (const s of [-1, 1]) put(key, chamferBox(w, h, f, 0.012), [x, h / 2, z + (s * (w - f)) / 2]);
  put(key, chamferBox(f, h, w - f, 0.008), [x, h / 2, z]);
  put(trim, chamferBox(w + 0.06, 0.05, w + 0.06, 0.012), [x, 0.235, z]);
  for (const y of [0.55, 1.6, 2.65]) put(trim, chamferBox(w + 0.02, 0.09, w + 0.02, 0.012), [x, y, z]);
}

/**
 * Supply crate of side `s` standing at (x, y, z): plank body inside a proud timber frame with iron corner shoes.
 * Returns the top height. `body` and `frame` are the two material keys, `iron` the third.
 */
export function crate<K>(put: Put<K>, body: K, frame: K, iron: K, x: number, y: number, z: number, s: number, yaw: number): number {
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  const at = (lx: number, ly: number, lz: number): Vec3 => [x + lx * c + lz * sn, y + ly, z - lx * sn + lz * c];
  const h = s / 2, t = Math.max(0.05, s * 0.1), e = h - t / 2;
  put(body, chamferBox(s - t * 0.9, s - t * 0.9, s - t * 0.9, 0.012), at(0, h, 0), [0, yaw, 0]);
  for (const a of [-e, e]) for (const b of [-e, e]) {
    put(frame, chamferBox(t, s, t, 0.014), at(a, h, b), [0, yaw, 0]); // uprights
  }
  for (const ly of [t / 2, s - t / 2]) for (const a of [-e, e]) {
    put(frame, chamferBox(s - t * 2, t, t * 0.92, 0.014), at(0, ly, a), [0, yaw, 0]);
    put(frame, chamferBox(t * 0.92, t, s - t * 2, 0.014), at(a, ly, 0), [0, yaw, 0]);
  }
  const k = t * 1.25;
  for (const a of [-e, e]) for (const b of [-e, e]) for (const ly of [k / 2 - 0.004, s - k / 2 + 0.004]) {
    put(iron, chamferBox(k, k, k, 0.018), at(a + Math.sign(a) * 0.004 - Math.sign(a) * (k - t) / 2, ly, b + Math.sign(b) * 0.004 - Math.sign(b) * (k - t) / 2), [0, yaw, 0]);
  }
  return y + s;
}

/** Hooped drum at (x, y, z). */
export function drum<K>(put: Put<K>, body: K, iron: K, x: number, y: number, z: number, yaw: number): void {
  put(body, drumBody(), [x, y, z], [0, yaw, 0]);
  put(iron, drumHoops(), [x, y, z], [0, yaw, 0]);
  for (const by of [0.26, 0.57]) put(iron, drumBand(), [x, y + by, z], [0, yaw, 0]);
  put(iron, cyl(0.045, 0.05, 0.04, 6), [x + Math.cos(yaw) * 0.16, y + 0.885, z - Math.sin(yaw) * 0.16]); // bung
}

/** Bake a group of static meshes into one mesh per material (world transforms applied). Caller disposes `geos`. */
export function bake(src: THREE.Object3D): { group: THREE.Group; geos: THREE.BufferGeometry[] } {
  src.updateMatrixWorld(true);
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  src.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "uv") g.deleteAttribute(name);
    if (!g.attributes.uv) g = faceUv(g);
    g.applyMatrix4(m.matrixWorld);
    const mat = m.material as THREE.Material;
    (buckets.get(mat) ?? buckets.set(mat, []).get(mat)!).push(g);
  });
  const group = new THREE.Group(), geos: THREE.BufferGeometry[] = [];
  for (const [mat, list] of buckets) {
    const merged = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    if (!merged) continue;
    geos.push(merged);
    group.add(new THREE.Mesh(merged, mat));
  }
  return { group, geos };
}

/** White-on-transparent soft square-ish blob for contact shadows (tint it black). Owned by the caller. */
export function shadowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const img = g.createImageData(64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    // rounded-square falloff: solid under the object, gone by the quad's edge
    const dx = Math.abs(x - 31.5) / 31.5, dy = Math.abs(y - 31.5) / 31.5;
    const d = Math.pow(dx ** 3 + dy ** 3, 1 / 3);
    const k = Math.max(0, Math.min(1, (1 - d) / 0.55));
    const i = (y * 64 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = Math.round(255 * k * k * (3 - 2 * k));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function shadowMaterial(map: THREE.Texture, opacity = 0.72): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color: 0x000000, map, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
}
