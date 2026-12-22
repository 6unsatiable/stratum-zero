import * as THREE from "three";
import type { AnimKind } from "./monsterAnim";
import { DIM_ENEMY_GLSL } from "../fx/closeLight";
import { gaitFor, STILL_MPS, isUpperLegTrack, widenSwing, isLegSlideTrack, widenSlide, STRIDE_BOOST } from "./monsterMotion";
import { clipFor, isLoopClip, WHISPER_MARKS, type ModelId } from "./monsterModelPlan";

/**
 * 3D monster layer (NEXT_WORK K). Lazy-loads `monster_<id>.glb` (GLTFLoader is a dynamic import, so sprite-only devices never download it),
 * hands out per-entity rigs (skeleton clone + one material + AnimationMixer) and frees everything on floor swap.
 *
 * Contract with the Blender pack (docs/monsters/MODELS.md): 1 unit = 1 m, origin at the feet, faces -Z (so `rotation.y = entity.yaw`), one
 * skinned mesh and one material per file (1 draw call), clips named per the brief, vertex colour = value steps, custom attributes `_eye`
 * `_ember` `_glow` as masks. Nothing here moves the entity: the server owns position, the clip is scrubbed from the server's own timers.
 */

type Libs = { loader: import("three/examples/jsm/loaders/GLTFLoader.js").GLTFLoader; clone: (o: THREE.Object3D) => THREE.Object3D };
let libP: Promise<Libs> | null = null;
let cloned: Libs["clone"] | null = null;
const lib = (): Promise<Libs> => (libP ??= Promise.all([import("three/examples/jsm/loaders/GLTFLoader.js"), import("three/examples/jsm/utils/SkeletonUtils.js")])
  .then(([a, b]) => ({ loader: new a.GLTFLoader(), clone: b.clone as Libs["clone"] })));

const url = (id: ModelId) => `${(import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/"}models/monsters/monster_${id}.glb`;

/**
 * The build writes a gzipped copy next to each model (about a fifth of the size), so the saving does not depend on how the web server
 * is configured. Falls back to the plain file: dev server, old browser, or a missing copy (which a static host may answer with HTML).
 */
async function fetchModel(plain: string): Promise<ArrayBuffer> {
  if (typeof DecompressionStream !== "undefined") {
    try {
      const r = await fetch(`${plain}.gz`);
      if (r.ok) {
        const buf = await r.arrayBuffer();
        const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
        if (head[0] === 0x1f && head[1] === 0x8b) return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
        if (String.fromCharCode(...head) === "glTF") return buf; // the server already decoded it
      }
    } catch { /* use the plain file */ }
  }
  const r = await fetch(plain);
  if (!r.ok) throw new Error(`model ${r.status}`);
  return r.arrayBuffer();
}

interface Tpl { scene: THREE.Object3D; clips: Map<string, THREE.AnimationClip>; geos: Set<THREE.BufferGeometry> }

/** Per-instance uniforms (also the knobs EntityRenderer turns for hit flash, mutations and hallucination looks). */
export interface RigUniforms {
  uFade: { value: number }; uEyeCol: { value: THREE.Color }; uEyeMix: { value: number }; uEmberK: { value: number }; uGlowK: { value: number };
  uJit: { value: number }; uTime: { value: number };
  /** how much of the lamp the body gives back (1 = as modelled); eyes, lamps and seams are not dimmed */
  uBody: { value: number };
}

function makeMaterial(doubleSided: boolean): { mat: THREE.MeshLambertMaterial; u: RigUniforms } {
  const u: RigUniforms = { uFade: { value: 1 }, uEyeCol: { value: new THREE.Color(1, 0.2, 0.15) }, uEyeMix: { value: 0 }, uEmberK: { value: 0 }, uGlowK: { value: 1 }, uJit: { value: 0 }, uTime: { value: 0 }, uBody: { value: 1 } };
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, fog: false, emissive: 0x000000, side: doubleSided ? THREE.DoubleSide : THREE.FrontSide });
  mat.userData.u = u;
  mat.onBeforeCompile = (sh) => {
    for (const k of Object.keys(u) as Array<keyof RigUniforms>) sh.uniforms[k] = u[k];
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float _eye;\nattribute float _ember;\nattribute float _glow;\nvarying vec3 vMask;\nuniform float uJit;\nuniform float uTime;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMask = vec3(_eye, _ember, _glow);")
      // hallucination fingerprint: a vertex or two jumps every few frames (never used on real monsters)
      .replace("#include <skinning_vertex>", "#include <skinning_vertex>\nif (uJit > 0.0) { float h = fract(sin(dot(position, vec3(12.9898, 78.233, 37.719)) + floor(uTime * 8.0) * 1.7) * 43758.5453); if (h > 1.0 - 0.02 * uJit) transformed += (vec3(fract(h * 13.1), fract(h * 7.7), fract(h * 3.3)) - 0.5) * 0.12 * uJit; }");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uFade;\nuniform vec3 uEyeCol;\nuniform float uEyeMix;\nuniform float uEmberK;\nuniform float uGlowK;\nuniform float uTime;\nuniform float uBody;\nvarying vec3 vMask;")
      // stipple fade (no blending, matches the dithered look and the sprite material)
      .replace("#include <alphatest_fragment>", "#include <alphatest_fragment>\nif (uFade < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > uFade) discard;")
      // masks: _glow = self-lit (the lamp must not shade it), _ember = slag seams, _eye = recolourable eyes (elite / apex red)
      .replace("#include <opaque_fragment>", DIM_ENEMY_GLSL + "\nfloat fl = 0.78 + 0.22 * sin(uTime * 13.0) * sin(uTime * 5.3);\noutgoingLight *= uBody;\noutgoingLight = mix(outgoingLight, diffuseColor.rgb * 1.15, clamp(vMask.z * uGlowK, 0.0, 1.0));\noutgoingLight = mix(outgoingLight, vec3(1.0, 0.46, 0.16) * fl * 1.1, clamp(vMask.y * uEmberK, 0.0, 1.0));\noutgoingLight += diffuseColor.rgb * 0.35 * clamp(vMask.x, 0.0, 1.0);\noutgoingLight = mix(outgoingLight, uEyeCol, clamp(vMask.x * uEyeMix, 0.0, 1.0));\n#include <opaque_fragment>");
  };
  mat.customProgramCacheKey = () => (doubleSided ? "monster2" : "monster");
  return { mat, u };
}

/** One live monster mesh. Owned by exactly one entity at a time; returned to the pool on release. */
/** Server anims that have a clip of their own (brief wave 1). */
const SPECIAL_CLIPS: ReadonlySet<string> = new Set(["inhale", "snuff", "recoil_light", "unmask"]);

export class MonsterRig {
  readonly root = new THREE.Group();
  readonly mat: THREE.MeshLambertMaterial;
  readonly u: RigUniforms;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private clips: Map<string, THREE.AnimationClip>;
  private cur: { name: string; action: THREE.AnimationAction; once: boolean } | null = null;
  private marks: THREE.Object3D[] = [];
  /** Clip name currently chosen (tests / debug overlay). */
  get clip() { return this.cur?.name ?? ""; }
  constructor(readonly id: ModelId, tpl: Tpl, scene: THREE.Object3D) {
    const m = makeMaterial(id === "whisperer"); this.mat = m.mat; this.u = m.u; this.clips = tpl.clips;
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) { mesh.material = this.mat; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = false; } // the lamp throws their shadow up the wall (desktop only)
      if (WHISPER_MARKS.includes(o.name as (typeof WHISPER_MARKS)[number])) this.marks.push(o);
    });
    this.root.add(scene);
    if (this.clips.size) this.mixer = new THREE.AnimationMixer(scene);
    if (this.marks.length) this.showMark(0);
  }
  /** Whisperer: the three decals share one origin, so exactly one is visible. */
  showMark(i: number) { this.marks.forEach((m, k) => { m.visible = k === i % this.marks.length; }); }
  private action(name: string): THREE.AnimationAction | null {
    let a = this.actions.get(name);
    if (!a) {
      const c = this.clips.get(name); if (!c || !this.mixer) return null;
      a = this.mixer.clipAction(c);
      if (isLoopClip(name)) a.setLoop(THREE.LoopRepeat, Infinity); else { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      this.actions.set(name, a);
    }
    return a;
  }
  hasClip(name: string) { return this.clips.has(name); }
  /**
   * Pose the rig for server anim `kind`. Looping clips free-run (stalk is slowed); one-shot clips are scrubbed from the server's own phase
   * (`tMs` of `durMs`), so a tell always ends exactly when the strike lands and the Occupant's jolt / retreat hold their end pose.
   */
  pose(dt: number, kind: AnimKind, tMs: number, durMs: number, raw = "", speed?: number) {
    // a "lunge" is a sprint across the floor until it arrives, not a strike pose sliding along
    const travel: AnimKind = raw === "lunge" && (speed ?? 0) >= STILL_MPS ? "rush" : kind;
    const gait = speed === undefined ? null : gaitFor(travel, this.id, (n) => this.clips.has(n), speed);
    if (gait) { this.setClip(dt, gait.clip, gait.rate, tMs, durMs); return; }
    // Wave 1 special clips are named after the server anim itself; a model without one falls through to the generic kind.
    const special = SPECIAL_CLIPS.has(raw) ? this.clips.get(raw) : undefined;
    if (special) {
      const clipMs = special.duration * 1000;
      if (raw !== "recoil_light" || tMs < clipMs) { this.setClip(dt, raw, 1, tMs, raw === "recoil_light" || raw === "snuff" ? clipMs : durMs); return; }
      // flinched once, now it creeps away, or holds at the edge of the light: legs at the speed it is really going
      const creep = gaitFor("walk", this.id, (n) => this.clips.has(n), speed ?? 0);
      this.setClip(dt, creep?.clip ?? clipFor("walk", this.id, (n) => this.clips.has(n))?.clip ?? null, creep?.rate ?? 0.5, tMs, durMs); return;
    }
    const pick = clipFor(kind, this.id, (n) => this.clips.has(n));
    this.setClip(dt, pick?.clip ?? null, pick?.rate ?? 1, tMs, durMs);
  }
  /** Play a named clip directly (death ghosts, the Mimic's `break`). One-shot clips are scrubbed from `tMs` of `durMs`. */
  poseClip(dt: number, name: string, tMs: number, durMs: number) { this.setClip(dt, this.clips.has(name) ? name : null, 1, tMs, durMs); }
  private setClip(dt: number, name: string | null, rate: number, tMs: number, durMs: number) {
    if (!this.mixer) return;
    const next = name ? this.action(name) : null;
    if (next && name) {
      const once = !isLoopClip(name);
      if (this.cur?.action !== next) {
        const prev = this.cur?.action;
        next.reset(); next.enabled = true; next.setEffectiveWeight(1); next.play();
        if (prev) prev.crossFadeTo(next, once ? 0.06 : 0.16, false);
        this.cur = { name, action: next, once };
      }
      if (once) { next.timeScale = 0; next.time = Math.min(1, Math.max(0, tMs / Math.max(1, durMs))) * next.getClip().duration; }
      else next.timeScale = rate;
    }
    this.mixer.update(dt);
  }
  dispose() {
    this.mixer?.stopAllAction(); this.mixer?.uncacheRoot(this.root.children[0]!); this.mat.dispose();
    this.root.traverse((o) => { const s = o as THREE.SkinnedMesh; if (s.isSkinnedMesh) s.skeleton?.dispose(); }); // every clone has its own bone texture: the template's dispose does not free it
    this.root.removeFromParent(); this.root.clear();
  }
}

export class MonsterModels {
  private tpl = new Map<ModelId, Tpl | "loading" | "failed">();
  private pool = new Map<ModelId, MonsterRig[]>();
  private live = new Set<MonsterRig>();
  private gen = 0;
  /** Set by the game: compiles a freshly loaded model's shader before it is first seen. */
  warm: ((o: THREE.Object3D) => void) | null = null;
  /** Starts a (lazy) load; cheap to call every frame. */
  request(id: ModelId) {
    if (this.tpl.has(id)) return;
    this.tpl.set(id, "loading");
    const g = this.gen;
    lib().then((l) => { cloned = l.clone; return fetchModel(url(id)).then((buf) => l.loader.parseAsync(buf, "")); }).then((gltf) => {
      if (g !== this.gen) { disposeTree(gltf.scene); return; } // the floor swapped while it loaded
      const clips = new Map<string, THREE.AnimationClip>(); for (const c of gltf.animations) clips.set(c.name, c);
      const boost = STRIDE_BOOST[id], walk = clips.get("walk");
      if (boost && walk) for (const t of walk.tracks) {
        if (isUpperLegTrack(t.name)) widenSwing(t.values, boost);
        if (isLegSlideTrack(t.name)) widenSlide(t.values, boost);
      }
      const geos = new Set<THREE.BufferGeometry>(); gltf.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) geos.add(m.geometry); });
      const t: Tpl = { scene: gltf.scene, clips, geos };
      this.tpl.set(id, t);
      if (this.warm) { const rig = this.make(id, t); this.warm(rig.root); const p = this.pool.get(id) ?? []; p.push(rig); this.pool.set(id, p); }
    }).catch(() => { if (g === this.gen) this.tpl.set(id, "failed"); }); // failed -> that archetype stays on sprites for the rest of the floor
  }
  ready(id: ModelId) { const t = this.tpl.get(id); return !!t && t !== "loading" && t !== "failed"; }
  /** A rig if the file is loaded, otherwise null (and the load is kicked off): the caller keeps drawing the sprite. */
  acquire(id: ModelId): MonsterRig | null {
    const t = this.tpl.get(id);
    if (!t) { this.request(id); return null; }
    if (t === "loading" || t === "failed") return null;
    const rig = this.pool.get(id)?.pop() ?? this.make(id, t);
    this.live.add(rig); rig.root.visible = true;
    return rig;
  }
  private make(id: ModelId, t: Tpl): MonsterRig {
    // SkeletonUtils.clone is sync but the module is loaded by now (a template only exists after lib() resolved).
    const clone = cloned!(t.scene);
    return new MonsterRig(id, t, clone);
  }
  release(rig: MonsterRig) {
    if (!this.live.delete(rig)) return;
    rig.root.visible = false; rig.u.uFade.value = 1; rig.u.uJit.value = 0; rig.u.uEyeMix.value = 0; rig.u.uEmberK.value = 0; rig.u.uGlowK.value = 1; rig.u.uBody.value = 1; rig.mat.emissive.setScalar(0); rig.mat.color.setScalar(1);
    let p = this.pool.get(rig.id); if (!p) { p = []; this.pool.set(rig.id, p); }
    if (p.length >= 2) rig.dispose(); else p.push(rig);
  }
  /** Rigs in use + templates loaded (for the sandbox overlay and tests). */
  stats() { return { live: this.live.size, pooled: [...this.pool.values()].reduce((n, a) => n + a.length, 0), loaded: [...this.tpl.values()].filter((t) => t !== "loading" && t !== "failed").length }; }
  /** Floor swap: free every skeleton, material and geometry; in-flight loads are discarded. The next floor loads only what its spawn table needs. */
  disposeAll() {
    this.gen++;
    for (const r of this.live) r.dispose(); this.live.clear();
    for (const a of this.pool.values()) for (const r of a) r.dispose(); this.pool.clear();
    for (const t of this.tpl.values()) if (t !== "loading" && t !== "failed") disposeTree(t.scene);
    this.tpl.clear();
  }
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) { m.geometry.dispose(); const mt = m.material as THREE.Material | THREE.Material[]; (Array.isArray(mt) ? mt : [mt]).forEach((x) => x.dispose()); }
    const sk = o as THREE.SkinnedMesh; if (sk.isSkinnedMesh) sk.skeleton?.dispose();
  });
}
