import * as THREE from "three";
import type { CharacterConfig } from "@stratum/shared";
import { Avatar } from "../world/characterMesh";
import { generateTexture } from "../world/textures";
import { applyPS1 } from "../engine/renderer";

/**
 * The 3D "Surface Hub" stage behind the DOM menus: a lantern-lit timber landing where the squad's avatars stand.
 * The shared camera is parked here while no run is active. Layout is driven by the DOM stage rectangle so avatars always
 * appear centred in the free area next to the panels (desktop columns, mobile portrait top area...).
 */
export interface StageEntry { id: string; cfg: CharacterConfig; self?: boolean; connected?: boolean }

export class HubScene {
  readonly scene = new THREE.Scene();
  private root = new THREE.Group();
  private avatars = new Map<string, { avatar: Avatar; key: string; self: boolean; slot: number }>();
  private entries: StageEntry[] = [];
  private lantern: THREE.PointLight;
  private key: THREE.PointLight;
  private rim: THREE.PointLight;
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
    for (const x of [-3.4, 3.4]) add(geo(new THREE.BoxGeometry(0.38, 3.8, 0.38)), timber, x, 1.9, -4.7);
    add(geo(new THREE.BoxGeometry(7.6, 0.42, 0.42)), timber, 0, 3.8, -4.7);
    add(geo(new THREE.BoxGeometry(0.22, 1.8, 0.22)), timber, -2.2, 3.0, -4.7, 0, 0, 0.6);
    add(geo(new THREE.BoxGeometry(0.22, 1.8, 0.22)), timber, 2.2, 3.0, -4.7, 0, 0, -0.6);
    // rail line toward the shaft
    const rust = mat(tex("rust", 1, 1), 0xb09080);
    for (const x of [-0.45, 0.45]) add(geo(new THREE.BoxGeometry(0.08, 0.08, 9)), rust, x, 0.04, -1.2);
    for (let i = 0; i < 9; i++) add(geo(new THREE.BoxGeometry(1.3, 0.06, 0.22)), timber, 0, 0.0, -5 + i * 1.0);
    // crates & barrel props
    const crate = mat(tex("crate", 1, 1));
    add(geo(new THREE.BoxGeometry(0.9, 0.9, 0.9)), crate, -3.7, 0.45, -2.2, 0, 0.4, 0);
    add(geo(new THREE.BoxGeometry(0.7, 0.7, 0.7)), crate, -3.9, 1.25, -2.1, 0, -0.2, 0);
    add(geo(new THREE.BoxGeometry(1.0, 0.7, 0.8)), crate, 3.8, 0.35, -2.6, 0, -0.5, 0);
    const barrel = mat(tex("rust", 1, 1), 0x8a7a68);
    add(geo(new THREE.CylinderGeometry(0.4, 0.4, 0.9, 8)), barrel, 3.3, 0.45, -1.2);
    // hanging lantern
    const chain = mat(tex("rust", 1, 1));
    add(geo(new THREE.BoxGeometry(0.04, 1.4, 0.04)), chain, 0, 3.0, -2.6);
    const glow = new THREE.MeshBasicMaterial({ color: 0xffb060 }); this.mats.push(glow);
    this.lanternMesh = add(geo(new THREE.BoxGeometry(0.22, 0.3, 0.22)), glow, 0, 2.2, -2.6);
    this.lantern = new THREE.PointLight(0xff9a50, 38, 14, 2);
    this.lantern.position.set(0, 2.1, -2.2);
    this.scene.add(this.lantern);
    this.key = new THREE.PointLight(0xffc890, 34, 16, 2);
    this.key.position.set(1.6, 2.6, 3.0);
    this.scene.add(this.key);
    this.rim = new THREE.PointLight(0x6a8fb0, 18, 14, 2);
    this.rim.position.set(-2.8, 2.2, -1.8);
    this.scene.add(this.rim);
    // dust motes
    const n = 90, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 9; pos[i * 3 + 1] = Math.random() * 4; pos[i * 3 + 2] = -4 + Math.random() * 8; }
    const mg = geo(new THREE.BufferGeometry()); mg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mm = new THREE.PointsMaterial({ size: 0.014, color: 0xd8c8a0, transparent: true, opacity: 0.5, depthWrite: false }); this.mats.push(mm);
    this.motes = new THREE.Points(mg, mm); this.motes.frustumCulled = false; this.root.add(this.motes);
  }

  /** Replace the avatar line-up (self + teammates). */
  setEntries(list: StageEntry[]) {
    this.entries = list;
    const ids = new Set(list.map((e) => e.id));
    for (const [id, v] of [...this.avatars]) if (!ids.has(id)) { v.avatar.dispose(); this.avatars.delete(id); }
    list.forEach((e, i) => {
      const key = JSON.stringify(e.cfg);
      const cur = this.avatars.get(e.id);
      if (cur && cur.key === key) { cur.slot = i; cur.self = !!e.self; return; }
      cur?.avatar.dispose();
      const avatar = new Avatar(e.cfg, { beam: false });
      this.root.add(avatar.group);
      this.avatars.set(e.id, { avatar, key, self: !!e.self, slot: i });
    });
  }

  /** Where the DOM stage lives (CSS px) so the 3D line-up is centred there. null = full screen. */
  setStageRect(r: { x: number; y: number; w: number; h: number } | null) { this.rect = r; this.lastW = 0; }

  addSpin(d: number) { this.spinV = 0; this.spin += d; }

  update(dt: number, camera: THREE.PerspectiveCamera, W: number, H: number) {
    this.t += dt;
    if (this.autoSpin && Math.abs(this.spinV) < 0.001) this.spin = Math.sin(this.t * 0.45) * 0.55;
    const n = Math.max(1, this.entries.length);
    const spacing = n === 1 ? 0 : 1.25;
    this.entries.forEach((e, i) => {
      const v = this.avatars.get(e.id); if (!v) return;
      const x = (i - (n - 1) / 2) * spacing;
      const z = n === 1 ? 0 : 0.35 * Math.abs(i - (n - 1) / 2) * -1;
      const base = Math.PI + (n > 1 ? -x * 0.09 : 0);
      const yaw = base + (v.self ? this.spin : Math.sin(this.t * 0.7 + i * 1.7) * 0.18);
      v.avatar.update(dt, { pos: [x, 0, z], yaw, pitch: Math.sin(this.t * 0.6 + i) * 0.06, headlamp: true, crouch: false, state: "alive" });
      v.avatar.group.visible = e.connected !== false;
    });
    // lantern flicker + sway
    const f = 0.85 + Math.sin(this.t * 13) * 0.05 + Math.sin(this.t * 5.3) * 0.06 + (Math.sin(this.t * 31) > 0.96 ? -0.25 : 0);
    this.lantern.intensity = 38 * f; this.lanternMesh.position.x = Math.sin(this.t * 0.8) * 0.05;
    const p = this.motes.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { p.setY(i, (p.getY(i) + dt * (0.05 + (i % 5) * 0.02)) % 4); p.setX(i, p.getX(i) + Math.sin(this.t * 0.3 + i) * dt * 0.05); }
    p.needsUpdate = true;
    this.frame(camera, W, H);
  }

  /** Screen position (CSS px) under avatar slot `i` of `n`, for name plates. Call after the camera matrices are current. */
  project(i: number, n: number, camera: THREE.PerspectiveCamera, W: number, H: number): [number, number] | null {
    const spacing = n <= 1 ? 0 : 1.25;
    const x = (i - (n - 1) / 2) * spacing;
    const z = n <= 1 ? 0 : -0.35 * Math.abs(i - (n - 1) / 2);
    const v = new THREE.Vector3(x, -0.12, z).project(camera);
    if (v.z > 1) return null;
    return [(v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H];
  }

  /** Park the camera so the line-up fills the stage rect. */
  private frame(camera: THREE.PerspectiveCamera, W: number, H: number) {
    const r = this.rect ?? { x: 0, y: 0, w: W, h: H };
    const n = Math.max(1, this.entries.length);
    const needW = Math.max(1.8, n * 1.3 + 0.4), needH = 3.3;
    // fixed camera distance (keeps fog/lighting consistent); the FOV adapts so the line-up fills the stage rect
    this.camDist = 6.2;
    const t = Math.max((needW * H) / (2 * this.camDist * Math.max(80, r.w)), (needH * H) / (2 * this.camDist * Math.max(80, r.h)));
    const fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(t)), 14, 70);
    if (Math.abs(fov - camera.fov) > 0.05) camera.fov += (fov - camera.fov) * 0.2;
    camera.position.set(0, 1.25, this.camDist);
    camera.rotation.set(-Math.atan2(1.25 - 0.95, this.camDist), 0, 0);
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    if (Math.abs(cx - this.camCx) > 0.5 || Math.abs(cy - this.camCy) > 0.5 || this.lastW !== W || this.lastH !== H) {
      this.camCx = cx; this.camCy = cy; this.lastW = W; this.lastH = H;
      camera.setViewOffset(W, H, -(cx - W / 2), -(cy - H / 2), W, H);
    }
    camera.updateProjectionMatrix();
  }

  dispose() {
    for (const v of this.avatars.values()) v.avatar.dispose();
    this.avatars.clear();
    this.geos.forEach((g) => g.dispose()); this.mats.forEach((m) => m.dispose()); this.texs.forEach((t) => t.dispose());
    this.lantern.dispose(); this.key.dispose(); this.rim.dispose();
  }
}
