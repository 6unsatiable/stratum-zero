/**
 * Draws the pieces from shared/floorStory.ts and shows their words when a player stops to look.
 * All props merge into one vertex-coloured mesh and all signs share one canvas atlas, so a floor costs two draw calls.
 * Local space per piece: x along the wall, y up, +z out of the wall (the face sits at z = 0; rough rock bulges ~0.1).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { storyInView, type StoryPiece } from "@stratum/shared";
import { chamferBox } from "./propKit";
import { applyPS1 } from "../engine/renderer";

const TIMBER = 0x5a4029, BRASS = 0x9a7a3a, IRON = 0x4a4a4c, RUST = 0x6b3a22, CLOTH = 0x3d4438, PAPER = 0xb8ad90,
  CHALK = 0xd8d2c0, BONE = 0xb7ad97, DARK = 0x17140f, TIN = 0x8a8d8c, RED = 0x7a3226, BASALT = 0x3a3d45, WATER = 0x0d2326, LAMP = 0xc9a24a;

type V = [number, number, number];
interface Kit {
  box(size: V, pos: V, color: number, rot?: V): void;
  cyl(r: number, len: number, pos: V, color: number, rot?: V, seg?: number): void;
  ball(r: number, pos: V, color: number): void;
}

const bench = (k: Kit) => { k.box([1.4, 0.07, 0.26], [0, 0.45, 0.2], TIMBER); for (const x of [-0.6, 0.6]) k.box([0.09, 0.45, 0.22], [x, 0.22, 0.2], TIMBER); };

const BUILD: Record<string, (k: Kit) => void> = {
  // landmarks
  bell_frame: (k) => {
    for (const x of [-1.35, 1.35]) k.box([0.18, 3.4, 0.18], [x, 1.7, 0.2], TIMBER);
    k.box([3, 0.22, 0.22], [0, 3.35, 0.2], TIMBER);
    k.cyl(0.16, 0.3, [0, 3.05, 0.2], BRASS); k.cyl(0.34, 0.75, [0, 2.55, 0.14], BRASS, [0, 0, 0], 10); k.cyl(0.46, 0.12, [0, 2.13, 0.14], BRASS, [0, 0, 0], 10);
    k.cyl(0.02, 1.5, [0.05, 1.35, 0.24], PAPER, [0, 0, 0.05]); k.ball(0.07, [0.09, 0.6, 0.24], PAPER);
  },
  submerged_hoist: (k) => {
    k.box([2.4, 0.02, 0.5], [0, 0.02, 0.33], WATER);
    k.cyl(0.62, 0.16, [-0.35, 0.55, 0.18], RUST, [Math.PI / 2, 0, 0], 12); k.cyl(0.16, 0.24, [-0.35, 0.55, 0.2], BRASS, [Math.PI / 2, 0, 0], 8);
    for (let i = 0; i < 4; i++) k.box([1.1, 0.06, 0.05], [-0.35, 0.55, 0.22], IRON, [0, 0, (i * Math.PI) / 4]);
    k.cyl(0.035, 2.8, [0.27, 2, 0.2], IRON); k.box([0.5, 0.5, 0.2], [0.85, 0.25, 0.2], RUST, [0, 0, 0.18]); k.box([0.14, 3.2, 0.14], [1.2, 1.6, 0.18], IRON);
  },
  choir_pillar: (k) => {
    k.cyl(0.24, 3.55, [0, 1.78, 0.1], BASALT, [0, 0, 0], 6); k.cyl(0.17, 2.6, [-0.42, 1.3, 0.1], BASALT, [0, 0, 0], 6); k.cyl(0.17, 3, [0.42, 1.5, 0.1], BASALT, [0, 0, 0], 6);
    for (let i = 0; i < 6; i++) k.box([0.09, 0.09, 0.03], [(i % 2) * 0.08 - 0.04, 0.8 + i * 0.36, 0.34], DARK);
  },
  chalk_sundial: (k) => {
    for (const [r, n] of [[0.45, 9], [0.8, 15], [1.2, 21]] as const) for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI;
      k.box([0.11, 0.012, 0.035], [Math.cos(a) * r * 1.3, 0.03, 0.05 + Math.sin(a) * r], CHALK, [0, -a - Math.PI / 2, 0]);
    }
    k.cyl(0.025, 0.55, [0, 0.27, 0.16], IRON); k.ball(0.05, [0, 0.56, 0.16], BRASS);
  },
  // vignettes
  lunch_bench: (k) => { bench(k); k.cyl(0.07, 0.13, [-0.25, 0.55, 0.2], TIN); k.cyl(0.07, 0.13, [0.2, 0.55, 0.22], TIN); },
  tally_post: (k) => { k.box([0.24, 1.9, 0.14], [0, 0.95, 0.18], TIMBER); for (let i = 0; i < 12; i++) k.box([0.13, 0.014, 0.01], [0, 0.75 + i * 0.08, 0.26], CHALK, [0, 0, 0.12]); },
  rail_switch: (k) => { k.box([0.8, 0.14, 0.28], [0, 0.07, 0.2], IRON); k.cyl(0.035, 1, [0.14, 0.55, 0.2], RUST, [0, 0, -0.45]); k.ball(0.08, [0.36, 1, 0.2], RED); },
  canary_hook: (k) => { k.box([0.04, 0.04, 0.26], [0, 1.9, 0.14], BRASS); for (let i = 0; i < 6; i++) k.cyl(0.01, 0.34, [-0.14 + i * 0.056, 0.2, 0.22], BRASS); k.box([0.34, 0.03, 0.2], [0, 0.03, 0.22], BRASS); k.box([0.34, 0.03, 0.2], [0, 0.38, 0.22], BRASS); },
  sump_gauge: (k) => { k.cyl(0.05, 1.2, [0, 0.6, 0.18], RUST); k.cyl(0.26, 0.1, [0, 1.3, 0.18], BRASS, [Math.PI / 2, 0, 0], 12); k.cyl(0.21, 0.02, [0, 1.3, 0.24], CHALK, [Math.PI / 2, 0, 0], 12); k.box([0.02, 0.16, 0.01], [0.05, 1.34, 0.26], RED, [0, 0, -0.7]); },
  pump_bell: (k) => { k.box([0.9, 0.015, 0.45], [0, 0.02, 0.3], WATER); k.cyl(0.24, 0.6, [0, 0.3, 0.09], BRASS, [0, 0, 0], 10); k.ball(0.22, [0, 0.62, 0.09], BRASS); k.cyl(0.05, 1.4, [0, 1.4, 0.14], RUST); },
  salt_line: (k) => { k.box([2.4, 0.05, 0.015], [0, 0.55, 0.015], CHALK); for (let i = 0; i < 9; i++) k.box([0.1, 0.1 + (i % 3) * 0.05, 0.012], [-1.05 + i * 0.26, 0.5, 0.015], CHALK); },
  boot_rack: (k) => { k.box([1.2, 0.05, 0.24], [0, 0.18, 0.2], TIMBER); for (const x of [-0.56, 0.56]) k.box([0.06, 0.17, 0.2], [x, 0.085, 0.2], TIMBER); for (let i = 0; i < 6; i++) { const x = -0.5 + i * 0.2; k.box([0.11, 0.22, 0.13], [x, 0.32, 0.17], DARK); k.box([0.11, 0.08, 0.2], [x, 0.24, 0.22], DARK); } },
  core_drill: (k) => { k.box([0.6, 0.5, 0.26], [-0.2, 0.55, 0.2], RUST); k.cyl(0.07, 1, [0.55, 0.55, 0.2], IRON, [0, 0, Math.PI / 2]); k.cyl(0.12, 0.2, [1.1, 0.55, 0.2], TIN, [0, 0, -Math.PI / 2], 6); for (const x of [-0.45, 0.05]) k.box([0.07, 0.34, 0.07], [x, 0.17, 0.2], IRON); },
  survey_tripod: (k) => { for (const [x, t] of [[-0.3, -0.27], [0, 0], [0.3, 0.27]] as const) k.cyl(0.025, 1.3, [x / 2, 0.62, 0.2], TIMBER, [0, 0, t]); k.box([0.3, 0.14, 0.16], [0, 1.32, 0.2], BRASS); k.cyl(0.006, 0.6, [0, 0.98, 0.3], PAPER); k.cyl(0.05, 0.12, [0, 0.64, 0.3], BRASS); },
  seam_chalk: (k) => { let x = -1.2, y = 1.3; for (let i = 0; i < 8; i++) { const up = i % 2 ? -0.18 : 0.22; k.box([0.36, 0.035, 0.012], [x + 0.16, y + up / 2, 0.015], RED, [0, 0, Math.atan2(up, 0.3)]); x += 0.3; y += up; } },
  breaker_desk: (k) => { k.box([1.2, 0.07, 0.28], [0, 0.82, 0.2], TIMBER); for (const x of [-0.52, 0.52]) k.box([0.08, 0.8, 0.24], [x, 0.4, 0.2], TIMBER); k.box([0.34, 0.03, 0.22], [-0.1, 0.87, 0.2], PAPER, [0, 0.12, 0]); k.box([0.18, 0.015, 0.015], [0.2, 0.87, 0.24], DARK); },
  tuning_post: (k) => { k.cyl(0.03, 0.9, [0, 1.25, 0.2], TIN, [Math.PI / 2 - 1.2, 0, 0]); for (const x of [-0.07, 0.07]) k.box([0.035, 0.5, 0.035], [x, 1.8, 0.2], TIN); k.box([0.17, 0.035, 0.035], [0, 1.55, 0.2], TIN); },
  chalk_circle: (k) => { for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; k.box([0.15, 0.012, 0.04], [Math.cos(a) * 0.75, 0.03, 0.85 + Math.sin(a) * 0.75], CHALK, [0, -a - Math.PI / 2, 0]); } for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; k.box([0.05, 0.012, 0.18], [Math.cos(a) * 0.9, 0.03, 0.85 + Math.sin(a) * 0.9], CHALK, [0, Math.PI / 2 - a, 0]); } },
  coat_hook: (k) => { k.box([0.05, 0.05, 0.22], [0, 1.75, 0.14], BRASS); k.cyl(0.1, 0.16, [0, 1.55, 0.24], BRASS); k.ball(0.06, [0, 1.55, 0.28], LAMP); k.cyl(0.012, 0.14, [0, 1.69, 0.24], BRASS); },
  paper_stack: (k) => { for (let i = 0; i < 7; i++) k.box([0.52 - (i % 3) * 0.04, 0.09, 0.24], [(i % 2) * 0.04, 0.05 + i * 0.095, 0.2], i % 3 ? PAPER : BONE, [0, (i % 2 ? 0.1 : -0.08), 0]); k.box([0.03, 0.68, 0.26], [0, 0.34, 0.2], TIMBER); },
  // remains: a miner slumped against the wall, legs out flat
  remains: (k) => {
    k.box([0.46, 0.6, 0.22], [0, 0.48, 0.2], CLOTH, [-0.12, 0, 0.1]);
    k.ball(0.14, [0.08, 0.9, 0.24], BONE); k.ball(0.165, [0.085, 0.97, 0.22], RUST); k.ball(0.04, [0.09, 1.02, 0.37], LAMP);
    k.box([0.09, 0.04, 0.02], [0.08, 0.89, 0.375], DARK);
    for (const [x, t] of [[-0.14, 0.18], [0.14, -0.3]] as const) { k.box([0.15, 0.13, 0.72], [x - t * 0.3, 0.09, 0.6], CLOTH, [0, -t, 0]); k.box([0.14, 0.2, 0.13], [x - t * 0.62, 0.11, 0.98], DARK, [0, -t, 0]); }
    for (const x of [-0.31, 0.33]) k.box([0.1, 0.52, 0.11], [x, 0.38, 0.27], CLOTH, [-0.35, 0, x * 0.6]);
    k.cyl(0.07, 0.12, [-0.55, 0.07, 0.24], TIN);
  },
};

function kitFor(out: THREE.BufferGeometry[], at: THREE.Matrix4): Kit {
  const c = new THREE.Color();
  const push = (g: THREE.BufferGeometry, pos: V, color: number, rot: V = [0, 0, 0]) => {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    flat.deleteAttribute("uv");
    flat.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
    flat.applyMatrix4(at);
    c.setHex(color);
    // wear baked into the vertex colours: damp and dirt toward the floor, plus a per-corner mottle
    const p = flat.attributes.position!, n = p.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const h = Math.sin(Math.round(p.getX(i) * 40) * 12.9898 + Math.round(p.getY(i) * 40) * 78.233 + Math.round(p.getZ(i) * 40) * 37.719) * 43758.5453;
      const k = (0.72 + 0.28 * Math.min(1, Math.max(0, p.getY(i)) / 0.9)) * (0.82 + 0.36 * (h - Math.floor(h)));
      col.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    flat.setAttribute("color", new THREE.BufferAttribute(col, 3));
    out.push(flat);
  };
  return {
    // bevel anything thick enough to show an edge; paint, chalk and paper stay flat
    box: (s, p, col, r) => push(Math.min(...s) >= 0.05 ? chamferBox(...s, 0.018).clone() : new THREE.BoxGeometry(...s), p, col, r),
    cyl: (rad, len, p, col, r, seg = 6) => push(new THREE.CylinderGeometry(rad, rad, len, seg), p, col, r),
    ball: (rad, p, col) => push(new THREE.IcosahedronGeometry(rad, 0), p, col),
  };
}

const CELL_W = 256, CELL_H = 192;

function paintSign(g: CanvasRenderingContext2D, x: number, y: number, s: StoryPiece): void {
  const chalk = s.style === "graffiti";
  g.save();
  g.translate(x, y);
  if (!chalk) {
    g.fillStyle = s.style === "poster" ? "#b9a574" : "#cfc6ad";
    g.fillRect(8, 6, CELL_W - 16, CELL_H - 12);
    g.strokeStyle = "#3a2c18"; g.lineWidth = 4;
    g.strokeRect(14, 12, CELL_W - 28, CELL_H - 24);
  }
  g.fillStyle = chalk ? "#e6e0cc" : "#241a0e";
  const size = s.style === "poster" ? 22 : 19;
  g.font = `bold ${size}px ui-monospace, Menlo, monospace`;
  g.textAlign = "center"; g.textBaseline = "middle";
  const lines: string[] = [];
  let line = "";
  for (const word of s.text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > CELL_W - 40) { lines.push(line); line = word; } else line = next;
  }
  lines.push(line);
  const lh = size + 3, top = CELL_H / 2 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => g.fillText(l, CELL_W / 2, top + i * lh, CELL_W - 30));
  g.restore();
}

export class FloorStory {
  readonly group = new THREE.Group();
  private readonly trash: Array<{ dispose(): void }> = [];
  private card: HTMLDivElement | null = null;
  private shown: StoryPiece | null = null;

  constructor(private readonly pieces: readonly StoryPiece[]) {
    this.group.name = "floor-story";
    this.group.userData.fogCull = true; // fogCull judges a plain Group by its origin, which would hide the whole floor's pieces
    const parts: THREE.BufferGeometry[] = [];
    const signs = pieces.filter((p) => p.kind === "sign");
    for (const p of pieces) {
      const build = BUILD[p.kind === "remains" ? "remains" : p.id];
      if (build) build(kitFor(parts, new THREE.Matrix4().makeRotationY(p.yaw).setPosition(p.x, 0, p.z)));
      // posters and notices are pasted to a plank board set into the rock, so they never hang in front of the wall
      if (p.kind === "sign" && p.style !== "graffiti") kitFor(parts, new THREE.Matrix4().makeRotationY(p.yaw).setPosition(p.x, 0, p.z)).box([1.24, 0.94, 0.13], [0, 1.6, -0.055], 0x2e2116);
    }
    if (parts.length) {
      const geo = mergeGeometries(parts)!;
      parts.forEach((g) => g.dispose());
      const mat = applyPS1(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x0c0a07 }), { breathe: false });
      this.group.add(new THREE.Mesh(geo, mat));
      this.trash.push(geo, mat);
    }
    if (signs.length) this.buildSigns(signs);
  }

  private buildSigns(signs: readonly StoryPiece[]): void {
    const canvas = document.createElement("canvas");
    const cols = 2, rows = Math.ceil(signs.length / cols);
    canvas.width = cols * CELL_W; canvas.height = rows * CELL_H;
    const g = canvas.getContext("2d");
    if (!g) return;
    const quads = signs.map((s, i) => {
      const cx = i % cols, cy = Math.floor(i / cols);
      paintSign(g, cx * CELL_W, cy * CELL_H, s);
      const q = new THREE.PlaneGeometry(1.3, 0.98);
      const uv = q.attributes.uv!;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (cx + uv.getX(k)) / cols, 1 - (cy + 1 - uv.getY(k)) / rows);
      q.translate(0, s.style === "graffiti" ? 1.35 : 1.6, 0.018);
      q.applyMatrix4(new THREE.Matrix4().makeRotationY(s.yaw).setPosition(s.x, 0, s.z));
      return q;
    });
    const geo = mergeGeometries(quads)!;
    quads.forEach((q) => q.dispose());
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    // tinted well down: the headlamp at reading distance washes pale paper to white
    const mat = applyPS1(new THREE.MeshLambertMaterial({ map: tex, color: 0x4a4640, alphaTest: 0.4, emissive: 0x0a0908, emissiveMap: tex }), { breathe: false, jitter: false });
    this.group.add(new THREE.Mesh(geo, mat));
    this.trash.push(geo, mat, tex);
  }

  /** Show the words of whatever the player is stopped in front of; hide them when they look or walk away. */
  update(px: number, pz: number, yaw: number, reading: boolean): void {
    const s = reading ? storyInView(this.pieces, px, pz, -Math.sin(yaw), -Math.cos(yaw)) : null;
    if (s === this.shown) return;
    this.shown = s;
    if (!s) { this.card?.remove(); this.card = null; return; }
    if (!this.card) {
      this.card = document.createElement("div");
      this.card.id = "story-card";
      this.card.style.cssText = "position:fixed;left:50%;top:22%;transform:translateX(-50%);width:min(26em,72vw);padding:8px 14px;box-sizing:border-box;background:rgba(14,12,9,.86);border-left:3px solid #9a7a3a;color:#ece4d3;font:14px/1.45 ui-monospace,Menlo,monospace;text-align:center;pointer-events:none;z-index:6";
      document.body.appendChild(this.card);
    }
    const title = document.createElement("div");
    title.textContent = s.title;
    title.style.cssText = "font-weight:700;color:#d8b060;margin-bottom:2px";
    this.card.replaceChildren(title, document.createTextNode(s.text));
  }

  dispose(): void {
    this.card?.remove(); this.card = null; this.shown = null;
    this.group.removeFromParent();
    this.trash.forEach((t) => t.dispose());
    this.trash.length = 0;
  }
}
