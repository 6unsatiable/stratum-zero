import * as THREE from "three";
import type { CharacterConfig } from "@stratum/shared";
import { Avatar } from "../world/characterMesh";
import { generateTexture } from "../world/textures";
import { applyPS1 } from "../engine/renderer";
import { chamferBox, drumBand, drumBody, drumHoops, rock as rockLump } from "../world/propKit";

/**
 * The 3D "Surface Hub" stage behind the DOM menus: a lantern-lit timber landing where the squad's avatars stand.
 * The shared camera is parked here while no run is active. Layout is driven by the DOM stage rectangle so avatars always
 * appear centred in the free area next to the panels (desktop columns, mobile portrait top area...).
 */
export interface StagePose { crouch: boolean; headlamp: boolean; /** item id held in the right hand (null = none) */ hold: string | null }
export type StageFocus = "full" | "head" | "torso" | "legs" | "feet";
export interface StageEntry { id: string; cfg: CharacterConfig; self?: boolean; connected?: boolean }

const STAGE_FOC: Record<StageFocus, readonly [number, number]> = { full: [0.95, 3.1], head: [1.75, 1.7], torso: [1.25, 2.4], legs: [0.65, 2.4], feet: [0.35, 1.6] };

export class HubScene {
  readonly scene = new THREE.Scene();
  private root = new THREE.Group();
  private avatars = new Map<string, { avatar: Avatar; key: string; self: boolean; slot: number }>();
  private entries: StageEntry[] = [];
  private lantern: THREE.PointLight;
  private key: THREE.PointLight;
  private rim: THREE.PointLight;
  /** locker spotlight (always in the scene so the light count never changes; intensity 0 outside the creator) */
  private spot: THREE.SpotLight;
  private plinth: THREE.Group;
  private cone: THREE.Mesh;
  private creatorK = 0; private creatorOn = false;
  /** creator view state */
  pose: StagePose = { crouch: false, headlamp: true, hold: null };
  focus: StageFocus = "full";
  zoom = 1;
  private fy = 0.95; private fh = 3.3; private heldApplied = new Map<string, string | null>();
  private projVec = new THREE.Vector3();
  private lanternMesh: THREE.Mesh;
  private motes: THREE.Points;
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private texs: THREE.Texture[] = [];
  private t = 0;
  /** drag-to-rotate offset for the self avatar */
  spin = 0; private spinV = 0;
  autoSpin = true;
  private camDist = 5; private camCx = 0; private camCy = 0;
  private rect: { x: number; y: number; w: number; h: number } | null = null;
  private lastW = 0; private lastH = 0;

  constructor() {
    this.scene.add(this.root);
    const tex = (k: Parameters<typeof generateTexture>[0], rx: number, ry: number) => { const t = generateTexture(k, 11); t.repeat.set(rx, ry); this.texs.push(t); return t; };
    const mat = (map: THREE.Texture, c = 0xffffff) => { const m = new THREE.MeshLambertMaterial({ map, color: c, emissive: 0x201814 }); applyPS1(m, { breathe: false }); this.mats.push(m); return m; };
    const geo = <T extends THREE.BufferGeometry>(g: T) => { this.geos.push(g); return g; };
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
      const me = new THREE.Mesh(g, m); me.position.set(x, y, z); me.rotation.set(rx, ry, rz); this.root.add(me); return me;
    };

    // landing: planked disc + dirt ring
    const planks = mat(tex("floor_dirt", 4, 4));
    add(geo(new THREE.CylinderGeometry(4.6, 4.9, 0.4, 12)), planks, 0, -0.2, 0);
    const timber = mat(tex("timber", 1, 3));
    // back wall of coal rock with timber frame
    const rock = mat(tex("coal", 6, 2), 0x9a9a9a);
    add(geo(new THREE.BoxGeometry(14, 5.2, 1)), rock, 0, 2.2, -5.4);
    for (const x of [-3.4, 3.4]) add(geo(chamferBox(0.38, 3.8, 0.38, 0.025).clone()), timber, x, 1.9, -4.7);
    add(geo(chamferBox(7.6, 0.42, 0.42, 0.025).clone()), timber, 0, 3.8, -4.7);
    add(geo(chamferBox(0.22, 1.8, 0.22, 0.025).clone()), timber, -2.2, 3.0, -4.7, 0, 0, 0.6);
    add(geo(chamferBox(0.22, 1.8, 0.22, 0.025).clone()), timber, 2.2, 3.0, -4.7, 0, 0, -0.6);
    // broken rock standing proud of the back wall and heaped along its foot, so it is not one flat slab
    for (let i = 0; i < 46; i++) {
      const h = (k: number) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
      const foot = i < 16, sc = foot ? 0.25 + h(1) * 0.35 : 0.45 + h(1) * 0.55;
      const lump = add(geo(rockLump(i).clone()), rock, -6.5 + h(2) * 13, foot ? sc * 0.25 : 0.4 + h(3) * 4.4, foot ? -4.55 + h(4) * 0.4 : -5.0, h(5), h(6) * 6, h(7));
      lump.scale.set(sc, sc * (foot ? 0.6 : 0.8), sc * (foot ? 0.8 : 0.45));
    }
    // rail line toward the shaft
    const rust = mat(tex("rust", 1, 1), 0xb09080);
    for (const x of [-0.45, 0.45]) add(geo(chamferBox(0.08, 0.08, 9, 0.025).clone()), rust, x, 0.04, -1.2);
    for (let i = 0; i < 9; i++) add(geo(chamferBox(1.3, 0.06, 0.22, 0.025).clone()), timber, 0, 0.0, -5 + i * 1.0);
    // crates & barrel props
    const crateGeo = (w: number, h: number, d: number) => chamferBox(w, h, d, 0.04).clone();
    const crateFrame = mat(tex("timber", 1, 1), 0xb09878), crateIron = mat(tex("rust", 1, 1), 0x55555c);
    /** proud frame boards and iron corners around a crate face box */
    const frame = (w: number, h: number, d: number, x: number, y: number, z: number, yaw: number) => {
      const t = 0.08, c = Math.cos(yaw), sn = Math.sin(yaw);
      const put = (m: THREE.Material, sx: number, sy: number, sz: number, lx: number, ly: number, lz: number) => add(geo(chamferBox(sx, sy, sz, 0.016).clone()), m, x + lx * c + lz * sn, y + ly, z - lx * sn + lz * c, 0, yaw, 0);
      for (const a of [-w / 2 + t / 3, w / 2 - t / 3]) for (const b of [-d / 2 + t / 3, d / 2 - t / 3]) {
        put(crateFrame, t, h + 0.01, t, a, 0, b);
        for (const e of [-h / 2 + 0.05, h / 2 - 0.05]) put(crateIron, 0.11, 0.11, 0.11, a, e, b);
      }
      for (const ly of [-h / 2 + t / 3, h / 2 - t / 3]) {
        for (const b of [-d / 2 + t / 3, d / 2 - t / 3]) put(crateFrame, w - t, t, t * 0.9, 0, ly, b);
        for (const a of [-w / 2 + t / 3, w / 2 - t / 3]) put(crateFrame, t * 0.9, t, d - t, a, ly, 0);
      }
    };
    frame(0.9, 0.9, 0.9, -3.7, 0.45, -2.2, 0.4); frame(0.7, 0.7, 0.7, -3.9, 1.25, -2.1, -0.2); frame(1.0, 0.7, 0.8, 3.8, 0.35, -2.6, -0.5);
    const crate = mat(tex("crate", 1, 1));
    add(geo(crateGeo(0.9, 0.9, 0.9)), crate, -3.7, 0.45, -2.2, 0, 0.4, 0);
    add(geo(crateGeo(0.7, 0.7, 0.7)), crate, -3.9, 1.25, -2.1, 0, -0.2, 0);
    add(geo(crateGeo(1.0, 0.7, 0.8)), crate, 3.8, 0.35, -2.6, 0, -0.5, 0);
    const barrel = mat(tex("rust", 1, 1), 0x8a7a68);
    const drum = add(geo(drumBody().clone()), barrel, 3.3, 0, -1.2); drum.scale.set(1.15, 1, 1.15);
    for (const [g, y] of [[drumHoops(), 0], [drumBand(), 0.26], [drumBand(), 0.57]] as const) add(geo(g.clone()), crateIron, 3.3, y, -1.2).scale.set(1.15, 1, 1.15);
    // hanging lantern
    const chain = mat(tex("rust", 1, 1));
    for (let i = 0; i < 12; i++) add(geo(new THREE.TorusGeometry(0.055, 0.014, 4, 8)), chain, 0, 3.64 - i * 0.104, -2.6, 0, i % 2 ? Math.PI / 2 : 0, 0);
    const glow = new THREE.MeshBasicMaterial({ color: 0xffb060 }); this.mats.push(glow);
    this.lanternMesh = add(geo(new THREE.BoxGeometry(0.22, 0.3, 0.22)), glow, 0, 2.2, -2.6);
    // the lantern's cap, base and cage bars
    add(geo(new THREE.ConeGeometry(0.2, 0.14, 8)), chain, 0, 2.43, -2.6);
    add(geo(new THREE.CylinderGeometry(0.15, 0.17, 0.06, 8)), chain, 0, 2.03, -2.6);
    for (const x of [-0.115, 0.115]) for (const z of [-0.115, 0.115]) add(geo(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 4)), chain, x, 2.21, -2.6 + z);
    this.lantern = new THREE.PointLight(0xff9a50, 38, 14, 2);
    this.lantern.position.set(0, 2.1, -2.2);
    this.scene.add(this.lantern);
    this.key = new THREE.PointLight(0xffdcb8, 30, 16, 2);
    this.key.position.set(1.6, 2.6, 3.0);
    this.scene.add(this.key);
    this.rim = new THREE.PointLight(0x6a9ed0, 56, 14, 2) /* cool edge so the miner lifts off the warm dark */;
    this.rim.position.set(-2.1, 2.3, 0.3);
    this.scene.add(this.rim);
    this.spot = new THREE.SpotLight(0xfff0d0, 0, 14, 0.42, 0.7, 1.6);
    this.spot.position.set(0.6, 4.6, 2.2); this.spot.target.position.set(0, 0.9, 0);
    this.scene.add(this.spot, this.spot.target);
    // plinth: stepped disc + light shaft, only visible in the creator "locker"
    this.plinth = new THREE.Group(); this.plinth.visible = false; this.root.add(this.plinth);
    const dark = mat(tex("rust", 1, 1), 0x6a6258);
    const pa = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.95, 1.05, 0.1, 14)), dark); pa.position.y = 0.05; this.plinth.add(pa);
    const pb = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.78, 0.82, 0.05, 14)), mat(tex("timber", 1, 1), 0xb8a890)); pb.position.y = 0.125; this.plinth.add(pb);
    const ring = new THREE.MeshBasicMaterial({ color: 0xe8d070, transparent: true, opacity: 0.55 }); this.mats.push(ring);
    const pr = new THREE.Mesh(geo(new THREE.TorusGeometry(0.86, 0.012, 3, 28)), ring); pr.rotation.x = Math.PI / 2; pr.position.y = 0.155; this.plinth.add(pr);
    const shaft = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }); this.mats.push(shaft);
    this.cone = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.15, 1.0, 4.6, 14, 1, true)), shaft); this.cone.position.set(0.3, 2.5, 1.1); this.cone.rotation.set(0.45, 0, -0.1); this.cone.renderOrder = 3; this.cone.visible = false; this.root.add(this.cone);
    // dust motes
    const n = 90, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 9; pos[i * 3 + 1] = Math.random() * 4; pos[i * 3 + 2] = -4 + Math.random() * 8; }
    const mg = geo(new THREE.BufferGeometry()); mg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mm = new THREE.PointsMaterial({ size: 0.014, color: 0xd8c8a0, transparent: true, opacity: 0.5, depthWrite: false }); this.mats.push(mm);
    this.motes = new THREE.Points(mg, mm); this.motes.frustumCulled = false; this.root.add(this.motes);
  }

  /** Creator "locker" mode: spot-lit plinth, orbit/zoom/focus/pose control for the self avatar. */
  setCreatorMode(on: boolean) { this.creatorOn = on; if (on) { this.autoSpin = true; } else { this.zoom = 1; this.focus = "full"; this.pose = { crouch: false, headlamp: true, hold: null }; } }
  get inCreator() { return this.creatorOn; }

  /** Replace the avatar line-up (self + teammates). */
  setEntries(list: StageEntry[]) {
    this.entries = list;
    const ids = new Set(list.map((e) => e.id));
    for (const [id, v] of this.avatars) if (!ids.has(id)) { v.avatar.dispose(); this.avatars.delete(id); this.heldApplied.delete(id); }
    list.forEach((e, i) => {
      const key = JSON.stringify(e.cfg);
      const cur = this.avatars.get(e.id);
      if (cur && cur.key === key) { cur.slot = i; cur.self = !!e.self; return; }
      cur?.avatar.dispose();
      const avatar = new Avatar(e.cfg, { beam: false });
      this.root.add(avatar.group);
      this.avatars.set(e.id, { avatar, key, self: !!e.self, slot: i });
      this.heldApplied.delete(e.id);
    });
  }

  /** Where the DOM stage lives (CSS px) so the 3D line-up is centred there. null = full screen. */
  setStageRect(r: { x: number; y: number; w: number; h: number } | null) { this.rect = r; this.lastW = 0; }

  addSpin(d: number) { this.spinV = 0; this.spin += d; }
  /** absolute yaw offset of the self avatar (stops the turntable) */
  setSpin(v: number) { this.autoSpin = false; this.spinV = 0; this.spin = v; }

  update(dt: number, camera: THREE.PerspectiveCamera, W: number, H: number) {
    this.t += dt;
    if (this.autoSpin && Math.abs(this.spinV) < 0.001) { if (this.creatorOn) this.spin += dt * 0.6; else this.spin = Math.sin(this.t * 0.45) * 0.55; }
    const n = Math.max(1, this.entries.length);
    const spacing = n === 1 ? 0 : 1.25;
    this.entries.forEach((e, i) => {
      const v = this.avatars.get(e.id); if (!v) return;
      const x = (i - (n - 1) / 2) * spacing;
      const z = n === 1 ? 0 : 0.35 * Math.abs(i - (n - 1) / 2) * -1;
      const base = Math.PI + (n > 1 ? -x * 0.09 : 0);
      const yaw = base + (v.self ? this.spin : Math.sin(this.t * 0.7 + i * 1.7) * 0.18);
      const P = v.self && this.creatorOn ? this.pose : null;
      if (this.heldApplied.get(e.id) !== (P?.hold ?? null)) { v.avatar.setHeld(P?.hold ?? null); this.heldApplied.set(e.id, P?.hold ?? null); }
      v.avatar.update(dt, { pos: [x, this.creatorOn && v.self ? 0.15 : 0, z], yaw, pitch: Math.sin(this.t * 0.6 + i) * 0.06, headlamp: P ? P.headlamp : true, crouch: P?.crouch ?? false, hold: !!P?.hold, state: "alive" });
      v.avatar.group.visible = e.connected !== false;
    });
    // lantern flicker + sway
    const f = 0.85 + Math.sin(this.t * 13) * 0.05 + Math.sin(this.t * 5.3) * 0.06 + (Math.sin(this.t * 31) > 0.96 ? -0.25 : 0);
    this.creatorK += ((this.creatorOn ? 1 : 0) - this.creatorK) * Math.min(1, dt * 5);
    const ck = this.creatorK;
    this.lantern.intensity = 38 * f * (1 - 0.7 * ck); this.lanternMesh.position.x = Math.sin(this.t * 0.8) * 0.05;
    this.key.intensity = 30 * (1 - 0.8 * ck); this.rim.intensity = 56 * (1 + 0.3 * ck);
    this.spot.intensity = 44 * ck * (0.97 + Math.sin(this.t * 17) * 0.015);
    this.plinth.visible = ck > 0.05; this.cone.visible = ck > 0.05; (this.cone.material as THREE.MeshBasicMaterial).opacity = 0.022 * ck;
    const p = this.motes.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { p.setY(i, (p.getY(i) + dt * (0.05 + (i % 5) * 0.02)) % 4); p.setX(i, p.getX(i) + Math.sin(this.t * 0.3 + i) * dt * 0.05); }
    p.needsUpdate = true;
    this.frame(camera, W, H);
  }

  /** Screen position (CSS px) under avatar slot `i` of `n`, for name plates. Clamped inside the stage rect so plates never overlap the hub tabs at 390px. */
  project(i: number, n: number, camera: THREE.PerspectiveCamera, W: number, H: number): [number, number] | null {
    const spacing = n <= 1 ? 0 : 1.25;
    const x = (i - (n - 1) / 2) * spacing;
    const z = n <= 1 ? 0 : -0.35 * Math.abs(i - (n - 1) / 2);
    const v = this.projVec.set(x, -0.12, z).project(camera);
    if (v.z > 1) return null;
    let px = (v.x * 0.5 + 0.5) * W;
    let py = (-v.y * 0.5 + 0.5) * H;
    if (this.rect && this.rect.w > 40 && this.rect.h > 40) {
      const padX = Math.min(36, this.rect.w * 0.25);
      px = Math.max(this.rect.x + padX, Math.min(this.rect.x + this.rect.w - padX, px));
      py = Math.max(this.rect.y + 18, Math.min(this.rect.y + this.rect.h - 28, py));
    }
    return [px, py];
  }

  /** Park the camera so the line-up fills the stage rect. */
  private frame(camera: THREE.PerspectiveCamera, W: number, H: number) {
    const r = this.rect ?? { x: 0, y: 0, w: W, h: H };
    const n = Math.max(1, this.entries.length);
    const [ty, th] = this.creatorOn ? STAGE_FOC[this.focus] : STAGE_FOC.full;
    const want = th / (this.creatorOn ? this.zoom : 1);
    // zooming in on head or chest gear must not push the head out of the top of the stage (2.36 = tallest miner + hat on the plinth)
    const aim = this.focus === "head" || this.focus === "torso" ? Math.max(ty, 2.36 - want / 2) : ty;
    this.fy += ((this.creatorOn ? aim : ty) - this.fy) * 0.12; this.fh += (want - this.fh) * 0.12;
    const needW = this.creatorOn ? Math.max(1.4, this.fh * 0.55) : Math.max(1.8, n * 1.3 + 0.4), needH = this.creatorOn ? this.fh : 3.3;
    // fixed camera distance (keeps fog/lighting consistent); the FOV adapts so the line-up fills the stage rect
    this.camDist = 6.2;
    const t = Math.max((needW * H) / (2 * this.camDist * Math.max(80, r.w)), (needH * H) / (2 * this.camDist * Math.max(80, r.h)));
    const fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(t)), 8, 70);
    let projDirty = false;
    if (Math.abs(fov - camera.fov) > 0.05) { camera.fov += (fov - camera.fov) * 0.2; projDirty = true; }
    const camY = this.creatorOn ? this.fy + 0.35 : 1.25;
    camera.position.set(0, camY, this.camDist);
    camera.rotation.set(-Math.atan2(camY - (this.creatorOn ? this.fy : 0.95), this.camDist), 0, 0);
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    if (Math.abs(cx - this.camCx) > 0.5 || Math.abs(cy - this.camCy) > 0.5 || this.lastW !== W || this.lastH !== H) {
      this.camCx = cx; this.camCy = cy; this.lastW = W; this.lastH = H;
      camera.setViewOffset(W, H, -(cx - W / 2), -(cy - H / 2), W, H);
      projDirty = true;
    }
    if (projDirty) camera.updateProjectionMatrix();
  }

  dispose() {
    for (const v of this.avatars.values()) v.avatar.dispose();
    this.avatars.clear(); this.heldApplied.clear();
    this.geos.forEach((g) => g.dispose()); this.mats.forEach((m) => m.dispose()); this.texs.forEach((t) => t.dispose());
    this.lantern.dispose(); this.key.dispose(); this.rim.dispose(); this.spot.dispose();
  }
}
