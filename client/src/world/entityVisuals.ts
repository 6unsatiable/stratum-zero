import * as THREE from "three";
import { mulberry32, ENEMY_STATS, type CharacterConfig, type EnemyId, type ItemView, type Rng, type Vec3 } from "@stratum/shared";
import { Avatar, buildItemModel, type ItemModel } from "./characterMesh";
import { generateTexture } from "./textures";

/**
 * 2.5D charcoal/ink billboards (procedurally drawn on canvas, 4-8 FPS stepped animation with jagged jitter),
 * pickups, crates (fake = jitter), barricades, road flares, whisperer chalk scratches, mimic avatar/spider, dissolve particles.
 *
 *   const ents = new EntityRenderer(); scene.add(ents.group); ents.setCamera(camera);
 *   ents.setPlayerConfigs(new Map([[id, cfg]]));          // so Mimics can wear a teammate's CharacterConfig (entity.disguise = player id)
 *   ents.sync(interpolatedEntities, snapshot.items, dt);  // every frame
 *   ents.dissolve(pos);                                    // reality_result "dissolved"/"shatter": chalk dust pop (entity is removed by next sync)
 *   ents.setWatchActive(true)                              // pocket watch: real glints freeze, fake items jitter
 *   ents.dispose()
 */

export interface EntityView {
  id: string; archetype: EnemyId; scope?: "shared" | "private"; pos: Vec3; yaw: number; anim?: string; frame?: number;
  hp?: number; maxHp?: number; disguise?: string; alert?: number; staggered?: boolean; boss?: boolean;
}

// ───────────────────────── sprite drawing ─────────────────────────
type G = CanvasRenderingContext2D;
type Pt = [number, number];
const INK = "#0b0b0d", CHAR = "#242427", GREY = "#58585e", LGREY = "#8d8d92", CHALK = "#ece9dd";

interface Spec { w: number; h: number; cw: number; ch: number; frames: number; fps: number; jitter: number }
const SPECS: Record<EnemyId, Spec> = {
  shadow_tall: { w: 1.1, h: 2.7, cw: 128, ch: 256, frames: 6, fps: 5, jitter: 0.03 },
  eye_cluster: { w: 2.0, h: 2.0, cw: 128, ch: 128, frames: 6, fps: 6, jitter: 0.012 },
  static_husk: { w: 1.4, h: 2.4, cw: 128, ch: 256, frames: 6, fps: 7, jitter: 0.045 },
  mimic: { w: 1.5, h: 1.1, cw: 128, ch: 128, frames: 6, fps: 6, jitter: 0.05 },
  whisperer: { w: 0.5, h: 0.5, cw: 64, ch: 64, frames: 6, fps: 8, jitter: 0 },
  grinning_man: { w: 1.4, h: 2.1, cw: 128, ch: 256, frames: 5, fps: 5, jitter: 0.03 },
  spiral_hound: { w: 1.8, h: 1.2, cw: 128, ch: 128, frames: 6, fps: 8, jitter: 0.05 },
  foreman: { w: 1.9, h: 3.4, cw: 128, ch: 256, frames: 5, fps: 4, jitter: 0.025 },
};

function jl(g: G, pts: Pt[], w: number, col: string, j: Rng, jit = 1.2) {
  g.strokeStyle = col; g.lineWidth = w; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath();
  pts.forEach(([x, y], i) => { const px = x + (j() - 0.5) * jit * 2, py = y + (j() - 0.5) * jit * 2; i ? g.lineTo(px, py) : g.moveTo(px, py); });
  g.stroke();
}
function hatch(g: G, clip: () => void, angle: number, gap: number, w: number, col: string, j: Rng, W: number, H: number, alpha = 0.7) {
  g.save(); g.beginPath(); clip(); g.clip();
  g.strokeStyle = col; g.globalAlpha = alpha; g.lineWidth = w; g.lineCap = "round";
  const dx = Math.cos(angle), dy = Math.sin(angle), n = Math.hypot(W, H);
  for (let o = -n; o < n; o += gap) {
    const cx = W / 2 + -dy * o, cy = H / 2 + dx * o;
    g.beginPath(); g.moveTo(cx - dx * n + (j() - 0.5) * 3, cy - dy * n); g.lineTo(cx + dx * n, cy + dy * n + (j() - 0.5) * 3); g.stroke();
  }
  g.restore();
}
const ellipsePath = (g: G, x: number, y: number, rx: number, ry: number, rot = 0) => { g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); };
function polyPath(g: G, pts: Pt[]) { pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }
function wobblePoly(pts: Pt[], j: Rng, a: number): Pt[] { return pts.map(([x, y]) => [x + (j() - 0.5) * a * 2, y + (j() - 0.5) * a * 2] as Pt); }

function drawShadowTall(g: G, f: number, base: Rng, j: Rng) {
  const sway = Math.sin(f * 1.1) * 5, arm = Math.sin(f * 0.9 + 1) * 4;
  const body = wobblePoly([[52, 58], [76, 58], [86, 70], [80, 130], [74, 190], [76, 250], [66, 252], [64, 200], [62, 250], [52, 252], [54, 190], [48, 130], [42, 70]], j, 1.6).map(([x, y]) => [x + sway * (1 - y / 256), y] as Pt);
  g.fillStyle = INK; g.beginPath(); polyPath(g, body); g.fill();
  g.beginPath(); ellipsePath(g, 64 + sway, 34, 11, 16, (j() - 0.5) * 0.1); g.fill();
  for (const s of [-1, 1]) { // long arms and fingers
    const ox = 64 + s * 24;
    const pts: Pt[] = [[64 + s * 20, 64], [ox + s * 10, 110], [ox + s * (6 + arm), 170], [ox + s * (10 + arm), 214]];
    jl(g, pts, 7, INK, j, 1.4); jl(g, pts, 1.2, GREY, j, 1.8);
    for (let k = 0; k < 5; k++) jl(g, [[ox + s * (10 + arm), 214], [ox + s * (8 + arm + (k - 2) * 3.4), 246 - Math.abs(k - 2) * 4 + j() * 4]], 1.5, INK, j, 0.8);
  }
  hatch(g, () => polyPath(g, body), -0.9, 5, 1.1, GREY, j, 128, 256, 0.45);
  jl(g, [...body.slice(), body[0]!], 1.4, CHAR, j, 1.6); jl(g, body.slice(0, 7), 0.9, LGREY, j, 2.2);
  g.fillStyle = "rgba(255,255,255,0.22)"; g.beginPath(); g.arc(59 + sway, 33, 4, 0, 7); g.arc(69 + sway, 33, 4, 0, 7); g.fill();
  g.fillStyle = "#fff"; g.beginPath(); g.arc(59 + sway, 33, 1.3, 0, 7); g.arc(69 + sway, 33, 1.3, 0, 7); g.fill();
  void base;
}

function drawEyeCluster(g: G, f: number, base: Rng, j: Rng) {
  g.fillStyle = "rgba(20,20,22,0.85)";
  for (let i = 0; i < 9; i++) { g.beginPath(); ellipsePath(g, 64 + (base() - 0.5) * 60, 64 + (base() - 0.5) * 60, 22 + base() * 18, 16 + base() * 16, base() * 3); g.fill(); }
  hatch(g, () => { ellipsePath(g, 64, 64, 56, 52); }, 0.7, 4, 1, GREY, j, 128, 128, 0.35);
  const n = 15;
  for (let i = 0; i < n; i++) {
    const ang = base() * 6.28, rad = base() * 42, x = 64 + Math.cos(ang) * rad, y = 64 + Math.sin(ang) * rad * 0.9, sz = 6 + base() * 9, rot = (base() - 0.5) * 1.2;
    const blink = j() < 0.12;
    g.save(); g.translate(x, y); g.rotate(rot);
    if (blink) { jl(g, [[-sz, 0], [0, 2], [sz, 0]], 1.6, CHALK, j, 0.6); g.restore(); continue; }
    g.fillStyle = "#e4e1d4"; g.beginPath(); g.moveTo(-sz, 0); g.quadraticCurveTo(0, -sz * 0.75, sz, 0); g.quadraticCurveTo(0, sz * 0.75, -sz, 0); g.fill();
    g.strokeStyle = INK; g.lineWidth = 1.4; g.stroke();
    const px = (j() - 0.5) * sz * 0.5, py = (j() - 0.5) * sz * 0.3;
    g.fillStyle = "#101012"; g.beginPath(); g.arc(px, py, sz * 0.38, 0, 7); g.fill();
    g.fillStyle = "#fff"; g.beginPath(); g.arc(px - sz * 0.12, py - sz * 0.12, Math.max(1, sz * 0.1), 0, 7); g.fill();
    jl(g, [[-sz * 1.1, -sz * 0.1], [0, -sz * 0.9], [sz * 1.1, -sz * 0.1]], 1.2, GREY, j, 0.8);
    g.restore();
  }
  for (let i = 0; i < 8; i++) jl(g, [[base() * 128, base() * 128], [base() * 128, base() * 128]], 0.8, LGREY, j, 2);
}

function drawHusk(g: G, f: number, base: Rng, j: Rng) {
  const lean = Math.sin(f * 0.8) * 4;
  // spine + limbs (ink)
  jl(g, [[64 + lean, 52], [64 + lean * 0.6, 100], [64, 150], [64 - lean * 0.4, 196]], 6, INK, j, 1.2);
  g.fillStyle = INK; g.beginPath(); ellipsePath(g, 64 + lean, 30, 14, 19); g.fill();
  g.fillStyle = "#000"; g.beginPath(); ellipsePath(g, 58 + lean, 28, 4, 5); ellipsePath(g, 71 + lean, 28, 4, 5); g.fill(); // sockets
  jl(g, [[57 + lean, 44], [71 + lean, 44]], 1.2, LGREY, j, 0.5);
  for (let i = 0; i < 7; i++) { // ribs
    const y = 66 + i * 11, w = 24 - Math.abs(i - 2) * 2;
    jl(g, [[64 + lean * 0.8 - w, y + 6], [64 + lean * 0.8, y], [64 + lean * 0.8 + w, y + 6]], 2.6, INK, j, 1); jl(g, [[64 - w + lean * 0.8, y + 6], [64 + lean * 0.8, y], [64 + w + lean * 0.8, y + 6]], 0.8, LGREY, j, 1.2);
  }
  for (const s of [-1, 1]) { // arms and legs
    jl(g, [[64 + s * 24, 62], [64 + s * 34, 110], [64 + s * (30 + Math.sin(f + s) * 6), 170]], 5, INK, j, 1.4);
    jl(g, [[64 + s * 8, 196], [64 + s * 16, 226], [64 + s * (16 + Math.sin(f * 1.3 + s) * 3), 252]], 5, INK, j, 1.2);
    for (let k = 0; k < 4; k++) jl(g, [[64 + s * 30, 170], [64 + s * (36 + k * 2), 186 + k * 3]], 1.3, INK, j, 0.8);
  }
  // barbed wire wrap
  g.lineCap = "round";
  for (let w = 0; w < 4; w++) {
    const pts: Pt[] = []; const y0 = 56 + w * 38;
    for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push([30 + t * 68 + (j() - 0.5) * 3, y0 + Math.sin(t * 9 + w + f) * 9 + t * 14]); }
    jl(g, pts, 1.3, LGREY, j, 0.7);
    for (let i = 0; i < pts.length; i += 2) { const [x, y] = pts[i]!; const a = (j() - 0.5) * 3; jl(g, [[x - 4 * Math.cos(a), y - 4 * Math.sin(a)], [x + 4 * Math.cos(a), y + 4 * Math.sin(a)]], 1.1, CHALK, j, 0.4); jl(g, [[x - 4 * Math.sin(a), y + 4 * Math.cos(a)], [x + 4 * Math.sin(a), y - 4 * Math.cos(a)]], 1.1, CHALK, j, 0.4); }
  }
  for (let i = 0; i < 12; i++) { const x = 28 + base() * 72, y = 20 + base() * 220, a = j() * 6.28; jl(g, [[x, y], [x + Math.cos(a) * 9, y + Math.sin(a) * 9]], 1.1, GREY, j, 0.5); } // jittering spikes
}

function drawSpider(g: G, f: number, base: Rng, j: Rng) {
  const bob = Math.sin(f * 1.4) * 3;
  g.fillStyle = INK; g.beginPath(); ellipsePath(g, 64, 66 + bob, 18, 13); ellipsePath(g, 64, 50 + bob, 10, 9); g.fill();
  for (let i = 0; i < 8; i++) {
    const s = i < 4 ? -1 : 1, k = i % 4, spread = 18 + k * 12;
    const kneeX = 64 + s * (30 + k * 6), kneeY = 28 + k * 10 + bob + (j() - 0.5) * 4;
    const footX = 64 + s * (46 + spread * 0.45 + Math.sin(f + k) * 5), footY = 104 + (k % 2) * 6;
    jl(g, [[64 + s * 8, 62 + bob + k * 2], [kneeX, kneeY], [footX, footY]], 3.2, INK, j, 1.2); jl(g, [[64 + s * 8, 62 + bob + k * 2], [kneeX, kneeY], [footX, footY]], 0.9, GREY, j, 1.6);
  }
  hatch(g, () => { ellipsePath(g, 64, 66 + bob, 18, 13); }, 0.5, 3.4, 0.9, LGREY, j, 128, 128, 0.5);
  g.fillStyle = "#fff";
  for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(58 + (i % 3) * 6, 47 + bob + ((i / 3) | 0) * 5, 1.4 + (i % 2) * 0.7, 0, 7); g.fill(); }
  jl(g, [[59, 56 + bob], [57, 63 + bob]], 1.3, CHALK, j, 0.3); jl(g, [[69, 56 + bob], [71, 63 + bob]], 1.3, CHALK, j, 0.3);
  void base;
}

function drawGrinner(g: G, f: number, base: Rng, j: Rng) {
  const sway = Math.sin(f * 1.2) * 3;
  const coat: Pt[] = [[44, 52], [84, 52], [92, 90], [106, 248], [22, 248], [36, 90]];
  const hem: Pt[] = [[22, 248]]; for (let i = 0; i <= 8; i++) hem.push([22 + i * 10.5, 240 + (i % 2) * 10 + (j() - 0.5) * 5]);
  g.fillStyle = INK; g.beginPath(); polyPath(g, wobblePoly([...coat.slice(0, 4), ...hem.reverse().slice(0, 9), coat[5]!], j, 1.4).map(([x, y]) => [x + sway * (1 - y / 256), y] as Pt)); g.fill();
  g.beginPath(); ellipsePath(g, 64 + sway, 36, 15, 13); g.fill();
  g.beginPath(); g.moveTo(40 + sway, 28); g.lineTo(88 + sway, 28); g.lineTo(78 + sway, 12); g.lineTo(50 + sway, 12); g.fill(); // hat
  hatch(g, () => polyPath(g, coat), 0.9, 6, 1, GREY, j, 128, 256, 0.4);
  for (let i = 0; i < 6; i++) jl(g, [[30 + base() * 70, 120 + base() * 120], [30 + base() * 70, 140 + base() * 100]], 1.1, LGREY, j, 1.5); // rips
  // chalk grin face at waist height
  const fx = 64 + sway * 0.6, fy = 150;
  g.fillStyle = CHALK; g.beginPath(); ellipsePath(g, fx, fy, 35, 30, (j() - 0.5) * 0.1); g.fill();
  g.fillStyle = INK; g.beginPath(); g.arc(fx - 13, fy - 11, 5 + j() * 1.4, 0, 7); g.arc(fx + 13, fy - 11, 5 + j() * 1.4, 0, 7); g.fill();
  jl(g, [[fx - 21, fy - 22], [fx - 8, fy - 18]], 2.4, INK, j, 0.6); jl(g, [[fx + 21, fy - 22], [fx + 8, fy - 18]], 2.4, INK, j, 0.6);
  g.strokeStyle = INK; g.lineWidth = 3.2; g.beginPath(); g.moveTo(fx - 28, fy + 2); g.quadraticCurveTo(fx, fy + 38 + j() * 3, fx + 28, fy + 2); g.stroke();
  for (let i = -5; i <= 5; i++) { const x = fx + i * 5, y = fy + 6 + (1 - Math.abs(i) / 6) * 14; jl(g, [[x, y - 3], [x, y + 6]], 1.4, INK, j, 0.5); }
  jl(g, [[fx - 30, fy + 3], [fx + 30, fy + 3]], 1.2, INK, j, 0.8);
}

function drawHound(g: G, f: number, base: Rng, j: Rng) {
  const wob = Math.sin(f * 1.7) * 3;
  for (const s of [-1, 1]) for (let k = 0; k < 2; k++) { // legs
    const ox = 64 + s * (14 + k * 22), foot = 108 + (j() - 0.5) * 6;
    jl(g, [[ox, 66], [ox + s * 14, 36 + wob], [ox + s * (22 + (f % 2) * 4), foot]], 3, INK, j, 1.5); jl(g, [[ox, 66], [ox + s * 14, 36 + wob], [ox + s * (22 + (f % 2) * 4), foot]], 0.9, LGREY, j, 1.4);
  }
  g.lineCap = "round";
  for (let r = 36; r > 4; r -= 3) { // knotted wire spiral body
    g.strokeStyle = r % 6 < 3 ? INK : GREY; g.lineWidth = r % 6 < 3 ? 3 : 1.1; g.beginPath();
    for (let t = 0; t <= 6.4; t += 0.4) { const x = 60 + Math.cos(t + r * 0.7 + f * 0.4) * r * 1.1 + (j() - 0.5) * 2, y = 66 + wob + Math.sin(t + r * 0.7 + f * 0.4) * r * 0.55 + (j() - 0.5) * 2; t ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
  }
  g.fillStyle = INK; g.beginPath(); ellipsePath(g, 98, 54 + wob, 12, 10); g.fill();
  jl(g, [[90, 60 + wob], [112, 64 + wob], [92, 66 + wob]], 1.3, CHALK, j, 0.6);
  g.fillStyle = "#fff"; g.beginPath(); g.arc(98, 50 + wob, 1.8, 0, 7); g.fill();
  for (let i = 0; i < 5; i++) { const a = j() * 6.28; jl(g, [[60 + Math.cos(a) * 30, 66 + Math.sin(a) * 18], [60 + Math.cos(a) * 42, 66 + Math.sin(a) * 28]], 1.4, GREY, j, 0.4); }
  void base;
}

function drawForeman(g: G, f: number, base: Rng, j: Rng) {
  const hunch = Math.sin(f * 1.3) * 3;
  const torso: Pt[] = [[34, 70], [94, 70], [104, 120], [92, 190], [36, 190], [24, 120]];
  g.fillStyle = INK; g.beginPath(); polyPath(g, wobblePoly(torso, j, 2).map(([x, y]) => [x + hunch * (1 - y / 190), y] as Pt)); g.fill();
  g.beginPath(); g.arc(64 + hunch, 44, 26, 0, 7); g.fill(); // helmet/head
  g.beginPath(); g.moveTo(34 + hunch, 36); g.quadraticCurveTo(64 + hunch, -4, 94 + hunch, 36); g.lineTo(98 + hunch, 42); g.lineTo(30 + hunch, 42); g.fill();
  // amber searchlight face
  const grad = g.createRadialGradient(64 + hunch, 50, 2, 64 + hunch, 50, 26);
  grad.addColorStop(0, "#fffbe8"); grad.addColorStop(0.45, "#ffd070"); grad.addColorStop(1, "rgba(255,150,30,0)");
  g.fillStyle = grad; g.beginPath(); g.arc(64 + hunch, 50, 26, 0, 7); g.fill();
  for (let i = 0; i < 10; i++) { const a = i / 10 * 6.28 + f; jl(g, [[64 + hunch + Math.cos(a) * 13, 50 + Math.sin(a) * 13], [64 + hunch + Math.cos(a) * (22 + j() * 8), 50 + Math.sin(a) * (22 + j() * 8)]], 1.1, "#ffe9b0", j, 0.5); }
  for (const s of [-1, 1]) { // arms and legs
    jl(g, [[64 + s * 34, 78], [64 + s * 46, 130], [64 + s * (40 + Math.sin(f + s) * 5), 186]], 12, INK, j, 1.6);
    jl(g, [[64 + s * 16, 188], [64 + s * 20, 222], [64 + s * 22, 252]], 12, INK, j, 1.4);
  }
  // chain dragged from the right hand along the floor
  for (let i = 0; i < 9; i++) { const x = 104 - i * 12 + (j() - 0.5) * 3, y = 190 + Math.sin(i * 0.9 + f) * 4 + i * 6; g.strokeStyle = LGREY; g.lineWidth = 1.8; g.beginPath(); ellipsePath(g, x, Math.min(250, y), 6, 3.5, i % 2 ? 0.6 : -0.3); g.stroke(); }
  hatch(g, () => polyPath(g, torso), -0.7, 5, 1.2, GREY, j, 128, 256, 0.5);
  jl(g, [[36, 70], [94, 70]], 2, LGREY, j, 1.6);
  void base;
}

function drawMarks(g: G, f: number, base: Rng, j: Rng) {
  const kind = f % 3;
  g.strokeStyle = CHALK; g.lineCap = "round";
  if (kind === 0) for (let i = 0; i < 4; i++) { g.lineWidth = 2.2; jl(g, [[12 + i * 9, 12], [14 + i * 9 + (j() - 0.5) * 3, 48]], 2.2, CHALK, j, 1.2); } 
  if (kind === 0) jl(g, [[8, 40], [56, 18]], 2.2, CHALK, j, 1.2);
  if (kind === 1) { jl(g, [[14, 14], [50, 50]], 3, CHALK, j, 1.5); jl(g, [[50, 14], [14, 50]], 3, CHALK, j, 1.5); }
  if (kind === 2) for (let i = 0; i < 7; i++) jl(g, [[10 + j() * 44, 10 + j() * 44], [10 + j() * 44, 10 + j() * 44]], 1.6 + j(), CHALK, j, 0.8);
  void base;
}

const DRAW: Record<EnemyId, (g: G, f: number, base: Rng, j: Rng) => void> = {
  shadow_tall: drawShadowTall, eye_cluster: drawEyeCluster, static_husk: drawHusk, mimic: drawSpider,
  whisperer: drawMarks, grinning_man: drawGrinner, spiral_hound: drawHound, foreman: drawForeman,
};

/** Draw one frame of an archetype's ink sketch onto a fresh canvas (journal / bestiary UI reuses the in-game art). */
export function archetypeSketch(arch: EnemyId, frame = 0): HTMLCanvasElement {
  const s = SPECS[arch];
  let seed = 0; for (let i = 0; i < arch.length; i++) seed = (seed * 31 + arch.charCodeAt(i)) >>> 0;
  const c = document.createElement("canvas"); c.width = s.cw; c.height = s.ch;
  DRAW[arch](c.getContext("2d")!, frame % s.frames, mulberry32(seed), mulberry32(seed + ((frame % s.frames) + 1) * 977));
  return c;
}
export const archetypeFrameCount = (arch: EnemyId) => SPECS[arch].frames;

function makeFrames(arch: EnemyId): THREE.CanvasTexture[] {
  const s = SPECS[arch];
  const out: THREE.CanvasTexture[] = [];
  let seed = 0; for (let i = 0; i < arch.length; i++) seed = (seed * 31 + arch.charCodeAt(i)) >>> 0;
  for (let f = 0; f < s.frames; f++) {
    const c = document.createElement("canvas"); c.width = s.cw; c.height = s.ch;
    const g = c.getContext("2d")!;
    DRAW[arch](g, f, mulberry32(seed), mulberry32(seed + (f + 1) * 977));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
    out.push(t);
  }
  return out;
}

function radialTexture(stops: Array<[number, string]>, size = 64): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d")!; const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => grad.addColorStop(o, col)); g.fillStyle = grad; g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function glintTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = 32;
  const g = c.getContext("2d")!; g.fillStyle = "#fff";
  g.fillRect(15, 2, 2, 28); g.fillRect(2, 15, 28, 2); g.fillRect(13, 13, 6, 6);
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 8); grad.addColorStop(0, "rgba(255,255,255,0.8)"); grad.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; return t;
}

/** Lambert billboard material with emissive highlights (white chalk, eyes, searchlight stay visible in the dark). */
function spriteMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ transparent: false, alphaTest: 0.3, side: THREE.DoubleSide, emissive: 0x0a0a0a });
  const glow = { value: 0.55 };
  m.userData.glow = glow;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = glow;
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uGlow;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * smoothstep(0.55, 0.9, dot(diffuseColor.rgb, vec3(0.333))) * uGlow;");
  };
  m.customProgramCacheKey = () => "sprite";
  return m;
}

// ───────────────────────── EntityRenderer ─────────────────────────
interface SpriteVis { kind: "sprite"; arch: EnemyId; mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; seed: number; jx: number; jy: number; jr: number; js: number; lastStep: number; born: number; lastPos: Vec3; scope: string }
interface AvatarVis { kind: "avatar"; avatar: Avatar; cfgKey: string; spider?: SpriteVis; born: number; lastPos: Vec3; jit: number; scope: string }
interface MarkVis { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; max: number }
interface WhispVis { kind: "whisper"; group: THREE.Group; marks: MarkVis[]; spawn: number; lastPos: Vec3; scope: string; born: number }
type EntVis = SpriteVis | AvatarVis | WhispVis;

interface ItemVis {
  group: THREE.Group; model?: ItemModel; kindv: ItemView["kind"]; glint?: THREE.Mesh; base: Vec3; fake: boolean; seed: number;
  flareGlow?: THREE.Mesh; extraDispose: Array<() => void>;
  born: number; toss?: { from: Vec3; k: number };
}

const DEFAULT_CFG: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 1, skinTone: "#c68642", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#5a6b4a", gloveStyle: 0, charm: 0, trait: "skeptic" };
const HALLUCINATIONS = new Set<EnemyId>(["shadow_tall", "eye_cluster", "whisperer"]);

export class EntityRenderer {
  readonly group = new THREE.Group();
  private camera: THREE.Camera | null = null;
  private frames = new Map<EnemyId, THREE.CanvasTexture[]>();
  private pool = new Map<EnemyId, Array<{ mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial }>>();
  private ents = new Map<string, EntVis>();
  private items = new Map<string, ItemVis>();
  private players = new Map<string, CharacterConfig>();
  private t = 0;
  private watch = false;
  private planeGeo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  private centerGeo = new THREE.PlaneGeometry(1, 1);
  private glintTex = glintTexture();
  private glowTex = radialTexture([[0, "rgba(255,200,120,1)"], [0.35, "rgba(255,110,40,0.55)"], [1, "rgba(255,60,0,0)"]]);
  private amberTex = radialTexture([[0, "rgba(255,240,190,1)"], [0.3, "rgba(255,170,50,0.5)"], [1, "rgba(255,120,0,0)"]]);
  private crateTex = generateTexture("crate", 7);
  private woodTex = generateTexture("timber", 7);
  private boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private mats: THREE.Material[] = [];
  private lights: Array<{ light: THREE.PointLight; k: number; src: number }> = [];
  private lightSrc: Array<{ pos: THREE.Vector3; color: number; intensity: number; dist: number; id: string }> = [];
  private particles: { pts: THREE.Points; geo: THREE.BufferGeometry; pos: Float32Array; col: Float32Array; vel: Float32Array; life: Float32Array; max: number; next: number };
  private markTex: THREE.CanvasTexture[] = [];

  constructor() {
    this.group.name = "entities";
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xff5a2a, 0, 10, 2); this.group.add(l); this.lights.push({ light: l, k: 0, src: -1 }); }
    const max = 220;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(max * 3), col = new Float32Array(max * 4), vel = new Float32Array(max * 3), life = new Float32Array(max);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 4));
    const pm = new THREE.PointsMaterial({ size: 0.028, vertexColors: true, transparent: true, depthWrite: false });
    const pts = new THREE.Points(geo, pm); pts.frustumCulled = false; this.group.add(pts);
    this.mats.push(pm);
    for (let i = 0; i < max; i++) pos[i * 3 + 1] = -100;
    this.particles = { pts, geo, pos, col, vel, life, max, next: 0 };
  }

  setCamera(cam: THREE.Camera) { this.camera = cam; }
  setPlayerConfigs(m: Map<string, CharacterConfig> | Record<string, CharacterConfig>) { this.players = m instanceof Map ? m : new Map(Object.entries(m)); }
  /** Pocket watch active: real items' glints freeze; fake items jitter. */
  setWatchActive(on: boolean) { this.watch = on; }

  // ───── dissolve / particles ─────
  /** Chalk-dust pop at pos (reality check shatter). Pass kind "graphite" for darker dust, "spark" for flare embers. */
  dissolve(pos: Vec3, kind: "chalk" | "graphite" | "spark" = "chalk", count = 46) {
    const p = this.particles;
    const c = kind === "chalk" ? [0.92, 0.9, 0.82] : kind === "graphite" ? [0.35, 0.35, 0.38] : [1, 0.6, 0.25];
    for (let n = 0; n < count; n++) {
      const i = p.next; p.next = (p.next + 1) % p.max;
      const a = Math.random() * 6.283, r = Math.random() * 0.45, up = Math.random();
      p.pos[i * 3] = pos[0] + Math.cos(a) * r * 0.3; p.pos[i * 3 + 1] = pos[1] + 0.3 + Math.random() * 1.6; p.pos[i * 3 + 2] = pos[2] + Math.sin(a) * r * 0.3;
      p.vel[i * 3] = Math.cos(a) * (0.4 + r * 2.5); p.vel[i * 3 + 1] = up * 1.6 - 0.2; p.vel[i * 3 + 2] = Math.sin(a) * (0.4 + r * 2.5);
      p.life[i] = 0.7 + Math.random() * 0.9;
      p.col[i * 4] = c[0]!; p.col[i * 4 + 1] = c[1]!; p.col[i * 4 + 2] = c[2]!; p.col[i * 4 + 3] = 1;
    }
  }
  /** Remove (and dissolve) the nearest entity within radius of pos right now. */
  dissolveNear(pos: Vec3, radius = 2.5) {
    let best: string | null = null, bd = radius * radius;
    for (const [id, v] of this.ents) { const lp = v.lastPos; const d = (lp[0] - pos[0]) ** 2 + (lp[2] - pos[2]) ** 2; if (d < bd) { bd = d; best = id; } }
    if (best) { this.removeEntity(best, true); }
    else this.dissolve(pos);
  }

  // ───── sprites ─────
  /** Every texture this layer owns (lazy frame sheets + shared sprites). Lets leak checks separate them from per-floor textures. */
  ownedTextures(): Set<THREE.Texture> {
    const out = new Set<THREE.Texture>([this.glintTex, this.glowTex, this.amberTex, this.crateTex, this.woodTex, ...this.markTex]);
    for (const f of this.frames.values()) f.forEach((t) => out.add(t));
    return out;
  }
  private framesFor(arch: EnemyId): THREE.CanvasTexture[] {
    let f = this.frames.get(arch);
    if (!f) { f = makeFrames(arch); this.frames.set(arch, f); }
    return f;
  }
  private takeSprite(arch: EnemyId): { mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial } {
    const p = this.pool.get(arch)?.pop();
    if (p) { p.mesh.visible = true; return p; }
    const mat = spriteMaterial(); mat.map = this.framesFor(arch)[0]!;
    const mesh = new THREE.Mesh(this.planeGeo, mat);
    mesh.frustumCulled = false;
    const s = SPECS[arch]; mesh.scale.set(s.w, s.h, 1);
    this.group.add(mesh);
    return { mesh, mat };
  }
  private releaseSprite(arch: EnemyId, s: { mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial }) {
    s.mesh.visible = false;
    let arr = this.pool.get(arch); if (!arr) { arr = []; this.pool.set(arch, arr); }
    arr.push(s);
  }
  private removeEntity(id: string, dissolveFx: boolean) {
    const v = this.ents.get(id); if (!v) return;
    if (dissolveFx) this.dissolve(v.lastPos, v.kind === "sprite" && v.arch === "eye_cluster" ? "graphite" : "chalk");
    if (v.kind === "sprite") this.releaseSprite(v.arch, { mesh: v.mesh, mat: v.mat });
    else if (v.kind === "avatar") { v.avatar.dispose(); if (v.spider) this.releaseSprite("mimic", { mesh: v.spider.mesh, mat: v.spider.mat }); }
    else { v.marks.forEach((m) => { m.mesh.removeFromParent(); m.mat.dispose(); }); v.group.removeFromParent(); }
    this.ents.delete(id);
  }

  // ───── main sync ─────
  /** Call every frame with interpolated entity states and the latest items list. dt in seconds. */
  sync(entities: readonly EntityView[], items: readonly ItemView[], dt: number) {
    this.t += dt;
    const cam = this.camera?.position;
    const seen = new Set<string>();
    this.lightSrc.length = 0;
    for (const e of entities) {
      seen.add(e.id);
      let v = this.ents.get(e.id);
      const spec = SPECS[e.archetype];
      const broken = e.archetype === "mimic" && !!e.anim && /spider|broken|reveal|unmask/.test(e.anim);
      if (v && ((v.kind === "avatar" && broken) || (v.kind === "sprite" && v.arch === "mimic" && !broken) || (v.kind === "sprite" && v.arch !== e.archetype))) { this.removeEntity(e.id, false); v = undefined; }
      if (!v) v = this.spawn(e, broken);
      v.lastPos = [e.pos[0], e.pos[1], e.pos[2]];
      const age = this.t - v.born;
      if (v.kind === "whisper") { this.updateWhisper(v, e, dt, cam); continue; }
      const yawToCam = cam ? Math.atan2(cam.x - e.pos[0], cam.z - e.pos[2]) : 0;
      if (v.kind === "avatar") {
        const cfgKey = e.disguise ?? "";
        const cfg = this.players.get(cfgKey) ?? DEFAULT_CFG;
        if (v.cfgKey !== cfgKey + JSON.stringify(cfg)) { v.avatar.dispose(); const a = new Avatar(cfg, { beam: true }); a.stepFps = 6; a.neckOffset = 0.24; this.group.add(a.group); v.avatar = a; v.cfgKey = cfgKey + JSON.stringify(cfg); }
        const step = Math.floor(this.t * 6);
        if (step !== v.jit) { v.jit = step; v.avatar.neckOffset = 0.16 + Math.random() * 0.2; }
        v.avatar.update(dt, { pos: e.pos, yaw: e.yaw, pitch: 0.05, headlamp: true, crouch: false, state: "alive", distortion: 0 });
        v.avatar.group.scale.setScalar(Math.min(1, age * 5));
        continue;
      }
      // sprite
      const frames = this.framesFor(v.arch);
      const fps = spec.fps * (e.staggered ? 1.6 : 1) * (1 + (e.alert ?? 0) * 0.3);
      const step = Math.floor(this.t * fps);
      const idx = (step + (e.frame ?? 0) + v.seed) % frames.length;
      v.mat.map = frames[idx]!;
      v.mat.needsUpdate = false;
      if (step !== v.lastStep) {
        v.lastStep = step;
        const jm = spec.jitter * (e.staggered ? 2.5 : 1) * (1 + (e.alert ?? 0));
        v.jx = (Math.random() - 0.5) * jm * 2; v.jy = (Math.random() - 0.5) * jm; v.jr = (Math.random() - 0.5) * jm * 1.6; v.js = 1 + (Math.random() - 0.5) * jm * 1.4;
      }
      const m = v.mesh;
      const attacking = !!e.anim && /attack|lunge|strike/.test(e.anim);
      const alert = Math.max(e.alert ?? 0, attacking ? 1 : 0);
      const sizeK = e.archetype === "shadow_tall" ? 1 + alert * 0.1 : 1;
      m.position.set(e.pos[0] + Math.cos(yawToCam) * v.jx, e.pos[1] + v.jy, e.pos[2] - Math.sin(yawToCam) * v.jx);
      m.rotation.set(0, yawToCam, v.jr + (attacking ? Math.sin(this.t * 50) * 0.03 : 0));
      const pop = Math.min(1, age * 4);
      const bossK = e.boss ? 1.5 : 1;
      m.scale.set(spec.w * v.js * pop * bossK, spec.h * v.js * sizeK * pop * bossK, 1);
      if (v.arch === "eye_cluster") { m.position.y = e.pos[1] + 0.2; }
      if (v.arch === "spiral_hound") m.position.y += 0.02;
      if (v.arch === "grinning_man") m.position.y += 0.06 + Math.sin(this.t * 1.6) * 0.03;
      (v.mat.userData.glow as { value: number }).value = 0.5 + alert * 0.9 + (e.archetype === "foreman" ? 0.6 : 0);
      // hallucinations flicker occasionally
      m.visible = !(HALLUCINATIONS.has(v.arch) && v.scope === "private" && Math.sin(this.t * 13 + v.seed) * Math.sin(this.t * 3.1) > 0.97);
      if (e.archetype === "foreman") this.lightSrc.push({ pos: new THREE.Vector3(e.pos[0], 1.9, e.pos[2]), color: 0xffa030, intensity: 28, dist: 13, id: e.id });
    }
    for (const id of [...this.ents.keys()]) if (!seen.has(id)) { const v = this.ents.get(id)!; this.removeEntity(id, v.scope === "private" && v.lastPos != null && HALLUCINATIONS.has(v.kind === "sprite" ? v.arch : "whisperer")); }
    this.syncItems(items, dt);
    this.updateLights(dt);
    this.updateParticles(dt);
  }

  private spawn(e: EntityView, broken: boolean): EntVis {
    const pos: Vec3 = [e.pos[0], e.pos[1], e.pos[2]];
    let seed = 0; for (let i = 0; i < e.id.length; i++) seed = (seed * 31 + e.id.charCodeAt(i)) >>> 0;
    let v: EntVis;
    if (e.archetype === "whisperer") {
      const group = new THREE.Group(); this.group.add(group);
      v = { kind: "whisper", group, marks: [], spawn: 0, lastPos: pos, scope: e.scope ?? "private", born: this.t };
    } else if (e.archetype === "mimic" && !broken) {
      const cfg = this.players.get(e.disguise ?? "") ?? DEFAULT_CFG;
      const avatar = new Avatar(cfg); avatar.stepFps = 6; avatar.neckOffset = 0.24; this.group.add(avatar.group);
      v = { kind: "avatar", avatar, cfgKey: (e.disguise ?? "") + JSON.stringify(cfg), born: this.t, lastPos: pos, jit: 0, scope: e.scope ?? "shared" };
    } else {
      const s = this.takeSprite(e.archetype);
      v = { kind: "sprite", arch: e.archetype, mesh: s.mesh, mat: s.mat, seed: seed % 7, jx: 0, jy: 0, jr: 0, js: 1, lastStep: -1, born: this.t, lastPos: pos, scope: e.scope ?? "shared" };
    }
    this.ents.set(e.id, v);
    return v;
  }

  private updateWhisper(v: WhispVis, e: EntityView, dt: number, cam?: THREE.Vector3) {
    if (!this.markTex.length) this.markTex = this.framesFor("whisperer");
    v.spawn -= dt;
    const rate = 0.08 - Math.min(0.05, (e.alert ?? 0) * 0.05);
    if (v.spawn <= 0 && v.marks.length < 9) {
      v.spawn = rate * (0.5 + Math.random());
      const mat = new THREE.MeshBasicMaterial({ map: this.markTex[Math.floor(Math.random() * this.markTex.length)]!, transparent: true, depthWrite: false, opacity: 0.0 });
      const mesh = new THREE.Mesh(this.centerGeo, mat);
      const a = Math.random() * 6.283, r = 0.6 + Math.random() * 2.2;
      mesh.position.set(e.pos[0] + Math.cos(a) * r, 0.5 + Math.random() * 1.7, e.pos[2] + Math.sin(a) * r);
      mesh.scale.setScalar(0.35 + Math.random() * 0.5); mesh.rotation.z = (Math.random() - 0.5) * 1.2;
      v.group.add(mesh); v.marks.push({ mesh, mat, life: 0, max: 0.4 + Math.random() * 0.6 });
    }
    for (let i = v.marks.length - 1; i >= 0; i--) {
      const m = v.marks[i]!; m.life += dt;
      const k = m.life / m.max;
      m.mat.opacity = k < 0.15 ? k / 0.15 : Math.max(0, 1 - (k - 0.15) / 0.85) * 0.9;
      if (cam) m.mesh.rotation.y = Math.atan2(cam.x - m.mesh.position.x, cam.z - m.mesh.position.z);
      if (m.life >= m.max) { m.mesh.removeFromParent(); m.mat.dispose(); v.marks.splice(i, 1); }
    }
  }

  // ───── items ─────
  private itemMat(color: number, o: { emissive?: number; map?: THREE.Texture } = {}) {
    const m = new THREE.MeshLambertMaterial({ color, ...(o.map ? { map: o.map } : {}), emissive: new THREE.Color(color).multiplyScalar(o.emissive ?? 0.06) });
    this.mats.push(m); return m;
  }
  /** a recent player drop: arc the matching world item from `from` (hand) to `target` instead of popping in */
  private tosses: Array<{ target: Vec3; from: Vec3; until: number }> = [];
  registerToss(target: Vec3, from: Vec3) {
    const now = performance.now();
    this.tosses = this.tosses.filter((q) => q.until > now);
    for (const v of this.items.values()) {
      if (v.toss || now - v.born > 700 || Math.hypot(v.base[0] - target[0], v.base[2] - target[2]) > 0.3) continue;
      v.toss = { from, k: 0 }; return;
    }
    this.tosses.push({ target, from, until: now + 800 });
  }
  private makeItem(iv: ItemView): ItemVis {
    const group = new THREE.Group();
    const vis: ItemVis = { group, kindv: iv.kind, base: [iv.pos[0], iv.pos[1], iv.pos[2]], fake: !!iv.fake, seed: Math.random() * 100, extraDispose: [], born: performance.now() };
    const addGlint = (y: number, sc: number) => {
      const m = new THREE.MeshBasicMaterial({ map: this.glintTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xfff0c0, side: THREE.DoubleSide });
      vis.extraDispose.push(() => m.dispose());
      const g = new THREE.Mesh(this.centerGeo, m); g.position.y = y; g.scale.setScalar(sc); group.add(g); vis.glint = g;
    };
    switch (iv.kind) {
      case "loot": {
        vis.model = buildItemModel(iv.itemId); vis.model.group.scale.setScalar(1.7); vis.model.group.position.y = 0.2; group.add(vis.model.group);
        addGlint(0.4, 0.34); break; }
      case "tool": {
        vis.model = buildItemModel(iv.itemId); vis.model.group.position.y = 0.12; vis.model.group.rotation.set(0, 0, 0);
        if (["pickaxe", "shovel"].includes(iv.itemId)) { vis.model.group.rotation.set(0.0, 0.6, 0); vis.model.group.position.y = 0.05; vis.model.group.scale.setScalar(1.0); }
        group.add(vis.model.group); addGlint(0.45, 0.3); break; }
      case "crate": {
        const crate = new THREE.Mesh(this.boxGeo, this.itemMat(0xe8e0d8, { map: this.crateTex })); crate.scale.set(0.72, 0.5, 0.52); crate.position.y = 0.25; group.add(crate);
        const lid = new THREE.Mesh(this.boxGeo, this.itemMat(0x6a6a6e)); lid.scale.set(0.74, 0.04, 0.12); lid.position.set(0, 0.52, 0); group.add(lid);
        const strap = new THREE.Mesh(this.boxGeo, this.itemMat(0x2a2a2e)); strap.scale.set(0.08, 0.52, 0.54); strap.position.set(0.2, 0.25, 0); group.add(strap);
        addGlint(0.72, 0.36); break; }
      case "barricade": {
        const wood = this.itemMat(0xd8c4a8, { map: this.woodTex });
        const nail = this.itemMat(0x3a3a3e);
        let s = (Math.abs(iv.pos[0] * 31 + iv.pos[2] * 17) | 0) >>> 0;
        const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
        for (let ax = 0; ax < 2; ax++) for (let i = 0; i < 7; i++) {
          const p = new THREE.Mesh(this.boxGeo, wood);
          p.scale.set(ax ? 0.07 : 3.6, 0.24, ax ? 3.6 : 0.07);
          p.position.set(ax ? (r() - 0.5) * 0.2 : 0, 0.3 + i * 0.36 + (r() - 0.5) * 0.05, ax ? 0 : (r() - 0.5) * 0.2);
          p.rotation.z = (ax ? 0 : (r() - 0.5) * 0.12); p.rotation.x = ax ? (r() - 0.5) * 0.12 : 0;
          if (r() < 0.2) p.scale.x *= 0.7;
          group.add(p);
          const n = new THREE.Mesh(this.boxGeo, nail); n.scale.setScalar(0.06); n.position.copy(p.position); n.position.x += ax ? 0 : 1.5 * (r() > 0.5 ? 1 : -1); n.position.z += ax ? 1.5 * (r() > 0.5 ? 1 : -1) : 0.06; group.add(n);
        }
        break; }
      case "flare": {
        const body = new THREE.Mesh(this.boxGeo, this.itemMat(0xb3201a, { emissive: 0.4 })); body.scale.set(0.05, 0.05, 0.3); body.position.y = 0.04; body.rotation.y = 0.5; group.add(body);
        const gm = new THREE.MeshBasicMaterial({ map: this.glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0xaa7755, side: THREE.DoubleSide });
        vis.extraDispose.push(() => gm.dispose());
        const glow = new THREE.Mesh(this.centerGeo, gm); glow.position.y = 0.35; glow.scale.setScalar(1.3); group.add(glow); vis.flareGlow = glow;
        break; }
    }
    group.position.set(...vis.base);
    this.group.add(group);
    return vis;
  }
  private syncItems(items: readonly ItemView[], dt: number) {
    const seen = new Set<string>();
    const cam = this.camera?.position;
    for (const iv of items) {
      seen.add(iv.id);
      let v = this.items.get(iv.id);
      if (v && (v.kindv !== iv.kind || v.fake !== !!iv.fake)) { this.removeItem(iv.id); v = undefined; }
      if (!v) {
        v = this.makeItem(iv); this.items.set(iv.id, v);
        const ti = this.tosses.findIndex((q) => Math.hypot(q.target[0] - iv.pos[0], q.target[2] - iv.pos[2]) < 0.3 && q.until > performance.now());
        if (ti >= 0) { v.toss = { from: this.tosses[ti]!.from, k: 0 }; this.tosses.splice(ti, 1); }
      }
      v.base = [iv.pos[0], iv.pos[1], iv.pos[2]];
      const t = this.t + v.seed;
      let jx = 0, jz = 0, jy = 0;
      if (iv.fake) { const st = Math.floor(this.t * 14); const h = Math.sin(st * 12.9898 + v.seed) * 43758.5453; jx = ((h % 1) - 0.5) * 0.05; jz = (((h * 3.1) % 1) - 0.5) * 0.05; jy = (((h * 7.7) % 1) - 0.5) * 0.03; }
      v.group.position.set(v.base[0] + jx, v.base[1] + jy, v.base[2] + jz);
      if (v.toss) {
        v.toss.k = Math.min(1, v.toss.k + dt / 0.38);
        const k = v.toss.k, e = 1 - (1 - k) * (1 - k), f = v.toss.from;
        v.group.position.set(f[0] + (v.base[0] - f[0]) * e, f[1] + (v.base[1] - f[1]) * e + Math.sin(Math.PI * k) * 0.55, f[2] + (v.base[2] - f[2]) * e);
        if (k >= 1) v.toss = undefined;
      }
      if (v.model) {
        v.model.update(dt, this.t);
        if (iv.kind === "loot") { v.model.group.rotation.y = this.watch && !iv.fake ? v.model.group.rotation.y : v.model.group.rotation.y + dt * 0.9; v.model.group.position.y = 0.22 + (this.watch ? 0 : Math.sin(t * 2) * 0.03); }
      }
      if (v.glint) {
        const frozen = this.watch && !iv.fake;
        const pulse = frozen ? 0.15 : Math.max(0, Math.sin(t * 2.4)) ** 6;
        (v.glint.material as THREE.MeshBasicMaterial).opacity = pulse; (v.glint.material as THREE.MeshBasicMaterial).transparent = true;
        v.glint.visible = pulse > 0.02;
        if (cam) v.glint.rotation.y = Math.atan2(cam.x - v.base[0], cam.z - v.base[2]);
        v.glint.rotation.z = frozen ? 0 : t * 0.5;
      }
      if (v.flareGlow) {
        const f = 0.82 + 0.18 * Math.sin(t * 29) * Math.sin(t * 13.1) + (Math.random() - 0.5) * 0.08;
        v.flareGlow.scale.setScalar(1.2 * f);
        if (cam) v.flareGlow.rotation.y = Math.atan2(cam.x - v.base[0], cam.z - v.base[2]);
        this.lightSrc.push({ pos: new THREE.Vector3(v.base[0], 0.6, v.base[2]), color: 0xff5a2a, intensity: 20 * f, dist: 10, id: iv.id });
        if (Math.random() < dt * 14) this.dissolve([v.base[0], v.base[1] - 0.2, v.base[2]], "spark", 1);
      }
      if (iv.kind === "crate" && !iv.fake) v.group.rotation.y = (v.seed % 6.28) * 0.1;
    }
    for (const id of [...this.items.keys()]) if (!seen.has(id)) this.removeItem(id);
  }
  private removeItem(id: string) {
    const v = this.items.get(id); if (!v) return;
    v.model?.dispose(); v.extraDispose.forEach((f) => f()); v.group.removeFromParent();
    this.items.delete(id);
  }

  // ───── lights/particles ─────
  private updateLights(dt: number) {
    const cam = this.camera?.position ?? new THREE.Vector3();
    const srcs = this.lightSrc.map((s) => ({ s, d: s.pos.distanceToSquared(cam) })).sort((a, b) => a.d - b.d).slice(0, 2).map((c) => c.s);
    this.lights.forEach((slot, i) => {
      const s = srcs[i];
      if (s) { slot.light.position.copy(s.pos); slot.light.color.setHex(s.color); slot.light.distance = s.dist; slot.k = Math.min(1, slot.k + dt * 4); slot.light.intensity = s.intensity * slot.k; }
      else { slot.k = Math.max(0, slot.k - dt * 4); slot.light.intensity *= slot.k > 0 ? 1 : 0; }
    });
  }
  private updateParticles(dt: number) {
    const p = this.particles;
    let any = false;
    for (let i = 0; i < p.max; i++) {
      if (p.life[i]! <= 0) continue;
      any = true;
      p.life[i] = p.life[i]! - dt;
      p.vel[i * 3 + 1] = p.vel[i * 3 + 1]! - dt * 1.2;
      p.vel[i * 3] = p.vel[i * 3]! * (1 - dt * 1.5); p.vel[i * 3 + 2] = p.vel[i * 3 + 2]! * (1 - dt * 1.5);
      p.pos[i * 3] = p.pos[i * 3]! + p.vel[i * 3]! * dt; p.pos[i * 3 + 1] = p.pos[i * 3 + 1]! + p.vel[i * 3 + 1]! * dt; p.pos[i * 3 + 2] = p.pos[i * 3 + 2]! + p.vel[i * 3 + 2]! * dt;
      p.col[i * 4 + 3] = Math.max(0, Math.min(1, p.life[i]! * 1.4));
      if (p.life[i]! <= 0) p.pos[i * 3 + 1] = -100;
    }
    if (any) { p.geo.attributes.position!.needsUpdate = true; p.geo.attributes.color!.needsUpdate = true; }
  }

  /** Number of live entity/item visuals (debug). */
  get counts() { return { entities: this.ents.size, items: this.items.size }; }

  dispose() {
    for (const id of [...this.ents.keys()]) this.removeEntity(id, false);
    for (const id of [...this.items.keys()]) this.removeItem(id);
    for (const arr of this.pool.values()) arr.forEach((s) => { s.mesh.removeFromParent(); s.mat.dispose(); });
    this.pool.clear();
    for (const f of this.frames.values()) f.forEach((t) => t.dispose());
    this.frames.clear();
    this.planeGeo.dispose(); this.centerGeo.dispose(); this.boxGeo.dispose();
    this.glintTex.dispose(); this.glowTex.dispose(); this.amberTex.dispose(); this.crateTex.dispose(); this.woodTex.dispose();
    this.mats.forEach((m) => m.dispose());
    this.particles.geo.dispose();
    this.lights.forEach((l) => l.light.dispose());
    this.group.removeFromParent(); this.group.clear();
  }
}
void ENEMY_STATS;
