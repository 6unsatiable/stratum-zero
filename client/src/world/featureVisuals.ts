import * as THREE from "three";
import { capPropLight } from "../fx/closeLight";
import * as kit from "./propKit";
import { paintSurface, rockSkin, SURFACE_SIZE } from "./surfaces";
import { CELL_SIZE, CEILING_HEIGHT, computeFloorProps, isFlooded, isWalkable, mulberry32, type FloorFeatures, type ItemView, type Level, type Room, type RoomVariant } from "@stratum/shared";

/**
 * Visuals for the floor-feature layer: room-variant dressing and flooded cells (static, built from the shared level) and
 * the dynamic item kinds the server streams (locked doors, cracked walls, rubble, ore veins, keys, fuses, the breaker
 * panel, cave-in / gas / timber hazards, chalk wards, smoke, decoys). Everything is low-poly, nearest-filtered canvas
 * textures, shared geometries, and disposed with the floor.
 */
export const FEATURE_KINDS: ReadonlySet<string> = new Set(["door", "crack", "rubble", "ore", "key", "fuse", "panel", "hazard", "ward", "decoy", "smoke", "trader", "bench", "altar", "note"]);

const LOCK_COLOR: Record<string, number> = { rust: 0x9a4a28, brass: 0xc09a38 };
const ORE_TINT = [0xc87a45, 0x6fd0c8, 0xf0c850];

const GRIMY: ReadonlySet<string> = new Set(["steel", "rustmetal", "iron", "tank", "wheel", "pipe", "wood", "timber", "rubble", "panelbody", "paneldoor", "mr_robe", "mr_hood", "mr_steel", "mr_vise", "decoybody"]);

const FLAME = new THREE.OctahedronGeometry(0.62, 1);

interface Vis {
  group: THREE.Group;
  kind: string; itemId: string; state: number; value: number; seed: number;
  billboards: THREE.Object3D[];
  dust?: Array<{ m: THREE.Mesh; v: number; life: number }>;
  update?: (t: number, dt: number, cam: THREE.Vector3) => void;
  extra: Array<() => void>;
}

export class FeatureVisuals {
  readonly group = new THREE.Group();
  private items = new Map<string, Vis>();
  private disposables: Array<{ dispose(): void }> = [];
  private t = 0;
  private water: THREE.InstancedMesh | null = null;
  private waterTex: THREE.CanvasTexture | null = null;
  private box = new THREE.BoxGeometry(1, 1, 1);
  private plane = new THREE.PlaneGeometry(1, 1);
  private texCache = new Map<string, THREE.CanvasTexture>();
  private matCache = new Map<string, THREE.Material>();
  private anim: Array<(t: number, dt: number, cam: THREE.Vector3) => void> = [];

  constructor(private readonly level: Level, private readonly biome: string) {
    this.disposables.push(this.box, this.plane);
    this.group.name = "feature-visuals";
    this.group.userData.fogCull = true;
    this.buildDecor();
  }

  // ───────────────────────── helpers ─────────────────────────
  private tex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, repeat = false): THREE.CanvasTexture {
    let t = this.texCache.get(key);
    if (t) return t;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d")!; g.imageSmoothingEnabled = false;
    draw(g, w, h);
    t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    this.texCache.set(key, t); this.disposables.push(t);
    return t;
  }
  private lambert(key: string, color: number, o: { map?: THREE.Texture; emissive?: number; transparent?: boolean; opacity?: number; side?: THREE.Side } = {}): THREE.MeshLambertMaterial {
    let m = this.matCache.get(key) as THREE.MeshLambertMaterial | undefined;
    if (m) return m;
    const params: THREE.MeshLambertMaterialParameters = { color, emissive: new THREE.Color(color).multiplyScalar(o.emissive ?? 0.05), opacity: o.opacity ?? 1 };
    if (o.map) params.map = o.map;
    else if (GRIMY.has(key)) params.map = this.grimeTex();
    if (o.transparent) params.transparent = true;
    if (o.side !== undefined) params.side = o.side;
    m = capPropLight(new THREE.MeshLambertMaterial(params));
    this.matCache.set(key, m); this.disposables.push(m);
    return m;
  }
  private basic(key: string, o: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
    let m = this.matCache.get(key) as THREE.MeshBasicMaterial | undefined;
    if (m) return m;
    m = new THREE.MeshBasicMaterial(o);
    this.matCache.set(key, m); this.disposables.push(m);
    return m;
  }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material, sx = 1, sy = 1, sz = 1): THREE.Mesh {
    const me = new THREE.Mesh(g, m); me.scale.set(sx, sy, sz); return me;
  }
  private soft(): THREE.CanvasTexture {
    return this.tex("soft", 64, 64, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
      gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.5, "rgba(255,255,255,.45)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
  }
  private pingTex(): THREE.CanvasTexture {
    return this.tex("ping", 64, 64, (g) => {
      g.clearRect(0, 0, 64, 64);
      g.strokeStyle = "#fff"; g.lineWidth = 4;
      g.beginPath(); g.moveTo(32, 4); g.lineTo(48, 20); g.lineTo(32, 36); g.lineTo(16, 20); g.closePath(); g.stroke();
      g.fillStyle = "#fff"; g.fillRect(29, 17, 6, 6);
      g.font = "bold 18px monospace"; g.textAlign = "center"; g.fillText("SCAN", 32, 58);
    });
  }
  /** near-white wear (mottling, scratches, rust weeps) multiplied over flat-coloured props so none reads as a blank slab */
  private grimeTex(): THREE.CanvasTexture {
    return this.tex("grime", 64, 64, (g, w, h) => {
      g.fillStyle = "#e8e6e2"; g.fillRect(0, 0, w, h);
      let s = 53; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
      for (let i = 0; i < 240; i++) { const v = 120 + r() * 135; g.fillStyle = `rgba(${v},${v - 6},${v - 14},0.55)`; g.fillRect(r() * w, r() * h, 2 + r() * 6, 2 + r() * 5); }
      for (let i = 0; i < 14; i++) { g.fillStyle = "rgba(70,38,18,0.35)"; g.fillRect(r() * w, r() * h, 1 + r() * 2, 8 + r() * 24); }
      for (let i = 0; i < 12; i++) { g.fillStyle = r() < 0.5 ? "rgba(255,255,255,0.7)" : "rgba(30,28,26,0.5)"; g.fillRect(r() * w, r() * h, 5 + r() * 14, 1); }
      g.strokeStyle = "rgba(40,36,32,0.5)"; g.lineWidth = 3; g.strokeRect(1.5, 1.5, w - 3, h - 3); // worn dark edges
    }, true);
  }
  private rockTex(): THREE.CanvasTexture {
    let t = this.texCache.get("rock");
    if (!t) { t = rockSkin()!; this.texCache.set("rock", t); this.disposables.push(t); }
    return t;
  }
  private crackTex(): THREE.CanvasTexture {
    // the same broken rock as the tunnel walls, split by dark fissures with one pale fracture that says "break me"
    const S = SURFACE_SIZE;
    return this.tex("crack", S, S, (g) => {
      const img = g.createImageData(S, S);
      img.data.set(paintSurface("rock", 91, 1.15).albedo);
      g.putImageData(img, 0, 0);
      let s = 91; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
      const fissure = (x: number, col: string, width: number) => {
        g.strokeStyle = col; g.lineWidth = width; g.beginPath(); g.moveTo(x, 0);
        for (let y = 0; y < S;) { x += (r() - 0.5) * 44; y += 14 + r() * 26; g.lineTo(x, y); }
        g.stroke();
      };
      for (let k = 0; k < 3; k++) fissure(40 + r() * 176, "#070605", 6);
      fissure(S / 2, "#0c0b09", 9); s = 517; fissure(S / 2, "#c9c2a8", 2);
      s = 517; fissure(S / 2 + 1, "#8d866f", 1);
    });
  }
  private chalkTex(kind: "circle" | "scribble" | "ward"): THREE.CanvasTexture {
    return this.tex(`chalk_${kind}`, 128, 128, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.strokeStyle = "rgba(235,230,215,.92)"; g.lineWidth = 3; g.lineCap = "round";
      let s = kind === "circle" ? 5 : kind === "ward" ? 17 : 29; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
      if (kind === "circle" || kind === "ward") {
        const cx = w / 2, cy = h / 2;
        for (const rad of kind === "ward" ? [56, 46] : [58, 40]) { g.beginPath(); for (let a = 0; a <= 6.4; a += 0.2) { const rr = rad + (r() - 0.5) * 3; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.stroke(); }
        const n = kind === "ward" ? 8 : 5;
        for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * 30, cy + Math.sin(a) * 30); g.lineTo(cx + Math.cos(a + 0.5) * 50, cy + Math.sin(a + 0.5) * 50); g.lineTo(cx + Math.cos(a - 0.4) * 44, cy + Math.sin(a - 0.4) * 44); g.stroke(); }
        g.beginPath(); g.arc(cx, cy, 8, 0, 6.3); g.stroke();
      } else {
        g.beginPath(); let a = 0, rr = 4; g.moveTo(w / 2, h / 2);
        for (let i = 0; i < 60; i++) { a += 0.5; rr += 0.9; g.lineTo(w / 2 + Math.cos(a) * rr, h / 2 + Math.sin(a) * rr); } g.stroke();
        for (let i = 0; i < 3; i++) { const x = 16 + r() * 96, y = 16 + r() * 96; g.beginPath(); g.arc(x, y, 5, 0, 6.3); g.stroke(); g.beginPath(); g.arc(x, y, 1.5, 0, 6.3); g.stroke(); }
      }
    });
  }

  private billboard(mat: THREE.Material, size: number): THREE.Mesh { const m = new THREE.Mesh(this.plane, mat); m.scale.setScalar(size); return m; }
  private roomSpots(r: Room, rng: () => number, n: number): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) out.push([(r.x + 0.4 + rng() * (r.w - 0.8)) * CELL_SIZE, (r.y + 0.4 + rng() * (r.h - 0.8)) * CELL_SIZE]);
    return out;
  }
  /** (cell, direction-to-wall) pairs along a room's walls */
  private wallFaces(r: Room): Array<{ cx: number; cy: number; dx: number; dy: number }> {
    const out: Array<{ cx: number; cy: number; dx: number; dy: number }> = [];
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (!isWalkable(this.level, x + dx, y + dy)) out.push({ cx: x, cy: y, dx, dy });
    return out;
  }
  private floorDecal(x: number, z: number, size: number, tex: THREE.Texture, opacity = 0.9, key = "decal"): THREE.Mesh {
    const m = new THREE.Mesh(this.plane, this.basic(`${key}${tex.uuid}${opacity}`, { map: tex, transparent: true, depthWrite: false, opacity, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, 0.06, z); m.scale.setScalar(size);
    return m;
  }

  /** A placed part of a composed prop (bake() merges them, so parts cost triangles rather than draw calls). */
  private part(to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
    const me = new THREE.Mesh(g, m); me.rotation.order = "YXZ"; me.position.set(x, y, z); me.rotation.set(rx, ry, rz); to.add(me); return me;
  }
  private beam(to: THREE.Object3D, m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, bevel = 0.03): THREE.Mesh {
    return this.part(to, kit.chamferBox(w, h, d, bevel), m, x, y, z, rx, ry, rz);
  }
  /** Merge `src` into one mesh per material under `into`; the merged geometry is released through `onDispose`. */
  private bakeInto(src: THREE.Object3D, into: THREE.Object3D, onDispose: (f: () => void) => void) {
    const { group, geos } = kit.bake(src);
    if (group.children.length) into.add(...group.children); // bare meshes, so fog culling judges each by its own bounds
    onDispose(() => geos.forEach((g) => g.dispose()));
  }
  private contactMat?: THREE.MeshBasicMaterial;
  /** soft shadow on the floor under a solid prop */
  private contact(x: number, z: number, sx: number, sz = sx, yaw = 0): THREE.Mesh {
    if (!this.contactMat) {
      const t = kit.shadowTexture();
      this.contactMat = kit.shadowMaterial(t);
      this.disposables.push(t, this.contactMat);
    }
    const m = new THREE.Mesh(this.plane, this.contactMat);
    m.rotation.set(-Math.PI / 2, 0, yaw); m.position.set(x, 0.025, z); m.scale.set(sx, sz, 1); m.renderOrder = 1;
    return m;
  }

  // ───────────────────────── static decor ─────────────────────────
  private buildDecor() {
    const l = this.level, f: FloorFeatures | undefined = l.features;
    if (!f) return;
    const steel = this.lambert("steel", 0x4a4e52), rust = this.lambert("rustmetal", 0x6b4a32), dark = this.lambert("dark", 0x26231f);
    const wood = this.lambert("wood", 0x6b5230);
    const props = computeFloorProps(l);
    // Solid room-variant props (exact coordinates shared with shared/props.ts)
    /** one bake per prop, so each is culled (by fog and frustum) on its own */
    const place = (src: THREE.Group) => this.bakeInto(src, this.group, (f) => this.disposables.push({ dispose: f }));
    const iron = this.lambert("iron", 0x2b2c2e), brass = this.lambert("brass", 0x8a6c2c), face = this.lambert("gaugeface", 0xc9c2a8, { emissive: 0.2 });
    const lampA = this.basic("lampA", { color: 0xe0a030 });
    const gauge = (to: THREE.Object3D, x: number, y: number, z: number) => {
      this.part(to, kit.cyl(0.09, 0.09, 0.05, 10), brass, x, y, z, Math.PI / 2);
      this.part(to, kit.cyl(0.07, 0.07, 0.06, 10), face, x, y, z, Math.PI / 2);
      this.beam(to, iron, 0.012, 0.075, 0.012, x + 0.018, y + 0.02, z + 0.033, 0, 0, -0.7, 0.002);
    };
    // a dead winding engine: skid, block, finned cylinder, flywheel, exhaust stack
    for (const mp of props.machines) {
      const m = new THREE.Group();
      for (const z of [-0.36, 0.36]) this.beam(m, iron, 1.34, 0.14, 0.14, 0, 0.07, z);
      this.beam(m, steel, 1.12, 0.68, 0.78, 0, 0.5, 0, 0, 0, 0, 0.08);
      this.beam(m, rust, 1.2, 0.09, 0.86, 0, 0.87, 0, 0, 0, 0, 0.025);
      this.part(m, kit.cyl(0.24, 0.27, 0.52, 10), rust, 0.22, 1.16, 0);
      for (let k = 0; k < 4; k++) this.part(m, kit.cyl(0.33, 0.33, 0.035, 10), iron, 0.22, 1.03 + k * 0.11, 0);
      this.part(m, kit.cyl(0.15, 0.2, 0.16, 8), iron, 0.22, 1.5, 0);
      this.part(m, kit.cyl(0.07, 0.07, 0.95, 8), iron, -0.34, 1.38, -0.22);
      this.part(m, kit.cyl(0.1, 0.1, 0.09, 8), rust, -0.34, 1.86, -0.22);
      this.part(m, kit.torus(0.38, 0.06, 14), iron, 0.66, 0.68, 0, 0, Math.PI / 2);
      for (let k = 0; k < 3; k++) this.beam(m, iron, 0.045, 0.74, 0.045, 0.66, 0.68, 0, (k * Math.PI) / 3, 0, 0, 0.01);
      this.part(m, kit.cyl(0.08, 0.08, 0.16, 8), brass, 0.66, 0.68, 0, 0, 0, Math.PI / 2);
      this.beam(m, rust, 0.5, 0.4, 0.04, -0.2, 0.52, 0.4, 0, 0, 0, 0.012); // access hatch
      for (const x of [-0.41, 0.01]) for (const y of [0.36, 0.68]) this.part(m, kit.cyl(0.022, 0.022, 0.03, 6), iron, x, y, 0.43, Math.PI / 2);
      gauge(m, -0.3, 0.86, 0.43);
      this.beam(m, lampA, 0.07, 0.07, 0.04, -0.06, 0.82, 0.41, 0, 0, 0, 0.012);
      m.position.set(mp.x, 0, mp.z); m.rotation.y = mp.yaw;
      place(m);
    }
    for (const wb of props.wallBenches) {
      const alongZ = wb.sz > wb.sx, len = alongZ ? wb.sz : wb.sx, dep = alongZ ? wb.sx : wb.sz;
      const b = new THREE.Group();
      for (const z of [-dep / 4, dep / 4]) this.beam(b, wood, len, 0.09, dep / 2 - 0.02, 0, 0.9, z, 0, 0, 0, 0.018);
      for (const x of [-len / 2 + 0.16, len / 2 - 0.16]) for (const z of [-dep / 2 + 0.09, dep / 2 - 0.09]) this.beam(b, wood, 0.11, 0.86, 0.11, x, 0.43, z);
      this.beam(b, wood, len - 0.3, 0.06, dep - 0.2, 0, 0.3, 0, 0, 0, 0, 0.012);
      this.beam(b, iron, len - 0.3, 0.07, 0.05, 0, 0.8, dep / 2 - 0.04, 0, 0, 0, 0.012);
      this.beam(b, steel, 0.3, 0.22, 0.24, -len * 0.28, 1.06, 0, 0, 0.3); // vice block
      this.part(b, kit.cyl(0.02, 0.02, 0.3, 6), iron, -len * 0.28, 1.04, 0.16, 0, 0, 1.2);
      for (let k = 0; k < 3; k++) this.beam(b, iron, 0.05, 0.03, 0.34 - k * 0.05, 0.05 + k * 0.17, 0.965, 0.02, 0, (k - 1) * 0.5, 0, 0.008);
      this.part(b, kit.cyl(0.11, 0.09, 0.2, 9), rust, len * 0.32, 1.045, -0.05);
      b.position.set(wb.x, 0, wb.z); if (alongZ) b.rotation.y = Math.PI / 2;
      place(b);
    }
    if (props.pumpTanks.length) {
      const tankMat = this.lambert("tank", 0x3d4c4a), wheelMat = this.lambert("wheel", 0x8a2a1c);
      const shell = kit.lathe("tank", [[0, 0.16], [0.62, 0.2], [0.74, 0.34], [0.75, 1.72], [0.66, 1.93], [0.4, 2.07], [0.12, 2.12], [0, 2.12]], 16);
      const band = kit.lathe("tankband", [[0.74, 0], [0.785, 0.015], [0.785, 0.075], [0.74, 0.09]], 16);
      for (const pt of props.pumpTanks) {
        const t = new THREE.Group();
        this.part(t, shell, tankMat, 0, 0, 0);
        for (const y of [0.34, 0.98, 1.62]) {
          this.part(t, band, iron, 0, y, 0);
          for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; this.part(t, kit.cyl(0.022, 0.022, 0.03, 6), rust, Math.sin(a) * 0.79, y + 0.045, Math.cos(a) * 0.79, Math.PI / 2, a); }
        }
        for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.785; this.beam(t, iron, 0.13, 0.36, 0.13, Math.sin(a) * 0.56, 0.18, Math.cos(a) * 0.56, 0, a); }
        this.part(t, kit.cyl(0.1, 0.1, CEILING_HEIGHT - 2.05, 8), rust, 0, (CEILING_HEIGHT + 2.05) / 2, 0);
        this.part(t, kit.cyl(0.17, 0.17, 0.09, 10), iron, 0, 2.2, 0);
        this.part(t, kit.torus(0.27, 0.042, 12), wheelMat, 0, 1.3, 0.86);
        for (const a of [0, Math.PI / 2]) this.beam(t, wheelMat, 0.52, 0.035, 0.035, 0, 1.3, 0.86, 0, 0, a, 0.008);
        this.part(t, kit.cyl(0.05, 0.05, 0.16, 8), iron, 0, 1.3, 0.8, Math.PI / 2);
        gauge(t, 0.34, 1.34, 0.7);
        t.position.set(pt.x, 0, pt.z);
        place(t);
      }
    }
    l.rooms.forEach((r, i) => {
      const v: RoomVariant = f.variants[i] ?? "plain";
      if (v === "plain") return;
      const rng = mulberry32((l.seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0);
      switch (v) {
        case "machine_shop":
          break;
        case "pump_room": {
          const pipe = this.lambert("pipe", 0x55503f);
          const cyl = new THREE.CylinderGeometry(0.16, 0.16, 1, 8); this.disposables.push(cyl);
          for (let k = 0; k < 3; k++) {
            const p = new THREE.Mesh(cyl, pipe); p.rotation.z = Math.PI / 2; p.scale.set(1, r.w * CELL_SIZE, 1);
            p.position.set((r.x + r.w / 2) * CELL_SIZE, 2.4 + k * 0.35, (r.y + 0.3 + (k + 0.5) * (r.h - 0.6) / 3) * CELL_SIZE); this.group.add(p);
            const joints = new THREE.Group();
            for (let j = 0.6; j < r.w * CELL_SIZE; j += 1.9) {
              this.part(joints, kit.cyl(0.22, 0.22, 0.09, 10), rust, r.x * CELL_SIZE + j, p.position.y, p.position.z, 0, 0, Math.PI / 2);
              const drop = CEILING_HEIGHT + 0.4 - p.position.y; // hanger rod up into the rock
              this.part(joints, kit.cyl(0.018, 0.018, drop, 5), rust, r.x * CELL_SIZE + j, p.position.y + drop / 2, p.position.z);
            }
            this.bakeInto(joints, this.group, (f) => this.disposables.push({ dispose: f }));
          }
          break;
        }
        case "shrine": {
          const [cx, cz] = [(r.x + r.w / 2) * CELL_SIZE, (r.y + r.h / 2) * CELL_SIZE];
          this.group.add(this.floorDecal(cx, cz, Math.min(r.w, r.h) * CELL_SIZE * 0.95, this.chalkTex("circle"), 0.45, "shr"));
          const wax = this.lambert("wax", 0x8f866f, { emissive: 0.05 });
          const flame = this.basic("flame", { color: 0xffc070 });
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2 + 0.3, rad = Math.min(r.w, r.h) * CELL_SIZE * 0.36;
            const c = this.mesh(kit.cyl(0.048, 0.062, 0.32, 8), wax); c.position.set(cx + Math.cos(a) * rad, 0.16, cz + Math.sin(a) * rad); this.group.add(c);
            const fl = this.mesh(FLAME, flame, 0.06, 0.1, 0.06); fl.position.set(c.position.x, 0.38, c.position.z); this.group.add(fl);
            const off = rng() * 6;
            this.anim.push((t) => { fl.scale.y = 0.1 * (0.8 + 0.4 * Math.sin(t * 17 + off)); });
          }
          for (const wf of this.wallFaces(r).slice(0, 4)) {
            const gm = this.basic(`gr${wf.cx},${wf.cy}`, { color: 0x6e6a60, map: this.chalkTex("scribble"), transparent: true, depthWrite: false, side: THREE.DoubleSide });
            const m = new THREE.Mesh(this.plane, gm); m.scale.setScalar(2.2);
            m.position.set((wf.cx + 0.5) * CELL_SIZE + wf.dx * (CELL_SIZE / 2 - 0.05), 1.7, (wf.cy + 0.5) * CELL_SIZE + wf.dy * (CELL_SIZE / 2 - 0.05));
            m.rotation.y = Math.atan2(-wf.dx, -wf.dy); this.group.add(m);
          }
          break;
        }
        case "collapsed_hall": {
          // Low scattered stone rubble + flat fallen timber on floor (visibly step-overable, non-solid)
          const rub = this.lambert("rubble", 0x57524a), heap = new THREE.Group();
          for (const [x, z] of this.roomSpots(r, rng, 3)) {
            for (let k = 0; k < 7; k++) {
              const s = 0.16 + rng() * 0.24, b = this.mesh(kit.rock(k), rub, s * 0.6, s * (0.22 + rng() * 0.2), s * 0.6);
              b.position.set(x + (rng() - 0.5) * 1.8, s * 0.2, z + (rng() - 0.5) * 1.8); b.rotation.set(rng() * 0.4, rng() * 3, rng() * 0.4); heap.add(b);
            }
          }
          const [bx, bz] = this.roomSpots(r, rng, 1)[0]!;
          this.beam(heap, wood, 0.22, 0.16, 2.6, bx, 0.08, bz, 0, rng() * 3);
          this.bakeInto(heap, this.group, (f) => this.disposables.push({ dispose: f }));
          break;
        }
        default: break;
      }
    });

    // water: sump rooms and wet corridor stretches share one instanced plane
    const cells: Array<[number, number]> = [];
    for (let y = 0; y < l.h; y++) for (let x = 0; x < l.w; x++) if (isFlooded(l, x, y)) cells.push([x, y]);
    if (cells.length) {
      this.waterTex = this.tex("water", 64, 64, (g, w, h) => {
        g.fillStyle = "#20323a"; g.fillRect(0, 0, w, h);
        let s = 3; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
        for (let i = 0; i < 70; i++) { g.fillStyle = r() < 0.5 ? "#2c4752" : "#16242b"; g.fillRect(r() * w, r() * h, 6 + r() * 12, 1 + r() * 2); }
      }, true);
      // lit, not self-lit: unlit water showed as flat grey-blue slabs in the dark
      const mat = new THREE.MeshLambertMaterial({ map: this.waterTex, transparent: true, opacity: 0.62, depthWrite: false, color: this.biome === "seepage" ? 0x9ab8c4 : 0x8aa0a8, emissive: 0x04090b });
      this.disposables.push(mat);
      this.water = new THREE.InstancedMesh(this.plane, mat, cells.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
      cells.forEach(([x, y], i) => { m4.compose(new THREE.Vector3((x + 0.5) * CELL_SIZE, 0.14, (y + 0.5) * CELL_SIZE), q, new THREE.Vector3(CELL_SIZE, CELL_SIZE, 1)); this.water!.setMatrixAt(i, m4); });
      this.water.instanceMatrix.needsUpdate = true;
      this.group.add(this.water);
      this.anim.push((t) => { this.waterTex!.offset.set(t * 0.015, t * 0.01); });
    }
    void dark; void CEILING_HEIGHT;
  }

  // ───────────────────────── dynamic items ─────────────────────────
  private make(iv: ItemView): Vis {
    const group = new THREE.Group();
    const vis: Vis = { group, kind: iv.kind, itemId: iv.itemId, state: iv.state ?? 0, value: iv.value ?? 0, seed: Math.random() * 100, billboards: [], extra: [] };
    group.position.set(iv.pos[0], iv.pos[1], iv.pos[2]);
    const [cx, cy] = [Math.floor(iv.pos[0] / CELL_SIZE), Math.floor(iv.pos[2] / CELL_SIZE)];
    let s = (Math.abs(iv.pos[0] * 31 + iv.pos[2] * 17) | 0) >>> 0;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    switch (iv.kind) {
      case "door": {
        const lock = iv.itemId.replace("door_", "");
        const col = LOCK_COLOR[lock] ?? 0x888888;
        const alongX = isWalkable(this.level, cx - 1, cy) && isWalkable(this.level, cx + 1, cy);
        const slab = this.mesh(this.box, this.lambert(`door${lock}`, col, { map: this.tex("planks", 32, 32, (g, w, h) => {
          g.fillStyle = "#7a5a3a"; g.fillRect(0, 0, w, h);
          for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? "#6a4c30" : "#85643e"; g.fillRect(i * 8, 0, 7, h); g.fillStyle = "#2a1c10"; g.fillRect(i * 8 + 7, 0, 1, h); }
          g.fillStyle = "#222"; for (const y of [4, 26]) g.fillRect(0, y, w, 3);
        }) }), alongX ? 0.4 : 3.9, 3.3, alongX ? 3.9 : 0.4);
        slab.position.y = 1.65; group.add(slab);
        const trim = new THREE.Group(), iron = this.lambert("iron", 0x2b2c2e);
        for (const y of [0.34, 1.35, 2.9]) {
          this.beam(trim, iron, alongX ? 0.5 : 3.86, 0.2, alongX ? 3.86 : 0.5, 0, y, 0, 0, 0, 0, 0.025);
          for (const side of [-1, 1]) for (let k = -3; k <= 3; k++) {
            this.part(trim, kit.cyl(0.035, 0.035, 0.05, 6), this.lambert("shackle", 0x777777), alongX ? side * 0.26 : k * 0.55, y, alongX ? k * 0.55 : side * 0.26, alongX ? 0 : Math.PI / 2, 0, alongX ? Math.PI / 2 : 0);
          }
        }
        this.bakeInto(trim, group, (f) => vis.extra.push(f));
        const lockBox = this.mesh(this.box, this.lambert(`lock${lock}`, col, { emissive: 0.5 }), 0.4, 0.45, 0.4); lockBox.position.set(0, 1.35, 0); group.add(lockBox);
        const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.045, 6, 10, Math.PI), this.lambert("shackle", 0x777777)); this.disposables.push(shackle.geometry);
        shackle.position.set(0, 1.6, 0); group.add(shackle);
        break;
      }
      case "crack": {
        const m = this.mesh(this.box, this.lambert("crackwall", 0xe8e0d4, { map: this.crackTex() }), CELL_SIZE - 0.02, CEILING_HEIGHT - 0.02, CELL_SIZE - 0.02);
        m.position.y = CEILING_HEIGHT / 2; group.add(m);
        const dustMat = this.basic("crackglow", { map: this.soft(), transparent: true, depthWrite: false, opacity: 0.18, color: 0xcfc6a8 });
        const g = this.billboard(dustMat, 2.2); g.position.y = 1.4; vis.billboards.push(g); group.add(g);
        break;
      }
      case "rubble": {
        const rub = this.lambert("rubblepile", 0xc8c0b0, { map: this.rockTex() });
        const heap = new THREE.Group(), wood = this.lambert("timber", 0x6e5532);
        for (let k = 0; k < 30; k++) {
          const sz = 0.5 + rnd() * 0.9, b = this.mesh(kit.rock(k), rub, sz * 0.58, sz * (0.34 + rnd() * 0.3), sz * 0.58);
          const a = rnd() * 6.283, rad = rnd() * 1.5;
          b.position.set(Math.cos(a) * rad, 0.3 + (1.5 - rad) * 0.5 + rnd() * 0.3, Math.sin(a) * rad); b.rotation.set(rnd(), rnd() * 3, rnd()); heap.add(b);
        }
        // the snapped timbers that let it through
        for (let k = 0; k < 3; k++) this.beam(heap, wood, 0.18, 0.2, 2.4 + rnd() * 0.8, (rnd() - 0.5) * 1.4, 0.9 + rnd() * 0.9, (rnd() - 0.5) * 1.4, (rnd() - 0.5) * 1.1, rnd() * 3, (rnd() - 0.5) * 0.8, 0.04);
        this.bakeInto(heap, group, (f) => vis.extra.push(f));
        group.add(this.contact(0, 0, 4.6));
        break;
      }
      case "ore": {
        const tier = Math.max(1, Math.min(3, iv.state ?? 1));
        // a lump of dark rock set into the wall with a few studs of metal in it: it has depth from every angle
        const seam = new THREE.Group(); seam.rotation.y = iv.face ?? 0;
        const stone = this.lambert("orestone", 0x46392c, { emissive: 0.04 }), metal = this.lambert(`ore${tier}`, ORE_TINT[tier - 1]!, { emissive: 0.22 });
        for (const [x, y, w, h, v] of [[0, 0, 0.5, 0.42, 1], [-0.3, -0.16, 0.34, 0.28, 2], [0.28, 0.2, 0.32, 0.3, 3], [0.2, -0.25, 0.26, 0.22, 0], [-0.22, 0.24, 0.22, 0.2, 2]] as const) {
          const m = this.mesh(kit.rock(v), stone, w, h, 0.22); m.position.set(x, y, -0.05); m.rotation.z = x * 4 + y * 7; seam.add(m);
        }
        for (let k = 0; k < 9; k++) {
          const a = k * 2.4 + tier, r = 0.07 + 0.04 * k, sz = 0.07 + (k % 3) * 0.03;
          const m = this.mesh(kit.rock(k), metal, sz, sz * 1.4, sz); m.position.set(Math.cos(a) * r, Math.sin(a) * r * 0.75, 0.07); m.rotation.set(k, k * 2, a); seam.add(m);
        }
        group.add(seam);
        const out = new THREE.Vector3(0, 0, 0.14).applyEuler(seam.rotation); // toward the tunnel, whichever wall this is
        const gl = this.billboard(this.basic(`oreglint${tier}`, { map: this.soft(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: ORE_TINT[tier - 1] }), 0.55);
        gl.position.copy(out); vis.billboards.push(gl); group.add(gl);
        // the Scanner upgrade's ping, seen through rock: a thin hard-edged diamond, so it can't be read as a light leaking through
        const sc = this.billboard(this.basic(`orescan${tier}`, { map: this.pingTex(), transparent: true, depthWrite: false, depthTest: false, color: ORE_TINT[tier - 1], opacity: 0.85 }), 0.6);
        sc.renderOrder = 999; sc.visible = false; sc.name = "scan"; vis.billboards.push(sc); group.add(sc);
        vis.update = (t) => { (gl.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.2 * Math.sin(t * 2.2 + vis.seed); };
        break;
      }
      case "key": {
        const col = LOCK_COLOR[iv.itemId.replace("key_", "")] ?? 0xcccccc;
        const mat = this.lambert(`key${col}`, col, { emissive: 0.45 });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 6, 10), mat); this.disposables.push(ring.geometry);
        ring.position.y = 0.28; group.add(ring);
        const shaft = this.mesh(this.box, mat, 0.05, 0.36, 0.05); shaft.position.y = 0.0; group.add(shaft);
        for (const y of [-0.12, -0.04]) { const tooth = this.mesh(this.box, mat, 0.14, 0.05, 0.05); tooth.position.set(0.06, y, 0); group.add(tooth); }
        group.position.y = 0.7;
        const gl = this.billboard(this.basic("keyglint", { map: this.soft(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: col, opacity: 0.6 }), 0.9); gl.position.y = 0.05; vis.billboards.push(gl); group.add(gl);
        vis.update = (t) => { group.rotation.y = t * 1.6; group.position.y = 0.7 + Math.sin(t * 2 + vis.seed) * 0.06; };
        break;
      }
      case "fuse": {
        const glass = this.lambert("fuseglass", 0xc8d8e0, { transparent: true, opacity: 0.55, emissive: 0.2 });
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.46, 8), glass); this.disposables.push(cyl.geometry);
        group.add(cyl);
        const core = this.mesh(this.box, this.basic("fusecore", { color: 0xff9a30 }), 0.04, 0.34, 0.04); group.add(core);
        for (const y of [-0.25, 0.25]) { const cap = this.mesh(this.box, this.lambert("fusecap", 0x8a6a30), 0.26, 0.05, 0.26); cap.position.y = y; group.add(cap); }
        group.position.y = 0.65;
        const gl = this.billboard(this.basic("fuseglint", { map: this.soft(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xff9a30, opacity: 0.55 }), 0.9); vis.billboards.push(gl); group.add(gl);
        vis.update = (t) => { group.rotation.y = t * 1.2; group.position.y = 0.65 + Math.sin(t * 2 + vis.seed) * 0.06; core.scale.y = 0.34 * (0.8 + 0.2 * Math.sin(t * 9)); };
        if (iv.itemId === "power_core") group.scale.setScalar(1.8); // a two-handed thing, not a fuse
        break;
      }
      case "panel": {
        const cab = new THREE.Group(), body = this.lambert("panelbody", 0x3a3f42), door = this.lambert("paneldoor", 0x4a5054);
        const iron = this.lambert("iron", 0x2b2c2e), brass = this.lambert("brass", 0x8a6c2c), face = this.lambert("gaugeface", 0xc9c2a8, { emissive: 0.2 });
        this.beam(cab, iron, 1.22, 0.12, 0.6, 0, 0.06, 0);
        this.beam(cab, body, 1.1, 1.72, 0.5, 0, 0.96, 0, 0, 0, 0, 0.05);
        this.beam(cab, iron, 1.2, 0.09, 0.6, 0, 1.87, 0, 0, 0, 0, 0.03);
        this.beam(cab, door, 0.95, 1.56, 0.06, 0, 0.92, 0.275, 0, 0, 0, 0.022);
        for (const y of [0.35, 1.5]) this.part(cab, kit.cyl(0.03, 0.03, 0.16, 6), iron, -0.49, y, 0.3);
        this.beam(cab, iron, 0.82, 0.2, 0.04, 0, 1.45, 0.3, 0, 0, 0, 0.012); // lamp bezel
        for (const x of [-0.24, 0.24]) {
          this.part(cab, kit.cyl(0.11, 0.11, 0.05, 10), brass, x, 1.1, 0.31, Math.PI / 2);
          this.part(cab, kit.cyl(0.085, 0.085, 0.06, 10), face, x, 1.1, 0.31, Math.PI / 2);
          this.beam(cab, iron, 0.014, 0.09, 0.014, x, 1.125, 0.345, 0, 0, x * 3, 0.002);
        }
        this.beam(cab, iron, 0.3, 0.4, 0.04, 0, 0.66, 0.31, 0, 0, 0, 0.012); // switch plate
        this.beam(cab, this.lambert("wheel", 0x8a2a1c), 0.07, 0.3, 0.07, 0.04, 0.72, 0.37, 0.35);
        for (let k = 0; k < 4; k++) this.beam(cab, iron, 0.62, 0.025, 0.03, 0, 0.24 + k * 0.06, 0.31, 0, 0, 0, 0.006); // vents
        for (const x of [-0.36, 0.36]) {
          this.part(cab, kit.cyl(0.055, 0.055, CEILING_HEIGHT - 1.9, 7), iron, x, (CEILING_HEIGHT + 1.9) / 2, -0.08);
          this.part(cab, kit.cyl(0.085, 0.085, 0.1, 7), brass, x, 1.96, -0.08);
        }
        this.bakeInto(cab, group, (f) => vis.extra.push(f));
        group.add(this.contact(0, 0, 1.9, 1.25));
        const lamps: THREE.Mesh[] = [];
        for (let k = 0; k < 3; k++) {
          const lm = this.mesh(this.box, this.basic(`lamp${k}`, { color: 0xff3020 }).clone(), 0.12, 0.12, 0.05); lm.position.set(-0.28 + k * 0.28, 1.45, 0.33); lamps.push(lm); group.add(lm);
          vis.extra.push(() => (lm.material as THREE.Material).dispose());
        }
        vis.update = (t) => {
          lamps.forEach((lm, k) => {
            const lit = k < vis.state;
            (lm.material as THREE.MeshBasicMaterial).color.setHex(lit ? 0x40ff70 : 0xff3020);
            lm.visible = lit || Math.sin(t * 5 + k) > -0.3;
          });
        };
        break;
      }
      case "hazard": this.makeHazard(iv, vis, rnd); break;
      case "trader": case "bench": case "altar": case "note": this.makeMidrun(iv, vis, rnd); break;
      case "ward": {
        const m = this.floorDecal(0, 0, 8.4, this.chalkTex("ward"), 0.9, "ward"); m.position.y = 0.07; group.add(m);
        vis.update = (t) => { m.rotation.z = t * 0.08; (m.material as THREE.MeshBasicMaterial).opacity = Math.min(0.9, (vis.value / 6) * 0.9) * (0.85 + 0.15 * Math.sin(t * 3)); };
        break;
      }
      case "smoke": {
        const mat = this.basic("smokepuff", { map: this.soft(), transparent: true, depthWrite: false, color: 0xc86a58, opacity: 0.5 });
        for (let k = 0; k < 10; k++) { const p = this.billboard(mat.clone(), 3.2 + rnd() * 2); p.position.set((rnd() - 0.5) * 6, 0.6 + rnd() * 1.8, (rnd() - 0.5) * 6); vis.billboards.push(p); group.add(p); vis.extra.push(() => (p.material as THREE.Material).dispose()); }
        vis.update = (t) => { group.children.forEach((c, k) => { c.position.y += Math.sin(t * 0.7 + k) * 0.002; ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.min(0.5, vis.value / 3) * (0.75 + 0.25 * Math.sin(t + k)); }); };
        break;
      }
      case "decoy": {
        const b = this.mesh(this.box, this.lambert("decoybody", 0x5a5a4a), 0.28, 0.2, 0.2); b.position.y = 0.1; group.add(b);
        const led = this.mesh(this.box, this.basic("decoyled", { color: 0xff3020 }).clone(), 0.07, 0.07, 0.07); led.position.set(0.08, 0.24, 0); group.add(led);
        vis.extra.push(() => (led.material as THREE.Material).dispose());
        vis.update = (t) => { led.visible = Math.sin(t * 22) > 0; b.rotation.y = Math.sin(t * 30) * 0.12; };
        break;
      }
    }
    this.group.add(group);
    return vis;
  }

  /** P17 props: the Lamplighter's stall, the workbench, the idol altar and wall notes. Shared boxes + cached materials, no lights (emissive + glow billboards). */
  private makeMidrun(iv: ItemView, vis: Vis, rnd: () => number) {
    const group = vis.group;
    const glow = (key: string, color: number, size: number, y: number, op = 0.6) => {
      const g = this.billboard(this.basic(key, { map: this.soft(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color, opacity: op }), size);
      g.position.y = y; group.add(g); vis.billboards.push(g); return g;
    };
    const wood = this.lambert("mr_wood", 0x7a5a38, { map: this.tex("planks", 32, 32, (g, w, h) => {
      g.fillStyle = "#7a5a3a"; g.fillRect(0, 0, w, h); g.fillStyle = "#4a3620"; for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 1); g.fillStyle = "#5a4228"; for (let i = 0; i < 18; i++) g.fillRect(rnd() * w, rnd() * h, 2, 1);
    }, true) });
    group.rotation.y = rnd() * 6.283;
    if (iv.kind === "bench") group.add(this.contact(0, 0, 3.0, 1.6));
    else if (iv.kind === "altar") group.add(this.contact(0, 0, 2.1));
    else if (iv.kind === "trader") group.add(this.contact(0, 0.05, 3.0, 1.5), this.contact(0, -0.9, 1.4));
    if (iv.kind === "trader") {
      // a hooded figure behind a plank table, a long pole lantern, wares on the board, a crate
      const robe = this.lambert("mr_robe", 0x3a2f28);
      const cloak = new THREE.Group(), hoodMat = this.lambert("mr_hood", 0x2a221d);
      this.part(cloak, kit.lathe("robe", [[0, 0], [0.47, 0], [0.4, 0.45], [0.31, 0.95], [0.38, 1.3], [0.3, 1.45], [0.12, 1.52], [0, 1.52]], 9), robe, 0, 0, -0.9);
      this.part(cloak, kit.lathe("hood", [[0.26, 0], [0.33, 0.16], [0.3, 0.34], [0.18, 0.47], [0, 0.55]], 9), hoodMat, 0, 1.4, -0.9);
      for (const sx of [-1, 1]) this.beam(cloak, robe, 0.16, 0.72, 0.18, sx * 0.4, 1.12, -0.62, -0.75, 0, sx * 0.12, 0.05); // sleeves reaching to the table
      this.bakeInto(cloak, group, (f) => vis.extra.push(f));
      const face = this.mesh(this.box, this.basic("mr_face", { color: 0x0a0806 }), 0.34, 0.3, 0.06); face.position.set(0, 1.62, -0.6); group.add(face);
      const eyes = this.mesh(this.box, this.basic("mr_eyes", { color: 0xffe9a8 }), 0.2, 0.05, 0.02); eyes.position.set(0, 1.64, -0.57); group.add(eyes);
      const board = new THREE.Group();
      for (const k of [-1, 0, 1]) this.beam(board, wood, 2.2, 0.1, 0.275, 0, 0.9, k * 0.285, 0, 0, 0, 0.018);
      for (const sx of [-1, 1]) this.beam(board, wood, 0.07, 0.07, 0.62, sx * 0.95, 0.35, 0, 0, 0, 0, 0.012);
      this.beam(board, wood, 1.9, 0.07, 0.07, 0, 0.35, 0, 0, 0, 0, 0.012);
      this.bakeInto(board, group, (f) => vis.extra.push(f));
      for (const sx of [-1, 1]) { const leg = this.mesh(this.box, wood, 0.1, 0.9, 0.1); leg.position.set(sx * 0.95, 0.45, 0.3); group.add(leg); const leg2 = leg.clone(); leg2.position.z = -0.3; group.add(leg2); }
      const cols = [0xc0392b, 0x5aa0d0, 0xe8d070, 0x7bd88f, 0xd8d0b8];
      for (let k = 0; k < 6; k++) { const w = this.mesh(this.box, this.lambert(`mr_w${k % 5}`, cols[k % 5]!, { emissive: 0.15 }), 0.2 + rnd() * 0.15, 0.14 + rnd() * 0.12, 0.2); w.position.set(-0.8 + k * 0.32, 1.02, 0.05 + rnd() * 0.15); w.rotation.y = rnd(); group.add(w); }
      const box = new THREE.Group(), iron = this.lambert("iron", 0x2b2c2e);
      this.beam(box, wood, 0.66, 0.5, 0.66, 0, 0.27, 0, 0, 0, 0, 0.02);
      for (const x of [-0.32, 0.32]) for (const z of [-0.32, 0.32]) this.beam(box, iron, 0.09, 0.56, 0.09, x, 0.28, z, 0, 0, 0, 0.018);
      for (const y of [0.04, 0.52]) for (const o of [-0.32, 0.32]) { this.beam(box, wood, 0.6, 0.08, 0.07, 0, y, o); this.beam(box, wood, 0.07, 0.08, 0.6, o, y, 0); }
      box.position.set(1.5, 0, -0.6); box.rotation.y = 0.4;
      const holder = new THREE.Group(); holder.add(box); this.bakeInto(holder, group, (f) => vis.extra.push(f));
      const pole = this.mesh(kit.cyl(0.035, 0.055, 2.5, 8), wood); pole.position.set(-1.35, 1.25, -0.5); group.add(pole);
      const arm = this.mesh(this.box, wood, 0.6, 0.06, 0.06); arm.position.set(-1.05, 2.45, -0.5); group.add(arm);
      const lantern = this.mesh(this.box, this.basic("mr_lantern", { color: 0xffd27a }), 0.2, 0.28, 0.2); lantern.position.set(-0.78, 2.22, -0.5); group.add(lantern);
      const g1 = glow("mr_lglow", 0xffc860, 3.2, 2.2, 0.55); g1.position.x = -0.78; g1.position.z = -0.5;
      vis.update = (t) => { lantern.rotation.z = Math.sin(t * 1.3 + vis.seed) * 0.05; g1.scale.setScalar(3.2 * (0.94 + 0.06 * Math.sin(t * 7 + vis.seed))); };
    } else if (iv.kind === "bench") {
      const steel = this.lambert("mr_steel", 0x6a6e72);
      const top = this.mesh(kit.chamferBox(2.4, 0.14, 0.95, 0.03).clone(), wood); top.position.y = 0.95; group.add(top);
      vis.extra.push(() => top.geometry.dispose());
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const l = this.mesh(this.box, wood, 0.14, 0.95, 0.14); l.position.set(sx * 1.05, 0.47, sz * 0.38); group.add(l); }
      const shelf = this.mesh(this.box, wood, 2.2, 0.08, 0.5); shelf.position.set(0, 0.35, 0); group.add(shelf);
      const anvil = this.mesh(kit.chamferBox(0.55, 0.12, 0.3, 0.035).clone(), steel); vis.extra.push(() => anvil.geometry.dispose()); anvil.position.set(-0.7, 1.15, 0); group.add(anvil);
      const horn = this.mesh(kit.cyl(0.012, 0.07, 0.35, 8), steel); horn.position.set(-1.1, 1.18, 0); horn.rotation.z = Math.PI / 2; group.add(horn);
      const waist = this.mesh(kit.cyl(0.08, 0.13, 0.14, 6), steel); waist.position.set(-0.7, 1.06, 0); group.add(waist);
      const vise = this.mesh(kit.chamferBox(0.3, 0.3, 0.3, 0.06).clone(), this.lambert("mr_vise", 0x3a3f42)); vis.extra.push(() => vise.geometry.dispose()); vise.position.set(0.8, 1.17, 0.2); group.add(vise);
      for (let k = 0; k < 4; k++) { const tl = this.mesh(this.box, steel, 0.06, 0.04, 0.4 + k * 0.05); tl.position.set(0.1 + k * 0.14, 1.04, 0.2); tl.rotation.y = (rnd() - 0.5) * 0.7; group.add(tl); }
      const lamp = this.mesh(this.box, this.basic("mr_bench_lamp", { color: 0xff3020 }).clone(), 0.14, 0.14, 0.14); lamp.position.set(1.05, 1.1, -0.3); group.add(lamp);
      vis.extra.push(() => (lamp.material as THREE.Material).dispose());
      const gl = glow("mr_bglow", 0xffd070, 2.2, 1.6, 0.0);
      vis.update = (t) => {
        const on = vis.state === 1;
        (lamp.material as THREE.MeshBasicMaterial).color.setHex(on ? 0x40ff70 : (Math.sin(t * 4) > 0 ? 0xff3020 : 0x501008));
        (gl.material as THREE.MeshBasicMaterial).opacity = on ? 0.22 + 0.06 * Math.sin(t * 3) : 0;
      };
    } else if (iv.kind === "altar") {
      const stone = this.lambert("mr_stone", 0x8a8678, { map: this.rockTex() });
      const ring = this.mesh(this.plane, this.basic("mr_circle", { color: 0x8a8474, map: this.chalkTex("circle"), transparent: true, depthWrite: false, opacity: 0.75 }), 3.4, 3.4, 1); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; group.add(ring);
      const plinth = new THREE.Group();
      this.beam(plinth, stone, 1.3, 0.16, 1.3, 0, 0.08, 0, 0, 0, 0, 0.05);
      this.beam(plinth, stone, 1.06, 0.36, 1.06, 0, 0.34, 0, 0, 0.04, 0, 0.07);
      this.beam(plinth, stone, 0.74, 0.4, 0.74, 0, 0.72, 0, 0, -0.05, 0, 0.09);
      this.beam(plinth, stone, 0.92, 0.1, 0.92, 0, 0.95, 0, 0, 0, 0, 0.03);
      this.bakeInto(plinth, group, (f) => vis.extra.push(f));
      const idolMat = capPropLight(this.lambert("mr_idol", 0x8a836f, { emissive: 0.06 }), 0.9); // stone, not a lamp: it stays readable up close
      const carving = new THREE.Group(), idol = new THREE.Group();
      this.part(carving, kit.lathe("idolrobe", [[0, -0.42], [0.25, -0.42], [0.2, -0.3], [0.13, 0.02], [0.12, 0.2], [0.17, 0.3], [0.09, 0.38], [0.055, 0.42], [0, 0.42]], 10), idolMat, 0, 0, 0);
      for (const a of [-1, 1]) {
        this.part(carving, kit.cyl(0.032, 0.062, 0.4, 7), idolMat, a * 0.27, 0.24, 0, 0, 0, a * -1.42); // arm
        this.beam(carving, idolMat, 0.08, 0.13, 0.045, a * 0.49, 0.275, 0, 0, 0, a * -0.2, 0.015); // open hand
        this.part(carving, kit.lathe("idolfold", [[0, 0], [0.03, 0], [0.015, 0.5], [0, 0.5]], 5), idolMat, a * 0.12, -0.42, 0.13, -0.12);
      }
      this.part(carving, kit.lathe("idolhead", [[0, 0], [0.07, 0.01], [0.115, 0.09], [0.12, 0.17], [0.085, 0.25], [0, 0.28]], 10), idolMat, 0, 0.4, 0);
      this.part(carving, kit.lathe("idolhood", [[0.15, 0], [0.165, 0.16], [0.11, 0.28], [0, 0.34]], 10), idolMat, 0, 0.42, -0.025);
      this.part(carving, kit.torus(0.21, 0.014, 18), idolMat, 0, 0.62, -0.11); // halo
      const hollow = this.basic("mr_face", { color: 0x0a0806 });
      for (const a of [-1, 1]) this.beam(carving, hollow, 0.035, 0.022, 0.02, a * 0.042, 0.55, 0.112, 0, 0, 0, 0.004);
      this.bakeInto(carving, idol, (f) => vis.extra.push(f));
      idol.position.y = 1.4; group.add(idol);
      const flames: THREE.Mesh[] = [];
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * 6.283 + 0.4, cx = Math.cos(a) * 1.35, cz = Math.sin(a) * 1.35;
        const can = this.mesh(kit.cyl(0.055, 0.07, 0.34, 8), this.lambert("mr_candle", 0x9c927a)); can.position.set(cx, 0.17, cz); group.add(can);
        const fl = this.mesh(FLAME, this.basic("mr_flame", { color: 0xffb040 }).clone(), 0.08, 0.14, 0.08); fl.position.set(cx, 0.42, cz); group.add(fl); flames.push(fl);
        vis.extra.push(() => (fl.material as THREE.Material).dispose());
      }
      const gl = glow("mr_aglow", 0xb89cff, 2.6, 1.5, 0.22);
      vis.update = (t) => {
        const spent = vis.state === 1;
        for (const f of flames) { f.visible = !spent; f.scale.y = 1 + 0.4 * Math.sin(t * 9 + f.position.x * 5); }
        idolMat.emissive.setHex(spent ? 0x050505 : 0x1c180e);
        (gl.material as THREE.MeshBasicMaterial).opacity = spent ? 0 : 0.18 + 0.07 * Math.sin(t * 2 + vis.seed);
        idol.position.y = 1.4 + (spent ? 0 : Math.sin(t * 1.4) * 0.04);
      };
    } else {
      // a wall note: a scrap of paper on a nail through a short stake
      const paper = this.basic("mr_paper", { map: this.tex("mr_paper", 32, 32, (g, w, h) => {
        g.fillStyle = "#d8cfb4"; g.fillRect(0, 0, w, h); g.fillStyle = "#6a6250"; for (let y = 5; y < h - 3; y += 4) g.fillRect(4, y, 10 + ((y * 7) % 14), 1);
        g.strokeStyle = "#a89c78"; g.strokeRect(0.5, 0.5, w - 1, h - 1);
      }), side: THREE.DoubleSide });
      const sheet = this.mesh(this.plane, paper, 0.55, 0.7, 1); sheet.position.y = 0.05; sheet.rotation.set(-0.15, 0, (rnd() - 0.5) * 0.3); group.add(sheet);
      const stake = this.mesh(this.box, wood, 0.06, 0.95, 0.06); stake.position.set(0, -0.5, -0.04); group.add(stake);
      const gl = glow("mr_nglow", 0xfff0c0, 1.1, 0.05, 0.4);
      vis.update = (t) => { sheet.rotation.y = Math.sin(t * 1.1 + vis.seed) * 0.12; (gl.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.15 * Math.sin(t * 2.6 + vis.seed); };
    }
  }

  private makeHazard(iv: ItemView, vis: Vis, rnd: () => number) {
    const group = vis.group;
    if (iv.itemId === "cave_in") {
      const decal = new THREE.Mesh(this.plane, this.basic("ceilcrack", { map: this.crackTex(), transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide,
        // unlit, so dimmed to sit in the dark roof; the edge fades out so it reads as cracked rock, not a hung panel
        color: 0x6a6258, alphaMap: this.tex("crackfade", 64, 64, (g, w, h) => { const r = g.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, w / 2); r.addColorStop(0, "#fff"); r.addColorStop(1, "#000"); g.fillStyle = r; g.fillRect(0, 0, w, h); }) }));
      decal.rotation.x = Math.PI / 2; decal.position.y = CEILING_HEIGHT - 0.03; decal.scale.setScalar(3.6); group.add(decal);
      vis.dust = [];
      const baseX = group.position.x;
      const dustMat = this.basic("dustbit", { color: 0xb5ad98 });
      vis.update = (t, dt) => {
        const warn = vis.state === 1;
        (decal.material as THREE.MeshBasicMaterial).opacity = warn ? 0.95 : 0.6;
        (decal.material as THREE.MeshBasicMaterial).color.setHex(warn ? 0xffffff : 0x6a6258); // it flares when it is about to fall
        group.position.x = baseX + (warn ? Math.sin(t * 60) * 0.05 : 0); // the ceiling shudders
        if (warn) {
          if (Math.random() < dt * 60 && vis.dust!.length < 26) {
            const m = this.mesh(this.box, dustMat, 0.07, 0.07, 0.07);
            m.position.set((Math.random() - 0.5) * 3.8, CEILING_HEIGHT - 0.1, (Math.random() - 0.5) * 3.8); group.add(m);
            vis.dust!.push({ m, v: 0, life: 1.2 });
          }
        }
        for (let i = vis.dust!.length - 1; i >= 0; i--) {
          const d = vis.dust![i]!; d.v += dt * 7; d.m.position.y -= d.v * dt; d.life -= dt;
          if (d.life <= 0 || d.m.position.y <= 0.05) { d.m.removeFromParent(); vis.dust!.splice(i, 1); }
        }
      };
    } else if (iv.itemId === "gas") {
      const mat = this.basic("gaspuff", { map: this.soft(), transparent: true, depthWrite: false, color: 0x7fd860, opacity: 0.34 });
      for (let k = 0; k < 8; k++) {
        const p = this.billboard(mat.clone(), 2.4 + rnd() * 1.8); p.position.set((rnd() - 0.5) * 4.6, 0.3 + rnd() * 1.5, (rnd() - 0.5) * 4.6);
        p.userData.o = rnd() * 6; vis.billboards.push(p); group.add(p); vis.extra.push(() => (p.material as THREE.Material).dispose());
      }
      vis.update = (t) => { group.children.forEach((c) => { const o = c.userData.o as number; c.position.x += Math.sin(t * 0.6 + o) * 0.003; c.position.y += Math.cos(t * 0.5 + o) * 0.002; ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.26 + 0.1 * Math.sin(t * 1.3 + o); }); };
    } else if (iv.itemId === "timber") {
      const wood = this.lambert("timber", 0x6e5532);
      const sprung = vis.state === 1;
      for (let k = 0; k < 6; k++) {
        const p = this.mesh(kit.chamferBox(sprung ? 0.7 + rnd() * 0.7 : 1.6, 0.08, 0.26, 0.015).clone(), wood);
        vis.extra.push(() => p.geometry.dispose());
        p.position.set((rnd() - 0.5) * (sprung ? 2.6 : 0.9), 0.05 + k * 0.012, (k - 2.5) * 0.28 + (sprung ? (rnd() - 0.5) * 1.4 : 0));
        p.rotation.y = sprung ? rnd() * 3 : (rnd() - 0.5) * 0.12; if (sprung) p.rotation.z = (rnd() - 0.5) * 0.4;
        group.add(p);
      }
      if (!sprung) { const nail = this.mesh(this.box, this.basic("nail", { color: 0xaaa090 }), 0.05, 0.02, 0.05); nail.position.y = 0.17; group.add(nail); }
    }
  }

  // ───────────────────────── frame ─────────────────────────
  sync(items: readonly ItemView[], dt: number, cam: THREE.Vector3, scanLevel = 0) {
    this.t += dt;
    const seen = this.seenIds;
    seen.clear();
    for (const iv of items) {
      if (!FEATURE_KINDS.has(iv.kind)) continue;
      seen.add(iv.id);
      let v = this.items.get(iv.id);
      // rebuild when a stateful hazard changes phase (cave-in warn, timber sprung) or a panel/ward needs new geometry
      if (v && v.kind === "hazard" && v.state !== (iv.state ?? 0) && iv.itemId === "timber") { this.remove(iv.id); v = undefined; }
      if (!v) { v = this.make(iv); this.items.set(iv.id, v); }
      v.state = iv.state ?? 0; v.value = iv.value ?? 0;
      for (const b of v.billboards) {
        if (b.name === "scan") b.visible = !!iv.scan;
        b.rotation.y = Math.atan2(cam.x - (v.group.position.x + b.position.x), cam.z - (v.group.position.z + b.position.z));
      }
      v.update?.(this.t, dt, cam);
    }
    this.deadIds.length = 0;
    for (const id of this.items.keys()) if (!seen.has(id)) this.deadIds.push(id);
    for (let i = 0; i < this.deadIds.length; i++) this.remove(this.deadIds[i]!);
    for (const a of this.anim) a(this.t, dt, cam);
    void scanLevel;
  }

  private remove(id: string) {
    const v = this.items.get(id); if (!v) return;
    v.extra.forEach((f) => f());
    v.group.removeFromParent();
    this.items.delete(id);
  }
  private deadIds: string[] = [];
  private seenIds = new Set<string>();

  /** Brief dust/impact burst helper for the layer (positions in world space). */
  get counts() { return { items: this.items.size }; }

  dispose() {
    for (const id of [...this.items.keys()]) this.remove(id);
    this.water?.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables = []; this.contactMat = undefined; this.texCache.clear(); this.matCache.clear(); this.anim = [];
    this.group.removeFromParent(); this.group.clear();
  }
}
