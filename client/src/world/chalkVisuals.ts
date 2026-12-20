/**
 * S21 + S23: Chalk wall decal renderer (Safe, Danger, Verified, Question) with Last Lamp glow.
 * Fake (private) marks render identically to shared marks so there is no visual tell until dissolved.
 * Zero per-frame Map-key copies; disposes all textures & geometries cleanly on floor swap.
 */
import * as THREE from "three";

export type ChalkKind = "safe" | "danger" | "verified" | "question";
export interface ChalkMarkView {
  id: string;
  kind: ChalkKind;
  x: number;
  z: number;
  /** Wall face index: 0 = +Z, 1 = -Z, 2 = +X, 3 = -X */
  face: number;
  by?: string;
}

const FACE_YAW: readonly number[] = [0, Math.PI, Math.PI / 2, -Math.PI / 2];
const FACE_OFF: readonly [number, number][] = [
  [0, 0.04],
  [0, -0.04],
  [0.04, 0],
  [-0.04, 0],
];

const KIND_COLOR: Record<ChalkKind, string> = {
  safe: "#e8f2dc",
  danger: "#f5c2b2",
  verified: "#c6f2d4",
  question: "#f4e6b8",
};

function drawChalkGlyph(kind: ChalkKind): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 64, 64);
  ctx.strokeStyle = KIND_COLOR[kind];
  ctx.fillStyle = KIND_COLOR[kind];
  ctx.lineWidth = 4.5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (kind === "safe") {
    // Circle + check tick
    ctx.beginPath();
    ctx.arc(32, 32, 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(22, 33);
    ctx.lineTo(29, 41);
    ctx.lineTo(43, 24);
    ctx.stroke();
  } else if (kind === "danger") {
    // Jagged X
    ctx.beginPath();
    ctx.moveTo(16, 16); ctx.lineTo(28, 30); ctx.lineTo(48, 48);
    ctx.moveTo(48, 16); ctx.lineTo(35, 31); ctx.lineTo(16, 48);
    ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(12, 32); ctx.lineTo(18, 28); ctx.moveTo(52, 32); ctx.lineTo(46, 36);
    ctx.stroke();
  } else if (kind === "verified") {
    // Double check tick
    ctx.beginPath();
    ctx.moveTo(13, 33); ctx.lineTo(22, 43); ctx.lineTo(38, 22);
    ctx.moveTo(27, 33); ctx.lineTo(36, 43); ctx.lineTo(52, 22);
    ctx.stroke();
  } else {
    // Question mark
    ctx.beginPath();
    ctx.arc(32, 24, 11, Math.PI, 0.25 * Math.PI, false);
    ctx.quadraticCurveTo(32, 34, 32, 39);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(32, 49, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export class ChalkVisuals {
  readonly group = new THREE.Group();
  private readonly geo = new THREE.PlaneGeometry(0.68, 0.68);
  private readonly mats: Record<ChalkKind, THREE.MeshBasicMaterial>;
  private readonly texs: THREE.CanvasTexture[] = [];
  private readonly meshes = new Map<string, { mesh: THREE.Mesh; kind: ChalkKind }>();
  private readonly deadIds: string[] = [];
  private lastLamp = false;

  constructor(scene: THREE.Scene) {
    this.group.name = "chalkMarks";
    const mk = (k: ChalkKind) => {
      const tex = drawChalkGlyph(k);
      this.texs.push(tex);
      return new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        fog: true,
        side: THREE.DoubleSide,
      });
    };
    this.mats = {
      safe: mk("safe"),
      danger: mk("danger"),
      verified: mk("verified"),
      question: mk("question"),
    };
    scene.add(this.group);
  }

  /** During S23 Last Lamp (~25s lights-out), chalk glows faintly above fog so it guides the squad. */
  setLastLamp(on: boolean) {
    if (this.lastLamp === on) return;
    this.lastLamp = on;
    for (const k of ["safe", "danger", "verified", "question"] as const) {
      const m = this.mats[k];
      m.fog = !on;
      m.opacity = on ? 0.96 : 0.88;
      m.needsUpdate = true;
    }
  }

  sync(marks: readonly ChalkMarkView[]) {
    const seen = new Set<string>();
    for (let i = 0; i < marks.length; i++) {
      const mk = marks[i]!;
      seen.add(mk.id);
      let entry = this.meshes.get(mk.id);
      if (!entry) {
        const mesh = new THREE.Mesh(this.geo, this.mats[mk.kind]);
        this.group.add(mesh);
        entry = { mesh, kind: mk.kind };
        this.meshes.set(mk.id, entry);
      } else if (entry.kind !== mk.kind) {
        entry.kind = mk.kind;
        entry.mesh.material = this.mats[mk.kind];
      }
      const f = ((mk.face | 0) & 3);
      const off = FACE_OFF[f]!;
      entry.mesh.position.set(mk.x + off[0], 1.35, mk.z + off[1]);
      entry.mesh.rotation.set(0, FACE_YAW[f]!, 0);
    }
    this.deadIds.length = 0;
    for (const id of this.meshes.keys()) if (!seen.has(id)) this.deadIds.push(id);
    for (let i = 0; i < this.deadIds.length; i++) {
      this.remove(this.deadIds[i]!);
    }
  }

  remove(id: string) {
    const entry = this.meshes.get(id);
    if (!entry) return;
    entry.mesh.removeFromParent();
    this.meshes.delete(id);
  }

  dispose() {
    for (const id of this.meshes.keys()) this.meshes.get(id)?.mesh.removeFromParent();
    this.meshes.clear();
    this.geo.dispose();
    for (const k of ["safe", "danger", "verified", "question"] as const) this.mats[k].dispose();
    for (const t of this.texs) t.dispose();
    this.texs.length = 0;
    this.group.removeFromParent();
  }
}
