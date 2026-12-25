/**
 * World particles: dust, smoke, embers, debris and monster spatter, plus the splats that stay on the floor.
 * Cosmetic only (Math.random is fine here). Three draw calls at most: soft dots, spark streaks, floor splats.
 */
import * as THREE from "three";
import type { Vec3 } from "@stratum/shared";

export type ImpactKind = "flesh" | "wood" | "stone";
export type PuffKind = "chalk" | "graphite" | "spark";

const MAX = 420, SPLATS = 64;
/** behaviour bits per particle */
const enum P { dust, smoke, spark, chip, gore }

type RGB = readonly [number, number, number];
// linear-light values: the renderer's exposure and gamma lift these a lot, so they are kept low
const CHALK: RGB = [0.5, 0.48, 0.42], GRAPHITE: RGB = [0.05, 0.05, 0.062], EMBER: RGB = [1, 0.5, 0.12];
const GORE: RGB = [0.055, 0.001, 0.002], GORE_HI: RGB = [0.16, 0.006, 0.004], SPLINTER: RGB = [0.16, 0.08, 0.028], ROCK: RGB = [0.11, 0.1, 0.09], SMOKE: RGB = [0.06, 0.056, 0.052];

function splatTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  let s = 7; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  g.beginPath();
  for (let i = 0; i <= 18; i++) { const a = (i / 18) * Math.PI * 2, d = 10 + r() * 11; g[i ? "lineTo" : "moveTo"](32 + Math.cos(a) * d, 32 + Math.sin(a) * d); }
  g.fill();
  for (let i = 0; i < 22; i++) { const a = r() * Math.PI * 2, d = 17 + r() * 13; g.beginPath(); g.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 0.8 + r() * 2.4, 0, Math.PI * 2); g.fill(); }
  return new THREE.CanvasTexture(c);
}

export class Particles {
  readonly group = new THREE.Group();
  private geo = new THREE.BufferGeometry();
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 4);
  private size = new Float32Array(MAX);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private life0 = new Float32Array(MAX);
  private size0 = new Float32Array(MAX);
  private kind = new Uint8Array(MAX);
  private next = 0;
  private live = 0;
  private mat: THREE.PointsMaterial;
  private streakGeo = new THREE.BufferGeometry();
  private streakPos = new Float32Array(MAX * 6);
  private streakCol = new Float32Array(MAX * 6);
  private streakMat: THREE.LineBasicMaterial;
  private splatTex = splatTexture();
  private splatGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private splatMat: THREE.MeshBasicMaterial;
  private splats: THREE.InstancedMesh;
  private splatN = 0;
  private splatNext = 0;
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private s = new THREE.Vector3(); private up = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 4));
    this.geo.setAttribute("psize", new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.PointsMaterial({ size: 0.028, vertexColors: true, transparent: true, depthWrite: false });
    // round, soft-edged grains of different sizes instead of identical squares
    this.mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float psize;").replace("gl_PointSize = size;", "gl_PointSize = size * psize;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n{ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; diffuseColor.a *= 1.0 - smoothstep(0.35, 1.0, d); }");
    };
    this.mat.customProgramCacheKey = () => "soft-grain";
    const pts = new THREE.Points(this.geo, this.mat); pts.frustumCulled = false;
    this.streakGeo.setAttribute("position", new THREE.BufferAttribute(this.streakPos, 3));
    this.streakGeo.setAttribute("color", new THREE.BufferAttribute(this.streakCol, 3));
    this.streakMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const streaks = new THREE.LineSegments(this.streakGeo, this.streakMat); streaks.frustumCulled = false;
    this.splatMat = new THREE.MeshBasicMaterial({ map: this.splatTex, color: 0x1e0204, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.splats = new THREE.InstancedMesh(this.splatGeo, this.splatMat, SPLATS); this.splats.count = 0; this.splats.frustumCulled = false; this.splats.renderOrder = -1;
    this.group.add(this.splats, pts, streaks);
    this.clear();
  }

  private spawn(kind: P, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: RGB, a = 1) {
    const i = this.next; this.next = (this.next + 1) % MAX;
    if (this.life[i]! <= 0) this.live++;
    this.kind[i] = kind;
    const i3 = i * 3, i4 = i * 4;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.life[i] = this.life0[i] = life; this.size[i] = this.size0[i] = size;
    this.col[i4] = c[0]; this.col[i4 + 1] = c[1]; this.col[i4 + 2] = c[2]; this.col[i4 + 3] = a;
  }

  /** A column of dust or embers where something came apart (pos is at its feet). */
  puff(pos: Vec3, kind: PuffKind, count: number) {
    const c = kind === "chalk" ? CHALK : kind === "graphite" ? GRAPHITE : EMBER;
    for (let n = 0; n < count; n++) {
      const a = Math.random() * 6.283, r = Math.random() * 0.45;
      this.spawn(kind === "spark" ? P.spark : P.dust, pos[0] + Math.cos(a) * r * 0.3, pos[1] + 0.3 + Math.random() * 1.6, pos[2] + Math.sin(a) * r * 0.3,
        Math.cos(a) * (0.4 + r * 2.5), Math.random() * 1.6 - 0.2, Math.sin(a) * (0.4 + r * 2.5), 0.7 + Math.random() * 0.9, 0.6 + Math.random() * 1.2, c);
    }
    if (kind !== "spark" && count >= 12) this.smoke([pos[0], pos[1] + 0.9, pos[2]], 4, c === CHALK ? CHALK : SMOKE);
  }

  smoke(pos: Vec3, count: number, c: RGB = SMOKE) {
    for (let n = 0; n < count; n++) {
      const j = () => (Math.random() - 0.5);
      this.spawn(P.smoke, pos[0] + j() * 0.25, pos[1] + j() * 0.25, pos[2] + j() * 0.25, j() * 0.35, 0.15 + Math.random() * 0.3, j() * 0.35, 0.7 + Math.random() * 0.8, 2.5 + Math.random() * 3, c, 0.16);
    }
  }

  /** A blow landing at `pos`. `from` (the camera) makes the spray come back toward whoever struck. */
  impact(pos: Vec3, kind: ImpactKind, count: number, from?: { x: number; z: number }) {
    let dx = 0, dz = 0;
    if (from) { dx = from.x - pos[0]; dz = from.z - pos[2]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
    // start just proud of the surface so it is not buried inside the body it hit
    const x = pos[0] + dx * 0.3, y = pos[1], z = pos[2] + dz * 0.3;
    const j = () => (Math.random() - 0.5);
    for (let n = 0; n < count; n++) {
      const vx = dx * (0.3 + Math.random()) + j() * 2.6, vy = Math.random() * 2.2 - 0.4, vz = dz * (0.3 + Math.random()) + j() * 2.6;
      if (kind === "flesh") this.spawn(P.gore, x + j() * 0.15, y + j() * 0.25, z + j() * 0.15, vx, vy, vz, 0.9 + Math.random() * 0.6, 0.7 + Math.random() * 1.2, n % 3 ? GORE : GORE_HI);
      else this.spawn(P.chip, x + j() * 0.2, y + j() * 0.3, z + j() * 0.2, vx, vy + 0.6, vz, 1 + Math.random(), 0.6 + Math.random() * 1, kind === "wood" ? SPLINTER : ROCK);
    }
    const sparks = kind === "stone" ? 9 : kind === "flesh" ? 3 : 2;
    for (let n = 0; n < sparks; n++) this.spawn(P.spark, x, y, z, dx + j() * 4, Math.random() * 2.5, dz + j() * 4, 0.18 + Math.random() * 0.25, 0.8, EMBER);
    if (kind !== "flesh") this.smoke([x, y, z], 3, SMOKE);
  }

  private splat(x: number, z: number, r: number) {
    this.q.setFromAxisAngle(this.up, Math.random() * 6.283);
    this.m4.compose(this.v.set(x, 0.015 + Math.random() * 0.004, z), this.q, this.s.set(r, 1, r));
    this.splats.setMatrixAt(this.splatNext, this.m4);
    this.splatNext = (this.splatNext + 1) % SPLATS;
    this.splatN = Math.min(SPLATS, this.splatN + 1);
    this.splats.count = this.splatN; this.splats.instanceMatrix.needsUpdate = true;
  }

  update(dt: number) {
    if (!this.live) return;
    const p = this.pos, v = this.vel;
    let streaks = 0;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i]! <= 0) continue;
      const x = i * 3, y = x + 1, z = x + 2, k = this.kind[i]!;
      const life = (this.life[i] = this.life[i]! - dt);
      if (life <= 0) { p[y] = -100; this.live--; continue; }
      const g = k === P.smoke ? -0.15 : k === P.dust ? 1.2 : k === P.spark ? 4 : 7.5;
      const drag = k === P.smoke || k === P.dust ? 1.5 : 0.6;
      v[y] = v[y]! - dt * g; v[x] = v[x]! * (1 - dt * drag); v[z] = v[z]! * (1 - dt * drag);
      p[x] = p[x]! + v[x]! * dt; p[y] = p[y]! + v[y]! * dt; p[z] = p[z]! + v[z]! * dt;
      if (p[y]! < 0.02 && k >= P.spark) {
        p[y] = 0.02;
        if (k === P.gore) { if (this.size0[i]! > 1.2 && Math.random() < 0.7) this.splat(p[x]!, p[z]!, 0.12 + Math.random() * 0.3); this.life[i] = 0; p[y] = -100; this.live--; continue; }
        v[y] = Math.abs(v[y]!) * 0.32; v[x] = v[x]! * 0.6; v[z] = v[z]! * 0.6; // bounce and skid
      }
      const t = life / this.life0[i]!;
      if (k === P.smoke) { this.size[i] = this.size0[i]! * (1 + (1 - t) * 1.2); this.col[i * 4 + 3] = 0.16 * Math.min(1, t * 1.6); }
      else this.col[i * 4 + 3] = Math.min(1, life * 2.2);
      if (k === P.spark) {
        const o = streaks++ * 6, f = Math.min(1, life * 5);
        const px = p[x]!, py = p[y]!, pz = p[z]!;
        this.streakPos[o] = px; this.streakPos[o + 1] = py; this.streakPos[o + 2] = pz;
        this.streakPos[o + 3] = px - v[x]! * 0.035; this.streakPos[o + 4] = py - v[y]! * 0.035; this.streakPos[o + 5] = pz - v[z]! * 0.035;
        this.streakCol[o] = f; this.streakCol[o + 1] = f * 0.72; this.streakCol[o + 2] = f * 0.3;
        this.streakCol[o + 3] = f * 0.35; this.streakCol[o + 4] = f * 0.1; this.streakCol[o + 5] = 0;
      }
    }
    this.streakGeo.setDrawRange(0, streaks * 2);
    this.streakGeo.attributes.position!.needsUpdate = true; this.streakGeo.attributes.color!.needsUpdate = true;
    this.geo.attributes.position!.needsUpdate = true; this.geo.attributes.color!.needsUpdate = true; this.geo.attributes.psize!.needsUpdate = true;
  }

  clear() {
    this.life.fill(0); this.live = 0;
    for (let i = 0; i < MAX; i++) this.pos[i * 3 + 1] = -100;
    this.geo.attributes.position!.needsUpdate = true;
    this.streakGeo.setDrawRange(0, 0);
    this.splatN = this.splatNext = 0; this.splats.count = 0;
  }

  get textures(): THREE.Texture[] { return [this.splatTex]; }

  dispose() {
    this.group.removeFromParent();
    this.splats.dispose();
    for (const d of [this.geo, this.mat, this.streakGeo, this.streakMat, this.splatGeo, this.splatMat, this.splatTex]) d.dispose();
  }
}
