import * as THREE from "three";
import { FIXTURE_GAIN } from "../fx/lightTuning";
import {
  Cell, CELL_SIZE, CEILING_HEIGHT, computeFloorProps, hasFreightElevator, isWalkable, mirrorFaceFor, mulberry32, roomCenterWorld,
  type Biome, type Level, type Rng, type Room, type Vec3,
} from "@stratum/shared";
import { applyPS1 } from "../engine/renderer";
import { TextureSet, type TexKind } from "./textures";
import { SurfaceSet, type SurfaceKind } from "./surfaces";
import { flatShade, ceilingLift, noise3, wallDistance, wallEnd, wallRelief, wallShade, weldedNormals, type ShellGrid } from "./shellGeometry";
import { BeamDust, beamState } from "../fx/beamDust";
import { quality } from "../fx/quality";
import { dressFloor, type DressKey } from "./horrorDressing";
import { composeFloor } from "./compositionVisuals";
import * as kit from "./propKit";

/**
 * buildFloorMesh(level, biome) -> FloorMesh
 *   - modular tunnel from the Level grid, merged per (material, 6x6-cell chunk)
 *   - biome-specific props, special spawn lift / freight elevator / loot room decor
 *   - floor.update(dt, time, camPos) animates flicker, water, graphite hatch, dust motes, and assigns the 2 pooled point lights
 *   - floor.dispose() frees geometries, materials, textures
 * World axes: x = cellX*4, z = cellY*4, y up (see shared/movement.ts).
 */

const H = CEILING_HEIGHT;
const C = CELL_SIZE;
const CHUNK = 6 * C;

export interface LightSource {
  pos: THREE.Vector3; color: THREE.Color; intensity: number; distance: number;
  /** returns multiplier 0..1.2 for time t (seconds) */
  flicker?: (t: number) => number;
}
/** how far (m) rough rock sinks behind the collision plane */
const WALL_RELIEF = 0.1;

export interface MirrorPlane {
  kind: "water" | "elevator";
  point: Vec3; normal: Vec3;
  /** XZ region in which this plane is "active" (objects inside get a mirrored proxy) */
  region: { minX: number; maxX: number; minZ: number; maxZ: number };
}
export interface LevelBounds { minX: number; minZ: number; maxX: number; maxZ: number; width: number; depth: number; center: [number, number] }

export interface FloorMesh {
  group: THREE.Group;
  biome: Biome;
  level: Level;
  spawnPos: Vec3;
  exitPos: Vec3;
  exitIsFreight: boolean;
  bounds: LevelBounds;
  mirrors: MirrorPlane[];
  lightSources: LightSource[];
  /** Animate flicker/water/hatch/dust and pick the nearest light sources for the 2 pooled point lights. */
  update(dt: number, time: number, camPos: THREE.Vector3): void;
  stats(): { meshes: number; triangles: number };
  dispose(): void;
}

export function getLevelBounds(level: Level): LevelBounds {
  const maxX = level.w * C, maxZ = level.h * C;
  return { minX: 0, minZ: 0, maxX, maxZ, width: maxX, depth: maxZ, center: [maxX / 2, maxZ / 2] };
}

// ───────────────────────── geometry builder ─────────────────────────

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3();

class GeoBuilder {
  p: number[] = []; n: number[] = []; t: number[] = []; i: number[] = [];
  /** tunnel shell only: baked shade per vertex and the weld key for seam-free normals */
  c: number[] = []; keys: string[] = [];
  constructor(public smooth = false) {}
  get empty() { return this.i.length === 0; }

  /** Subdivided quad: origin + u*(i/su) + v*(j/sv); normal = u x v. Interior vertices may be displaced. */
  grid(o: Vec3, u: Vec3, v: Vec3, su: number, sv: number, uvScale: number, amp = 0, uvOff: [number, number] = [0, 0], flipU = false) {
    const un = _n.set(...u).cross(_v.set(...v)).normalize().clone();
    const base = this.p.length / 3;
    const ul = Math.hypot(...u), vl = Math.hypot(...v);
    for (let j = 0; j <= sv; j++) for (let i = 0; i <= su; i++) {
      let x = o[0] + (u[0] * i) / su + (v[0] * j) / sv, y = o[1] + (u[1] * i) / su + (v[1] * j) / sv, z = o[2] + (u[2] * i) / su + (v[2] * j) / sv;
      if (amp && i > 0 && i < su && j > 0 && j < sv) {
        const d = (hash3(x, y, z) - 0.5) * 2 * amp;
        x += un.x * d; y += un.y * d; z += un.z * d;
      }
      this.p.push(x, y, z); this.n.push(un.x, un.y, un.z);
      const uu = ((i / su) * ul) / uvScale, vv = ((j / sv) * vl) / uvScale;
      this.t.push((flipU ? ul / uvScale - uu : uu) + uvOff[0], vv + uvOff[1]);
    }
    const w = su + 1;
    for (let j = 0; j < sv; j++) for (let i = 0; i < su; i++) {
      const a = base + j * w + i, b = a + 1, c = a + w + 1, d = a + w;
      this.i.push(a, b, c, a, c, d);
    }
  }

  /**
   * A shell quad: like grid(), but each vertex can be pushed back into the rock (`sink`, metres against the normal), takes its
   * UV from its world position (no seams between cells) and carries a baked shade.
   */
  shell(o: Vec3, u: Vec3, v: Vec3, su: number, sv: number, side: string,
    uv: (x: number, y: number, z: number) => [number, number], shade: (x: number, y: number, z: number, t: number) => number,
    offset?: (x: number, y: number, z: number, t: number) => Vec3) {
    const un = _n.set(...u).cross(_v.set(...v)).normalize().clone();
    const base = this.p.length / 3;
    for (let j = 0; j <= sv; j++) for (let i = 0; i <= su; i++) {
      const x = o[0] + (u[0] * i) / su + (v[0] * j) / sv, y = o[1] + (u[1] * i) / su + (v[1] * j) / sv, z = o[2] + (u[2] * i) / su + (v[2] * j) / sv;
      const d = offset?.(x, y, z, i / su) ?? [0, 0, 0];
      this.p.push(x + d[0], y + d[1], z + d[2]); this.n.push(un.x, un.y, un.z);
      this.t.push(...uv(x, y, z));
      const s = shade(x, y, z, i / su);
      this.c.push(s, s, s);
      this.keys.push(`${side}:${Math.round(x * 50)},${Math.round(y * 50)},${Math.round(z * 50)}`);
    }
    const w = su + 1;
    for (let j = 0; j < sv; j++) for (let i = 0; i < su; i++) {
      const a = base + j * w + i, b = a + 1, c = a + w + 1, d = a + w;
      this.i.push(a, b, c, a, c, d);
    }
  }

  /** Append a transformed copy of a primitive geometry with world-space triplanar-ish UVs (or the primitive's native 0..1 UVs when localUv is true). */
  add(g: THREE.BufferGeometry, pos: Vec3, scale: Vec3, rot: Vec3 = [0, 0, 0], uvScale = 1.5, localUv = false) {
    _q.setFromEuler(_e.set(rot[0], rot[1], rot[2], "YXZ"));
    _m.compose(_p.set(...pos), _q, _s.set(...scale));
    _nm.getNormalMatrix(_m);
    const gp = g.attributes.position!, gn = g.attributes.normal!, gu = localUv ? g.attributes.uv : undefined;
    const base = this.p.length / 3;
    for (let k = 0; k < gp.count; k++) {
      _v.fromBufferAttribute(gp, k).applyMatrix4(_m);
      _n.fromBufferAttribute(gn, k).applyMatrix3(_nm).normalize();
      this.p.push(_v.x, _v.y, _v.z); this.n.push(_n.x, _n.y, _n.z);
      if (gu) {
        this.t.push(gu.getX(k), gu.getY(k));
      } else {
        const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
        if (ay >= ax && ay >= az) this.t.push(_v.x / uvScale, _v.z / uvScale);
        else if (ax >= az) this.t.push(_v.z / uvScale, _v.y / uvScale);
        else this.t.push(_v.x / uvScale, _v.y / uvScale);
      }
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.i.push(base + g.index.getX(k));
    else for (let k = 0; k < gp.count; k++) this.i.push(base + k);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.t, 2));
    if (this.c.length) g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    if (this.smooth) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(Math.round(x * 8) | 0, 374761393) ^ Math.imul(Math.round(y * 8) | 0, 668265263) ^ Math.imul(Math.round(z * 8) | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ───────────────────────── builder ─────────────────────────

type MatKey =
  | "wallA" | "wallB" | "floor" | "plate" | "ceil" | "timber" | "rust" | "concrete" | "coal" | "crate" | "dark" | "hazard"
  | "copper" | "chalk" | "tarp" | "ore" | "screen" | "lampWarm" | "lampRed" | "pit" | DressKey;

class MatLib {
  private m = new Map<string, THREE.Material>();
  readonly tex: TextureSet;
  readonly surf: SurfaceSet;
  tubes: THREE.MeshBasicMaterial[] = [];
  hatch: THREE.MeshBasicMaterial[] = [];
  water?: THREE.MeshPhongMaterial;
  mirror?: THREE.MeshPhongMaterial;
  screen?: THREE.MeshBasicMaterial;
  constructor(seed: number, private biome: Biome) { this.tex = new TextureSet(seed); this.surf = new SurfaceSet(); }
  all() { return [...this.m.values()]; }

  private lam(tex: TexKind, color = 0xffffff, opts: Partial<THREE.MeshLambertMaterialParameters> = {}, breathe = true) {
    const mat = new THREE.MeshLambertMaterial({ map: this.tex.get(tex), color, ...opts });
    return applyPS1(mat, { breathe });
  }
  /** tunnel shell material: 256px relief surface, baked shade in the vertex colours */
  private shell(kind: SurfaceKind, color = 0xffffff) {
    const { map, normalMap } = this.surf.get(kind);
    return applyPS1(new THREE.MeshLambertMaterial({ map, color, vertexColors: true, ...(normalMap ? { normalMap } : {}) }), { breathe: true });
  }
  private solid(color: number, breathe = false) { return applyPS1(new THREE.MeshLambertMaterial({ color, emissive: new THREE.Color(color).multiplyScalar(0.05) }), { breathe }); }

  get(k: MatKey): THREE.Material {
    let mat = this.m.get(k);
    if (mat) return mat;
    const b = this.biome;
    switch (k) {
      case "flesh": mat = this.solid(0x2e1a1c, true); break; // the growth: wet, near black, breathes with the walls
      case "bone": mat = this.solid(0x7d735f); break;
      case "cloth": mat = this.solid(0x5c5142); break;
      case "sac": mat = applyPS1(new THREE.MeshLambertMaterial({ color: 0x8a7a66, emissive: new THREE.Color(b === "seepage" ? 0x0e241c : 0x160a06) }), { breathe: true }); break;
      case "gore": mat = applyPS1(new THREE.MeshLambertMaterial({ map: this.tex.get("gore"), transparent: true, depthWrite: false, alphaTest: 0.12, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), { breathe: false }); break;
      case "wallA": mat = this.shell(b === "sub_basalt" ? "concrete" : b === "timber_shafts" ? "rock" : b === "seepage" ? "rock_wet" : "rock_graphite"); break;
      case "wallB": mat = this.shell(b === "timber_shafts" ? "planks" : b === "seepage" ? "slate" : b === "sub_basalt" ? "rust" : "block"); break;
      case "floor": mat = this.shell(b === "timber_shafts" ? "dirt" : b === "seepage" ? "mud" : b === "sub_basalt" ? "slab" : "flags"); break;
      case "plate": mat = this.lam("floor_plate", 0xd0d6dc, {}, false); break;
      case "ceil": mat = this.shell(b === "timber_shafts" ? "roof_planks" : b === "sub_basalt" ? "roof_concrete" : "roof_rock"); break;
      case "timber": mat = this.lam("timber", 0xd8c8b8, {}, false); break;
      case "rust": mat = this.lam("rust", 0xd0c0b8, {}, false); break;
      case "concrete": mat = this.lam("concrete", 0xcfd4da, {}, false); break;
      case "coal": mat = this.lam("coal", 0xdddddd, {}, false); break;
      case "crate": mat = this.lam("crate", 0xc8beb4, {}, false); break;
      case "copper": mat = this.lam("copper", 0xffffff, {}, false); break;
      case "hazard": mat = this.lam("hazard", 0xdddddd, {}, false); break;
      case "dark": mat = this.solid(0x282c32); break;
      case "ore": mat = this.solid(0x2b2b30); break;
      case "tarp": mat = this.solid(0x2c3a33); break;
      case "pit": mat = new THREE.MeshBasicMaterial({ color: 0x000000 }); break;
      case "lampWarm": mat = applyPS1(new THREE.MeshBasicMaterial({ color: 0xffd48a }), { breathe: false }); break;
      case "lampRed": mat = applyPS1(new THREE.MeshBasicMaterial({ color: 0xff3a22 }), { breathe: false }); break;
      case "screen": { const s = applyPS1(new THREE.MeshBasicMaterial({ color: 0x2fcf80 }), { breathe: false }); this.screen = s; mat = s; break; }
      case "chalk": mat = applyPS1(new THREE.MeshBasicMaterial({
        map: this.tex.get("chalk"), transparent: true, alphaTest: 0.35, depthWrite: false, color: 0xb0aca0,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }), { breathe: true }); break;
    }
    this.m.set(k, mat!);
    return mat!;
  }
  getTube(i: number) {
    let t = this.tubes[i];
    if (!t) { t = applyPS1(new THREE.MeshBasicMaterial({ color: 0xdfeaff }), { breathe: false }); this.tubes[i] = t; this.m.set(`tube${i}`, t); }
    return t;
  }
  getHatch(i: number) {
    let t = this.hatch[i];
    if (!t) {
      const tx = new THREE.CanvasTexture((this.tex.get("hatch").image as HTMLCanvasElement));
      tx.colorSpace = THREE.SRGBColorSpace; tx.magFilter = THREE.NearestFilter; tx.minFilter = THREE.NearestMipmapLinearFilter;
      tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.generateMipmaps = true;
      this.extraTex.push(tx);
      t = applyPS1(new THREE.MeshLambertMaterial({
        map: tx, transparent: true, depthWrite: false, color: i ? 0x4c4c54 : 0x6c6c76, alphaTest: 0.2, emissive: 0x08080a,
        polygonOffset: true, polygonOffsetFactor: -2 - i, polygonOffsetUnits: -2 - i,
      }), { breathe: true }) as unknown as THREE.MeshBasicMaterial;
      this.hatch[i] = t; this.m.set(`hatch${i}`, t);
    }
    return t;
  }
  extraTex: THREE.Texture[] = [];
  getWater() {
    if (!this.water) {
      const bump = this.tex.get("water_noise");
      this.water = applyPS1(new THREE.MeshPhongMaterial({
        color: 0x0c1a1e, specular: 0xaad0d8, shininess: 70, transparent: true, opacity: 0.72, depthWrite: false,
        bumpMap: bump, bumpScale: 2.2,
      }), { breathe: false });
      this.m.set("water", this.water);
    }
    return this.water;
  }
  getMirror() {
    if (!this.mirror) {
      this.mirror = applyPS1(new THREE.MeshPhongMaterial({
        map: this.tex.get("mirror"), color: 0x3e464e, specular: 0x262c32, shininess: 65, transparent: true, opacity: 0.45, depthWrite: false,
      }), { breathe: false });
      this.m.set("mirror", this.mirror);
    }
    return this.mirror;
  }
}

// shared unit primitives (module level, never disposed -> tiny, constant)
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6);
const CYL8 = new THREE.CylinderGeometry(1, 1, 1, 8);
const CONE5 = new THREE.ConeGeometry(1, 1, 5);
const ROCK = new THREE.IcosahedronGeometry(1, 0);
const PRISM = new THREE.CylinderGeometry(1, 1, 1, 3);

export function buildFloorMesh(level: Level, biome: Biome): FloorMesh {
  const rng: Rng = mulberry32((level.seed ^ 0x9e3779b9) >>> 0);
  const rnd = (a = 0, b = 1) => a + rng() * (b - a);
  const rint = (a: number, b: number) => a + Math.floor(rng() * (b - a + 1));
  const cellRng = (cx: number, cy: number, salt: number) => mulberry32((level.seed + Math.imul(cx + 1, 73856093) + Math.imul(cy + 1, 19349663) + salt * 83492791) >>> 0);

  const mats = new MatLib(level.seed, biome);
  const builders = new Map<string, { b: GeoBuilder; key: MatKey | string; mat: THREE.Material; shadow: boolean; reflect: boolean; order: number }>();
  const chunkOf = (x: number, z: number) => `${Math.floor(x / CHUNK)},${Math.floor(z / CHUNK)}`;
  function B(key: MatKey, x: number, z: number, opts: { smooth?: boolean; shadow?: boolean; reflect?: boolean; order?: number; mat?: THREE.Material; name?: string } = {}): GeoBuilder {
    const k = `${opts.name ?? key}|${chunkOf(x, z)}`;
    let e = builders.get(k);
    if (!e) {
      e = { b: new GeoBuilder(opts.smooth), key, mat: opts.mat ?? mats.get(key), shadow: opts.shadow ?? false, reflect: opts.reflect ?? true, order: opts.order ?? 0 };
      builders.set(k, e);
    }
    return e.b;
  }
  const lightSources: LightSource[] = [];
  const mirrors: MirrorPlane[] = [];
  const cellAt = (cx: number, cy: number) => (cx < 0 || cy < 0 || cx >= level.w || cy >= level.h ? Cell.Wall : (level.cells[cy * level.w + cx] as Cell));
  const walk = (cx: number, cy: number) => isWalkable(level, cx, cy);
  const roomAt = (cx: number, cy: number): Room | undefined => level.rooms.find((r) => cx >= r.x && cx < r.x + r.w && cy >= r.y && cy < r.y + r.h);

  const exitRoom = level.rooms.find((r) => r.kind === "exit")!;
  const spawnRoom = level.rooms.find((r) => r.kind === "spawn")!;
  const freight = hasFreightElevator(level.floor);
  const [exX, exZ] = roomCenterWorld(exitRoom);
  const [spX, spZ] = roomCenterWorld(spawnRoom);

  const isWet = (cx: number, cy: number) => {
    if (biome !== "seepage") return false;
    const t = cellAt(cx, cy);
    if (t === Cell.Wall || t === Cell.Spawn || t === Cell.Exit) return false;
    return hash3(cx * 0.37, 1, cy * 0.41) > 0.2;
  };

  // pick the elevator mirror face (middle cell of an exit-room side that borders solid rock)
  const mirrorFace = mirrorFaceFor(level);

  // ── tunnel shell ──
  const wallSides = [
    // side: 0=N 1=S 2=W 3=E ; origin offset, u axis, normal-inward
    { dx: 0, dy: -1 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }, { dx: 1, dy: 0 },
  ];
  const wallDecals: { cx: number; cy: number; side: number; r: Rng }[] = [];
  const wallFaces: { cx: number; cy: number; side: number }[] = [];

  const shellGrid: ShellGrid = {
    cellSize: C, height: H,
    walkable: walk,
  };
  const planUv = (scale: number) => (x: number, _y: number, z: number): [number, number] => [x / scale, z / scale];

  for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
    if (!walk(cx, cy)) continue;
    const t = cellAt(cx, cy);
    const x0 = cx * C, z0 = cy * C, xm = x0 + C / 2, zm = z0 + C / 2;
    const wet = isWet(cx, cy);
    // floor
    if (!wet) {
      const special = t === Cell.Spawn || t === Cell.Exit;
      if (special) B("plate", xm, zm, { reflect: false }).grid([x0, 0, z0], [0, 0, C], [C, 0, 0], 2, 2, 2.0, 0, [cx * 2, cy * 2]);
      else {
        const bump = biome === "timber_shafts" ? 0.03 : biome === "sub_basalt" ? 0.004 : 0.02;
        B("floor", xm, zm, { reflect: false }).shell([x0, 0, z0], [0, 0, C], [C, 0, 0], 5, 5, "floor", planUv(3.1),
          (x, y, z) => flatShade(shellGrid, x, y, z),
          (x, _y, z) => [0, (hash3(x, 3, z) - 0.5) * 2 * bump * Math.min(1, wallDistance(shellGrid, x, z) / 0.8), 0]);
      }
    } else {
      const g = B("floor", xm, zm, { name: "water", mat: mats.getWater(), reflect: false, order: 3 });
      g.grid([x0, 0.01, z0], [0, 0, C], [C, 0, 0], 2, 2, 3.0, 0, [cx, cy]);
    }
    // ceiling
    B("ceil", xm, zm, {}).shell([x0, H, z0], [C, 0, 0], [0, 0, C], 5, 5, "ceil", planUv(H),
      (x, y, z) => flatShade(shellGrid, x, y, z),
      (x, _y, z) => [0, ceilingLift(shellGrid, biome, x, z), 0]);
    // walls
    for (let s = 0; s < 4; s++) {
      const nx = cx + wallSides[s]!.dx, ny = cy + wallSides[s]!.dy;
      if (walk(nx, ny)) continue;
      if (mirrorFace && mirrorFace.cx === cx && mirrorFace.cy === cy && mirrorFace.side === s) continue; // replaced by mirror recess
      const r = cellRng(cx, cy, 10 + s);
      const accentThreshold = biome === "seepage" ? 0.24 : biome === "sub_basalt" ? 0.14 : biome === "timber_shafts" ? 0.22 : 0.18;
      const useB = r() < accentThreshold && cellAt(cx, cy) !== Cell.Spawn && cellAt(cx, cy) !== Cell.Exit;
      const key: MatKey = useB ? "wallB" : "wallA";
      // natural rock is broken and deep; built surfaces (planks, concrete, steel, blockwork) stay flat
      // kept shallow: chalk, ore and art are mounted on the flat collision plane, so deeper relief leaves them hanging in mid-air
      const amp = key === "wallA" ? (biome === "sub_basalt" ? 0 : WALL_RELIEF) : biome === "seepage" ? WALL_RELIEF : 0;
      let o: Vec3, u: Vec3;
      const v: Vec3 = [0, H, 0];
      if (s === 0) { o = [x0, 0, z0]; u = [C, 0, 0]; }
      else if (s === 1) { o = [x0 + C, 0, z0 + C]; u = [-C, 0, 0]; }
      else if (s === 2) { o = [x0, 0, z0 + C]; u = [0, 0, -C]; }
      else { o = [x0 + C, 0, z0]; u = [0, 0, C]; }
      const face = { cx, cy, side: s };
      const start = wallEnd(shellGrid, face, -1), end = wallEnd(shellGrid, face, 1);
      const out = wallSides[s]!;
      const along = Math.sign(u[0] + u[2]);
      B(key, xm, zm, {}).shell(o, u, v, amp ? 8 : 6, amp ? 8 : 6, `w${s}`,
        (x, y, z) => [((s < 2 ? x : z) * along) / H, y / H],
        (x, y, z, tt) => wallShade(shellGrid, x, y, z, tt, start, end),
        (x, y, z, tt) => {
          const d = wallRelief(shellGrid, x, y, z, tt, start, end, amp);
          return [out.dx * d, 0, out.dy * d];
        });
      wallFaces.push(face);
    }
  }
  // one set of normals across every shell mesh: no creases at cell or chunk borders
  weldedNormals([...builders.values()].filter((e) => e.b.keys.length).map((e) => ({ positions: e.b.p, index: e.b.i, keys: e.b.keys, normals: e.b.n })));
  const faceCenter = (f: { cx: number; cy: number; side: number }, inset = 0.03): { p: Vec3; n: Vec3; u: Vec3 } => {
    const x0 = f.cx * C, z0 = f.cy * C;
    switch (f.side) {
      case 0: return { p: [x0 + C / 2, 0, z0 + inset], n: [0, 0, 1], u: [1, 0, 0] };
      case 1: return { p: [x0 + C / 2, 0, z0 + C - inset], n: [0, 0, -1], u: [-1, 0, 0] };
      case 2: return { p: [x0 + inset, 0, z0 + C / 2], n: [1, 0, 0], u: [0, 0, -1] };
      default: return { p: [x0 + C - inset, 0, z0 + C / 2], n: [-1, 0, 0], u: [0, 0, 1] };
    }
  };
  const faceYaw = (n: Vec3) => Math.atan2(n[0], n[2]); // rotates +Z to point along normal
  const addBoxAt = (key: MatKey, pos: Vec3, size: Vec3, rot: Vec3 = [0, 0, 0], opts: { shadow?: boolean; order?: number; localUv?: boolean } = {}) =>
    B(key, pos[0], pos[2], { shadow: opts.shadow ?? true }).add(BOX, pos, size, rot, 1.5, opts.localUv ?? false);
  const addCyl = (key: MatKey, pos: Vec3, r: number, len: number, rot: Vec3 = [0, 0, 0], seg: 6 | 8 = 6, opts: { shadow?: boolean } = {}) =>
    B(key, pos[0], pos[2], { shadow: opts.shadow ?? true }).add(seg === 6 ? CYL6 : CYL8, pos, [r, len, r], rot, 1.5);
  const floorProps = computeFloorProps(level, biome);
  const put: kit.Put<MatKey> = (key, geo, pos, rot = [0, 0, 0]) => { B(key, pos[0], pos[2], { shadow: true }).add(geo, pos, [1, 1, 1], rot, 1.5); };
  const putCrate: kit.Put<MatKey> = (key, geo, pos, rot = [0, 0, 0]) => { B(key, pos[0], pos[2], { shadow: true }).add(geo, pos, [1, 1, 1], rot, 1.5, key === "crate"); };
  /** bevelled box at real size */
  const beam = (key: MatKey, pos: Vec3, size: Vec3, rot: Vec3 = [0, 0, 0], bevel = 0.03) => put(key, kit.chamferBox(size[0], size[1], size[2], bevel), pos, rot);
  // soft contact shadows: grounds every prop on the floor (one extra draw call per wide chunk)
  const shadowTex = kit.shadowTexture();
  mats.extraTex.push(shadowTex);
  const shadowMat = kit.shadowMaterial(shadowTex);
  const contact = (x: number, z: number, sx: number, sz = sx, yaw = 0, y = 0.02) => {
    const g = B("dark", x / 2, z / 2, { name: "contact", mat: shadowMat, reflect: false, order: 1 });
    const base = g.p.length / 3, c = Math.cos(yaw), sn = Math.sin(yaw);
    for (const [a, b] of [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const) {
      const lx = (a * sx) / 2, lz = (b * sz) / 2;
      g.p.push(x + lx * c + lz * sn, y, z - lx * sn + lz * c);
      g.n.push(0, 1, 0); g.t.push((a + 1) / 2, (b + 1) / 2);
    }
    g.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const addRock = (key: MatKey, pos: Vec3, r: number) => {
    const sx = r * rnd(0.8, 1.3), sy = r * rnd(0.32, 0.55), sz = r * rnd(0.8, 1.2);
    B(key, pos[0], pos[2], { shadow: true }).add(kit.rock(rint(0, 5)), pos, [sx, sy, sz], [0, rnd(0, 6), rnd(0, 0.2)], 1.2);
    contact(pos[0], pos[2], sx * 2.6, sz * 2.6);
  };
  const crate = (x: number, y: number, z: number, s = 0.8, yaw = 0) => {
    if (y === 0) contact(x, z, s * 1.55, s * 1.55, yaw);
    return kit.crate(putCrate, "crate", "timber", "dark", x, y, z, s, yaw);
  };
  const barrel = (x: number, z: number, y = 0) => {
    contact(x, z, 1.05);
    kit.drum(put, "rust", "dark", x, y, z, hash3(x, y, z) * 6.28);
  };
  const lamp = (pos: Vec3, color: number, intensity: number, distance: number, flick?: (t: number) => number) =>
    lightSources.push({ pos: new THREE.Vector3(...pos), color: new THREE.Color(color), intensity, distance, flicker: flick });

  // ── corridor / room analysis helpers ──
  const isCorridorEW = (cx: number, cy: number) => cellAt(cx, cy) === Cell.Floor && walk(cx - 1, cy) && walk(cx + 1, cy) && !walk(cx, cy - 1) && !walk(cx, cy + 1);
  const isCorridorNS = (cx: number, cy: number) => cellAt(cx, cy) === Cell.Floor && walk(cx, cy - 1) && walk(cx, cy + 1) && !walk(cx - 1, cy) && !walk(cx + 1, cy);

  // ── biome props: structural ──
  if (biome === "timber_shafts") {
    for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
      const ew = isCorridorEW(cx, cy), ns = isCorridorNS(cx, cy);
      if (!ew && !ns) continue;
      // never raise a support beam inside or hugging a lift room (reads as a pillar through the platform)
      if (level.rooms.some((q) => (q.kind === "exit" || q.kind === "spawn") && cx >= q.x - 1 && cx < q.x + q.w + 1 && cy >= q.y - 1 && cy < q.y + q.h + 1)) continue;
      const r = cellRng(cx, cy, 1);
      if (!(((ew ? cx : cy) % 2 === 0) && r() < 0.8)) continue;
      const x = cx * C + C / 2, z = cy * C + C / 2;
      // a mine set: two tapered legs on stone footings, a cap beam on wedges, iron straps and knee braces
      const yaw = ew ? 0 : Math.PI / 2;
      const at = (along: number, y: number, across: number): Vec3 => (ew ? [x + along, y, z + across] : [x + across, y, z + along]);
      const side = C / 2 - 0.22;
      const lean = r() * 0.03;
      for (const d of [-1, 1]) {
        const p = at(0, 0, d * side);
        beam("concrete", [p[0], 0.07, p[2]], [0.5, 0.14, 0.5], [0, 0, 0], 0.04);
        contact(p[0], p[2], 1.0);
        beam("timber", [p[0], 0.14 + (H - 0.58) / 2, p[2]], [0.3, H - 0.54, 0.3], [ew ? -d * lean : 0, yaw, ew ? 0 : -d * lean], 0.06);
        beam("dark", [p[0], 0.34, p[2]], [0.35, 0.09, 0.35], [0, yaw, 0], 0.015);
        beam("dark", at(0, H - 0.53, d * side), [0.36, 0.1, 0.36], [0, yaw, 0], 0.015);
        beam("timber", at(0, H - 0.45, d * (side - 0.02)), [0.5, 0.1, 0.44], [0, yaw, 0], 0.02); // head wedge
        for (const a of [-1, 1]) put("dark", kit.cyl(0.028, 0.028, 0.04, 6), at(a * 0.17, H - 0.53, d * side), [ew ? 0 : Math.PI / 2, 0, ew ? Math.PI / 2 : 0]); // strap bolts
        // knee brace from leg to cap, at 45 degrees, well above head height
        beam("timber", at(0, H - 0.76, d * (side - 0.34)), [0.16, 0.16, 0.86], [d * (ew ? -0.78 : 0.78), yaw, 0], 0.03);
      }
      beam("timber", at(0, H - 0.22, 0), [0.4, 0.36, C], [0, yaw, 0], 0.07);
      for (const d of [-0.9, 0.9]) beam("dark", at(0, H - 0.22, d), [0.44, 0.4, 0.07], [0, yaw, 0], 0.012);
      if (r() < 0.4) beam("timber", at(0.5, H - 0.09, rnd(-1, 1)), [1.0, 0.1, 0.24], [0, yaw, 0]); // roof lagging
      if (r() < 0.12) beam("timber", [x + rnd(-1, 1), 0.06, z + rnd(-1, 1)], [1.6, 0.1, 0.25], [0, rnd(0, 3), 0]); // fallen plank
    }
    // minecart rails along long straight corridor runs
    const rails = (alongX: boolean) => {
      const outer = alongX ? level.h : level.w, inner = alongX ? level.w : level.h;
      for (let a = 0; a < outer; a++) {
        let run = 0;
        for (let b = 0; b <= inner; b++) {
          const ok = b < inner && (alongX ? isCorridorEW(b, a) : isCorridorNS(a, b));
          if (ok) { run++; continue; }
          if (run >= 4 && cellRng(alongX ? b : a, alongX ? a : b, 2)() < 0.6) {
            const b0 = b - run;
            for (let k = 0; k < run * 4; k++) { // sleepers every 1m, a little crooked, spiked at each rail
              const t = b0 * C + k * (C / 4) + 0.5;
              const pos: Vec3 = alongX ? [t, 0.035, a * C + C / 2] : [a * C + C / 2, 0.035, t];
              const skew = (hash3(t, a, 3) - 0.5) * 0.12;
              beam("timber", pos, alongX ? [0.22, 0.08, 1.56] : [1.56, 0.08, 0.22], [0, skew, 0], 0.015);
              for (const off of [-0.68, -0.52, 0.52, 0.68]) {
                put("dark", kit.chamferBox(0.05, 0.035, 0.05, 0.008), alongX ? [t, 0.085, a * C + C / 2 + off] : [a * C + C / 2 + off, 0.085, t]);
              }
            }
            for (const off of [-0.6, 0.6]) {
              const c0 = b0 * C, len = run * C;
              for (const [y, w, h] of [[0.083, 0.11, 0.022], [0.108, 0.035, 0.05], [0.14, 0.065, 0.035]] as const) { // foot, web, head
                const pos: Vec3 = alongX ? [c0 + len / 2, y, a * C + C / 2 + off] : [a * C + C / 2 + off, y, c0 + len / 2];
                addBoxAt("rust", pos, alongX ? [len, h, w] : [w, h, len], [0, 0, 0], { shadow: false });
              }
            }
          }
          run = 0;
        }
      }
    };
    rails(true); rails(false);
  }

  if (biome === "seepage") {
    // overhead pipes along wall faces + copper-hung stalactites + dripping points
    for (const f of wallFaces) {
      const r = cellRng(f.cx, f.cy, 3);
      const band = hash3(f.side < 2 ? Math.floor(f.cx / 3) : f.cx, f.side, f.side < 2 ? f.cy : Math.floor(f.cy / 3));
      const fc = faceCenter(f, 0.2);
      if (band > 0.72) {
        const along = f.side < 2;
        addCyl("rust", [fc.p[0], 2.9, fc.p[2]], 0.09, C, [along ? 0 : Math.PI / 2, 0, along ? Math.PI / 2 : 0], 8, { shadow: false });
        for (const k of [-1.9, 0.1]) { // bolted flange joints and the wall strap holding the run up
          const jx = fc.p[0] + fc.u[0] * k, jz = fc.p[2] + fc.u[2] * k;
          put("dark", kit.cyl(0.13, 0.13, 0.07, 8), [jx, 2.9, jz], [along ? 0 : Math.PI / 2, 0, along ? Math.PI / 2 : 0]);
          beam("dark", [fc.p[0] + fc.u[0] * (k + 0.8) - fc.n[0] * 0.1, 2.9, fc.p[2] + fc.u[2] * (k + 0.8) - fc.n[2] * 0.1], [along ? 0.08 : 0.2, 0.24, along ? 0.2 : 0.08], [0, 0, 0], 0.01);
        }
        if (r() < 0.5) addBoxAt("rust", [fc.p[0], 2.9, fc.p[2]], along ? [0.2, 0.28, 0.28] : [0.28, 0.28, 0.2], [0, 0, 0], { shadow: false });
      }
    }
    for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
      if (!walk(cx, cy)) continue;
      const r = cellRng(cx, cy, 4);
      if (r() < 0.3) {
        const n = rint(1, 3);
        for (let k = 0; k < n; k++) {
          const x = cx * C + rnd(0.6, C - 0.6), z = cy * C + rnd(0.6, C - 0.6), len = rnd(0.4, 1.0);
          B("coal", x, z, { shadow: false }).add(CONE5, [x, H - len / 2, z], [0.09 + len * 0.07, -len, 0.09 + len * 0.07], [0, 0, 0], 1);
        }
      }
    }
  }

  if (biome === "sub_basalt") {
    let tubeIdx = 0;
    for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
      if (!walk(cx, cy)) continue;
      const r = cellRng(cx, cy, 5);
      const t = cellAt(cx, cy);
      const x = cx * C + C / 2, z = cy * C + C / 2;
      // ceiling beams in rooms
      if (t !== Cell.Floor && r() < 0.5) beam("concrete", [x, H - 0.18, z], [C, 0.36, 0.4], [0, 0, 0], 0.08);
      if (r() < 0.3) { // fluorescent fixture
        const along = isCorridorNS(cx, cy) ? 1 : 0;
        const gi = tubeIdx++ % 3;
        beam("dark", [x, H - 0.09, z], along ? [0.26, 0.12, 1.56] : [1.56, 0.12, 0.26], [0, 0, 0], 0.04);
        for (const k of [-0.71, 0.71]) beam("rust", [x + (along ? 0 : k), H - 0.17, z + (along ? k : 0)], along ? [0.18, 0.09, 0.08] : [0.08, 0.09, 0.18], [0, 0, 0], 0.012); // end caps
        B("lampWarm", x, z, { name: `tube${gi}`, mat: mats.getTube(gi), reflect: true }).add(BOX, [x, H - 0.17, z], along ? [0.1, 0.05, 1.35] : [1.35, 0.05, 0.1], [0, 0, 0], 1);
        if (r() < 0.7) lamp([x, H - 0.5, z], 0xdfeaff, 14 + r() * 5, 11, (tt) => tubeFlicker(gi, tt));
      }
      if (r() < 0.06) { // low floor conduit scrap (visibly step-overable)
        addCyl("rust", [x + rnd(-1, 1), 0.09, z + rnd(-1, 1)], 0.09, 1.1, [0, 0, Math.PI / 2], 8);
      }
    }
    // breaker boxes + conduits on wall faces
    for (const f of wallFaces) {
      const r = cellRng(f.cx, f.cy, 6);
      const fc = faceCenter(f, 0.14);
      const yaw = faceYaw(fc.n);
      if (r() < 0.07 || (cellAt(f.cx, f.cy) === Cell.Alcove && r() < 0.8)) {
        // recessed industrial steel breaker cabinet with outer rust trim so it clearly reads against concrete walls
        /** wall-local: s along the face, y height, out off the wall */
        const w = (s: number, y: number, out: number): Vec3 => [fc.p[0] + fc.u[0] * s + fc.n[0] * out, y, fc.p[2] + fc.u[2] * s + fc.n[2] * out];
        beam("rust", w(0, 1.5, -0.02), [0.96, 1.2, 0.22], [0, yaw, 0], 0.035);
        beam("dark", w(0, 1.5, 0.025), [0.8, 1.04, 0.22], [0, yaw, 0], 0.025);
        for (const y of [1.14, 1.86]) put("dark", kit.cyl(0.025, 0.025, 0.14, 6), w(-0.43, y, 0.11)); // hinges
        beam("rust", w(0.31, 1.5, 0.15), [0.045, 0.24, 0.05], [0, yaw, 0], 0.012); // throw handle
        for (const s of [-0.41, 0.41]) for (const y of [0.97, 2.03]) put("dark", kit.cyl(0.028, 0.028, 0.03, 6), w(s, y, 0.1), [Math.PI / 2, yaw, 0]);
        for (let k = 0; k < 4; k++) beam("rust", w(-0.06, 1.02 + k * 0.045, 0.14), [0.42, 0.016, 0.02], [0, yaw, 0], 0.004); // vent slats
        addBoxAt("hazard", w(0, 2.06, 0.105), [0.66, 0.09, 0.02], [0, yaw, 0], { shadow: false, localUv: true });
        // conduit feeding it from the roof
        for (const s of [-0.22, 0.26]) {
          put("dark", kit.cyl(0.035, 0.035, H - 2.1, 6), w(s, (H + 2.1) / 2, 0.03));
          for (const y of [2.16, H - 0.28]) put("rust", kit.cyl(0.055, 0.055, 0.07, 6), w(s, y, 0.03));
        }
        const lo: Vec3 = [fc.p[0] + fc.n[0] * 0.15, 1.78, fc.p[2] + fc.n[2] * 0.15];
        B("lampRed", lo[0], lo[2], { name: "bkGreen", mat: mats.get("screen") }).add(BOX, [lo[0] - fc.u[0] * 0.16, lo[1], lo[2] - fc.u[2] * 0.16], [0.1, 0.07, 0.05], [0, yaw, 0], 1);
        B("lampRed", lo[0], lo[2], {}).add(BOX, [lo[0] + fc.u[0] * 0.16, lo[1], lo[2] + fc.u[2] * 0.16], [0.1, 0.07, 0.05], [0, yaw, 0], 1);
        for (let k = 0; k < 3; k++) addBoxAt("rust", [fc.p[0] + fc.n[0] * 0.16 + fc.u[0] * (k - 1) * 0.2, 1.28, fc.p[2] + fc.n[2] * 0.16 + fc.u[2] * (k - 1) * 0.2], [0.06, 0.22, 0.12], [k === 1 ? -0.35 : 0.35, yaw, 0], { shadow: false });
      } else if (r() < 0.2) { // horizontal conduit
        const along = f.side < 2;
        addCyl("dark", [fc.p[0] - fc.n[0] * 0.04, 2.7, fc.p[2] - fc.n[2] * 0.04], 0.06, C, [along ? 0 : Math.PI / 2, 0, along ? Math.PI / 2 : 0], 6, { shadow: false });
        for (const d of [-1.3, 1.3]) addBoxAt("rust", [fc.p[0] - fc.n[0] * 0.08 + fc.u[0] * d, 2.7, fc.p[2] - fc.n[2] * 0.08 + fc.u[2] * d], [0.09, 0.19, 0.14], [0, faceYaw(fc.n), 0], { shadow: false }); // wall clamps
      }
    }
  }

  if (biome === "scribble_core") {
    for (const s of floorProps.coalSlabs) {
      contact(s.x, s.z, s.r * 3.4);
      B("coal", s.x, s.z, { shadow: true }).add(PRISM, [s.x, s.h * 0.48, s.z], [s.r, s.h, s.r], [s.rx, s.ry, s.rz], 1.5);
    }
    for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
      if (!walk(cx, cy)) continue;
      const r = cellRng(cx, cy, 7);
      const x = cx * C + C / 2, z = cy * C + C / 2;
      if (r() < 0.12) for (let k = 0; k < 4; k++) beam("timber", [x + rnd(-1.3, 1.3), 0.026 + k * 0.009, z + rnd(-1.3, 1.3)], [rnd(1, 1.8), 0.05, 0.2], [0, rnd(0, 6), 0], 0.012);
    }
  }

  // ── solid corridor crates & barrels (exact coordinates shared with shared/props.ts) ──
  for (const c of floorProps.corridorCrates) {
    const top = crate(c.x, 0, c.z, c.s, c.yaw);
    if (c.stacked) crate(c.x + c.stacked.dx, top, c.z + c.stacked.dz, c.stacked.s, c.stacked.yaw);
  }
  for (const b of floorProps.corridorBarrels) barrel(b.x, b.z);

  // ── low non-solid floor debris (all biomes) ──
  for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
    const t = cellAt(cx, cy);
    if (t !== Cell.Floor) continue;
    const r = cellRng(cx, cy, 8);
    const x = cx * C, z = cy * C;
    const roll = r();
    if (roll < 0.1) { // low floor rock scatter
      const n = rint(2, 4);
      for (let k = 0; k < n; k++) addRock(biome === "sub_basalt" ? "concrete" : "coal", [x + rnd(0.5, 3.5), 0.08, z + rnd(0.5, 3.5)], rnd(0.16, 0.34));
    } else if (roll >= 0.19 && roll < 0.22 && biome === "timber_shafts") { // low fallen timber on floor (step-overable)
      beam("timber", [x + C / 2, 0.09, z + C / 2], [2.4, 0.16, 0.22], [0, rnd(0, 3), 0]);
    }
  }

  // ── edges: trim and rubble hide where wall meets floor and roof (visual only, hugging the wall) ──
  for (const f of wallFaces) {
    const r = cellRng(f.cx, f.cy, 90 + f.side);
    const fc = faceCenter(f, 0);
    const yaw = faceYaw(fc.n);
    const at = (s: number, y: number, out: number): Vec3 => [fc.p[0] + fc.u[0] * s + fc.n[0] * out, y, fc.p[2] + fc.u[2] * s + fc.n[2] * out];
    const bar = (key: MatKey, y: number, h: number, d: number) => addBoxAt(key, at(0, y, d / 2 - 0.04), [C - 0.04, h, d], [0, yaw, 0], { shadow: false });
    if (biome === "timber_shafts") {
      bar("timber", H - 0.1, 0.2, 0.2); // head board under the roof
      if (r() < 0.5) bar("timber", 0.065, 0.13, 0.14);
    } else if (biome === "sub_basalt") {
      bar("concrete", 0.09, 0.18, 0.14); bar("dark", H - 0.07, 0.14, 0.12); // kerb and cornice
    }
    if (biome === "sub_basalt") continue;
    const n = 3 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const s = (r() - 0.5) * (C - 0.6), size = 0.07 + r() * r() * 0.2;
      B("coal", fc.p[0], fc.p[2], { shadow: false }).add(ROCK, at(s, size * 0.18, 0.04 + r() * 0.16), [size * 1.3, size * 0.65, size], [r() * 0.6, r() * 6, r() * 0.6], 1.2);
    }
  }

  // ── chalk graffiti + graphite hatch decals on wall faces ──
  const chalkB = new GeoBuilder();
  const chalkChunks = new Map<string, GeoBuilder>();
  const hatchBuilders: Map<string, GeoBuilder>[] = [new Map(), new Map()];
  for (const f of wallFaces) {
    const r = cellRng(f.cx, f.cy, 9);
    const fc = faceCenter(f, 0.045);
    const chalkP = biome === "sub_basalt" ? 0.34 : biome === "timber_shafts" ? 0.1 : biome === "seepage" ? 0.06 : 0.1;
    const tcell = cellAt(f.cx, f.cy);
    if (r() < chalkP && tcell !== Cell.Spawn) {
      const w = rnd(1.1, 1.8);
      const cell = rint(0, 3);
      const u0 = (cell % 2) * 0.5, v0 = 1 - Math.floor(cell / 2) * 0.5 - 0.5;
      const cx0 = fc.p[0] + fc.u[0] * rnd(-1, 1), cz0 = fc.p[2] + fc.u[2] * rnd(-1, 1), cy0 = rnd(1.2, 2.1);
      const g = B("chalk", cx0, cz0, { reflect: true, name: "chalk", order: 2 });
      const base = g.p.length / 3;
      const hw = w / 2;
      const ux = fc.u[0], uz = fc.u[2];
      const pts: Vec3[] = [[cx0 - ux * hw, cy0 - hw, cz0 - uz * hw], [cx0 + ux * hw, cy0 - hw, cz0 + uz * hw], [cx0 + ux * hw, cy0 + hw, cz0 + uz * hw], [cx0 - ux * hw, cy0 + hw, cz0 - uz * hw]];
      const uvs = [[u0, v0], [u0 + 0.5, v0], [u0 + 0.5, v0 + 0.5], [u0, v0 + 0.5]];
      pts.forEach((p, k) => { g.p.push(...p); g.n.push(...fc.n); g.t.push(uvs[k]![0]!, uvs[k]![1]!); });
      g.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    if (biome === "scribble_core" && r() < 0.45) {
      for (let layer = 0; layer < 2; layer++) {
        if (layer === 1 && r() < 0.4) continue;
        const o = faceCenter(f, 0.03 + layer * 0.012);
        const key = `${chunkOf(o.p[0], o.p[2])}`;
        const map = hatchBuilders[layer]!;
        let g = map.get(key);
        if (!g) { g = new GeoBuilder(); map.set(key, g); }
        const w = C, n = o.n;
        g.grid([o.p[0] - o.u[0] * w / 2, 0, o.p[2] - o.u[2] * w / 2], [o.u[0] * w, 0, o.u[2] * w], [0, H, 0], 2, 2, 2.0, 0, [f.cx * 0.3 + layer * 0.5, f.cy * 0.3]);
        void n;
      }
    }
  }
  void chalkB; void chalkChunks;

  // ── special rooms ──
  // spawn lift
  {
    const x = spX, z = spZ;
    beam("plate", [x, 0.07, z], [3.8, 0.14, 3.8], [0, 0, 0], 0.035);
    contact(x, z, 4.9, 4.9, 0, 0.022);
    for (const [dx, dz, sx, sz] of [[0, -1.8, 3.8, 0.3], [0, 1.8, 3.8, 0.3], [-1.8, 0, 0.3, 3.8], [1.8, 0, 0.3, 3.8]] as const)
      addBoxAt("hazard", [x + dx, 0.15, z + dz], [sx, 0.02, sz], [0, 0, 0], { shadow: false });
    for (let k = -4; k <= 4; k++) addBoxAt("dark", [x + k * 0.34, 0.145, z], [0.035, 0.012, 3.2], [0, 0, 0], { shadow: false }); // deck grooves
    for (const [dx, dz] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]] as const) {
      kit.ibeam(put, "dark", "rust", x + dx, z + dz, H, 0.17);
      // corner gussets under the head frame
      beam("dark", [x + dx * 0.82, H - 0.4, z + dz], [0.8, 0.07, 0.07], [0, 0, Math.sign(dx) * 0.7], 0.012);
      beam("dark", [x + dx, H - 0.4, z + dz * 0.82], [0.07, 0.07, 0.8], [-Math.sign(dz) * 0.7, 0, 0], 0.012);
    }
    for (const d of [-1.8, 1.8]) {
      beam("dark", [x, H - 0.11, z + d], [3.8, 0.18, 0.15], [0, 0, 0], 0.035);
      beam("dark", [x + d, H - 0.11, z], [0.15, 0.18, 3.8], [0, 0, 0], 0.035);
    }
    beam("dark", [x, H - 0.1, z], [0.12, 0.12, 3.8]);
    // sheave and cables overhead
    put("rust", kit.torus(0.24, 0.045, 12), [x + 0.5, H - 0.3, z], [0, Math.PI / 2, 0]);
    put("dark", kit.cyl(0.05, 0.05, 0.3, 6), [x + 0.5, H - 0.3, z], [0, 0, Math.PI / 2]);
    for (const k of [-0.24, 0.24]) put("dark", kit.cyl(0.012, 0.012, 0.32, 4), [x + 0.5, H - 0.14, z + k]);
    addCyl("dark", [x, H - 0.45, z], 0.015, 0.9);
    B("lampWarm", x, z, { name: "lampWarm" }).add(BOX, [x, H - 0.95, z], [0.22, 0.2, 0.22], [0, 0, 0], 1);
    put("dark", kit.lathe("shade", [[0.03, 0.14], [0.08, 0.12], [0.24, 0], [0.22, -0.01], [0.06, 0.09]], 10), [x, H - 0.87, z]); // lamp shade: the bulb reads as a lamp, not a floating tan card
    for (const [a, b] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]] as const) beam("dark", [x + a, H - 0.97, z + b], [0.018, 0.22, 0.018], [0, 0, 0], 0.003); // bulb guard
    contact(x + 1.4, z - 1.4, 0.95, 0.8, 0, 0.16);
    beam("dark", [x + 1.4, 0.55, z - 1.4], [0.5, 1.1, 0.4], [0, 0, 0], 0.05);
    beam("rust", [x + 1.4, 1.13, z - 1.4], [0.54, 0.07, 0.44], [0, 0, 0], 0.02);
    for (const k of [-0.14, 0, 0.14]) put("rust", kit.cyl(0.035, 0.035, 0.04, 6), [x + 1.4 + k, 0.66, z - 1.19], [Math.PI / 2, 0, 0]); // call buttons
    addBoxAt("rust", [x + 1.4, 0.9, z - 1.195], [0.28, 0.18, 0.03], [0, 0, 0], { shadow: false });
    B("screen", x, z, { name: "screen", mat: mats.get("screen") }).add(BOX, [x + 1.4, 0.9, z - 1.175], [0.22, 0.12, 0.03], [0, 0, 0], 1);
    lamp([x, H - 1.6, z], 0xc9dcff, 20, 16, (t) => 0.9 + 0.1 * Math.sin(t * 17) * (Math.sin(t * 3.1) > 0.8 ? 1 : 0.2));
  }
  // exit lift / freight elevator
  {
    const x = exX, z = exZ;
    const key: MatKey = freight ? "plate" : "rust";
    B("pit", x, z, { name: "pit", reflect: false }).grid([x - 3.4, 0.012, z - 3.4], [0, 0, 6.8], [6.8, 0, 0], 1, 1, 1);
    beam(key, [x, 0.1, z], [5.2, 0.2, 5.2], [0, 0, 0], 0.05);
    contact(x, z, 6.9, 6.9, 0, 0.022);
    for (let k = -6; k <= 6; k++) addBoxAt("dark", [x + k * 0.33, 0.206, z], [0.035, 0.012, 4.3], [0, 0, 0], { shadow: false }); // deck grating
    for (const [dx, dz, sx, sz] of [[0, -2.4, 5.2, 0.4], [0, 2.4, 5.2, 0.4], [-2.4, 0, 0.4, 5.2], [2.4, 0, 0.4, 5.2]] as const)
      addBoxAt("hazard", [x + dx, 0.205, z + dz], [sx, 0.012, sz], [0, 0, 0], { shadow: false });
    for (const [dx, dz] of [[-2.45, -2.45], [2.45, -2.45], [-2.45, 2.45], [2.45, 2.45]] as const) {
      kit.ibeam(put, "dark", "rust", x + dx, z + dz, H, 0.21);
      beam("hazard", [x + dx, 0.34, z + dz], [0.25, 0.16, 0.25], [0, 0, 0], 0.03);
      beam("dark", [x + dx, 1.0, z + dz * 0.96], [0.1, 0.1, 0.1]);
      // gussets under the head frame
      beam("dark", [x + dx * 0.84, H - 0.48, z + dz], [1.0, 0.08, 0.08], [0, 0, Math.sign(dx) * 0.68], 0.014);
      beam("dark", [x + dx, H - 0.48, z + dz * 0.84], [0.08, 0.08, 1.0], [-Math.sign(dz) * 0.68, 0, 0], 0.014);
    }
    for (const sgn of [-1, 1]) {
      beam("dark", [x, H - 0.12, z + sgn * 2.45], [5.1, 0.22, 0.2], [0, 0, 0], 0.04);
      beam("dark", [x + sgn * 2.45, H - 0.12, z], [0.2, 0.22, 5.1], [0, 0, 0], 0.04);
      addBoxAt("dark", [x, 1.05, z + sgn * 2.45], [4.7, 0.06, 0.06]); // cage rails
      addBoxAt("dark", [x + sgn * 2.45, 1.05, z], [0.06, 0.06, 4.7]);
      // lattice apron above head height
      addBoxAt("dark", [x, H - 0.58, z + sgn * 2.45], [4.7, 0.045, 0.045], [0, 0, 0], { shadow: false });
      addBoxAt("dark", [x + sgn * 2.45, H - 0.58, z], [0.045, 0.045, 4.7], [0, 0, 0], { shadow: false });
      for (let k = -5; k <= 5; k++) {
        const t = k * 0.42, tilt = k % 2 ? 0.72 : -0.72;
        addBoxAt("rust", [x + t, H - 0.4, z + sgn * 2.45], [0.035, 0.52, 0.025], [0, 0, tilt], { shadow: false });
        addBoxAt("rust", [x + sgn * 2.45, H - 0.4, z + t], [0.025, 0.52, 0.035], [tilt, 0, 0], { shadow: false });
      }
    }
    // winch gear in the head frame: two sheaves, their axle and the cables running up into the dark
    for (const d of [-1.5, 1.5]) {
      put("rust", kit.torus(0.3, 0.055, 12), [x + d, H - 0.36, z - 2.2], [0, 0, 0]);
      put("dark", kit.cyl(0.07, 0.07, 0.3, 8), [x + d, H - 0.36, z - 2.25], [Math.PI / 2, 0, 0]);
      for (const k of [-0.3, 0.3]) put("dark", kit.cyl(0.014, 0.014, 0.36, 4), [x + d + k, H - 0.18, z - 2.2]);
    }
    if (freight) {
      contact(x + 3.2, z + 1.2, 1.3, 1.2);
      beam("dark", [x + 3.2, 0.8, z + 1.2], [0.7, 1.6, 0.6], [0, 0, 0], 0.06);
      beam("rust", [x + 3.2, 1.63, z + 1.2], [0.76, 0.08, 0.66], [0, 0, 0], 0.025);
      beam("rust", [x + 3.2, 0.07, z + 1.2], [0.8, 0.14, 0.7], [0, 0, 0], 0.025);
      beam("rust", [x + 2.85, 1.25, z + 1.2], [0.03, 0.5, 0.5], [0, 0, 0], 0.008); // screen bezel
      put("dark", kit.cyl(0.018, 0.018, 0.42, 6), [x + 2.78, 0.98, z + 1.42], [0, 0, 0.55]); // throw lever
      put("rust", kit.cyl(0.05, 0.05, 0.07, 8), [x + 2.67, 1.16, z + 1.42], [0, 0, 0.55]);
      B("screen", x, z, { name: "screen", mat: mats.get("screen") }).add(BOX, [x + 2.862, 1.25, z + 1.2], [0.04, 0.4, 0.4], [0, 0, 0], 1);
      B("lampRed", x, z, { name: "lampRed", mat: mats.get("lampRed") }).add(BOX, [x + 2.87, 0.8, z + 1.0], [0.05, 0.1, 0.1], [0, 0, 0], 1);
      B("lampWarm", x, z, { name: "lampWarm" }).add(BOX, [x, H - 0.3, z], [0.28, 0.12, 0.28], [0, 0, 0], 1);
      addCyl("dark", [x, H - 0.15, z], 0.02, 0.3);
      lamp([x, H - 0.6, z], 0xffb15a, 34, 18, (t) => 0.92 + 0.08 * Math.sin(t * 5.3));
      lamp([x + 2.8, 1.8, z + 1.2], 0x3dff9a, 5, 6, (t) => 0.85 + 0.15 * Math.sin(t * 3));
    } else {
      B("lampRed", x, z, { name: "lampRed", mat: mats.get("lampRed") }).add(BOX, [x, H - 0.4, z], [0.22, 0.14, 0.22], [0, 0, 0], 1);
      addCyl("dark", [x, H - 0.2, z], 0.02, 0.4);
      lamp([x, H - 0.8, z], 0xff5a3a, 22, 14, (t) => 0.8 + 0.2 * Math.sin(t * 2.4) * Math.sin(t * 2.4));
    }
    // chains hanging
    for (let k = 0; k < 2; k++) kit.chain(put, "dark", [x - 0.9 + k * 1.8, H - 0.15, z - 2.3], 1.5 - k * 0.3);
    if (mirrorFace) {
      const f = mirrorFace;
      const fc = faceCenter(f, 0.0);
      const x0 = f.cx * C, z0 = f.cy * C;
      let o: Vec3, u: Vec3;
      if (f.side === 0) { o = [x0, 0.0, z0]; u = [C, 0, 0]; }
      else if (f.side === 1) { o = [x0 + C, 0, z0 + C]; u = [-C, 0, 0]; }
      else if (f.side === 2) { o = [x0, 0, z0 + C]; u = [0, 0, -C]; }
      else { o = [x0 + C, 0, z0]; u = [0, 0, C]; }
      const glass = new GeoBuilder();
      glass.grid([o[0] + u[0] * 0.08, 0.35, o[2] + u[2] * 0.08], [u[0] * 0.84, 0, u[2] * 0.84], [0, 2.7, 0], 1, 1, 2.2);
      builders.set(`mirror|${chunkOf(x0, z0)}`, { b: glass, key: "dark", mat: mats.getMirror(), shadow: false, reflect: false, order: 4 });
      // frame
      const nn = fc.n;
      const fpos = (t: number, y: number): Vec3 => [o[0] + u[0] * t + nn[0] * 0.05, y, o[2] + u[2] * t + nn[2] * 0.05];
      const along = f.side < 2;
      for (const y of [0.3, 3.08]) addBoxAt("dark", fpos(0.5, y), along ? [3.5, 0.12, 0.12] : [0.12, 0.12, 3.5], [0, 0, 0], { shadow: false });
      for (const t of [0.07, 0.93]) addBoxAt("dark", fpos(t, 1.7), along ? [0.12, 2.9, 0.12] : [0.12, 2.9, 0.12], [0, 0, 0], { shadow: false });
      // the rock face was left out for the glass, so close the hole: a surround out to the cell edges and a dark box
      // behind it, inside the solid cell, deep enough to hold the reflections (without it you look out of the world)
      const slab = (t: number, depth: number, y: number, wide: number, tall: number, thick: number) =>
        addBoxAt("dark", [o[0] + u[0] * t - nn[0] * depth, y, o[2] + u[2] * t - nn[2] * depth], along ? [wide, tall, thick] : [thick, tall, wide], [0, 0, 0], { shadow: false });
      const D = C - 0.1;
      for (const t of [0.04, 0.96]) slab(t, 0.072, H / 2, 0.08 * C, H, 0.12); // jambs (all a hair behind the rock face, or they flicker against it)
      slab(0.5, 0.072, 0.175, C, 0.35, 0.12); // sill
      slab(0.5, 0.072, (3.05 + H) / 2, C, H - 3.05, 0.12); // head
      slab(0.5, D, H / 2, C, H, 0.1); // back
      for (const t of [0, 1]) slab(t, D / 2 + 0.015, H / 2, 0.08, H, D);
      for (const y of [-0.05, H + 0.05]) addBoxAt("dark", [o[0] + u[0] * 0.5 - nn[0] * D / 2, y, o[2] + u[2] * 0.5 - nn[2] * D / 2], along ? [C, 0.1, D] : [D, 0.1, C], [0, 0, 0], { shadow: false });
      mirrors.push({
        kind: "elevator",
        point: [o[0] + u[0] * 0.5 - nn[0] * 0.01 + 0, 0, o[2] + u[2] * 0.5 - nn[2] * 0.01],
        normal: [nn[0], 0, nn[2]],
        region: { minX: exitRoom.x * C - 0.5, maxX: (exitRoom.x + exitRoom.w) * C + 0.5, minZ: exitRoom.y * C - 0.5, maxZ: (exitRoom.y + exitRoom.h) * C + 0.5 },
      });
    }
  }
  // water mirror plane
  if (biome === "seepage") {
    mirrors.push({ kind: "water", point: [0, 0.01, 0], normal: [0, 1, 0], region: { minX: -1, maxX: level.w * C + 1, minZ: -1, maxZ: level.h * C + 1 } });
  }

  // loot rooms and alcoves decor (solid crates, barrels, tables come from shared/props.ts)
  for (const c of floorProps.lootCrates) {
    const top = crate(c.x, 0, c.z, c.s, c.yaw);
    if (c.stacked) crate(c.x + c.stacked.dx, top, c.z + c.stacked.dz, c.stacked.s, c.stacked.yaw);
    if (c.barrel) barrel(c.barrel.x, c.barrel.z);
  }
  for (const tb of floorProps.alcoveTables) {
    const c = Math.cos(tb.yaw), sn = Math.sin(tb.yaw);
    const at = (lx: number, y: number, lz: number): Vec3 => [tb.x + lx * c + lz * sn, y, tb.z - lx * sn + lz * c];
    const yaw: Vec3 = [0, tb.yaw, 0];
    contact(tb.x, tb.z, tb.w * 1.5, tb.d * 1.35, tb.yaw);
    for (const k of [-1, 0, 1]) beam("timber", at((k * tb.w) / 3, 0.96, 0), [tb.w / 3 - 0.014, 0.08, tb.d], yaw, 0.016); // plank top
    for (const a of [-1, 1]) for (const b of [-1, 1]) beam("timber", at(a * (tb.w / 2 - 0.09), 0.46, b * (tb.d / 2 - 0.09)), [0.11, 0.92, 0.11], yaw, 0.022);
    for (const b of [-1, 1]) beam("timber", at(0, 0.3, b * (tb.d / 2 - 0.09)), [tb.w - 0.18, 0.08, 0.06], yaw, 0.012);
    for (const a of [-1, 1]) beam("timber", at(a * (tb.w / 2 - 0.09), 0.85, 0), [0.05, 0.12, tb.d - 0.18], yaw, 0.01);
    beam("timber", at(0, 0.3, 0), [0.07, 0.06, tb.d - 0.18], yaw, 0.012);
    // what the last shift left behind: a tin mug, a lidded box, a coil of fuse cord
    put("rust", kit.lathe("mug", [[0, 0], [0.055, 0], [0.062, 0.13], [0.05, 0.13], [0.046, 0.02], [0, 0.02]], 8), at(0.18, 1.0, -0.3));
    beam("dark", at(-0.15, 1.07, 0.24), [0.3, 0.14, 0.22], [0, tb.yaw + 0.35, 0], 0.025);
    put("dark", kit.torus(0.11, 0.022, 10), at(0.14, 1.022, 0.28), [Math.PI / 2, 0, 0]);
    if (tb.barrel) barrel(tb.barrel.x, tb.barrel.z);
  }
  for (const room of level.rooms) {
    if (room.kind !== "loot") continue;
    const rx = room.x * C, rz = room.y * C, rw = room.w * C, rh = room.h * C;
    for (let k = 0; k < 3; k++) addRock("ore", [rx + rnd(0.6, rw - 0.6), 0.08, rz + rnd(0.6, rh - 0.6)], rnd(0.14, 0.28)); // low ore chunks
    const lx = rx + rw / 2, lz = rz + rh / 2;
    addCyl("dark", [lx, H - 0.35, lz], 0.012, 0.7);
    B("lampWarm", lx, lz, { name: "lampWarm" }).add(BOX, [lx, H - 0.8, lz], [0.2, 0.26, 0.2], [0, 0, 0], 1);
    put("dark", kit.lathe("shade", [[0.03, 0.14], [0.08, 0.12], [0.24, 0], [0.22, -0.01], [0.06, 0.09]], 10), [lx, H - 0.69, lz]);
    for (const [a, b] of [[-0.11, -0.11], [0.11, -0.11], [-0.11, 0.11], [0.11, 0.11]] as const) beam("dark", [lx + a, H - 0.83, lz + b], [0.018, 0.28, 0.018], [0, 0, 0], 0.003);
    lamp([lx, H - 0.9, lz], 0xffc07a, 15, 12, (t) => 0.85 + 0.15 * Math.sin(t * 9.7 + lx) * Math.sin(t * 2.3));
  }

  // contact shadows under the solid room fittings featureVisuals draws
  for (const m of floorProps.machines) contact(m.x, m.z, 2.0, 1.6, m.yaw);
  for (const t of floorProps.pumpTanks) contact(t.x, t.z, 2.3);
  for (const w of floorProps.wallBenches) contact(w.x, w.z, w.sx + 0.5, w.sz + 0.5);

  // ── horror set dressing (visual only) ──
  dressFloor({
    level, biome, H, wallFaces, faceCenter, cellRng, lamp,
    // dressing is sparse, so it batches into chunks twice as wide as the shell's to stay inside the phone draw-call budget
    add: (key, geo, pos, scale, rot) => B(key, pos[0] / 2, pos[2] / 2, { reflect: false, name: `dress-${key}` }).add(geo, pos, scale, rot, 1.5),
    decal(o, u, v, cell) {
      const g = B("gore", o[0] / 2, o[2] / 2, { reflect: false, order: 2 });
      const base = g.p.length / 3;
      const n = new THREE.Vector3(...u).cross(new THREE.Vector3(...v)).normalize();
      const u0 = (cell % 2) * 0.5, v0 = cell < 2 ? 0.5 : 0;
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
        g.p.push(o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b);
        g.n.push(n.x, n.y, n.z);
        g.t.push(u0 + a * 0.5, v0 + b * 0.5);
      }
      g.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    },
  });

  // ── composed places: sightline ends, lamps, dead ends, falling light, framed doorways ──
  const glow = composeFloor({
    level, biome, H, faceCenter, lamp,
    box: (key, pos, size, rot) => beam(key, pos, size, rot ?? [0, 0, 0], 0.012),
  });

  // ── assemble meshes ──
  const group = new THREE.Group();
  group.name = `floor${level.floor}:${biome}`;
  group.userData.fogCull = true;
  const meshes: THREE.Mesh[] = [];
  const mirrorGroup = new THREE.Group();
  mirrorGroup.userData.fogCull = true;
  const mirrorY = 0.01;
  const waterMirror = mirrors.some((m) => m.kind === "water") && quality.level !== "low"; // low tier: skip reflected duplicate geometry (halves draw calls)
  let triangles = 0;
  for (const [name, e] of builders) {
    if (e.b.empty) continue;
    // whatever hangs from the ceiling plane (cords, cables, roots, stalactites) is carried up into the raised rock, never left short of it
    if (!e.b.keys.length) for (let k = 0; k < e.b.p.length; k += 3) if (e.b.p[k + 1]! > H - 0.03) e.b.p[k + 1] = Math.max(e.b.p[k + 1]!, H + ceilingLift(shellGrid, biome, e.b.p[k]!, e.b.p[k + 2]!) + 0.03);
    const geo = e.b.build();
    const mesh = new THREE.Mesh(geo, e.mat);
    mesh.name = e.b.keys.length ? `shell:${name}` : name;
    mesh.castShadow = e.shadow; mesh.receiveShadow = true;
    mesh.renderOrder = e.order;
    mesh.matrixAutoUpdate = false;
    group.add(mesh); meshes.push(mesh);
    triangles += e.b.i.length / 3;
    if (waterMirror && e.reflect && e.order < 3 && e.key !== "plate" && e.key !== "floor") {
      const mm = new THREE.Mesh(geo, e.mat);
      mm.position.y = mirrorY * 2; mm.scale.y = -1; mm.updateMatrix(); mm.matrixAutoUpdate = false; mm.renderOrder = -1;
      mirrorGroup.add(mm);
    }
  }
  if (waterMirror) group.add(mirrorGroup);
  if (glow) { group.add(glow); meshes.push(glow); triangles += glow.geometry.getAttribute("position").count / 3; }
  // hatch overlays
  const hatchMeshes: THREE.Mesh[] = [];
  hatchBuilders.forEach((map, layer) => {
    for (const gb of map.values()) {
      if (gb.empty) continue;
      const m = new THREE.Mesh(gb.build(), mats.getHatch(layer));
      m.renderOrder = 2; m.matrixAutoUpdate = false; group.add(m); hatchMeshes.push(m);
      triangles += gb.i.length / 3;
    }
  });

  // pooled point lights (constant count of 2 so shader programs never recompile)
  const slots = [0, 1].map(() => {
    const l = new THREE.PointLight(0xffffff, 0, 12, 2);
    group.add(l);
    return { light: l, src: null as LightSource | null, k: 0 };
  });

  // beam dust motes (only visible inside the headlamp cone)
  const dust = new BeamDust(quality.dust, rng, biome === "sub_basalt" ? 0xaab8cc : 0xd0bc98);
  group.add(dust.points);

  function tubeFlicker(i: number, t: number): number {
    const slot = Math.floor(t * (6 + i * 3));
    const h = hash3(slot * 0.31, i, 7);
    if (h > 0.93) return 0.15;
    if (h > 0.86) return 0.55 + 0.4 * Math.sin(t * 90);
    return 1;
  }

  let hatchT = 0;
  const hatchLcg = { s: 12345 };
  const lcg = () => ((hatchLcg.s = (Math.imul(hatchLcg.s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const tmp = new THREE.Vector3();
  const tubeBase = [0xdfeaff, 0xd4e4ff, 0xe6efff];

  const floor: FloorMesh = {
    group, biome, level,
    spawnPos: [spX, 0, spZ], exitPos: [exX, 0, exZ], exitIsFreight: freight,
    bounds: getLevelBounds(level), mirrors, lightSources,
    update(dt, time, cam) {
      // tubes
      mats.tubes.forEach((m, i) => { if (m) { const f = tubeFlicker(i, time); m.color.setHex(tubeBase[i % 3]!).multiplyScalar(0.4 + 0.6 * f); } });
      if (mats.screen) mats.screen.color.setHex(Math.sin(time * 2.2) > -0.7 ? 0x2fcf80 : 0x10553a);
      // water ripples
      if (mats.water?.bumpMap) { mats.water.bumpMap.offset.set(time * 0.02, time * 0.013); }
      // hatch jitter (stepped ~6fps)
      hatchT += dt;
      if (hatchT > 0.17 && mats.hatch.length) {
        hatchT = 0;
        mats.hatch.forEach((m, i) => { if (m?.map) { m.map.offset.set(Math.floor(lcg() * 8) / 8 + i * 0.3, Math.floor(lcg() * 8) / 8); m.map.needsUpdate = false; } });
      }
      // pooled lights: choose 2 nearest relevant sources, fade between assignments
      const cand = lightSources
        .map((s) => ({ s, d: s.pos.distanceToSquared(cam) }))
        .filter((c) => c.d < (c.s.distance + 8) ** 2)
        .sort((a, b) => a.d - b.d);
      const wanted = cand.slice(0, 2).map((c) => c.s);
      for (const slot of slots) {
        if (slot.src && !wanted.includes(slot.src)) { slot.k = Math.max(0, slot.k - dt * 3); if (slot.k === 0) slot.src = null; }
      }
      for (const w of wanted) {
        if (slots.some((s) => s.src === w)) continue;
        const free = slots.find((s) => !s.src);
        if (free) { free.src = w; free.k = 0; }
      }
      for (const slot of slots) {
        if (slot.src) {
          if (wanted.includes(slot.src)) slot.k = Math.min(1, slot.k + dt * 3);
          const s = slot.src;
          slot.light.position.copy(s.pos);
          slot.light.color.copy(s.color);
          slot.light.distance = s.distance;
          slot.light.intensity = s.intensity * FIXTURE_GAIN * slot.k * (s.flicker ? s.flicker(time) : 1);
        } else slot.light.intensity = 0;
      }
      dust.update(time, cam, beamState.dir, beamState.on, beamState.viewH);
      void tmp;
    },
    stats: () => ({ meshes: meshes.length + hatchMeshes.length + (waterMirror ? mirrorGroup.children.length : 0), triangles }),
    dispose() {
      const geos = new Set<THREE.BufferGeometry>();
      group.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) geos.add(m.geometry); });
      geos.forEach((g) => g.dispose());
      mats.all().forEach((m) => m.dispose());
      (glow?.material as THREE.Material | undefined)?.dispose();
      shadowMat.dispose();
      mats.extraTex.forEach((t) => t.dispose());
      mats.tex.dispose();
      mats.surf.dispose();
      dust.dispose();
      slots.forEach((s) => s.light.dispose());
      group.removeFromParent();
      group.clear();
    },
  };
  return floor;
}
