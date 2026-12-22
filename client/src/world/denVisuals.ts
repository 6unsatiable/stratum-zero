import * as THREE from "three";
import { chamferBox } from "./propKit";
import { CELL_SIZE, CEILING_HEIGHT, type Vec3 } from "@stratum/shared";
import { generateTexture } from "./textures";

/**
 * Den props (lockers, ceiling vents, doorways) for the Occupant. Every den the shared `computeDens(level)` returns is drawn as a plain
 * decoy prop on every client, so armed dens are indistinguishable from dead ones (no information leak). Nothing here knows which den is armed.
 *
 *   const dens = new DenLayer(group, { dust: (pos, n) => entities.dissolve(pos, "graphite", n) });
 *   dens.build(computeDens(level));           // once per floor (replaces the previous floor's props)
 *   dens.tell(denId, msLeft);                 // fx den_tell: shiver + dust
 *   dens.open(denId, variant);                // fx den_open: locker door slams / vent grate falls / curtain whips
 *   dens.update(dt);                          // every frame
 *   dens.dispose();                           // geometry, materials, textures. No lights are ever added.
 */
export interface DenLike { id: number; kind: "locker" | "vent" | "doorway"; cx: number; cy: number; /** yaw the door / grate faces (0 = +z) */ face: number; deadEnd?: boolean }
export interface DenLayerOpts { /** cosmetic dust puff (graphite) at a world position */ dust?: (pos: Vec3, count: number) => void }

interface DenProp {
  den: DenLike; group: THREE.Group; home: THREE.Vector3;
  door?: THREE.Group; grate?: THREE.Mesh; curtain?: THREE.Group;
  tellUntil: number; lastPuff: number; openT: number; opened: boolean;
  /** vent grate physics */ gy: number; gvy: number; bounces: number; gtilt: number;
}

function louvreTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = 64; c.height = 128; const g = c.getContext("2d")!;
  g.fillStyle = "#3b3a36"; g.fillRect(0, 0, 64, 128);
  for (let y = 6; y < 120; y += 6) { g.fillStyle = "#12110f"; g.fillRect(8, y, 48, 2); g.fillStyle = "#58564e"; g.fillRect(8, y + 2, 48, 1); }
  g.strokeStyle = "#15140f"; g.lineWidth = 3; g.strokeRect(1.5, 1.5, 61, 125);
  g.fillStyle = "#8a8670"; g.fillRect(53, 62, 4, 9); // handle
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; return t;
}
function slatTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = 64; c.height = 64; const g = c.getContext("2d")!;
  g.fillStyle = "#07070a"; g.fillRect(0, 0, 64, 64);
  for (let x = 4; x < 62; x += 7) { g.fillStyle = "#6a6a66"; g.fillRect(x, 3, 4, 58); g.fillStyle = "#2a2a28"; g.fillRect(x + 3, 3, 1, 58); }
  g.strokeStyle = "#8a8a84"; g.lineWidth = 3; g.strokeRect(1.5, 1.5, 61, 61);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; return t;
}

export class DenLayer {
  private props = new Map<number, DenProp>();
  private clock = 0;
  private boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private planeGeo = new THREE.PlaneGeometry(1, 1);
  private mats: THREE.Material[] = [];
  private texs: THREE.Texture[] = [];
  private root = new THREE.Group();
  private timber: THREE.MeshLambertMaterial | null = null;
  private louvre: THREE.MeshLambertMaterial | null = null;
  private slat: THREE.MeshLambertMaterial | null = null;
  private hole: THREE.MeshBasicMaterial | null = null;
  private dark: THREE.MeshLambertMaterial | null = null;
  private rag: THREE.MeshLambertMaterial | null = null;

  constructor(parent: THREE.Object3D, private opts: DenLayerOpts = {}) {
    this.root.name = "dens"; parent.add(this.root);
  }

  private mat<T extends THREE.Material>(m: T): T { this.mats.push(m); return m; }
  private ensureMats() {
    if (this.timber) return;
    const wood = generateTexture("timber", 11); this.texs.push(wood);
    const lv = louvreTexture(), sl = slatTexture(); this.texs.push(lv, sl);
    this.timber = this.mat(new THREE.MeshLambertMaterial({ color: 0x8a8a84, map: wood, emissive: 0x050505 }));
    this.louvre = this.mat(new THREE.MeshLambertMaterial({ map: lv, emissive: 0x0a0a0a }));
    this.slat = this.mat(new THREE.MeshLambertMaterial({ map: sl, emissive: 0x0a0a0a }));
    this.hole = this.mat(new THREE.MeshBasicMaterial({ color: 0x000000 }));
    this.dark = this.mat(new THREE.MeshLambertMaterial({ color: 0x0b0b0c }));
    this.rag = this.mat(new THREE.MeshLambertMaterial({ color: 0x2a2623, side: THREE.DoubleSide }));
  }
  private box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D) {
    // anything with a visible edge gets a chamfer (cached at real size); the textured door and grate stay plain boxes
    const bevel = Math.min(w, h, d) >= 0.05;
    const b = new THREE.Mesh(bevel ? chamferBox(w, h, d, 0.018) : this.boxGeo, m); if (!bevel) b.scale.set(w, h, d); b.position.set(x, y, z); (parent ?? this.root).add(b); return b;
  }

  /** (Re)build the props for this floor. Safe to call with [] to clear. */
  build(dens: readonly DenLike[]) {
    this.clear();
    if (!dens.length) return;
    this.ensureMats();
    for (const den of dens) {
      const group = new THREE.Group();
      const dx = Math.sin(den.face), dz = Math.cos(den.face);
      const cxw = (den.cx + 0.5) * CELL_SIZE, czw = (den.cy + 0.5) * CELL_SIZE;
      const p: DenProp = { den, group, home: new THREE.Vector3(), tellUntil: 0, lastPuff: -9, openT: 0, opened: false, gy: 0, gvy: 0, bounces: 0, gtilt: 0 };
      if (den.kind === "locker") {
        // sits against the wall behind the cell; door faces +z in local space
        group.position.set(cxw - dx * (CELL_SIZE / 2 - 0.42), 0, czw - dz * (CELL_SIZE / 2 - 0.42));
        group.rotation.y = den.face;
        const T = this.timber!, D = this.dark!;
        this.box(0.95, 2.1, 0.04, D, 0, 1.05, -0.33, group); // back
        this.box(0.05, 2.1, 0.7, T, -0.45, 1.05, 0, group); this.box(0.05, 2.1, 0.7, T, 0.45, 1.05, 0, group); // sides
        this.box(0.95, 0.05, 0.7, T, 0, 2.1, 0, group); this.box(0.95, 0.05, 0.7, D, 0, 0.03, 0, group); // top, floor
        this.box(0.84, 0.1, 0.5, D, 0, 1.6, -0.05, group); // shelf shadow
        const hinge = new THREE.Group(); hinge.position.set(-0.46, 1.05, 0.36); group.add(hinge);
        this.box(0.92, 2.04, 0.04, this.louvre!, 0.46, 0, 0, hinge);
        p.door = hinge;
      } else if (den.kind === "vent") {
        group.position.set(cxw, 0, czw);
        group.rotation.y = den.face;
        const hole = new THREE.Mesh(this.planeGeo, this.hole!); hole.scale.set(0.9, 0.9, 1); hole.rotation.x = Math.PI / 2; hole.position.y = CEILING_HEIGHT - 0.012; group.add(hole);
        this.box(1.02, 0.06, 0.06, this.timber!, 0, CEILING_HEIGHT - 0.03, 0.48, group); this.box(1.02, 0.06, 0.06, this.timber!, 0, CEILING_HEIGHT - 0.03, -0.48, group);
        this.box(0.06, 0.06, 0.9, this.timber!, 0.48, CEILING_HEIGHT - 0.03, 0, group); this.box(0.06, 0.06, 0.9, this.timber!, -0.48, CEILING_HEIGHT - 0.03, 0, group);
        const grate = this.box(0.9, 0.04, 0.9, this.slat!, 0, CEILING_HEIGHT - 0.05, 0, group);
        p.grate = grate; p.gy = CEILING_HEIGHT - 0.05;
      } else {
        // doorway: a plain timber frame across the cell with a rag curtain hanging in it
        group.position.set(cxw, 0, czw);
        group.rotation.y = den.face;
        this.box(0.14, 2.3, 0.16, this.timber!, -0.78, 1.15, 0, group); this.box(0.14, 2.3, 0.16, this.timber!, 0.78, 1.15, 0, group);
        this.box(1.7, 0.14, 0.16, this.timber!, 0, 2.32, 0, group);
        const hang = new THREE.Group(); hang.position.set(-0.7, 0, 0); group.add(hang);
        const cloth = new THREE.Mesh(this.planeGeo, this.rag!); cloth.scale.set(1.4, 2.2, 1); cloth.position.set(0.7, 1.2, 0); hang.add(cloth);
        p.curtain = hang;
      }
      p.home.copy(group.position);
      this.root.add(group);
      this.props.set(den.id, p);
    }
  }

  private find(id: number | string): DenProp | undefined {
    const n = typeof id === "number" ? id : Number(id);
    return Number.isFinite(n) ? this.props.get(n) : undefined;
  }
  /** fx den_tell (value = ms of tell left). Renews on every call; the shiver stops by itself 250 ms after the last one. */
  tell(id: number | string, ms: number) {
    const p = this.find(id); if (!p || p.opened) return;
    p.tellUntil = this.clock + Math.max(0.25, Math.min(1.8, ms / 1000 + 0.25));
    if (this.clock - p.lastPuff > 0.9) {
      p.lastPuff = this.clock;
      const g = p.group.position; this.opts.dust?.([g.x, 0.1, g.z], 4);
    }
  }
  /** fx den_open: locker door slams (120 ms to 100 degrees), vent grate falls and bounces, doorway rag whips aside. */
  open(id: number | string, variant?: number) {
    void variant;
    const p = this.find(id); if (!p || p.opened) return;
    p.opened = true; p.openT = 0; p.tellUntil = 0; p.group.position.copy(p.home);
    if (p.grate) { p.gvy = -1.2; p.bounces = 0; }
    const g = p.group.position; this.opts.dust?.([g.x, p.grate ? 1.2 : 1.0, g.z], 14);
  }

  update(dt: number) {
    this.clock += dt;
    for (const p of this.props.values()) {
      if (this.clock < p.tellUntil && !p.opened) {
        // 2-pixel-ish shiver at ~22 Hz (deterministic hash, no per-frame random)
        const st = Math.floor(this.clock * 22), h = Math.sin(st * 12.9898 + p.den.id * 78.233) * 43758.5453;
        const a = (h - Math.floor(h) - 0.5) * 0.04, b = ((h * 3.1) % 1 - 0.5) * 0.04;
        p.group.position.set(p.home.x + a, p.home.y, p.home.z + b);
        if (p.door) p.door.rotation.y = -Math.abs(a) * 1.8;
        if (p.grate) p.grate.position.y = CEILING_HEIGHT - 0.05 - Math.abs(b) * 0.4;
        if (p.curtain) p.curtain.rotation.y = a * 3;
      } else if (!p.opened) {
        p.group.position.copy(p.home);
        if (p.door) p.door.rotation.y = 0;
        if (p.grate) p.grate.position.y = CEILING_HEIGHT - 0.05;
        if (p.curtain) p.curtain.rotation.y = 0;
      }
      if (!p.opened) continue;
      p.openT += dt;
      if (p.door) p.door.rotation.y = -THREE.MathUtils.degToRad(100) * Math.min(1, 1 - Math.pow(1 - Math.min(1, p.openT / 0.12), 3));
      if (p.curtain) p.curtain.rotation.y = -1.2 * Math.min(1, 1 - Math.pow(1 - Math.min(1, p.openT / 0.15), 2));
      if (p.grate) {
        const floorY = 0.05;
        if (p.gy > floorY || p.gvy > 0) {
          p.gvy -= 9.8 * dt; p.gy += p.gvy * dt;
          if (p.gy <= floorY) { p.gy = floorY; if (p.bounces < 2) { p.gvy = -p.gvy * 0.35; p.bounces++; p.gtilt += 0.18; } else p.gvy = 0; }
        }
        p.grate.position.y = p.gy; p.grate.rotation.x = Math.min(0.5, p.gtilt + Math.min(1, p.openT) * 0.2); p.grate.rotation.z = p.gtilt * 0.4;
      }
    }
  }

  get count() { return this.props.size; }
  /** Long-lived textures (kept across floors, freed in dispose) for the leak accounting exclusion list. */
  ownedTextures(): THREE.Texture[] { return this.texs; }

  /** Drop this floor's props (geometry/material/texture are kept and reused until dispose()). */
  clear() {
    for (const p of this.props.values()) p.group.removeFromParent();
    this.props.clear();
  }

  dispose() {
    this.clear();
    this.root.removeFromParent();
    this.boxGeo.dispose(); this.planeGeo.dispose();
    this.mats.forEach((m) => m.dispose()); this.mats.length = 0;
    this.texs.forEach((t) => t.dispose()); this.texs.length = 0;
    this.timber = this.louvre = this.slat = this.hole = this.dark = this.rag = null;
  }
}
