import * as THREE from "three";
import { ITEMS, type CharacterConfig, type Vec3 } from "@stratum/shared";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { applyPS1 } from "../engine/renderer";
import { dressAvatar, gloveColor, sleeveInfo, col as colA, type DressResult, type Sway } from "./avatarParts";
import type { MirrorPlane } from "./meshBuilder";
import { addNewWeaponParts } from "./newWeaponModels";
import { FEEL } from "../game/weaponFeel";
import { buildArm } from "./vmHands";
import { bakeLight, grimeTexture, MuzzleFx } from "./vmSurface";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { bodyLight, lampGlint, type FriendLook } from "./friendLook";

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


/** Characters are bright flat colours: under the headlamp they clip to a pale silhouette. Roll strong light off so faces keep their shading. */
function softenLamp(m: THREE.Material) {
  const prev = m.onBeforeCompile.bind(m), ps1 = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `{
      vec3 lw = vec3(0.299, 0.587, 0.114);
      float lit = dot(outgoingLight, lw) / max(dot(diffuseColor.rgb, lw), 0.02);
      outgoingLight *= 1.0 / (1.0 + 0.9 * max(lit - 0.3, 0.0));
    }
    #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => ps1 + "|softLamp";
}

// ───────────────────────── Kit: owned resources ─────────────────────────
/** Cloth and leather never go below a dark charcoal: a black coat still has to read as a coat in a mine. */
const COAT_FLOOR = new THREE.Color(0x45464e);
export function liftBlack(c: THREE.Color): THREE.Color {
  const lum = (k: THREE.Color) => 0.2126 * k.r + 0.7152 * k.g + 0.0722 * k.b;
  const l = lum(c), floor = lum(COAT_FLOOR);
  return l >= floor ? c : c.lerp(COAT_FLOOR, 1 - l / floor);
}

export class Kit {
  /** when true (non-overlay only) primitives are baked + merged per (parent, material) on flush(): fewer draw calls. */
  batch = false;
  private buckets = new Map<string, { parent: THREE.Object3D; mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  geos: THREE.BufferGeometry[] = [];
  mats = new Map<string, THREE.Material>();
  texs: THREE.Texture[] = [];
  order = 0;
  constructor(public overlay = false, public ps1 = true) {}
  mat(color: THREE.ColorRepresentation, o: { emissive?: number; basic?: boolean; opacity?: number; additive?: boolean; map?: THREE.Texture } = {}): THREE.Material {
    const c = new THREE.Color(color);
    if (!o.basic && !o.additive) liftBlack(c);
    const key = `${c.getHexString()}|${o.emissive ?? 0.06}|${o.basic ? 1 : 0}|${o.opacity ?? 1}|${o.additive ? 1 : 0}|${o.map ? o.map.id : 0}`;
    let m = this.mats.get(key);
    if (m) return m;
    const transparent = (o.opacity ?? 1) < 1 || !!o.additive;
    // Viewmodel materials are depth-tested like everything else (the see-through-hands root cause was depthTest:false + renderOrder
    // soup): opaque parts write depth so glove/fingers/forearm/item occlude each other per pixel; only glass/glow parts skip the write.
    const common = { depthTest: true, transparent, opacity: o.opacity ?? 1, blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: !transparent, ...(this.overlay ? { fog: false } : {}), ...(o.map ? { map: o.map } : {}) };
    if (this.overlay && !o.basic) {
      // viewmodel: unlit + baked per-face shading (the headlamp sits centimetres away and would blow out Lambert)
      m = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(1.15 * (1.0 + (o.emissive ?? 0.1))), vertexColors: true, map: o.map ?? (transparent ? null : grimeTexture()), ...common });
      m.userData.base = (m as THREE.MeshBasicMaterial).color.clone();
    } else if (o.basic) {
      m = new THREE.MeshBasicMaterial({ color: c, ...common });
    } else {
      m = new THREE.MeshLambertMaterial({ color: c, emissive: c.clone().multiplyScalar(o.emissive ?? 0.07), ...common });
      if (this.ps1) applyPS1(m, { breathe: false });
      softenLamp(m);
    }
    this.mats.set(key, m);
    return m;
  }
  /** viewmodel brightness (headlamp on/off) */
  setBrightness(k: number) { this.mats.forEach((m) => { const b = m.userData.base as THREE.Color | undefined; if (b) (m as THREE.MeshBasicMaterial).color.copy(b).multiplyScalar(k); }); }
  private add(g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, p: Vec3, r: Vec3): THREE.Mesh {
    if (this.batch && !this.overlay) {
      // miners' clothes and gear get soft edges, so a teammate reads as a person and not a stack of crates
      const dim = g.type === "BoxGeometry" ? (g as THREE.BoxGeometry).parameters : null;
      if (dim && Math.min(dim.width, dim.height, dim.depth) > 0.045) { g.dispose(); g = new RoundedBoxGeometry(dim.width, dim.height, dim.depth, 1, Math.min(dim.width, dim.height, dim.depth) * 0.26); }
      if (g.index) { const flat = g.toNonIndexed(); g.dispose(); g = flat; }
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(1, 1, 1)));
      const key = `${parent.uuid}|${m.uuid}`;
      let b = this.buckets.get(key); if (!b) this.buckets.set(key, (b = { parent, mat: m, geos: [] }));
      b.geos.push(g);
      return undefined as unknown as THREE.Mesh;
    }
    this.geos.push(g);
    if (this.overlay) bakeLight(g);
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...p); mesh.rotation.set(...r);
    // opaque overlay parts rely on the depth buffer; only transparent/additive parts (glass, glows, muzzle flash) are ordered, after all opaque
    if (this.overlay && m.transparent) mesh.renderOrder = 200 + this.order++;
    parent.add(mesh);
    return mesh;
  }
  box(parent: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0]) {
    // held items are inches from the lens: chamfer their edges so they catch light instead of reading as crates
    const thin = Math.min(w, h, d), g = this.overlay && thin > 0.009 ? new RoundedBoxGeometry(w, h, d, 1, thin * 0.24) : new THREE.BoxGeometry(w, h, d);
    return this.add(g, m, parent, p, r);
  }
  cyl(parent: THREE.Object3D, rt: number, rb: number, h: number, seg: number, m: THREE.Material, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0]) { return this.add(new THREE.CylinderGeometry(rt, rb, h, (this.overlay || this.batch) && seg >= 5 ? seg * 2 : seg), m, parent, p, r); }
  /** Bake and merge many geometries (already positioned) into one mesh: detailed viewmodel parts for one draw call each. */
  merged(parent: THREE.Object3D, m: THREE.Material, geos: THREE.BufferGeometry[], fade?: (p: THREE.Vector3) => number) {
    const flat = geos.map((g) => (g.index ? g.toNonIndexed() : g));
    flat.forEach((g) => bakeLight(g, fade));
    const out = mergeGeometries(flat, false)!;
    new Set([...geos, ...flat]).forEach((g) => g.dispose());
    this.geos.push(out);
    const mesh = new THREE.Mesh(out, m); parent.add(mesh);
    return mesh;
  }
  sph(parent: THREE.Object3D, rad: number, m: THREE.Material, p: Vec3 = [0, 0, 0], ws = 6, hs = 4, part?: [number, number]) {
    if (this.batch && !this.overlay) { ws *= 2; hs *= 2; } // worn and carried gear reads round up close in the lobby
    return this.add(part ? new THREE.SphereGeometry(rad, ws, hs, 0, Math.PI * 2, part[0], part[1]) : new THREE.SphereGeometry(rad, ws, hs), m, parent, p, [0, 0, 0]);
  }
  cone(parent: THREE.Object3D, rad: number, h: number, seg: number, m: THREE.Material, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0]) { return this.add(new THREE.ConeGeometry(rad, h, seg), m, parent, p, r); }
  torus(parent: THREE.Object3D, rad: number, tube: number, m: THREE.Material, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0], seg = 8) { return this.add(new THREE.TorusGeometry(rad, tube, 4, seg), m, parent, p, r); }
  /** merge everything queued while `batch` was on into one mesh per (parent, material). */
  flush() {
    for (const b of this.buckets.values()) {
      const g = b.geos.length === 1 ? b.geos[0]! : mergeGeometries(b.geos, false);
      if (b.geos.length > 1) b.geos.forEach((x) => x.dispose());
      if (!g) continue;
      this.geos.push(g); b.parent.add(new THREE.Mesh(g, b.mat));
    }
    this.buckets.clear();
  }
  adopt(g: THREE.BufferGeometry) { this.geos.push(g); return g; }
  /** add an arbitrary geometry through the same path as box/cyl (so overlay materials get their baked vertex colours). */
  geo(parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, p: Vec3 = [0, 0, 0], r: Vec3 = [0, 0, 0]) { return this.add(g, m, parent, p, r); }
  dispose() {
    this.geos.forEach((g) => g.dispose()); this.mats.forEach((m) => m.dispose()); this.texs.forEach((t) => t.dispose());
    this.geos = []; this.mats.clear(); this.texs = [];
  }
}

// ───────────────────────── Avatar ─────────────────────────
const DOWN_GLINT = new THREE.Color("#ff4a30");
let glintTex: THREE.Texture | null = null;
/** soft round dot, shared by every lamp glint */
function glintTexture(): THREE.Texture {
  if (glintTex) return glintTex;
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - 15.5, y - 15.5) / 15.5, a = d < 0.25 ? 1 : Math.max(0, 1 - (d - 0.25) / 0.75) ** 2;
    data.set([255, 255, 255, Math.round(255 * a)], (y * n + x) * 4);
  }
  glintTex = new THREE.DataTexture(data, n, n); glintTex.magFilter = glintTex.minFilter = THREE.LinearFilter; glintTex.needsUpdate = true;
  return glintTex;
}
export interface AvatarState {
  pos: Vec3; yaw: number; pitch: number;
  headlamp: boolean; crouch: boolean;
  /** raise the right arm holding the item set with Avatar.setHeld (creator pose) */
  hold?: boolean;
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
  private kit: Kit;
  private body = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private swayers: Sway[] = [];
  private handAnchor!: THREE.Group;
  private blinkMat?: THREE.MeshBasicMaterial;
  private held: ItemModel | null = null;
  private heldItemId: string | null = null;
  private holdK = 0;
  private idleT = 0;
  private act_: { kind: "swing" | "fire"; t: number } | null = null;
  private armL = new THREE.Group(); private armR = new THREE.Group();
  private legL = new THREE.Group(); private legR = new THREE.Group();
  private beam!: THREE.Mesh;
  private lampMat!: THREE.MeshBasicMaterial;
  private beamMat!: THREE.MeshBasicMaterial;
  private eyes: THREE.Mesh[] = [];
  private lampBase = new THREE.Color();
  private glint: THREE.Sprite | null = null;
  private lastFriendK = -1;
  private lampAt: Vec3 = [0, 0.3, -0.14];
  private lampOn = false;
  private down = false;
  private prev: Vec3 | null = null;
  private speed = 0;
  private phase = 0;
  private crouchK = 0;
  private downK = 0;
  private t = 0;
  private lastStep = -1;
  private build: number;

  constructor(cfg: CharacterConfig, opts: { beam?: boolean; ps1?: boolean } = {}) {
    this.config = cfg;
    this.kit = new Kit(false, opts.ps1 ?? true);
    this.build = [0.9, 1, 1.16][cfg.bodyBuild] ?? 1;
    this.group.add(this.body);
    this.buildParts(opts.beam ?? true);
  }

  private buildParts(withBeam: boolean) {
    const c = this.config;
    const torso = this.torso;
    torso.position.y = 0.92; this.body.add(torso);
    this.body.add(this.legL, this.legR);
    torso.add(this.armL, this.armR, this.head);
    this.head.position.set(0, 0.78, 0);
    const r: DressResult = dressAvatar({ kit: this.kit, torso, head: this.head, armL: this.armL, armR: this.armR, legL: this.legL, legR: this.legR, b: this.build, withBeam }, c);
    this.eyes = r.eyes; this.lampMat = r.lampMat; this.lampBase.copy(r.lampBase); this.swayers = r.sway; this.handAnchor = r.hand; this.blinkMat = r.blink;
    const lampPos = r.lampPos; this.lampAt = lampPos;
    const wd = [0.88, 0.94, 1, 1.07, 1.15][c.wd ?? 2] ?? 1, ht = [0.9, 0.95, 1, 1.05, 1.1][c.ht ?? 2] ?? 1;
    this.body.scale.set(wd, ht, wd);
    // beam cone along -Z from the lamp
    if (withBeam) {
      const geo = this.kit.adopt(new THREE.ConeGeometry(1.2, 6.5, 10, 1, true));
      geo.translate(0, -3.25, 0); geo.rotateX(Math.PI / 2); // apex at origin, opens toward -Z
      // fade to black at the open end: a flat additive base disc quantises to a visible grey plate in the dark dither pass
      const pos = geo.attributes.position!, col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) { const k = Math.max(0, 1 - Math.abs(pos.getZ(i)) / 6.5); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k; }
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      this.beamMat = new THREE.MeshBasicMaterial({ color: this.lampBase, vertexColors: true, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      // fade where the cone is seen edge-on, so a friend's beam is a soft haze and not a flat band with ruled edges
      this.beamMat.onBeforeCompile = (sh) => {
        sh.vertexShader = "varying float vEdge;\n" + sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n  vEdge = abs(dot(normalize(normalMatrix * normal), normalize(-mvPosition.xyz)));");
        sh.fragmentShader = "varying float vEdge;\n" + sh.fragmentShader.replace("#include <opaque_fragment>", "#include <opaque_fragment>\n  gl_FragColor.a *= vEdge * vEdge;");
      };
      this.beamMat.customProgramCacheKey = () => "softbeam";
      this.beam = new THREE.Mesh(geo, this.beamMat); this.beam.position.set(lampPos[0], lampPos[1], lampPos[2] - 0.05);
      this.beam.rotation.x = 0; this.beam.renderOrder = 5; this.beam.frustumCulled = false;
      this.head.add(this.beam);
    }
    this.group.add(this.body);
    this.update(0, { pos: [0, 0, 0], yaw: 0, pitch: 0, headlamp: true, crouch: false, state: "alive" });
  }

  /** Play a one-off action on top of the walk cycle. */
  act(kind: "swing" | "fire") { this.act_ = { kind, t: 0 }; }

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
    // idle breathing + hold pose + accessory sway (cheap: a few rotations)
    this.idleT += dt;
    const idle = (1 - Math.min(1, this.speed / 1.2)) * (1 - this.downK);
    this.holdK += ((s.hold && this.held && !down ? 1 : 0) - this.holdK) * Math.min(1, dt * 9);
    this.torso.scale.y = 1 + Math.sin(this.idleT * 1.9) * 0.012 * idle;
    this.torso.rotation.z = Math.sin(this.idleT * 0.7) * 0.015 * idle;
    this.armL.rotation.z = -0.03 - Math.sin(this.idleT * 1.9) * 0.02 * idle;
    this.armR.rotation.z = 0.03 + Math.sin(this.idleT * 1.9) * 0.02 * idle;
    if (this.holdK > 0.01) {
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, 1.05 + Math.sin(this.idleT * 1.4) * 0.03, this.holdK);
      this.armR.rotation.z = THREE.MathUtils.lerp(this.armR.rotation.z, -0.14, this.holdK);
      const twoHand = this.heldItemId === "sledgehammer" || this.heldItemId === "blast_charge";
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, twoHand ? 0.85 : 0.25, this.holdK * 0.7);
      if (twoHand) this.armL.rotation.z = THREE.MathUtils.lerp(this.armL.rotation.z, 0.22, this.holdK);
    }
    // a swing or a shot, so teammates are seen to fight: wind up and chop, or level the gun and kick
    if (this.act_) {
      const a = this.act_, dur = a.kind === "swing" ? 0.45 : 0.35;
      a.t += dt;
      const u = Math.min(1, a.t / dur);
      if (down || u >= 1) this.act_ = null;
      else if (a.kind === "swing") {
        const wind = Math.min(1, u / 0.3), strike = THREE.MathUtils.clamp((u - 0.3) / 0.25, 0, 1), rec = THREE.MathUtils.clamp((u - 0.65) / 0.35, 0, 1);
        const k = wind * (1 - rec);
        this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, 2.5 - 1.9 * strike, k);
        this.torso.rotation.y = (-0.3 + 0.65 * strike) * k;
      } else {
        const k = Math.sin(Math.min(1, u * 1.15) * Math.PI) ** 0.4;
        this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, 1.5 + 0.35 * Math.exp(-u * 9), k);
        this.torso.rotation.y = 0;
      }
    } else this.torso.rotation.y = 0;
    this.held?.update(dt, this.t);
    for (const w of this.swayers) { const v = Math.sin(this.idleT * w.speed + w.ph) * w.amp + this.speed * 0.04 * Math.sin(this.phase * 2 + w.ph); if (w.axis === "x") w.o.rotation.x = v; else w.o.rotation.z = v; }
    if (this.blinkMat) this.blinkMat.color.setRGB(Math.sin(this.idleT * 5) > 0.55 ? 1 : 0.15, 0.1, 0.05);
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
    this.lampOn = on; this.down = s.state === "down";
    let k = on ? 1 : 0.08;
    if (dist > 0.2 && Math.sin(this.t * 31) * Math.sin(this.t * 7.3) > 0.55) k *= 0.2;
    this.lampMat.color.copy(this.lampBase).lerp(DISTORT_TINT, Math.min(1, dist * 1.3)).multiplyScalar(0.3 + 0.7 * k);
    if (this.beam) { this.beam.visible = on; this.beamMat.opacity = 0.035 * (k > 0.5 ? 1 : 0.2); this.beamMat.color.copy(this.lampBase).lerp(DISTORT_TINT, Math.min(1, dist * 1.3)); }
    // headlamp points where the head looks; beam is a child of head so it follows pitch
  }

  /**
   * How another miner reads from `distM` away (not used for your own body, the hub or the creator): the body darkens with range
   * and the helmet lamp shows as a glint; a downed miner keeps full colour under a pulsing red one. Call after update().
   */
  setFriendLook(distM: number, o: Pick<FriendLook, "highVis"> = {}) {
    const look = { down: this.down, highVis: o.highVis };
    const k = bodyLight(distM, look);
    if (Math.abs(k - this.lastFriendK) >= 0.005) {
      this.lastFriendK = k;
      this.body.traverse((obj) => {
        const m = (obj as THREE.Mesh).material as (THREE.MeshLambertMaterial | THREE.MeshBasicMaterial) | undefined;
        if (!(obj as THREE.Mesh).isMesh || !m || Array.isArray(m) || m === this.lampMat || m === this.beamMat || m === this.blinkMat) return;
        const base = (m.userData.friendBase ??= { c: m.color.clone(), e: (m as THREE.MeshLambertMaterial).emissive?.clone() }) as { c: THREE.Color; e?: THREE.Color };
        m.color.copy(base.c).multiplyScalar(k);
        if (base.e) (m as THREE.MeshLambertMaterial).emissive.copy(base.e).multiplyScalar(k);
      });
    }
    if (!this.glint) {
      this.glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTexture(), fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.glint.name = "lampGlint"; this.glint.position.set(this.lampAt[0], this.lampAt[1], this.lampAt[2] - 0.08); this.head.add(this.glint);
    }
    const a = this.lampOn || this.down ? lampGlint(distM, look) : 0;
    this.glint.visible = a > 0.01;
    this.glint.material.color.copy(this.down ? DOWN_GLINT : this.lampBase);
    this.glint.material.opacity = a * (this.down ? 0.7 + 0.3 * Math.sin(this.t * 6) : 1);
    // bigger than the dust motes so it reads as a person, and bigger again when they are down
    this.glint.scale.setScalar((0.5 + Math.min(0.5, Math.max(0, distM - 8) * 0.05)) * (this.down ? 1.6 : 1));
  }

  /** Put an item in the right hand (shown when `hold` is set in update). null clears it. Safe to call every frame. */
  setHeld(id: string | null) {
    const next = id || null;
    if (next === this.heldItemId) return;
    this.held?.group.removeFromParent(); this.held?.dispose(); this.held = null;
    this.heldItemId = next;
    if (next) {
      const m = buildItemModel(next); this.held = m;
      const cat = ITEMS[next]?.category;
      if (cat === "melee") { m.group.rotation.set(-0.32, 0, 0); m.group.position.set(0, 0.07, 0.22); /* haft through the palm */ m.group.scale.setScalar(0.92); }
      else if (cat === "ranged") { m.group.rotation.set(-1.05, 0, 0); m.group.position.set(0, -0.04, 0.04); m.group.scale.setScalar(1.0); }
      else if (next === "road_flare" || next === "smoke_flare") { m.group.rotation.set(-0.55, 0, 0); m.group.position.set(0, -0.02, 0.06); m.group.scale.setScalar(1.0); }
      else { m.group.rotation.set(-1.05, 0, 0); m.group.position.set(0, -0.04, -0.04); m.group.scale.setScalar(1.1); }
      this.handAnchor.add(m.group);
    }
    this.lastFriendK = -1;
    this.group.userData.mirrorVer = ((this.group.userData.mirrorVer as number | undefined) ?? 0) + 1;
  }
  get heldId(): string | null { return this.heldItemId; }

  /** Reflection helper: world matrix source for MirrorRig. */
  get object(): THREE.Object3D { return this.group; }

  dispose() {
    this.group.removeFromParent();
    this.held?.dispose(); this.held = null;
    this.kit.dispose();
    this.glint?.material.dispose(); this.glint = null;
    this.lampMat.dispose(); this.beamMat?.dispose(); this.blinkMat?.dispose();
  }
}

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
    case "rivet_gun": case "rivet_gun_plus": {
      const plus = itemId === "rivet_gun_plus";
      kit.box(g, 0.08, 0.1, 0.3, kit.mat(plus ? "#6b5a3e" : "#5f6b52"), [0, 0.02, -0.1]);
      kit.cyl(g, plus ? 0.027 : 0.02, plus ? 0.027 : 0.02, plus ? 0.2 : 0.16, 6, plus ? kit.mat("#a8aab0") : steel, [0, 0.03, plus ? -0.33 : -0.31], [Math.PI / 2, 0, 0]);
      if (plus) kit.box(g, 0.1, 0.03, 0.12, kit.mat("#8a3a22"), [0, 0.085, -0.04]);
      kit.box(g, 0.045, 0.13, 0.06, iron, [0, -0.09, 0.02], [0.2, 0, 0]);
      kit.cyl(g, 0.012, 0.012, 0.3, 5, kit.mat("#222"), [0.05, 0.0, 0.12], [0.3, 0.2, 0]);
      kit.box(g, 0.03, 0.05, 0.08, kit.mat("#b58a12"), [0, 0.095, -0.1]);
      muzzle = flash(); muzzle.position.set(0, 0.03, plus ? -0.46 : -0.42); g.add(muzzle);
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
      const mesh = kit.geo(g, new THREE.IcosahedronGeometry(0.09, 0), m); mesh.scale.set(1.3, 0.8, 1);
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
      kit.box(g, 0.16, 0.04, 0.22, kit.mat("#4a3a2c", { emissive: 0.2 }), [0, 0, 0]);
      kit.box(g, 0.145, 0.046, 0.205, kit.mat("#d9cfb0", { emissive: 0.2 }), [0.004, 0, 0]);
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
      kit.sph(g, 0.07, kit.mat("#5c564a", { emissive: 0.25 }), [0, 0, 0], 6, 4);
      for (const [x, y, z] of [[0.04, 0.03, -0.05], [-0.03, 0.04, -0.05], [0.0, -0.04, -0.06]] as const) kit.box(g, 0.02, 0.02, 0.02, kit.mat("#d58a52", { basic: true }), [x, y, z]);
      break; }
    case "gem_geode": {
      kit.sph(g, 0.08, kit.mat("#7c7864", { emissive: 0.2 }), [0, 0, 0], 7, 5);
      kit.sph(g, 0.05, kit.mat("#a878d0", { emissive: 0.5 }), [0, 0, -0.04], 6, 4);
      break; }
    case "shrine_idol": {
      kit.sph(g, 0.04, kit.mat("#e8e4d4", { emissive: 0.25 }), [0, 0.1, 0], 6, 4);
      kit.cyl(g, 0.035, 0.06, 0.14, 6, kit.mat("#e8e4d4", { emissive: 0.25 }), [0, 0, 0]);
      kit.box(g, 0.012, 0.012, 0.004, kit.mat("#000", { basic: true }), [0, 0.1, -0.04]);
      break; }
    default: {
      const extra = addNewWeaponParts(itemId, kit, g);
      if (extra) { muzzle = extra.muzzle; tick = extra.tick; }
      else kit.box(g, 0.1, 0.1, 0.1, kit.mat("#777777"));
    }
  }
  return {
    group: g, muzzle, update: (dt, t) => tick?.(dt, t),
    dispose() { g.removeFromParent(); kit.dispose(); },
  };
}

// ───────────────────────── ViewModel (FPS) ─────────────────────────
export type ViewAnim = "swing" | "charge" | "fire" | "use" | "equip" | "check" | "hurt" | "dry";
export interface ViewUpdate { speed?: number; sprint?: boolean; crouch?: boolean; down?: boolean; yawDelta?: number; pitchDelta?: number; lampOn?: boolean }

/**
 * Grip = how an item sits in the glove(s). `at` is the point of the item model that sits in the right fist, `pos`/`rot`/`scale`
 * place that point in hand space (fist centre is (0,0,-0.03), -Z = fingers), `two` is where the LEFT hand holds the item
 * (item space; absent = one-handed), `lq` how much the left forearm aligns with the item (0..1), `root` shifts the whole right arm.
 */
interface Grip { at: Vec3; pos: Vec3; rot: Vec3; scale?: number; two?: Vec3; lq?: number; root?: Vec3 }
const FIST: Vec3 = [0, 0, -0.03];
const PI = Math.PI;
const GRIPS: Record<string, Grip> = {
  pickaxe: { at: [0, 0, -0.12], pos: [0.01, -0.01, -0.04], rot: [0.52, -0.32, -0.14], scale: 0.86, root: [0.0, 0.02, 0] },
  shovel: { at: [0, 0, -0.08], pos: [0.01, -0.02, -0.04], rot: [0.48, -0.26, -0.12], scale: 0.84, root: [0.0, 0.0, 0] },
  sledgehammer: { at: [0, 0, -0.06], pos: [0.01, -0.01, -0.04], rot: [0.54, -0.34, -0.14], scale: 0.86, two: [0, 0, -0.26], lq: 0.25, root: [0.0, 0.0, 0] },
  flare_gun: { at: [0, -0.06, 0.01], pos: [0, 0.02, -0.04], rot: [0.06, 0.14, -0.04], scale: 1.15 },
  rivet_gun: { at: [0, -0.09, 0.03], pos: [0, 0.01, -0.04], rot: [0.05, 0.12, -0.04], scale: 1.12 },
  rivet_gun_plus: { at: [0, -0.09, 0.03], pos: [0, 0.01, -0.04], rot: [0.05, 0.12, -0.04], scale: 1.12 },
  rusty_revolver: { at: [0, -0.05, 0.05], pos: [0, 0.03, -0.04], rot: [0.06, 0.18, -0.05], scale: 1.38 },
  blast_charge: { at: [0.02, -0.03, 0.08], pos: [0, 0.03, -0.04], rot: [0.06, 0.18, -0.04], scale: 1.12, two: [0.02, -0.04, -0.26], lq: 0.25, root: [0.02, 0.02, 0] },
  nail_gun: { at: [0, -0.09, 0.02], pos: [0, 0.01, -0.04], rot: [0.05, 0.12, -0.04], scale: 1.05 },
  rebar_crossbow: { at: [0, -0.07, 0.03], pos: [0, 0.02, -0.04], rot: [0.08, 0.16, -0.04], scale: 0.95, two: [0, -0.04, -0.24], lq: 0.25, root: [0.02, 0.02, 0] },
  dynamite: { at: [0, -0.02, 0.02], pos: [0, 0.04, -0.04], rot: [0.5, 0.25, -0.1], scale: 1.0 },
  pipe_wrench: { at: [0, 0, 0.04], pos: [0.01, -0.01, -0.04], rot: [0.55, -0.3, -0.14], scale: 0.95 },
  arc_prod: { at: [0, 0, 0.02], pos: [0, 0.01, -0.04], rot: [0.22, 0.14, -0.05], scale: 1.0 },
  road_flare: { at: [0, 0, 0.06], pos: [0, 0.02, -0.04], rot: [0.55, -0.2, -0.1], scale: 1.15 },
  smoke_flare: { at: [0, 0, 0.04], pos: [0, 0.02, -0.04], rot: [0.55, -0.2, -0.1], scale: 1.15 },
  rx_pills: { at: [0, 0, 0], pos: [0, 0.06, -0.05], rot: [0.12, PI - 0.2, -0.05], scale: 1.45 },
  pocket_watch: { at: [0, 0.0, 0.0], pos: [0, 0.08, -0.06], rot: [-0.35, PI - 0.18, 0], scale: 1.85 },
  med_kit: { at: [0, 0, 0], pos: [0, 0.085, -0.06], rot: [0.15, PI - 0.24, -0.06], scale: 1.12, root: [0.02, 0.02, 0] },
  noise_maker: { at: [0, 0, 0], pos: [0, 0.075, -0.05], rot: [0.18, PI - 0.2, 0], scale: 1.25 },
  chalk_ward: { at: [0, 0, 0], pos: [0, 0.065, -0.05], rot: [0.4, PI - 0.2, 0], scale: 1.15 },
  battery: { at: [0, 0, 0], pos: [0, 0.085, -0.05], rot: [0.12, PI - 0.2, 0], scale: 1.35 },
  gas_mask: { at: [0, 0, 0], pos: [0, 0.1, -0.07], rot: [0.12, PI - 0.2, 0], scale: 0.85 },
  key_rust: { at: [0, 0.0, 0], pos: [0, 0.07, -0.05], rot: [0.18, 0.42, -0.22], scale: 1.65 },
  key_brass: { at: [0, 0.0, 0], pos: [0, 0.07, -0.05], rot: [0.18, 0.42, -0.22], scale: 1.65 },
  fuse: { at: [0, 0, 0], pos: [0, 0.085, -0.05], rot: [0.15, 0.2, -0.1], scale: 1.2 },
  scrap_copper: { at: [0, 0, 0], pos: [0, 0.075, -0.06], rot: [0.25, 0.4, 0], scale: 1.15 },
  ore_chunk: { at: [0, 0, 0], pos: [0, 0.075, -0.06], rot: [0.2, PI - 0.35, 0], scale: 1.25 },
  gem_geode: { at: [0, 0, 0], pos: [0, 0.08, -0.06], rot: [0.15, PI - 0.3, 0], scale: 1.2 },
  mine_log: { at: [0, 0, 0], pos: [0, 0.08, -0.07], rot: [1.05, -0.18, 0.06], scale: 1.15 },
  survey_compass: { at: [0, 0, 0], pos: [0, 0.085, -0.06], rot: [0.95, -0.15, 0], scale: 1.55 },
  obsidian_eye: { at: [0, 0, 0], pos: [0, 0.085, -0.06], rot: [0.05, PI - 0.15, 0], scale: 1.15 },
  quartz_cluster: { at: [0, 0, 0], pos: [0, 0.075, -0.06], rot: [0.25, 0.2, 0], scale: 1.1 },
  shrine_idol: { at: [0, 0.05, 0], pos: [0, 0.045, -0.05], rot: [0.12, PI - 0.2, 0], scale: 1.15 },
};
const DEFAULT_GRIP: Grip = { at: [0, 0, 0], pos: [0, 0.07, -0.06], rot: [0.25, 0, 0] };
const DUR: Record<string, number> = { swing: 0.42, charge: 0.6, fire: 0.28, use: 0.9, equip: 0.35, check: 1.5, hurt: 0.32, dry: 0.22 };
const ease = (x: number) => x * x * (3 - 2 * x);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const pulse = (u: number, a: number, b: number) => ease(clamp01(u / a)) * (1 - ease(clamp01((u - (1 - b)) / b))); // rise over a, hold, fall over b (fractions of 1)

/** Viewmodel sits a bit smaller and further from the lens so held items don't crowd the screen. */
const VM_SCALE = 0.66, VM_PUSH_Z = -0.16, VM_DROP = 0.05;
/** Keep first-person cloth and leather inside a readable range: dark coats vanished into the grade and pale gloves floated as white blobs. */
function vmTone(c: THREE.Color, lo: number, hi: number): THREE.Color {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, out = c.clone();
  if (l > hi) return out.multiplyScalar(hi / l);
  return l < lo ? out.addScalar(lo - l) : out;
}
/** portrait rule (spec DIRECTOR REVIEW 5): hand X offsets shrink with aspect, hands scale up a little. Landscape phones (wide) spread and lift the hands so they clear the hotbar. */
export function viewmodelAspect(aspect: number): { xK: number; scaleK: number; lift: number } {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1.78;
  const wide = THREE.MathUtils.smoothstep(a, 1.8, 2.1);
  const xK = Math.max(0.5, Math.min(1, a / 1.1)) + 0.4 * wide;
  const scaleK = a < 1 ? 1 + 0.1 * (1 - Math.max(0.46, a)) / 0.54 : 1;
  return { xK, scaleK, lift: 0.075 * wide };
}

export class ViewModel {
  readonly group = new THREE.Group();
  private kit = new Kit(true);
  private rightRoot = new THREE.Group(); private leftRoot = new THREE.Group();
  private rightHand!: THREE.Group; private leftHand!: THREE.Group;
  private hand = new THREE.Group();
  private itemHolder = new THREE.Group();
  private item: ItemModel | null = null;
  private itemId: string | null = null;
  private grip: Grip = DEFAULT_GRIP;
  private charm = new THREE.Group();
  private chain!: THREE.Mesh;
  private charmV = new THREE.Vector3(); private charmP = new THREE.Vector3(); private prevAnchor = new THREE.Vector3();
  private anim: { kind: ViewAnim; t: number; dur: number; hold?: boolean } | null = null;
  private freeze = -1;
  /** settings: 0..1.5 multiplier for the walking bob of the held item */ bobScale = 1;
  private t = 0; private bob = 0; private sway = new THREE.Vector2(); private swayV = new THREE.Vector2();
  private sprintK = 0; private crouchK = 0; private downK = 0; private grabK = 0;
  private muzzleFx = new MuzzleFx();
  private fired = false;
  private cycle: { style: "break" | "crank" | "rack" | "jam"; t: number; at: number; dur: number; cues: number[] } | null = null;
  /** called when a reload reaches a moment that makes a noise */ onCue: (() => void) | null = null;
  private lampK = 1;
  // scratch (no per-frame allocation)
  private v1 = new THREE.Vector3(); private v2 = new THREE.Vector3(); private v3 = new THREE.Vector3(); private v4 = new THREE.Vector3();
  private q1 = new THREE.Quaternion(); private q2 = new THREE.Quaternion(); private e1 = new THREE.Euler();
  private readonly rBase = new THREE.Vector3(0.24, -0.28, -0.5);
  private readonly lBase = new THREE.Vector3(-0.32, -0.37, -0.5);
  private xK = 1; private scaleK = 1; private lift = 0;
  /** dev/e2e: extra viewmodel drop in metres (added to the built-in lowering) */ dropOverride = 0;
  private readonly lQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, 0.22, 0.05));
  private readonly Z = new THREE.Vector3(0, 0, 1);
  private readonly lShoulder = new THREE.Vector3(-0.92, -0.48, 0.22);

  constructor(cfg: CharacterConfig) {
    const k = this.kit, coat = col(cfg.coatColor, "#5a6b4a");
    const glove = new THREE.Color(gloveColor(cfg));
    const si = sleeveInfo(cfg), skinC = colA(cfg.skinTone, "#c68642");
    const sleeveC = new THREE.Color(si.sleeve ?? skinC);
    const mats = {
      glove: k.mat(vmTone(glove.clone().multiplyScalar(0.6), 0.035, 0.16), { emissive: 0.1 }), pad: k.mat(vmTone(glove.clone().multiplyScalar(0.45), 0.02, 0.1), { emissive: 0.1 }),
      sleeve: k.mat(vmTone(sleeveC.clone().multiplyScalar(0.75), 0.035, 0.18), { emissive: 0.08 }), cuff: k.mat(new THREE.Color(si.sleeve ? si.cuff : skinC).multiplyScalar(0.7), { emissive: 0.1 }),
      strap: k.mat("#241c16", { emissive: 0.1 }), metal: k.mat("#8f8a78", { emissive: 0.2 }),
    };
    for (const m of Object.values(mats)) if (m.transparent) throw new Error("viewmodel hand materials must be opaque");
    this.rightRoot.position.copy(this.rBase);
    this.leftRoot.position.copy(this.lBase); this.leftRoot.quaternion.copy(this.lQ);
    this.rightHand = buildArm(k, this.rightRoot, 1, mats); this.leftHand = buildArm(k, this.leftRoot, -1, mats);
    this.rightHand.add(this.hand); this.hand.add(this.itemHolder);
    this.group.add(this.leftRoot, this.rightRoot, this.muzzleFx.group);
    this.group.scale.setScalar(VM_SCALE);
    this.setAspect(16 / 9);
    // charm
    const cm = k.mat("#d6b24a", { emissive: 0.4 });
    switch (cfg.charm) {
      case 0: k.cyl(this.charm, 0.03, 0.03, 0.008, 8, cm, [0, 0, 0], [Math.PI / 2, 0, 0]); break;
      case 1: k.box(this.charm, 0.035, 0.05, 0.035, k.mat("#c8bfae", { emissive: 0.35 }), [0, 0, 0]); k.sph(this.charm, 0.022, k.mat("#c8bfae", { emissive: 0.35 }), [0, -0.035, 0]); break;
      case 2: k.box(this.charm, 0.012, 0.06, 0.01, k.mat("#c9a227", { emissive: 0.45 })); k.box(this.charm, 0.04, 0.012, 0.01, k.mat("#c9a227", { emissive: 0.45 }), [0, 0.012, 0]); break;
      case 4: k.sph(this.charm, 0.03, k.mat("#d8d4c4", { emissive: 0.35 }), [0, 0, 0], 6, 4); break;
      case 5: k.box(this.charm, 0.012, 0.1, 0.004, k.mat("#e8e0c8", { emissive: 0.35 }), [0, -0.03, 0]); break;
      case 6: k.cone(this.charm, 0.035, 0.06, 6, k.mat("#d8b8a0", { emissive: 0.35 }), [0, 0, 0], [Math.PI, 0, 0]); break;
      case 7: k.cyl(this.charm, 0.025, 0.025, 0.03, 6, k.mat("#aab0b4", { emissive: 0.35 }), [0, 0, 0]); break;
      default: k.cyl(this.charm, 0.015, 0.015, 0.008, 6, cm, [0, 0.035, 0], [Math.PI / 2, 0, 0]); k.box(this.charm, 0.01, 0.06, 0.008, cm); k.box(this.charm, 0.03, 0.012, 0.008, cm, [0.012, -0.025, 0]);
    }
    this.chain = k.box(this.group, 0.006, 0.006, 1, k.mat("#8a8470", { emissive: 0.4 }));
    this.group.add(this.charm);
    this.charmP.set(0.2, -0.4, -0.45);
    this.setItem(null);
  }

  /** Call on resize with the viewmodel camera aspect (portrait rule: hands stay in frame at 390x844 and 844x390). */
  setAspect(aspect: number) { const v = viewmodelAspect(aspect); this.xK = v.xK; this.scaleK = v.scaleK; this.lift = v.lift; this.group.scale.setScalar(VM_SCALE * v.scaleK); }

  /** Hold item (null = bare hands). */
  setItem(id: string | null) {
    if (id === this.itemId && this.item) return;
    this.item?.dispose(); this.item = null; this.itemId = id;
    this.cycle = null;
    this.grip = (id && GRIPS[id]) || DEFAULT_GRIP;
    if (id) {
      this.item = buildItemModel(id, { overlay: true });
      this.itemHolder.add(this.item.group);
      const g = this.grip, s = g.scale ?? 1;
      this.item.group.position.set(-g.at[0], -g.at[1], -g.at[2]);
      this.itemHolder.position.set(...g.pos); this.itemHolder.rotation.set(...g.rot); this.itemHolder.scale.setScalar(s);
    }
    this.trigger("equip");
  }
  /** Play an animation. "charge" holds at wind-up until release(). */
  trigger(kind: ViewAnim, seconds?: number) {
    const hold = kind === "charge";
    const f = FEEL[this.itemId ?? ""];
    let dur = DUR[kind] ?? 0.4;
    if (kind === "swing" && f?.swing) dur = f.swing.dur;
    if (kind === "fire") dur = f?.fire === "throw" ? 0.6 : f?.fire === "zap" ? 1.2 : (f?.recoil ?? 1) > 1.5 ? 0.45 : DUR.fire!;
    if (seconds) dur = seconds;
    this.anim = { kind, t: 0, dur, hold };
    if (kind === "fire") {
      this.fired = !!this.item?.muzzle && f?.fire === "gun";
      const c = f?.cycle;
      this.cycle = c ? { style: c.style, t: 0, at: c.at / 1000, dur: c.ms / 1000, cues: c.style === "crank" ? [0.18, 0.45, 0.72, 0.95] : [0.12, 0.85] } : null;
    }
  }
  /** The nail gun wedges: the hands fight it until it clears. */
  jam(seconds: number) { this.cycle = { style: "jam", t: 0, at: 0.12, dur: seconds - 0.12, cues: [] }; }
  /** Abandon a held charge without swinging. */
  lower() { if (this.anim?.kind === "charge") this.anim = null; }
  /** Release a held charge into a heavy swing. */
  release() { if (this.anim?.kind === "charge") this.anim = { kind: "swing", t: 0.1, dur: this.itemId === "sledgehammer" ? 0.66 : 0.38 }; }
  /** Dev/test: freeze an animation at progress 0..1 (null = resume normal playback). */
  debugPose(kind: ViewAnim | null, progress = 0) {
    if (!kind) { this.freeze = -1; this.anim = null; return; }
    this.trigger(kind); this.freeze = clamp01(progress);
    if (this.anim) this.anim.hold = false;
  }

  update(dt: number, u: ViewUpdate = {}) {
    this.t += dt;
    const lampK = u.lampOn === false ? 0.55 : 1;
    this.lampK += (lampK - this.lampK) * Math.min(1, dt * 10); this.kit.setBrightness(this.lampK);
    const sp = u.speed ?? 0;
    this.sprintK += (((u.sprint && sp > 1) ? 1 : 0) - this.sprintK) * Math.min(1, dt * 8);
    this.crouchK += ((u.crouch ? 1 : 0) - this.crouchK) * Math.min(1, dt * 8);
    this.downK += ((u.down ? 1 : 0) - this.downK) * Math.min(1, dt * 5);
    this.bob += dt * (sp * 2.0 + 0.0);
    const bobAmt = Math.min(1, sp / 3.2) * this.bobScale;
    // look sway spring
    this.swayV.x += (-(u.yawDelta ?? 0) * 6 - this.sway.x * 120 * dt) * 1.0 - this.swayV.x * 9 * dt;
    this.swayV.y += (-(u.pitchDelta ?? 0) * 6 - this.sway.y * 120 * dt) * 1.0 - this.swayV.y * 9 * dt;
    this.sway.x += this.swayV.x * dt; this.sway.y += this.swayV.y * dt;
    this.sway.clampScalar(-0.07, 0.07);
    this.group.position.set(this.sway.x * 0.5 + Math.cos(this.bob * 0.5) * 0.012 * bobAmt, this.sway.y * 0.5 + Math.abs(Math.sin(this.bob * 0.5)) * 0.016 * bobAmt - 0.03 * this.crouchK + Math.sin(this.t * 1.3) * 0.002 - VM_DROP - this.dropOverride + this.lift, VM_PUSH_Z);
    this.group.rotation.set(-this.sway.y * 0.5 + this.sprintK * 0.18, this.sway.x * 0.6, this.sprintK * -0.15 + this.sway.x * 0.3);

    // ── hand rig: every offset below drives the RIGHT ARM ROOT (glove + sleeve + item together); the left arm follows or grabs ──
    const id = this.itemId ?? "", g = this.grip;
    let px = 0, py = 0, pz = 0, rx = 0, ry = 0, rz = 0; // right arm root offset / rotation (pivot = fist)
    let wx = 0, wz = 0; // wrist flick (hand relative to forearm)
    let gk = g.two ? 1 : 0; // left-hand grab weight
    let lx = 0, ly = 0, lz = 0; // extra left offset when not grabbing
    const heavy = id === "sledgehammer" ? 1.2 : 1;
    const melee = ITEMS[id]?.category === "melee";
    const breathe = Math.sin(this.t * 1.3) * 0.003;
    py += breathe; ly -= breathe;
    // sprint: arms pumped back and low, tools tucked
    const sk = this.sprintK;
    if (sk > 0.01) { px += -0.04 * sk; py += -0.05 * sk; rx += (melee || g.two ? -0.5 : -0.3) * sk; wx += 0.1 * sk; lx += 0.05 * sk; ly += -0.06 * sk; lz += 0.03 * sk; }
    // walking bob of the arms (opposite phase)
    if (bobAmt > 0.01) { const b = this.bob * 0.5; py += Math.sin(b * 2) * 0.006 * bobAmt; ly += Math.sin(b * 2 + 1.6) * 0.006 * bobAmt; }
    if (this.crouchK > 0.01) { py -= 0.015 * this.crouchK; ly -= 0.015 * this.crouchK; }
    // downed: hands sag and tremble
    const dk = this.downK;
    if (dk > 0.01) { py -= 0.17 * dk; px += 0.05 * dk; rx -= 0.3 * dk; wx -= 0.3 * dk; ly -= 0.22 * dk; lx -= 0.03 * dk; px += Math.sin(this.t * 17) * 0.003 * dk; gk *= 1 - dk; }

    const a = this.anim;
    if (a) {
      if (this.freeze >= 0) a.t = this.freeze * a.dur; else a.t += dt;
      let u01 = clamp01(a.t / a.dur);
      if (a.hold) { // charge: ease into wind-up then tremble
        const w = ease(clamp01(a.t / a.dur));
        const big = id === "sledgehammer" ? 1.35 : 1;
        px += 0.06 * w; py += 0.1 * w * big; pz += 0.04 * w * (big - 1); rx += 0.6 * w * big; rz -= 0.3 * w * big; wx += 0.2 * w;
        const strain = a.t > a.dur ? 1 : big > 1 ? w * w : 0; // the sledge shakes harder the higher it goes
        px += Math.sin(this.t * 60) * 0.004 * strain; rz += Math.sin(this.t * 47) * 0.02 * strain * (big - 1);
        u01 = 0.5;
      } else switch (a.kind) {
        case "swing": {
          const style = FEEL[id]?.swing?.style ?? "chop";
          // the sledge is hauled up and lingers where it lands; the wrench is all wrist
          const [tw, ts, tr] = style === "slam" ? [0.3, 0.16, 0.64] : style === "snap" ? [0.2, 0.25, 0.55] : [0.24, 0.24, 0.56];
          const wind = ease(clamp01(u01 / tw)), lin = clamp01((u01 - tw) / ts), strike = lin * lin, rec = ease(clamp01((u01 - tr) / (1 - tr))); // the strike accelerates into the blow
          const w = wind * (1 - strike), s = strike * (1 - rec);
          const jolt = u01 > tw + ts && u01 < tr ? Math.sin((u01 - tw - ts) * 60) * (1 - (u01 - tw - ts) / Math.max(0.01, tr - tw - ts)) : 0; // the haft rings at the end of the swing
          if (melee && style === "sweep") { // the shovel comes across, not down
            px += 0.12 * w - 0.26 * s; py += 0.02 * w - 0.01 * s; pz += -0.1 * s; ry += 0.7 * w - 0.9 * s; rz += -0.5 * w + 0.9 * s; rx += -0.3 * s; wx += -0.15 * s;
          } else if (melee && style === "slam") {
            px += 0.06 * w - 0.14 * s; py += 0.16 * w - 0.1 * s + jolt * 0.012; pz += 0.05 * w - 0.2 * s;
            rx += 0.75 * w - 1.25 * s + jolt * 0.03; rz += -0.35 * w + 0.45 * s; ry += 0.2 * w - 0.25 * s; wx += 0.45 * w - 0.4 * s;
          } else if (melee) {
            py += jolt * 0.008; rx += jolt * 0.04;
            px += (0.08 * w - 0.12 * s) * heavy; py += (0.06 * w - 0.02 * s) * heavy; pz += (0.0 * w - 0.14 * s) * heavy;
            rx += (0.3 * w - 0.9 * s) * heavy; rz += -0.3 * w + 0.5 * s; ry += 0.2 * w - 0.3 * s;
            wx += 0.3 * w - 0.3 * s; // wrists cock back then snap through
          } else { pz += -0.12 * Math.sin(u01 * PI); rx -= 0.3 * Math.sin(u01 * PI); ly += 0.03 * Math.sin(u01 * PI); }
          break; }
        case "fire": {
          const f = FEEL[id];
          if (f?.fire === "throw") { // cocked back over the shoulder, then flung
            const back = ease(clamp01(u01 / 0.3)) * (1 - ease(clamp01((u01 - 0.3) / 0.2))), th = ease(clamp01((u01 - 0.3) / 0.2)) * (1 - ease(clamp01((u01 - 0.62) / 0.38)));
            px += 0.06 * back - 0.14 * th; py += 0.05 * back + 0.02 * th; pz += 0.02 * back - 0.26 * th; rx += 0.55 * back - 1.1 * th; wx += 0.25 * back - 0.5 * th;
          } else if (f?.fire === "zap") { // thrust out and held while the current runs
            const m = pulse(u01, 0.08, 0.2), buzz = m * (Math.sin(this.t * 83) + Math.sin(this.t * 131)) * 0.5;
            px += -0.07 * m + buzz * 0.007; py += 0.04 * m + buzz * 0.005; pz += -0.1 * m; rx += -0.1 * m + buzz * 0.025; wz += buzz * 0.03;
          } else if (f?.fire === "bow") { // the string lets go: the stock jumps forward and twists, no muzzle climb
            const k = Math.exp(-u01 * 9);
            pz += -0.05 * k; py += -0.012 * k; rz += Math.sin(u01 * 46) * 0.09 * k; rx += 0.08 * k;
          } else {
            const big = f?.recoil ?? 1, k = Math.exp(-u01 * (big > 1.5 ? 5 : 7));
            pz += 0.08 * k * big; py += 0.015 * k * big; rx += 0.3 * k * Math.min(big, 1.15); wx += 0.55 * k * Math.min(big, 1.1); // wrist kicks up; big guns shove back more than they climb, so the barrel never crosses the view
            lz += 0.03 * k * big; ly += 0.015 * k * big;
          }
          break; }
        case "dry": {
          const k = Math.sin(u01 * PI);
          pz += 0.025 * k; wx -= 0.25 * k; rx -= 0.05 * k; // trigger-pull click
          break; }
        case "hurt": {
          const k = Math.exp(-u01 * 5) * (1 - u01);
          px += Math.sin(u01 * 40) * 0.012 * k; py -= 0.06 * k; pz += 0.07 * k; rx += 0.25 * k; wx += 0.2 * k;
          ly -= 0.05 * k; lz += 0.04 * k;
          break; }
        case "use": {
          const k = Math.sin(clamp01(u01) * PI);
          switch (id) {
            case "rx_pills": { // bottle to the mouth, tip, back
              const m = pulse(u01, 0.3, 0.25);
              px += -0.2 * m; py += 0.14 * m; pz += 0.03 * m; rx += 0.25 * m + 0.9 * m * ease(clamp01((u01 - 0.35) / 0.15)) * (1 - ease(clamp01((u01 - 0.6) / 0.15))); ry += 0.2 * m;
              break; }
            case "med_kit": { // lift the case, left hand pops the latches, shake of the lid
              const m = pulse(u01, 0.3, 0.25);
              px += -0.14 * m; py += 0.1 * m; pz += 0.0 * m; wx += 0.3 * m;
              gk = m; wz += Math.sin(u01 * 30) * 0.08 * m;
              break; }
            case "road_flare": case "smoke_flare": { // strike on the cap with the left hand, then lob it
              const st = pulse(clamp01(u01 / 0.5), 0.25, 0.25), th = ease(clamp01((u01 - 0.55) / 0.2)) * (1 - ease(clamp01((u01 - 0.75) / 0.25)));
              px += -0.1 * st; py += 0.08 * st; pz += 0.0 * st; rx += 0.3 * st; gk = st; lx += Math.sin(u01 * 38) * 0.02 * st;
              pz += -0.22 * th; py += 0.06 * th; rx -= 0.9 * th; wx -= 0.5 * th; gk *= 1 - th;
              break; }
            case "noise_maker": case "chalk_ward": { // underhand toss / place at feet
              const wd = pulse(clamp01(u01 / 0.45), 0.7, 0.01), th = ease(clamp01((u01 - 0.4) / 0.2)) * (1 - ease(clamp01((u01 - 0.62) / 0.3)));
              const down = id === "chalk_ward" ? 1 : 0;
              pz += 0.1 * wd - 0.26 * th; py += (-0.08 * wd + 0.04 * th) * (1 - down) - 0.12 * th * down; rx += (0.6 * wd - 1.0 * th) * (1 - down) + 0.9 * th * down; wx -= 0.4 * th;
              break; }
            case "battery": case "gas_mask": { // to the headlamp / the face
              const m = pulse(u01, 0.3, 0.3);
              px += -0.2 * m; py += (id === "battery" ? 0.4 : 0.22) * m; pz += 0.0 * m; wx += 0.6 * m;
              if (id === "gas_mask") ly += 0.16 * k;
              break; }
            default: { // generic: raise and inspect
              px += -0.14 * k; py += 0.16 * k; pz += 0.0 * k; wx += 0.7 * k; ry += 0.4 * k;
            }
          }
          break; }
        case "check": {
          const k = pulse(u01, 0.2, 0.2);
          if (id === "pocket_watch") { px += -0.17 * k; py += 0.2 * k; pz += 0.0 * k; wx += 1.0 * k; ry += 0.2 * k; }
          else { px += -0.12 * k; py += 0.14 * k; pz += 0.0 * k; wx += 0.6 * k; rz += 0.2 * k; }
          break; }
        case "equip": {
          const k = 1 - ease(u01);
          py -= 0.35 * k; pz += 0.0 * k; rx += 0.8 * k; wx += 0.4 * k; ly -= 0.3 * k; lz += 0.08 * k;
          break; }
      }
      // anticipation poses were authored for a higher rest position: lift them back into frame
      if (a.hold) py += 0.04 * ease(clamp01(a.t / a.dur));
      else if (a.kind === "swing" || a.kind === "use" || a.kind === "check") py += 0.04 * Math.sin(clamp01(a.t / a.dur) * PI);
      if (!a.hold && a.t >= a.dur && this.freeze < 0) this.anim = null;
    }
    // reload work between shots, on top of whatever the trigger hand is doing
    const c = this.cycle;
    if (c) {
      const before = (c.t - c.at) / c.dur;
      c.t += dt;
      const v = (c.t - c.at) / c.dur;
      if (c.cues.length && v >= c.cues[0]!) { c.cues.shift(); this.onCue?.(); }
      if (v >= 1) this.cycle = null;
      else if (v > 0 && before < 1) {
        const m = pulse(v, 0.18, 0.18);
        if (c.style === "break") { rx -= 0.22 * m; py += 0.035 * m; px -= 0.05 * m; rz += 0.4 * m; wx -= 0.18 * m; lx += 0.1 * m * Math.sin(v * PI); ly += 0.09 * Math.sin(v * PI * 2) * m; }
        else if (c.style === "crank") { rx -= 0.18 * m; py += 0.015 * m; px -= 0.08 * m; rz += 0.35 * m; const pull = Math.abs(Math.sin(v * PI * 3)) * m; lz += 0.11 * pull; ly -= 0.02 * pull; pz += 0.015 * pull; }
        else if (c.style === "rack") { const p = Math.sin(v * PI); pz += 0.035 * p; rz += 0.12 * p; lz += 0.08 * p; }
        else { const shakeIt = v < 0.75 ? Math.sin(v * 70) * (Math.sin(v * PI * 4) > 0 ? 1 : 0) : 0; rz += 0.5 * m + shakeIt * 0.09; px += -0.06 * m + shakeIt * 0.006; py -= 0.02 * m; ry += 0.3 * m; }
      }
    }
    // a thrown stick has left the hand until the next one comes up
    if (this.item) this.item.group.visible = !(a && a.kind === "fire" && FEEL[id]?.fire === "throw" && a.t / a.dur > 0.46);
    this.grabK += (gk - this.grabK) * Math.min(1, dt * 14);
    if (this.freeze >= 0) this.grabK = gk;

    // apply right arm
    const R = this.rightRoot, rh = this.rightHand, hp = this.itemHolder;
    const root = g.root;
    R.position.set(this.rBase.x * this.xK + px + (root ? root[0] * this.xK : 0), this.rBase.y + py + (root ? root[1] : 0), this.rBase.z + pz + (root ? root[2] : 0));
    // big rotations are shared: the forearm only takes part of it, the wrist the rest (so the sleeve never swings across the lens)
    // the elbow stays put: when the fist rises/moves sideways the forearm tilts about it (and the wrist cancels the tilt so the item keeps its pose)
    const tx = Math.max(-0.4, Math.min(0.7, py * 2.2)), ty = Math.max(-0.5, Math.min(0.5, -px * 2.2));
    R.rotation.set(rx * 0.4 + tx, ry * 0.6 + ty, rz * 0.5);
    rh.rotation.set(wx + rx * 0.6 - tx, ry * 0.4 - ty, wz + rz * 0.5);
    R.updateMatrix(); rh.updateMatrix(); hp.updateMatrix();
    // left arm: idle = shadows the right a little; grab = hand wraps the item at g.two (or a per-item point)
    const L = this.leftRoot, gkk = this.grabK;
    // a hand with nothing to do sits fully out of frame rather than poking up as a stump
    const idle = this.item ? 0.16 : 0;
    L.position.set(this.lBase.x * this.xK + lx + px * 0.35, this.lBase.y - idle + ly + py * 0.5, this.lBase.z + lz + pz * 0.5);
    L.quaternion.copy(this.lQ);
    if (gkk > 0.001 && g.two) {
      const v = this.v1.set(g.two[0] - g.at[0], g.two[1] - g.at[1], g.two[2] - g.at[2]);
      v.applyMatrix4(hp.matrix).applyMatrix4(rh.matrix).applyMatrix4(R.matrix); // item point in viewmodel space
      if (v.z > -0.3) v.z = -0.3; // never let the grabbing hand reach the lens
      // forearm runs from the grab point back to the left shoulder (so it never lies along the item or over the right arm);
      // the twist follows the item a little (lq) so the glove reads as wrapped round it
      this.v4.copy(this.lShoulder); this.v4.y -= this.lift * 9; this.v4.sub(v).normalize(); // on wide screens the elbow drops, so the arm comes up from below instead of barring the view
      this.q2.setFromUnitVectors(this.Z, this.v4);
      this.q1.copy(R.quaternion).multiply(rh.quaternion).multiply(hp.quaternion);
      this.q2.slerp(this.q1, (g.lq ?? 0.4) * 0.35);
      this.v2.set(0, 0.005, -0.03).applyQuaternion(this.q2); // fist centre offset in the left root
      this.v3.copy(v).sub(this.v2);
      L.position.lerp(this.v3, gkk);
      L.quaternion.slerp(this.q2, gkk);
    }
    if (this.item) {
      this.item.update(dt, this.t);
      if (this.fired && this.item.muzzle) { // placed after the recoil pose so the flash sits on the barrel
        this.fired = false;
        this.group.updateWorldMatrix(true, false); this.item.muzzle.updateWorldMatrix(true, false);
        this.muzzleFx.fire(this.group.worldToLocal(this.item.muzzle.getWorldPosition(this.v4)), this.itemId === "blast_charge" ? 1.4 : 1);
      }
    }
    this.muzzleFx.update(dt);

    // wrist charm spring (camera space), hangs off the right wrist
    const anchor = this.v1.set(0.24 * this.xK + px, -0.34 + py, -0.42 + pz).add(this.v4.set(this.group.position.x, this.group.position.y, 0));
    const target = this.v2.copy(anchor).add(this.v3.set(0.0, -0.17 - this.crouchK * 0.01, 0.03));
    const dtc = Math.min(dt, 0.033);
    const A = this.v3.copy(target).sub(this.charmP).multiplyScalar(140).addScaledVector(this.charmV, -7.5);
    A.x += -(u.yawDelta ?? 0) * 90; A.y += (u.pitchDelta ?? 0) * 90; A.z += (anchor.z - this.prevAnchor.z) * -400;
    this.charmV.addScaledVector(A, dtc); this.charmP.addScaledVector(this.charmV, dtc);
    this.prevAnchor.copy(anchor);
    // keep the chain at its natural length
    const dv = this.v3.copy(this.charmP).sub(anchor); const Ln = dv.length();
    if (Ln > 0.22) { this.charmP.copy(anchor).addScaledVector(dv, 0.22 / Ln); dv.copy(this.charmP).sub(anchor); }
    const len = dv.length();
    this.charm.position.copy(this.charmP); this.charm.rotation.z = Math.atan2(dv.x, -dv.y) * 0.6; this.charm.rotation.x = Math.sin(this.t * 2) * 0.1;
    this.chain.position.copy(anchor).add(this.charmP).multiplyScalar(0.5);
    if (len > 1e-4) this.chain.quaternion.setFromUnitVectors(this.Z, dv.multiplyScalar(1 / len)); else this.chain.quaternion.setFromUnitVectors(this.Z, this.v2.set(0, -1, 0));
    this.chain.scale.set(1, 1, Math.max(0.001, len * 0.95));
  }

  dispose() {
    this.item?.dispose(); this.item = null;
    this.muzzleFx.dispose();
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
  private tracked = new Map<THREE.Object3D, { proxies: Proxy[]; hideSource: boolean; ver: number }>();
  private wp = new THREE.Vector3();
  private stale: THREE.Object3D[] = [];
  constructor(scene: THREE.Scene) { this.root.name = "mirrorRig"; scene.add(this.root); }
  setPlanes(planes: MirrorPlane[]) {
    this.clearProxies(); this.planes = planes;
  }
  track(src: THREE.Object3D, opts: { hideSource?: boolean } = {}) { this.tracked.set(src, { proxies: [], hideSource: !!opts.hideSource, ver: -1 }); }
  untrack(src: THREE.Object3D) { const t = this.tracked.get(src); if (!t) return; t.proxies.forEach((p) => p.root.removeFromParent()); this.tracked.delete(src); }
  private clearProxies() { for (const t of this.tracked.values()) { t.proxies.forEach((p) => p.root.removeFromParent()); t.proxies = []; t.ver = -1; } }
  update() {
    this.stale.length = 0;
    for (const [src, t] of this.tracked) {
      if (!src.parent) { this.stale.push(src); continue; } // disposed avatars drop out automatically
      src.updateWorldMatrix(true, false);
      this.wp.setFromMatrixPosition(src.matrixWorld);
      const wp = this.wp;
      const ver = (src.userData.mirrorVer as number | undefined) ?? 0;
      if (t.proxies.length !== this.planes.length || t.ver !== ver) {
        t.proxies.forEach((p) => p.root.removeFromParent()); t.proxies = [];
        t.ver = ver;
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
    if (this.stale.length) {
      for (let i = 0; i < this.stale.length; i++) this.untrack(this.stale[i]!);
      this.stale.length = 0;
    }
  }
  dispose() { this.clearProxies(); this.tracked.clear(); this.root.removeFromParent(); }
}
