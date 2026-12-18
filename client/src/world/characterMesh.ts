import * as THREE from "three";
import { ITEMS, type CharacterConfig, type Vec3 } from "@stratum/shared";
import { applyPS1 } from "../engine/renderer";
import type { MirrorPlane } from "./meshBuilder";

/**
 * Low-poly modular avatar + first-person viewmodel. Everything is procedural and dispose-able.
 *
 *   const av = new Avatar(cfg); scene.add(av.group);
 *   av.update(dt, { pos, yaw, pitch, headlamp, crouch, state: "alive", distortion });   // every frame (use interpolated values)
 *   av.dispose();
 *
 *   const vm = new ViewModel(cfg); camera.add(vm.group);   // camera must be in the scene
 *   vm.setItem("pickaxe"); vm.trigger("swing"); vm.update(dt, { speed, sprint, crouch, yawDelta, pitchDelta });
 *
 *   buildItemModel(itemId) -> held / pickup model for any id in shared/items.ts
 *   MirrorRig reflects tracked objects in water puddles + the freight elevator mirror (planes from FloorMesh.mirrors).
 */

const HEX = /^#[0-9a-fA-F]{6}$/;
const DISTORT_TINT = new THREE.Color("#6dffb4");
const col = (hex: string | undefined, fallback: string) => new THREE.Color(hex && HEX.test(hex) ? hex : fallback);

// ───────────────────────── Kit: owned resources ─────────────────────────
class Kit {
  geos: THREE.BufferGeometry[] = [];
  mats = new Map<string, THREE.Material>();
  texs: THREE.Texture[] = [];
  order = 0;
  constructor(public overlay = false, public ps1 = true) {}
  mat(color: THREE.ColorRepresentation, o: { emissive?: number; basic?: boolean; opacity?: number; additive?: boolean; map?: THREE.Texture } = {}): THREE.Material {
    const c = new THREE.Color(color);
    const key = `${c.getHexString()}|${o.emissive ?? 0.06}|${o.basic ? 1 : 0}|${o.opacity ?? 1}|${o.additive ? 1 : 0}|${o.map ? o.map.id : 0}`;
    let m = this.mats.get(key);
    if (m) return m;
    const common = { depthTest: !this.overlay, transparent: (o.opacity ?? 1) < 1 || !!o.additive, opacity: o.opacity ?? 1, blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: !o.additive && !this.overlay, ...(o.map ? { map: o.map } : {}) };
    if (this.overlay && !o.basic) {
      // viewmodel: unlit + baked per-face shading (the headlamp sits centimetres away and would blow out Lambert)
      m = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(1.0 + (o.emissive ?? 0.1)), vertexColors: true, ...common });
      m.userData.base = (m as THREE.MeshBasicMaterial).color.clone();
    } else if (o.basic) {
      m = new THREE.MeshBasicMaterial({ color: c, ...common });
    } else {
      m = new THREE.MeshLambertMaterial({ color: c, emissive: c.clone().multiplyScalar(o.emissive ?? 0.07), ...common });
      if (this.ps1) applyPS1(m, { breathe: false });
    }
    this.mats.set(key, m);
    return m;
  }
  /** viewmodel brightness (headlamp on/off) */
  setBrightness(k: number) { this.mats.forEach((m) => { const b = m.userData.base as THREE.Color | undefined; if (b) (m as THREE.MeshBasicMaterial).color.copy(b).multiplyScalar(k); }); }
  private add(g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, p: Vec3, r: Vec3) {
    this.geos.push(g);
    if (this.overlay) {
      const n = g.attributes.normal!, cols = new Float32Array(n.count * 3), L = new THREE.Vector3(-0.35, 0.75, 0.55).normalize();
      for (let i = 0; i < n.count; i++) { const sh = 0.42 + 0.58 * Math.max(0, n.getX(i) * L.x + n.getY(i) * L.y + n.getZ(i) * L.z); cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = sh; }
      g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    }
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...p); mesh.rotation.set(...r);
    if (this.overlay) mesh.renderOrder = 100 + this.order++;
    parent.add(mesh);
    return mesh;
  }
  box(parent: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0]) { return this.add(new THREE.BoxGeometry(w, h, d), m, parent, p, r); }
  cyl(parent: THREE.Object3D, rt: number, rb: number, h: number, seg: number, m: THREE.Material, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0]) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), m, parent, p, r); }
  sph(parent: THREE.Object3D, rad: number, m: THREE.Material, p: Vec3 = [0, 0, 0], ws = 6, hs = 4, part?: [number, number]) {
    return this.add(part ? new THREE.SphereGeometry(rad, ws, hs, 0, Math.PI * 2, part[0], part[1]) : new THREE.SphereGeometry(rad, ws, hs), m, parent, p, [0, 0, 0]);
  }
  cone(parent: THREE.Object3D, rad: number, h: number, seg: number, m: THREE.Material, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0]) { return this.add(new THREE.ConeGeometry(rad, h, seg), m, parent, p, r); }
  adopt(g: THREE.BufferGeometry) { this.geos.push(g); return g; }
  dispose() {
    this.geos.forEach((g) => g.dispose()); this.mats.forEach((m) => m.dispose()); this.texs.forEach((t) => t.dispose());
    this.geos = []; this.mats.clear(); this.texs = [];
  }
}

function checkerTexture(kit: Kit, base: THREE.Color): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = 16;
  const g = c.getContext("2d")!;
  g.fillStyle = `#${base.getHexString()}`; g.fillRect(0, 0, 16, 16);
  g.fillStyle = "rgba(0,0,0,0.38)"; for (let i = 0; i < 16; i += 8) { g.fillRect(i, 0, 4, 16); g.fillRect(0, i, 16, 4); }
  g.fillStyle = "rgba(255,255,255,0.12)"; g.fillRect(0, 4, 16, 1); g.fillRect(4, 0, 1, 16);
  const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  kit.texs.push(t);
  return t;
}

const HAIR = ["#1d1511", "#3a2618", "#6d4a2a", "#a58a55", "#c9c2b4", "#5a1f18"];
const LAMP_TINTS = ["#fff2cc", "#d8f0ff", "#ffd6a5"];
const sanitizeLamp = (c: string) => (LAMP_TINTS.includes(c) ? c : "#fff2cc");

// ───────────────────────── Avatar ─────────────────────────
export interface AvatarState {
  pos: Vec3; yaw: number; pitch: number;
  headlamp: boolean; crouch: boolean;
  state: "alive" | "down" | "dead";
  /** 0..1 teammate distortion: head tilt, wide eyes, cold flickering lamp */
  distortion?: number;
}

export class Avatar {
  readonly group = new THREE.Group();
  readonly config: CharacterConfig;
  /** extra neck tilt (radians) — used by the Mimic's "wrong neck angle". */
  neckOffset = 0;
  /** stepped animation FPS (Mimic = 6). 0 = smooth. */
  stepFps = 0;
  private kit = new Kit(false);
  private body = new THREE.Group();
  private head = new THREE.Group();
  private armL = new THREE.Group(); private armR = new THREE.Group();
  private legL = new THREE.Group(); private legR = new THREE.Group();
  private beam!: THREE.Mesh;
  private lampMat!: THREE.MeshBasicMaterial;
  private beamMat!: THREE.MeshBasicMaterial;
  private eyes: THREE.Mesh[] = [];
  private lampBase = new THREE.Color();
  private prev: Vec3 | null = null;
  private speed = 0;
  private phase = 0;
  private crouchK = 0;
  private downK = 0;
  private t = 0;
  private lastStep = -1;
  private build: number;

  constructor(cfg: CharacterConfig, opts: { beam?: boolean } = {}) {
    this.config = cfg;
    this.build = [0.9, 1, 1.16][cfg.bodyBuild] ?? 1;
    this.group.add(this.body);
    this.buildParts(opts.beam ?? true);
  }

  private buildParts(withBeam: boolean) {
    const k = this.kit, c = this.config, b = this.build;
    const skin = col(c.skinTone, "#c68642");
    const coat = col(c.coatColor, "#5a6b4a");
    const pants = new THREE.Color("#2b2f3a");
    const boots = new THREE.Color("#151210");
    const mSkin = k.mat(skin), mCoat = k.mat(coat), mPants = k.mat(pants), mBoots = k.mat(boots);
    const hairC = col(HAIR[(c.headStyle * 3 + c.hairStyle) % HAIR.length], "#2a1c14");
    const mHair = k.mat(hairC);
    const glove = [new THREE.Color("#7a5230"), new THREE.Color("#1a1a1c"), new THREE.Color("#b9b19b")][c.gloveStyle] ?? new THREE.Color("#7a5230");
    const mGlove = k.mat(glove);
    const tint = sanitizeLamp(c.lampTint);
    this.lampBase.set(tint);

    // legs
    for (const [leg, x] of [[this.legL, -0.12], [this.legR, 0.12]] as const) {
      leg.position.set(x * b, 0.92, 0);
      k.box(leg, 0.17 * b, 0.8, 0.2, c.outerwear === 0 ? mCoat : mPants, [0, -0.4, 0]);
      k.box(leg, 0.19 * b, 0.16, 0.3, mBoots, [0, -0.86, -0.04]);
      this.body.add(leg);
    }
    // torso
    const torso = new THREE.Group(); torso.position.y = 0.92; this.body.add(torso);
    const tw = 0.44 * b;
    let torsoMat: THREE.Material = mCoat;
    if (c.outerwear === 1) torsoMat = k.mat(0xffffff, { map: checkerTexture(k, coat) });
    k.box(torso, tw, 0.56, 0.26, c.outerwear === 3 ? k.mat("#2e3036") : torsoMat, [0, 0.3, 0]);
    k.box(torso, tw + 0.02, 0.1, 0.28, k.mat("#1c1612"), [0, 0.02, 0]); // belt
    if (c.outerwear === 2) { // trench: long skirt + collar
      k.box(torso, tw + 0.04, 0.55, 0.3, mCoat, [0, -0.28, 0]);
      k.box(torso, tw + 0.05, 0.12, 0.31, k.mat(coat.clone().multiplyScalar(0.6)), [0, 0.6, 0]);
      k.box(torso, 0.04, 0.4, 0.3, k.mat("#111"), [0, 0.3, -0.135]);
    } else if (c.outerwear === 3) { // canvas vest
      k.box(torso, tw + 0.03, 0.54, 0.285, mCoat, [0, 0.3, 0]);
      k.box(torso, 0.06, 0.58, 0.29, k.mat("#161616"), [-tw / 3, 0.3, 0]); k.box(torso, 0.06, 0.58, 0.29, k.mat("#161616"), [tw / 3, 0.3, 0]);
      k.box(torso, 0.1, 0.1, 0.06, k.mat("#2b2418"), [tw / 4, 0.15, -0.16]);
    } else if (c.outerwear === 0) { k.box(torso, 0.1, 0.12, 0.05, k.mat("#c9a227"), [-0.1, 0.45, -0.14]); } // coverall patch
    // arms
    const sleeve = c.outerwear === 3 ? k.mat("#2e3036") : torsoMat;
    for (const [arm, side] of [[this.armL, -1], [this.armR, 1]] as const) {
      arm.position.set(side * (tw / 2 + 0.07), 0.55, 0);
      k.box(arm, 0.13, 0.55, 0.15, sleeve, [0, -0.25, 0]);
      k.box(arm, 0.14, 0.09, 0.16, k.mat(coat.clone().multiplyScalar(0.7)), [0, -0.52, 0]);
      k.box(arm, 0.11, 0.13, 0.13, mGlove, [0, -0.62, 0]);
      torso.add(arm);
    }
    // head & neck
    this.head.position.set(0, 0.78, 0); torso.add(this.head);
    const hs = c.headStyle;
    if (hs === 0) k.box(this.head, 0.22, 0.26, 0.24, mSkin, [0, 0.14, 0]);
    else if (hs === 1) k.cyl(this.head, 0.13, 0.1, 0.27, 5, mSkin, [0, 0.14, 0], [0, Math.PI / 5, 0]);
    else if (hs === 2) { k.box(this.head, 0.19, 0.22, 0.22, mSkin, [0, 0.16, 0]); k.box(this.head, 0.12, 0.1, 0.18, mSkin, [0, 0.04, -0.03]); }
    else { k.box(this.head, 0.25, 0.2, 0.25, mSkin, [0, 0.17, 0]); k.box(this.head, 0.2, 0.1, 0.22, mSkin, [0, 0.04, -0.01]); }
    k.box(this.head, 0.06, 0.07, 0.07, mSkin, [0, 0.12, -0.13]); // nose
    k.box(this.head, 0.08, 0.1, 0.08, mSkin, [0, -0.02, 0.0]); // neck
    const eyeW = k.mat("#e8e8e0", { basic: true }), eyeB = k.mat("#050505", { basic: true });
    for (const x of [-0.055, 0.055]) {
      const e = k.box(this.head, 0.045, 0.035, 0.02, eyeB, [x, 0.19, -0.125]);
      e.userData.pupil = true; this.eyes.push(e);
      const w = k.box(this.head, 0.04, 0.03, 0.01, eyeW, [x, 0.19, -0.14]); w.visible = false; w.userData.wide = true; this.eyes.push(w);
    }
    // hair
    const hair = c.hairStyle, helm = c.helmet;
    const hideHair = helm === 0 || helm === 1 || helm === 3;
    if (!hideHair) {
      if (hair === 1) k.box(this.head, 0.235, 0.05, 0.25, mHair, [0, 0.285, 0.005]);
      else if (hair === 2) { k.box(this.head, 0.26, 0.09, 0.27, mHair, [0, 0.27, 0.01]); k.box(this.head, 0.27, 0.2, 0.08, mHair, [0, 0.14, 0.12]); k.box(this.head, 0.05, 0.16, 0.2, mHair, [-0.13, 0.15, 0.02]); k.box(this.head, 0.05, 0.16, 0.2, mHair, [0.13, 0.15, 0.02]); }
      else if (hair === 3) { k.box(this.head, 0.24, 0.07, 0.26, mHair, [0, 0.28, 0.01]); k.box(this.head, 0.06, 0.26, 0.06, mHair, [0, 0.1, 0.17], [0.25, 0, 0]); }
      else if (hair === 4) k.sph(this.head, 0.16, k.mat("#3b3a4a"), [0, 0.26, 0.01], 6, 4, [0, Math.PI / 2]);
    }
    // helmet + lamp
    const mMetal = k.mat("#6c7078"), mTin = k.mat("#8a7f66"), mYellow = k.mat("#d4a017"), mCloth = k.mat("#3b4038"), mHood = k.mat("#232a22");
    let lampPos: Vec3 = [0, 0.3, -0.14];
    if (helm === 0) { k.cyl(this.head, 0.1, 0.17, 0.16, 8, mTin, [0, 0.32, 0]); k.cyl(this.head, 0.21, 0.21, 0.02, 8, mTin, [0, 0.25, 0]); lampPos = [0, 0.33, -0.16]; }
    else if (helm === 1) { k.sph(this.head, 0.17, mYellow, [0, 0.25, 0], 8, 4, [0, Math.PI / 2]); k.box(this.head, 0.34, 0.02, 0.3, mYellow, [0, 0.25, -0.03]); k.box(this.head, 0.05, 0.03, 0.34, k.mat("#b58612"), [0, 0.42, 0]); lampPos = [0, 0.32, -0.17]; }
    else if (helm === 2) { k.box(this.head, 0.25, 0.08, 0.26, mCloth, [0, 0.29, 0.005]); k.box(this.head, 0.23, 0.02, 0.1, mCloth, [0, 0.26, -0.17]); lampPos = [0, 0.29, -0.14]; }
    else { k.box(this.head, 0.3, 0.36, 0.3, mHood, [0, 0.15, 0.015]); k.cyl(this.head, 0.05, 0.065, 0.12, 6, mMetal, [0, 0.07, -0.19], [Math.PI / 2, 0, 0]); k.cyl(this.head, 0.045, 0.045, 0.02, 6, k.mat("#10161a", { emissive: 0.6 }), [-0.065, 0.17, -0.155], [Math.PI / 2, 0, 0]); k.cyl(this.head, 0.045, 0.045, 0.02, 6, k.mat("#10161a", { emissive: 0.6 }), [0.065, 0.17, -0.155], [Math.PI / 2, 0, 0]); k.box(this.head, 0.03, 0.2, 0.03, mMetal, [0.12, -0.06, -0.1], [0, 0, 0.3]); lampPos = [0, 0.31, -0.16]; }
    this.lampMat = new THREE.MeshBasicMaterial({ color: tintColor(this.lampBase) }); // unique so it can flicker
    const lampMesh = k.box(this.head, 0.07, 0.06, 0.05, this.lampMat, lampPos);
    lampMesh.material = this.lampMat;
    // beam cone along -Z from the lamp
    if (withBeam) {
      const geo = k.adopt(new THREE.ConeGeometry(1.2, 6.5, 10, 1, true));
      geo.translate(0, -3.25, 0); geo.rotateX(Math.PI / 2); // apex at origin, opens toward -Z
      geo.scale(1, 1, 1);
      this.beamMat = new THREE.MeshBasicMaterial({ color: this.lampBase, transparent: true, opacity: 0.014, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      this.beam = new THREE.Mesh(geo, this.beamMat); this.beam.position.set(lampPos[0], lampPos[1], lampPos[2] - 0.05);
      this.beam.rotation.x = 0; this.beam.renderOrder = 5; this.beam.frustumCulled = false;
      this.head.add(this.beam);
    }
    this.group.add(this.body);
    this.update(0, { pos: [0, 0, 0], yaw: 0, pitch: 0, headlamp: true, crouch: false, state: "alive" });
  }

  /** Drive transform + animation. Call every frame with interpolated network state. */
  update(dt: number, s: AvatarState) {
    this.t += dt;
    const g = this.group;
    g.position.set(s.pos[0], s.pos[1], s.pos[2]);
    g.rotation.y = s.yaw;
    if (this.prev && dt > 0) {
      const v = Math.hypot(s.pos[0] - this.prev[0], s.pos[2] - this.prev[2]) / dt;
      this.speed += (Math.min(v, 7) - this.speed) * Math.min(1, dt * 10);
    }
    this.prev = [s.pos[0], s.pos[1], s.pos[2]];
    const down = s.state !== "alive";
    this.crouchK += ((s.crouch ? 1 : 0) - this.crouchK) * Math.min(1, dt * 10);
    this.downK += ((down ? 1 : 0) - this.downK) * Math.min(1, dt * 6);
    this.phase += this.speed * dt * 2.4;
    let ph = this.phase;
    if (this.stepFps > 0) { const step = Math.floor(this.t * this.stepFps); if (step === this.lastStep) { /* hold stepped pose */ ph = Math.floor(ph * 3) / 3; } this.lastStep = step; ph = Math.floor(this.phase * 2) / 2; }
    const sw = Math.min(1, this.speed / 3) * 0.7 * (1 - this.downK);
    this.legL.rotation.x = Math.sin(ph) * sw; this.legR.rotation.x = -Math.sin(ph) * sw;
    this.armL.rotation.x = -Math.sin(ph) * sw * 0.8; this.armR.rotation.x = Math.sin(ph) * sw * 0.8;
    // crouch: drop hips, lean forward, bend legs
    const ck = this.crouchK;
    this.body.position.y = -0.38 * ck * (1 - this.downK) + 0.14 * this.downK;
    this.body.rotation.x = 0.3 * ck - this.downK * 1.45;
    this.legL.rotation.x -= 0.85 * ck; this.legR.rotation.x -= 0.85 * ck;
    this.body.rotation.z = this.downK * 0.35;
    // head follows pitch
    const dist = s.distortion ?? 0;
    this.head.rotation.x = THREE.MathUtils.clamp(s.pitch, -1.2, 1.2) * 0.8;
    this.head.rotation.z = this.neckOffset + dist * 0.55 * (1 + Math.sin(this.t * 3) * 0.2);
    this.head.rotation.y = dist > 0 ? Math.sin(this.t * 1.7) * dist * 0.4 : 0;
    // eyes widen
    for (const e of this.eyes) {
      if (e.userData.wide) e.visible = dist > 0.25; else if (e.userData.pupil) e.scale.setScalar(dist > 0.25 ? 0.5 + dist * 0.4 : 1);
    }
    // lamp / beam
    const on = s.headlamp && !down;
    let k = on ? 1 : 0.08;
    if (dist > 0.2 && Math.sin(this.t * 31) * Math.sin(this.t * 7.3) > 0.55) k *= 0.2;
    this.lampMat.color.copy(this.lampBase).lerp(DISTORT_TINT, Math.min(1, dist * 1.3)).multiplyScalar(0.3 + 0.7 * k);
    if (this.beam) { this.beam.visible = on; this.beamMat.opacity = 0.014 * (k > 0.5 ? 1 : 0.2); this.beamMat.color.copy(this.lampBase).lerp(DISTORT_TINT, Math.min(1, dist * 1.3)); }
    // headlamp points where the head looks; beam is a child of head so it follows pitch
  }

  /** Reflection helper: world matrix source for MirrorRig. */
  get object(): THREE.Object3D { return this.group; }

  dispose() {
    this.group.removeFromParent();
    this.kit.dispose();
    this.lampMat.dispose(); this.beamMat?.dispose();
  }
}
function tintColor(c: THREE.Color) { return c.clone(); }

// ───────────────────────── Item models ─────────────────────────
export interface ItemModel { group: THREE.Group; muzzle?: THREE.Object3D; update(dt: number, t: number): void; dispose(): void }

export function buildItemModel(itemId: string, opts: { overlay?: boolean } = {}): ItemModel {
  const kit = new Kit(opts.overlay ?? false);
  const g = new THREE.Group();
  let muzzle: THREE.Object3D | undefined;
  let tick: ((dt: number, t: number) => void) | undefined;
  const wood = kit.mat("#6b4a2a"), iron = kit.mat("#4d5056"), rust = kit.mat("#7a4a2e"), steel = kit.mat("#7d8087");
  const flash = () => {
    const f = new THREE.Group();
    const m = kit.mat("#ffd890", { basic: true, additive: true, opacity: 0.9 });
    kit.box(f, 0.05, 0.05, 0.12, m); kit.box(f, 0.14, 0.02, 0.02, m); kit.box(f, 0.02, 0.14, 0.02, m);
    f.visible = false; return f;
  };
  switch (itemId) {
    case "pickaxe": {
      kit.cyl(g, 0.017, 0.02, 0.95, 6, wood, [0, 0, -0.3], [Math.PI / 2, 0, 0]);
      kit.box(g, 0.05, 0.06, 0.06, iron, [0, 0, -0.74]);
      kit.cone(g, 0.03, 0.26, 4, iron, [0.16, 0, -0.74], [0, 0, -Math.PI / 2]);
      kit.cone(g, 0.03, 0.26, 4, iron, [-0.16, 0, -0.74], [0, 0, Math.PI / 2]);
      break; }
    case "shovel": {
      kit.cyl(g, 0.017, 0.02, 0.95, 6, wood, [0, 0, -0.3], [Math.PI / 2, 0, 0]);
      kit.box(g, 0.05, 0.05, 0.1, wood, [0, 0, 0.18]);
      kit.box(g, 0.2, 0.015, 0.3, iron, [0, 0, -0.9]);
      kit.box(g, 0.06, 0.04, 0.08, iron, [0, 0, -0.72]);
      break; }
    case "flare_gun": {
      const body = kit.mat("#c8431f");
      kit.box(g, 0.05, 0.07, 0.2, body, [0, 0.02, -0.08]);
      kit.cyl(g, 0.026, 0.026, 0.14, 8, kit.mat("#2b2b2b"), [0, 0.04, -0.24], [Math.PI / 2, 0, 0]);
      kit.box(g, 0.04, 0.12, 0.05, kit.mat("#2b2b2b"), [0, -0.07, 0.0], [0.25, 0, 0]);
      muzzle = flash(); muzzle.position.set(0, 0.04, -0.36); g.add(muzzle);
      break; }
    case "rivet_gun": {
      kit.box(g, 0.08, 0.1, 0.3, kit.mat("#5f6b52"), [0, 0.02, -0.1]);
      kit.cyl(g, 0.02, 0.02, 0.16, 6, steel, [0, 0.03, -0.31], [Math.PI / 2, 0, 0]);
      kit.box(g, 0.045, 0.13, 0.06, iron, [0, -0.09, 0.02], [0.2, 0, 0]);
      kit.cyl(g, 0.012, 0.012, 0.3, 5, kit.mat("#222"), [0.05, 0.0, 0.12], [0.3, 0.2, 0]);
      kit.box(g, 0.03, 0.05, 0.08, kit.mat("#b58a12"), [0, 0.095, -0.1]);
      muzzle = flash(); muzzle.position.set(0, 0.03, -0.42); g.add(muzzle);
      break; }
    case "rusty_revolver": {
      kit.cyl(g, 0.03, 0.03, 0.08, 8, rust, [0, 0.03, -0.06], [Math.PI / 2, 0, 0]);
      kit.cyl(g, 0.014, 0.014, 0.22, 6, iron, [0, 0.045, -0.2], [Math.PI / 2, 0, 0]);
      kit.box(g, 0.03, 0.06, 0.09, rust, [0, 0.04, 0.02]);
      kit.box(g, 0.035, 0.12, 0.05, wood, [0, -0.05, 0.06], [0.35, 0, 0]);
      kit.box(g, 0.015, 0.03, 0.03, iron, [0, 0.085, 0.0]);
      muzzle = flash(); muzzle.position.set(0, 0.045, -0.34); g.add(muzzle);
      break; }
    case "road_flare": {
      kit.cyl(g, 0.022, 0.022, 0.32, 8, kit.mat("#b3201a"), [0, 0, -0.08], [Math.PI / 2, 0, 0]);
      kit.cyl(g, 0.024, 0.024, 0.04, 8, kit.mat("#222"), [0, 0, 0.1], [Math.PI / 2, 0, 0]);
      const tip = kit.mat("#ff6a3a", { basic: true });
      const ember = kit.sph(g, 0.03, tip, [0, 0, -0.26], 6, 4);
      const glow = kit.sph(g, 0.07, kit.mat("#ff4a1a", { basic: true, additive: true, opacity: 0.16 }), [0, 0, -0.26], 6, 4);
      tick = (_dt, t) => { const f = 0.8 + 0.2 * Math.sin(t * 31) * Math.sin(t * 11); ember.scale.setScalar(f); glow.scale.setScalar(0.8 + f * 0.5); };
      break; }
    case "rx_pills": {
      kit.cyl(g, 0.03, 0.03, 0.1, 8, kit.mat("#b8731a", { emissive: 0.1 }), [0, 0, 0]);
      kit.cyl(g, 0.032, 0.032, 0.025, 8, kit.mat("#e8e4d8"), [0, 0.06, 0]);
      kit.box(g, 0.05, 0.05, 0.003, kit.mat("#f0ece0"), [0, 0, -0.031]);
      break; }
    case "pocket_watch": {
      kit.cyl(g, 0.04, 0.04, 0.012, 10, kit.mat("#c9a227", { emissive: 0.15 }), [0, 0, 0], [Math.PI / 2, 0, 0]);
      kit.cyl(g, 0.034, 0.034, 0.004, 10, kit.mat("#ece8d8", { emissive: 0.4 }), [0, 0, -0.008], [Math.PI / 2, 0, 0]);
      const hand = kit.box(g, 0.003, 0.03, 0.002, kit.mat("#111", { basic: true }), [0, 0.012, -0.011]);
      kit.cyl(g, 0.008, 0.008, 0.02, 6, kit.mat("#c9a227"), [0, 0.05, 0]);
      kit.box(g, 0.004, 0.12, 0.004, kit.mat("#c9a227"), [0, 0.12, 0.02], [0.3, 0, 0]);
      tick = (_d, t) => { hand.rotation.z = -Math.floor(t * 2) * 0.1; };
      break; }
    case "med_kit": {
      kit.box(g, 0.18, 0.12, 0.08, kit.mat("#d8d6cc", { emissive: 0.12 }), [0, 0, 0]);
      kit.box(g, 0.06, 0.02, 0.005, kit.mat("#b3201a", { basic: true }), [0, 0, -0.043]); kit.box(g, 0.02, 0.06, 0.005, kit.mat("#b3201a", { basic: true }), [0, 0, -0.043]);
      kit.box(g, 0.1, 0.02, 0.03, kit.mat("#4a4a46"), [0, 0.07, 0]);
      break; }
    case "scrap_copper": {
      const m = kit.mat("#b8693a", { emissive: 0.14 });
      const r = kit.adopt(new THREE.IcosahedronGeometry(0.09, 0)); const mesh = new THREE.Mesh(r, m); mesh.scale.set(1.3, 0.8, 1); g.add(mesh);
      kit.cyl(g, 0.02, 0.03, 0.08, 5, kit.mat("#4aa38a", { emissive: 0.2 }), [0.06, 0.05, 0], [0.5, 0, 0.6]);
      break; }
    case "quartz_cluster": {
      const m = kit.mat("#bfe9ff", { emissive: 0.45, opacity: 0.88 });
      for (let i = 0; i < 6; i++) { const a = i * 1.05; kit.cone(g, 0.025 + (i % 2) * 0.01, 0.14 + (i % 3) * 0.04, 5, m, [Math.cos(a) * 0.04, 0.05 + (i % 3) * 0.015, Math.sin(a) * 0.04], [Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35]); }
      kit.cyl(g, 0.07, 0.09, 0.04, 6, kit.mat("#3a3a40"), [0, -0.02, 0]);
      break; }
    case "survey_compass": {
      kit.cyl(g, 0.055, 0.055, 0.025, 10, kit.mat("#c9a227", { emissive: 0.18 }), [0, 0, 0]);
      kit.cyl(g, 0.045, 0.045, 0.006, 10, kit.mat("#e8e2cc", { emissive: 0.4 }), [0, 0.014, 0]);
      const needle = kit.box(g, 0.008, 0.004, 0.07, kit.mat("#b3201a", { basic: true }), [0, 0.02, 0]);
      tick = (_d, t) => { needle.rotation.y = t * 0.4 + Math.sin(t * 3) * 0.3; };
      kit.cyl(g, 0.01, 0.01, 0.03, 6, kit.mat("#c9a227"), [0, 0, -0.07], [Math.PI / 2, 0, 0]);
      break; }
    case "mine_log": {
      kit.box(g, 0.16, 0.04, 0.22, kit.mat("#2a2420"), [0, 0, 0]);
      kit.box(g, 0.145, 0.034, 0.205, kit.mat("#d9cfb0", { emissive: 0.2 }), [0.004, 0, 0]);
      kit.box(g, 0.1, 0.004, 0.012, kit.mat("#050505", { basic: true }), [0, 0.022, -0.04]); kit.box(g, 0.08, 0.004, 0.012, kit.mat("#050505", { basic: true }), [0, 0.022, -0.01]);
      kit.box(g, 0.1, 0.004, 0.012, kit.mat("#050505", { basic: true }), [0, 0.022, 0.03]);
      break; }
    case "obsidian_eye": {
      kit.sph(g, 0.07, kit.mat("#0a0a0f", { emissive: 0.15 }), [0, 0, 0], 8, 6);
      const iris = kit.sph(g, 0.03, kit.mat("#d8281a", { basic: true }), [0, 0, -0.058], 6, 4);
      kit.box(g, 0.006, 0.05, 0.004, kit.mat("#000", { basic: true }), [0, 0, -0.088]);
      tick = (_d, t) => { iris.scale.setScalar(1 + Math.sin(t * 1.3) * 0.1); };
      break; }
    case "sledgehammer": {
      kit.cyl(g, 0.02, 0.024, 0.95, 6, wood, [0, 0, -0.3], [Math.PI / 2, 0, 0]);
      kit.box(g, 0.13, 0.12, 0.22, iron, [0, 0, -0.78]);
      kit.box(g, 0.15, 0.03, 0.04, steel, [0, 0.07, -0.78]);
      break; }
    case "blast_charge": {
      kit.cyl(g, 0.035, 0.035, 0.5, 8, iron, [0, 0, -0.25], [Math.PI / 2, 0, 0]);
      kit.cyl(g, 0.03, 0.03, 0.5, 8, iron, [0.04, 0, -0.25], [Math.PI / 2, 0, 0]);
      kit.box(g, 0.1, 0.1, 0.22, wood, [0.02, -0.03, 0.08]);
      muzzle = new THREE.Object3D(); muzzle.position.set(0.02, 0, -0.52); g.add(muzzle);
      break; }
    case "noise_maker": {
      kit.cyl(g, 0.06, 0.06, 0.1, 8, kit.mat("#8a8a6a"), [0, 0, 0]);
      kit.box(g, 0.02, 0.07, 0.02, kit.mat("#c03020", { basic: true }), [0, 0.08, 0]);
      kit.cyl(g, 0.012, 0.012, 0.05, 6, steel, [0.05, 0.07, 0]);
      break; }
    case "chalk_ward": {
      kit.box(g, 0.14, 0.04, 0.09, kit.mat("#e8e4d4", { emissive: 0.2 }), [0, 0, 0]);
      kit.box(g, 0.1, 0.012, 0.005, kit.mat("#5a5a58", { basic: true }), [0, 0.021, 0.02]);
      break; }
    case "smoke_flare": {
      kit.cyl(g, 0.022, 0.022, 0.3, 8, kit.mat("#8a2a1c", { emissive: 0.15 }), [0, 0, -0.1], [Math.PI / 2, 0, 0]);
      kit.cyl(g, 0.016, 0.016, 0.02, 8, kit.mat("#d8d0b0"), [0, 0, -0.26], [Math.PI / 2, 0, 0]);
      break; }
    case "battery": {
      kit.box(g, 0.07, 0.12, 0.05, kit.mat("#c8a838", { emissive: 0.2 }), [0, 0, 0]);
      kit.box(g, 0.03, 0.02, 0.03, steel, [0, 0.07, 0]);
      break; }
    case "gas_mask": {
      kit.sph(g, 0.09, kit.mat("#3d4540"), [0, 0, 0], 8, 6);
      kit.cyl(g, 0.035, 0.035, 0.06, 8, kit.mat("#2a2e2a"), [0, -0.04, -0.09], [Math.PI / 2, 0, 0]);
      kit.sph(g, 0.03, kit.mat("#a8c8d0", { emissive: 0.2 }), [-0.04, 0.03, -0.07], 6, 4); kit.sph(g, 0.03, kit.mat("#a8c8d0", { emissive: 0.2 }), [0.04, 0.03, -0.07], 6, 4);
      break; }
    case "key_rust": case "key_brass": {
      const km = kit.mat(itemId === "key_rust" ? "#9a4a28" : "#c09a38", { emissive: 0.25 });
      kit.cyl(g, 0.035, 0.035, 0.02, 8, km, [0, 0.07, 0], [Math.PI / 2, 0, 0]);
      kit.box(g, 0.015, 0.14, 0.015, km, [0, -0.02, 0]); kit.box(g, 0.04, 0.015, 0.015, km, [0.02, -0.07, 0]);
      break; }
    case "fuse": {
      kit.cyl(g, 0.025, 0.025, 0.12, 8, kit.mat("#c8d8e0", { emissive: 0.2, opacity: 0.6 }), [0, 0, 0]);
      kit.box(g, 0.01, 0.1, 0.01, kit.mat("#ff9a30", { basic: true }), [0, 0, 0]);
      kit.cyl(g, 0.03, 0.03, 0.015, 8, kit.mat("#8a6a30"), [0, 0.065, 0]); kit.cyl(g, 0.03, 0.03, 0.015, 8, kit.mat("#8a6a30"), [0, -0.065, 0]);
      break; }
    case "ore_chunk": {
      kit.sph(g, 0.07, kit.mat("#3a3630"), [0, 0, 0], 6, 4);
      for (const [x, y, z] of [[0.04, 0.03, -0.05], [-0.03, 0.04, -0.05], [0.0, -0.04, -0.06]] as const) kit.box(g, 0.02, 0.02, 0.02, kit.mat("#d58a52", { basic: true }), [x, y, z]);
      break; }
    case "gem_geode": {
      kit.sph(g, 0.08, kit.mat("#5d5a4c"), [0, 0, 0], 7, 5);
      kit.sph(g, 0.05, kit.mat("#a878d0", { emissive: 0.5 }), [0, 0, -0.04], 6, 4);
      break; }
    case "shrine_idol": {
      kit.sph(g, 0.04, kit.mat("#e8e4d4", { emissive: 0.25 }), [0, 0.1, 0], 6, 4);
      kit.cyl(g, 0.035, 0.06, 0.14, 6, kit.mat("#e8e4d4", { emissive: 0.25 }), [0, 0, 0]);
      kit.box(g, 0.012, 0.012, 0.004, kit.mat("#000", { basic: true }), [0, 0.1, -0.04]);
      break; }
    default: {
      kit.box(g, 0.1, 0.1, 0.1, kit.mat("#777777"));
    }
  }
  return {
    group: g, muzzle, update: (dt, t) => tick?.(dt, t),
    dispose() { g.removeFromParent(); kit.dispose(); },
  };
}

// ───────────────────────── ViewModel (FPS) ─────────────────────────
export type ViewAnim = "swing" | "charge" | "fire" | "use" | "equip" | "check";
export interface ViewUpdate { speed?: number; sprint?: boolean; crouch?: boolean; yawDelta?: number; pitchDelta?: number; lampOn?: boolean }

const HOLD: Record<string, { pos: Vec3; rot: Vec3; scale?: number }> = {
  pickaxe: { pos: [0.02, 0.02, -0.02], rot: [0.95, 0.12, 0.0] },
  shovel: { pos: [0.02, 0.0, -0.02], rot: [0.85, 0.1, 0.0] },
  flare_gun: { pos: [0, 0.02, -0.02], rot: [0.1, 0, 0] },
  rivet_gun: { pos: [0, 0.02, -0.02], rot: [0.08, 0, 0] },
  rusty_revolver: { pos: [0, 0.02, -0.02], rot: [0.12, 0, 0] },
  road_flare: { pos: [0, 0.03, -0.02], rot: [0.75, 0, 0] },
  rx_pills: { pos: [0, 0.05, -0.04], rot: [0, 0, 0] },
  pocket_watch: { pos: [0, 0.05, -0.04], rot: [-0.6, 0, 0] },
  med_kit: { pos: [0, 0.04, -0.08], rot: [0.3, 0, 0] },
  sledgehammer: { pos: [0.02, 0.0, -0.02], rot: [0.9, 0.1, 0.0] },
  blast_charge: { pos: [0, 0.02, -0.02], rot: [0.1, 0, 0] },
  smoke_flare: { pos: [0, 0.03, -0.02], rot: [0.75, 0, 0] },
  noise_maker: { pos: [0, 0.05, -0.04], rot: [0, 0, 0] },
  chalk_ward: { pos: [0, 0.05, -0.04], rot: [0.3, 0, 0] },
  battery: { pos: [0, 0.05, -0.04], rot: [0, 0, 0] },
  gas_mask: { pos: [0, 0.05, -0.05], rot: [0.2, 0, 0] },
};
const DUR: Record<string, number> = { swing: 0.42, charge: 0.6, fire: 0.28, use: 0.9, equip: 0.35, check: 1.5 };
const ease = (x: number) => x * x * (3 - 2 * x);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export class ViewModel {
  readonly group = new THREE.Group();
  private kit = new Kit(true);
  private rightRoot = new THREE.Group(); private leftRoot = new THREE.Group();
  private hand = new THREE.Group();
  private itemHolder = new THREE.Group();
  private item: ItemModel | null = null;
  private itemId: string | null = null;
  private charm = new THREE.Group();
  private chain!: THREE.Mesh;
  private charmV = new THREE.Vector3(); private charmP = new THREE.Vector3(); private prevAnchor = new THREE.Vector3();
  private anim: { kind: ViewAnim; t: number; dur: number; hold?: boolean } | null = null;
  /** settings: 0..1.5 multiplier for the walking bob of the held item */ bobScale = 1;
  private t = 0; private bob = 0; private sway = new THREE.Vector2(); private swayV = new THREE.Vector2();
  private sprintK = 0; private crouchK = 0;
  private wasHeld = false;
  private lastMuzzle = 0;
  private lampK = 1;

  constructor(cfg: CharacterConfig) {
    const k = this.kit, coat = col(cfg.coatColor, "#5a6b4a");
    const glove = [new THREE.Color("#7a5230"), new THREE.Color("#1a1a1c"), new THREE.Color("#b9b19b")][cfg.gloveStyle] ?? new THREE.Color("#7a5230");
    const mGlove = k.mat(glove, { emissive: 0.3 });
    const sleeveC = cfg.outerwear === 3 ? new THREE.Color("#2e3036") : cfg.outerwear === 1 ? coat.clone().multiplyScalar(0.8) : coat;
    const mSleeve = k.mat(sleeveC, { emissive: 0.3 }), mCuff = k.mat(coat.clone().multiplyScalar(0.55), { emissive: 0.3 });
    const buildArm = (root: THREE.Group, side: number) => {
      // forearm extends from lower-back to the hand at origin (-Z forward)
      const arm = new THREE.Group(); root.add(arm);
      k.box(arm, 0.1, 0.1, 0.42, mSleeve, [0, -0.02, 0.28], [0.12, 0, 0]);
      k.box(arm, 0.112, 0.112, 0.07, mCuff, [0, -0.005, 0.06], [0.12, 0, 0]);
      const hand = new THREE.Group(); hand.position.set(0, 0.005, 0); arm.add(hand);
      k.box(hand, 0.095, 0.05, 0.11, mGlove, [0, 0, -0.03]);
      for (let i = 0; i < 4; i++) k.box(hand, 0.022, 0.032, 0.075, mGlove, [-0.034 + i * 0.023, -0.004, -0.115], [side === 1 ? 0.35 : 0.25, 0, 0]);
      k.box(hand, 0.026, 0.03, 0.06, mGlove, [side * -0.06, 0.01, -0.055], [0, side * 0.6, 0]);
      return hand;
    };
    this.rightRoot.position.set(0.23, -0.27, -0.5);
    this.leftRoot.position.set(-0.26, -0.3, -0.48); this.leftRoot.rotation.set(0.05, 0.22, 0.05);
    const rh = buildArm(this.rightRoot, 1); buildArm(this.leftRoot, -1);
    rh.add(this.hand); this.hand.add(this.itemHolder);
    this.group.add(this.leftRoot, this.rightRoot);
    // charm
    const cm = k.mat("#d6b24a", { emissive: 0.4 });
    switch (cfg.charm) {
      case 0: k.cyl(this.charm, 0.03, 0.03, 0.008, 8, cm, [0, 0, 0], [Math.PI / 2, 0, 0]); break;
      case 1: k.box(this.charm, 0.035, 0.05, 0.035, k.mat("#c8bfae", { emissive: 0.35 }), [0, 0, 0]); k.sph(this.charm, 0.022, k.mat("#c8bfae", { emissive: 0.35 }), [0, -0.035, 0]); break;
      case 2: k.box(this.charm, 0.012, 0.06, 0.01, k.mat("#c9a227", { emissive: 0.45 })); k.box(this.charm, 0.04, 0.012, 0.01, k.mat("#c9a227", { emissive: 0.45 }), [0, 0.012, 0]); break;
      default: k.cyl(this.charm, 0.015, 0.015, 0.008, 6, cm, [0, 0.035, 0], [Math.PI / 2, 0, 0]); k.box(this.charm, 0.01, 0.06, 0.008, cm); k.box(this.charm, 0.03, 0.012, 0.008, cm, [0.012, -0.025, 0]);
    }
    this.chain = k.box(this.group, 0.006, 0.006, 1, k.mat("#8a8470", { emissive: 0.4 }));
    this.group.add(this.charm);
    this.charmP.set(0.2, -0.4, -0.45);
    this.setItem(null);
  }

  /** Hold item (null = bare hands). */
  setItem(id: string | null) {
    if (id === this.itemId && this.item) return;
    this.item?.dispose(); this.item = null; this.itemId = id;
    if (id) {
      this.item = buildItemModel(id, { overlay: true });
      this.itemHolder.add(this.item.group);
      const h = HOLD[id] ?? { pos: [0, 0.02, -0.04], rot: [0.3, 0, 0] };
      this.itemHolder.userData.base = h;
    }
    this.trigger("equip");
  }
  /** Play an animation. "charge" holds at wind-up until release(). */
  trigger(kind: ViewAnim) {
    const hold = kind === "charge";
    this.anim = { kind, t: 0, dur: DUR[kind] ?? 0.4, hold };
    if (kind === "fire" && this.item?.muzzle) { this.item.muzzle.visible = true; this.lastMuzzle = 0.06; this.item.muzzle.rotation.z = Math.random() * 3; }
  }
  /** Release a held charge into a heavy swing. */
  release() { if (this.anim?.kind === "charge") this.anim = { kind: "swing", t: 0.1, dur: 0.38 }; }

  update(dt: number, u: ViewUpdate = {}) {
    this.t += dt;
    const lampK = u.lampOn === false ? 0.38 : 1;
    this.lampK += (lampK - this.lampK) * Math.min(1, dt * 10); this.kit.setBrightness(this.lampK);
    const sp = u.speed ?? 0;
    this.sprintK += (((u.sprint && sp > 1) ? 1 : 0) - this.sprintK) * Math.min(1, dt * 8);
    this.crouchK += ((u.crouch ? 1 : 0) - this.crouchK) * Math.min(1, dt * 8);
    this.bob += dt * (sp * 2.0 + 0.0);
    const bobAmt = Math.min(1, sp / 3.2) * this.bobScale;
    // look sway spring
    this.swayV.x += (-(u.yawDelta ?? 0) * 6 - this.sway.x * 120 * dt) * 1.0 - this.swayV.x * 9 * dt;
    this.swayV.y += (-(u.pitchDelta ?? 0) * 6 - this.sway.y * 120 * dt) * 1.0 - this.swayV.y * 9 * dt;
    this.sway.x += this.swayV.x * dt; this.sway.y += this.swayV.y * dt;
    this.sway.clampScalar(-0.07, 0.07);
    this.group.position.set(this.sway.x * 0.5 + Math.cos(this.bob * 0.5) * 0.012 * bobAmt, this.sway.y * 0.5 + Math.abs(Math.sin(this.bob * 0.5)) * 0.016 * bobAmt - 0.03 * this.crouchK + Math.sin(this.t * 1.3) * 0.002, 0);
    this.group.rotation.set(-this.sway.y * 0.5 + this.sprintK * 0.25, this.sway.x * 0.6, this.sprintK * -0.15 + this.sway.x * 0.3);

    // item pose + animations
    const hp = this.itemHolder; const base = (hp.userData.base as { pos: Vec3; rot: Vec3 }) ?? { pos: [0, 0, 0], rot: [0, 0, 0] };
    const p = new THREE.Vector3(...base.pos), r = new THREE.Euler(base.rot[0], base.rot[1], base.rot[2]);
    const hOff = new THREE.Vector3(); const hRot = new THREE.Euler();
    if (this.sprintK > 0.01) { hOff.add(new THREE.Vector3(-0.04, -0.05, 0.0).multiplyScalar(this.sprintK)); hRot.x += 0.4 * this.sprintK; }
    const a = this.anim;
    const melee = this.itemId === "pickaxe" || this.itemId === "shovel";
    if (a) {
      a.t += dt;
      let u01 = clamp01(a.t / a.dur);
      if (a.hold) { // charge: ease into wind-up then tremble
        const w = ease(clamp01(a.t / a.dur));
        hOff.add(new THREE.Vector3(0.08 * w, 0.12 * w, 0.1 * w)); hRot.x += 0.9 * w; hRot.z -= 0.5 * w;
        if (a.t > a.dur) { hOff.x += Math.sin(this.t * 60) * 0.003; }
        u01 = 0.5;
      } else switch (a.kind) {
        case "swing": {
          const wind = ease(clamp01(u01 / 0.28)), strike = ease(clamp01((u01 - 0.28) / 0.27)), rec = ease(clamp01((u01 - 0.6) / 0.4));
          const w = wind * (1 - strike), s = strike * (1 - rec);
          if (melee) {
            hOff.add(new THREE.Vector3(0.1 * w - 0.22 * s, 0.1 * w - 0.12 * s, 0.08 * w - 0.2 * s));
            hRot.x += 0.8 * w - 1.55 * s; hRot.z += -0.5 * w + 0.9 * s; hRot.y += 0.3 * w - 0.7 * s;
          } else { hOff.z += -0.12 * Math.sin(u01 * Math.PI); hRot.x -= 0.3 * Math.sin(u01 * Math.PI); }
          break; }
        case "fire": {
          const k = Math.exp(-u01 * 7);
          hOff.z += 0.09 * k; hOff.y += 0.02 * k; hRot.x += 0.32 * k;
          break; }
        case "use": {
          const k = Math.sin(clamp01(u01) * Math.PI);
          hOff.add(new THREE.Vector3(-0.14 * k, 0.2 * k, 0.1 * k)); hRot.x -= 0.7 * k; hRot.y += 0.5 * k;
          if (this.itemId === "pocket_watch") { hOff.add(new THREE.Vector3(-0.1, 0.12, 0.08).multiplyScalar(k)); }
          break; }
        case "check": {
          const k = Math.sin(clamp01(u01) * Math.PI);
          hOff.add(new THREE.Vector3(-0.12 * k, 0.16 * k, 0.1 * k)); hRot.x -= 0.6 * k; hRot.z += 0.2 * k;
          break; }
        case "equip": {
          const k = 1 - ease(u01);
          hOff.y -= 0.35 * k; hOff.z += 0.1 * k; hRot.x += 0.8 * k;
          break; }
      }
      if (!a.hold && a.t >= a.dur) this.anim = null;
    }
    hp.position.copy(p).add(hOff); hp.rotation.set(r.x + hRot.x, r.y + hRot.y, r.z + hRot.z);
    if (this.item) {
      this.item.update(dt, this.t);
      if (this.item.muzzle && this.lastMuzzle > 0) { this.lastMuzzle -= dt; if (this.lastMuzzle <= 0) this.item.muzzle.visible = false; }
    }
    this.wasHeld = !!a?.hold;

    // wrist charm spring (camera space)
    this.group.updateMatrix();
    const anchor = new THREE.Vector3(0.24, -0.3, -0.42).add(hOff).add(new THREE.Vector3(this.group.position.x, this.group.position.y, 0));
    const target = anchor.clone().add(new THREE.Vector3(0.0, -0.17 - this.crouchK * 0.01, 0.03));
    const dtc = Math.min(dt, 0.033);
    const accel = target.clone().sub(this.charmP).multiplyScalar(140).sub(this.charmV.clone().multiplyScalar(7.5));
    accel.add(new THREE.Vector3(-(u.yawDelta ?? 0) * 90, (u.pitchDelta ?? 0) * 90, 0));
    accel.add(new THREE.Vector3(0, 0, anchor.clone().sub(this.prevAnchor).z * -400));
    this.charmV.addScaledVector(accel, dtc); this.charmP.addScaledVector(this.charmV, dtc);
    this.prevAnchor.copy(anchor);
    // keep the chain at its natural length
    const dv = this.charmP.clone().sub(anchor); const L = dv.length();
    if (L > 0.22) this.charmP.copy(anchor).addScaledVector(dv, 0.22 / L);
    this.charm.position.copy(this.charmP); this.charm.rotation.z = Math.atan2(dv.x, -dv.y) * 0.6; this.charm.rotation.x = Math.sin(this.t * 2) * 0.1;
    const mid = anchor.clone().add(this.charmP).multiplyScalar(0.5);
    this.chain.position.copy(mid);
    this.chain.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dv.length() > 1e-4 ? dv.clone().normalize() : new THREE.Vector3(0, -1, 0));
    this.chain.scale.set(1, 1, Math.max(0.001, dv.length() * 0.95));
  }

  dispose() {
    this.item?.dispose(); this.item = null;
    this.group.removeFromParent();
    this.kit.dispose();
  }
}

// ───────────────────────── MirrorRig ─────────────────────────
interface Proxy { root: THREE.Object3D; pairs: Array<[THREE.Object3D, THREE.Object3D]>; plane: MirrorPlane }
const _R = new THREE.Matrix4();
function reflection(p: Vec3, n: Vec3): THREE.Matrix4 {
  const d = p[0] * n[0] + p[1] * n[1] + p[2] * n[2];
  return _R.set(
    1 - 2 * n[0] * n[0], -2 * n[0] * n[1], -2 * n[0] * n[2], 2 * d * n[0],
    -2 * n[0] * n[1], 1 - 2 * n[1] * n[1], -2 * n[1] * n[2], 2 * d * n[1],
    -2 * n[0] * n[2], -2 * n[1] * n[2], 1 - 2 * n[2] * n[2], 2 * d * n[2],
    0, 0, 0, 1,
  );
}
function parallel(a: THREE.Object3D, b: THREE.Object3D, out: Array<[THREE.Object3D, THREE.Object3D]>) {
  out.push([a, b]);
  for (let i = 0; i < a.children.length; i++) parallel(a.children[i]!, b.children[i]!, out);
}

/**
 * Cheap planar reflections: mirrored clones (shared geometry/materials) of tracked objects, flipped through the plane.
 * Water puddles (Seepage) and the Freight Elevator mirror. Call update() after avatars have updated, before render.
 * Track the local player's Avatar with { hideSource: true } to see your own body reflected without a first-person body.
 */
export class MirrorRig {
  readonly root = new THREE.Group();
  private planes: MirrorPlane[] = [];
  private tracked = new Map<THREE.Object3D, { proxies: Proxy[]; hideSource: boolean }>();
  constructor(scene: THREE.Scene) { this.root.name = "mirrorRig"; scene.add(this.root); }
  setPlanes(planes: MirrorPlane[]) {
    this.clearProxies(); this.planes = planes;
  }
  track(src: THREE.Object3D, opts: { hideSource?: boolean } = {}) { this.tracked.set(src, { proxies: [], hideSource: !!opts.hideSource }); }
  untrack(src: THREE.Object3D) { const t = this.tracked.get(src); if (!t) return; t.proxies.forEach((p) => p.root.removeFromParent()); this.tracked.delete(src); }
  private clearProxies() { for (const t of this.tracked.values()) { t.proxies.forEach((p) => p.root.removeFromParent()); t.proxies = []; } }
  update() {
    const wp = new THREE.Vector3();
    for (const [src, t] of [...this.tracked]) {
      if (!src.parent) { this.untrack(src); continue; } // disposed avatars drop out automatically
      src.updateWorldMatrix(true, false);
      wp.setFromMatrixPosition(src.matrixWorld);
      if (t.proxies.length !== this.planes.length) {
        t.proxies.forEach((p) => p.root.removeFromParent()); t.proxies = [];
        for (const plane of this.planes) {
          const prevVis = src.visible; src.visible = true;
          const root = src.clone(true);
          src.visible = prevVis;
          root.matrixAutoUpdate = false; root.visible = false;
          const pairs: Array<[THREE.Object3D, THREE.Object3D]> = []; parallel(src, root, pairs);
          this.root.add(root); t.proxies.push({ root, pairs, plane });
        }
      }
      if (t.hideSource) src.visible = false;
      for (const px of t.proxies) {
        const pl = px.plane, r = pl.region;
        const inside = wp.x >= r.minX && wp.x <= r.maxX && wp.z >= r.minZ && wp.z <= r.maxZ;
        const front = (wp.x - pl.point[0]) * pl.normal[0] + (wp.y - pl.point[1]) * pl.normal[1] + (wp.z - pl.point[2]) * pl.normal[2] > -0.5;
        px.root.visible = inside && front;
        if (!px.root.visible) continue;
        for (let i = 1; i < px.pairs.length; i++) { const [a, b] = px.pairs[i]!; b.position.copy(a.position); b.quaternion.copy(a.quaternion); b.scale.copy(a.scale); b.visible = a.visible; if ((a as THREE.Mesh).isMesh) { (b as THREE.Mesh).material = (a as THREE.Mesh).material; } }
        px.root.matrix.copy(reflection(pl.point, pl.normal)).multiply(src.matrixWorld);
        px.root.matrixWorldNeedsUpdate = true;
      }
    }
  }
  dispose() { this.clearProxies(); this.tracked.clear(); this.root.removeFromParent(); }
}
