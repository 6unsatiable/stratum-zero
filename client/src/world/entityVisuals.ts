import * as THREE from "three";
import { fitMonster, footOf, type Foot, type World } from "./wallFit";
import { DIM_ENEMY_GLSL } from "../fx/closeLight";
import { mulberry32, ENEMY_STATS, RG_STRIDE, SURVEYOR, type CharacterConfig, type EnemyId, type ItemView, type Rng, type Vec3 } from "@stratum/shared";
import { Particles, type ImpactKind } from "./particles";
import * as kit from "./propKit";
import { Avatar, buildItemModel, type ItemModel } from "./characterMesh";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { generateTexture } from "./textures";
import { inkState } from "../engine/renderer";
import { quality } from "../fx/quality";
import { prefs } from "../game/prefs";
import { MonsterModels, type MonsterRig } from "./monsterModels";
import { modelAllowed, modelIdFor, bodyLight, isApexModel, pickModelEntities, whisperMarkAt, type ModelId } from "./monsterModelPlan";
import { drawOccupant } from "./occupantVisual";
import { visibility, rimVisibility } from "../fx/enemyVisibility";
import { DenLayer, type DenLike } from "./denVisuals";
import { newMotion, stepMotion, postureFor, type Motion } from "./monsterMotion";
import { poseFor, deathPose, canonAnim, defaultDurMs, isThreatAnim, mutationLook, mutHas, MUT, poseCanvasPlan, buildPoseCanvas, type AnimKind, type MutationLook, type Pose, type PoseCanvasKind, hitFlash, hitLean, showsFlinch } from "./monsterAnim";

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

/** Tier-coloured glint ramp for loot value (white -> warm -> amber -> gold). */
/** radius of the soft contact shadow under each pickup */
const ITEM_SHADOW: Partial<Record<ItemView["kind"], number>> = { loot: 0.3, tool: 0.34, crate: 0.55 };

export function lootGlintStyle(value = 0): { color: number; scale: number } {
  if (value >= 400) return { color: 0xffd23a, scale: 0.52 };
  if (value >= 150) return { color: 0xffb347, scale: 0.42 };
  if (value >= 60) return { color: 0xffe3b0, scale: 0.36 };
  return { color: 0xfff0c0, scale: 0.3 };
}

export interface EntityView {
  id: string; archetype: EnemyId; scope?: "shared" | "private"; pos: Vec3; yaw: number; anim?: string; frame?: number;
  hp?: number; maxHp?: number; disguise?: string; alert?: number; staggered?: boolean; boss?: boolean; /** proper name (a returning grudge) */ nm?: string;
  /** mutation bitmask (bit = mutation idx), 1 elite / 2 apex, ms of tell remaining (see shared/protocol snapshot entity) */
  mu?: number; el?: number; tl?: number;
  /** Scrivener ink rings: flat groups of RG_STRIDE numbers [x, z, radius, msToClose (0 = closed)] */
  rg?: number[];
  /** Shadowcaster beam length (m) and the shadow shape on a wall [x, z, yaw, shape] */
  bm?: number; sw?: number[];
  /** dead-miner view: another player's hallucination, drawn tinted green-grey so the dead can tell it is unreal */
  unreal?: boolean;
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
  occupant: { w: 1.5, h: 2.6, cw: 128, ch: 256, frames: 5, fps: 9, jitter: 0.06 },
  lamp_eater: { w: 1.2, h: 1.6, cw: 128, ch: 128, frames: 6, fps: 6, jitter: 0.03 },
  hollow_miner: { w: 0.8, h: 1.8, cw: 128, ch: 256, frames: 4, fps: 4, jitter: 0.004 },
  tessellate: { w: 1.8, h: 2.2, cw: 144, ch: 176, frames: 6, fps: 6, jitter: 0.02 },
  scrivener: { w: 0.9, h: 1.5, cw: 96, ch: 160, frames: 6, fps: 5, jitter: 0.025 },
  tick_heap: { w: 1.1, h: 0.7, cw: 128, ch: 96, frames: 6, fps: 10, jitter: 0.04 },
  weight: { w: 1.8, h: 1.1, cw: 160, ch: 96, frames: 4, fps: 3, jitter: 0.012 },
  shadowcaster: { w: 1.0, h: 2.0, cw: 96, ch: 192, frames: 6, fps: 6, jitter: 0.02 },
  surveyor: { w: 1.0, h: 2.6, cw: 96, ch: 256, frames: 4, fps: 3, jitter: 0.006 },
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
  g.fillStyle = "rgba(10,10,12,0.92)";
  for (let i = 0; i < 9; i++) { g.beginPath(); ellipsePath(g, 64 + (base() - 0.5) * 60, 64 + (base() - 0.5) * 60, 22 + base() * 18, 16 + base() * 16, base() * 3); g.fill(); }
  hatch(g, () => { ellipsePath(g, 64, 64, 56, 52); }, 0.7, 4, 1, GREY, j, 128, 128, 0.38);
  const n = 15;
  for (let i = 0; i < n; i++) {
    const ang = base() * 6.28, rad = base() * 42, x = 64 + Math.cos(ang) * rad, y = 64 + Math.sin(ang) * rad * 0.9, sz = 6.5 + base() * 9.5, rot = (base() - 0.5) * 1.2;
    const blink = j() < 0.12;
    g.save(); g.translate(x, y); g.rotate(rot);
    if (blink) { jl(g, [[-sz, 0], [0, 2], [sz, 0]], 1.8, CHALK, j, 0.6); g.restore(); continue; }
    g.fillStyle = "#ece9dc"; g.beginPath(); g.moveTo(-sz, 0); g.quadraticCurveTo(0, -sz * 0.75, sz, 0); g.quadraticCurveTo(0, sz * 0.75, -sz, 0); g.fill();
    g.strokeStyle = INK; g.lineWidth = 1.6; g.stroke();
    const px = (j() - 0.5) * sz * 0.5, py = (j() - 0.5) * sz * 0.3;
    g.fillStyle = "#08080a"; g.beginPath(); g.arc(px, py, sz * 0.4, 0, 7); g.fill();
    g.fillStyle = "#fff"; g.beginPath(); g.arc(px - sz * 0.13, py - sz * 0.13, Math.max(1.2, sz * 0.12), 0, 7); g.fill();
    jl(g, [[-sz * 1.1, -sz * 0.1], [0, -sz * 0.9], [sz * 1.1, -sz * 0.1]], 1.2, LGREY, j, 0.8);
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

/** Lamp Eater stand-in sprite (final: monster_lamp_eater.glb): squat, round-backed, tiny head, a reflector mouth and a throat sac packed with small flame marks. The sac is the only light. */
function drawLampEater(g: G, f: number, base: Rng, j: Rng) {
  const br = Math.sin(f * 1.1) * 2;
  g.fillStyle = INK; g.beginPath(); ellipsePath(g, 64, 74 + br, 44, 36); g.fill(); // round back
  for (const s of [-1, 1]) { jl(g, [[64 + s * 26, 98], [64 + s * 34, 112], [64 + s * (36 + (f % 2) * 3), 124]], 5, INK, j, 1.2); jl(g, [[64 + s * 12, 104], [64 + s * 14, 116], [64 + s * 16, 126]], 5, INK, j, 1.2); }
  g.beginPath(); ellipsePath(g, 64, 38 + br, 11, 10); g.fill(); // tiny head
  g.fillStyle = CHAR; g.beginPath(); g.moveTo(52, 44 + br); g.lineTo(76, 44 + br); g.lineTo(86, 62 + br); g.lineTo(42, 62 + br); g.closePath(); g.fill(); // reflector mouth
  jl(g, [[44, 61 + br], [84, 61 + br]], 1.4, LGREY, j, 0.6);
  // swallowed-light sac: the one lit part, packed edge to edge with repeated flame marks
  g.fillStyle = CHALK; g.beginPath(); ellipsePath(g, 64, 82 + br, 22, 17); g.fill();
  for (let r = 0; r < 4; r++) for (let c = 0; c < 7; c++) {
    const x = 47 + c * 5 + (r % 2) * 2.5, y = 72 + r * 7 + br;
    jl(g, [[x, y + 3.2], [x - 1.4, y], [x, y - 3.2], [x + 1.4, y]], 0.9, INK, j, 0.3);
  }
  void base;
}

/** Hollow Miner, unmasked stand-in sprite (final: monster_hollow_miner.glb): a plain, rigid, frontal figure. Straight lines only. */
function drawHollowMiner(g: G, f: number, base: Rng, j: Rng) {
  g.fillStyle = INK; g.fillRect(50, 62, 28, 90); // torso
  g.fillRect(53, 150, 9, 96); g.fillRect(66, 150, 9, 96); // legs
  g.fillRect(36, 64, 10, 84); g.fillRect(82, 64, 10, 84); // arms hang straight
  g.fillRect(56, 26, 16, 22); // head, never turned
  g.fillStyle = CHALK; g.fillRect(58, 34, 12, 3); g.fillRect(63, 34, 2, 10); // a flat chalk cross where a face would be
  for (let i = 0; i < 6; i++) jl(g, [[52, 70 + i * 13], [76, 70 + i * 13]], 1, GREY, j, 0.2); // hatching
  void f; void base;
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

/** Stand-in sprite for the Tessellate (final model: Blender, monster_tessellate.glb): a radially symmetric fan of sheet-metal plates around a dark core. */
function drawTessellate(g: G, f: number, base: Rng, j: Rng) {
  const cx = 72, cy = 92, n = 14, spin = f * 0.11;
  for (let ring = 1; ring >= 0; ring--) { // back ring of plates is darker, front ring is lighter and rotated half a step
    for (let i = 0; i < n; i++) {
      const a = (i + ring * 0.5) / n * Math.PI * 2 + spin * (ring ? -1 : 1);
      const r0 = 14, r1 = ring ? 60 : 70, hw = 0.19;
      const p: Pt[] = [
        [cx + Math.cos(a - hw * 0.4) * r0, cy + Math.sin(a - hw * 0.4) * r0 * 1.15],
        [cx + Math.cos(a - hw) * r1, cy + Math.sin(a - hw) * r1 * 1.15],
        [cx + Math.cos(a) * (r1 + 5), cy + Math.sin(a) * (r1 + 5) * 1.15],
        [cx + Math.cos(a + hw) * r1, cy + Math.sin(a + hw) * r1 * 1.15],
        [cx + Math.cos(a + hw * 0.4) * r0, cy + Math.sin(a + hw * 0.4) * r0 * 1.15],
      ];
      g.fillStyle = ring ? CHAR : GREY; g.beginPath(); polyPath(g, wobblePoly(p, j, 1.2)); g.fill();
      g.strokeStyle = ring ? LGREY : INK; g.lineWidth = 1.2; g.beginPath(); polyPath(g, p); g.closePath(); g.stroke();
      hatch(g, () => polyPath(g, p), a + 1.57, 5, 0.9, ring ? GREY : INK, j, 144, 176, 0.55); // rivet-row hatching in the plate's own direction
      const rx = cx + Math.cos(a) * (r1 - 10), ry = cy + Math.sin(a) * (r1 - 10) * 1.15;
      g.fillStyle = INK; g.beginPath(); g.arc(rx, ry, 1.6, 0, 7); g.fill();
    }
  }
  g.fillStyle = INK; g.beginPath(); g.arc(cx, cy, 15, 0, 7); g.fill();
  g.strokeStyle = LGREY; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, 15, 0, 7); g.stroke();
  g.fillStyle = CHALK; g.beginPath(); g.arc(cx, cy, 2.2 + (f % 3) * 0.5, 0, 7); g.fill();
  void base;
}

/** Stand-in sprite for the Scrivener (final model: Blender, monster_scrivener.glb): stooped bundle of rolled maps, long nib arm, paper-cone head. */
function drawScrivener(g: G, f: number, base: Rng, j: Rng) {
  const sway = Math.sin(f * 1.1) * 2.5;
  const body: Pt[] = [[26, 62], [66, 60], [74, 112], [70, 150], [24, 150], [18, 108]];
  g.fillStyle = INK; g.beginPath(); polyPath(g, wobblePoly(body, j, 2).map(([x, y]) => [x + sway * (1 - y / 150), y] as Pt)); g.fill();
  for (let i = 0; i < 4; i++) { // rolled survey maps slung on the back
    const x0 = 14 + i * 5, y0 = 52 + i * 7;
    g.fillStyle = i % 2 ? LGREY : GREY; g.beginPath(); ellipsePath(g, x0, y0 + 30, 3.6, 30, 0.12); g.fill();
    g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); ellipsePath(g, x0, y0 + 30, 3.6, 30, 0.12); g.stroke();
  }
  // paper cone head bent toward the page
  const hx = 50 + sway, hy = 46;
  const cone: Pt[] = [[hx - 16, hy - 12], [hx + 24, hy + 18], [hx + 8, hy + 22], [hx - 20, hy + 4]];
  g.fillStyle = CHALK; g.beginPath(); polyPath(g, wobblePoly(cone, j, 1)); g.fill();
  g.strokeStyle = INK; g.lineWidth = 1.2; g.beginPath(); polyPath(g, cone); g.closePath(); g.stroke();
  for (let k = 0; k < 5; k++) jl(g, [[hx - 12 + k * 5, hy - 6 + k * 4], [hx - 4 + k * 5, hy + 1 + k * 4]], 0.9, GREY, j, 0.4); // tiny writing
  // the long arm, ending in a nib; it scratches on alternate frames
  const scratch = (f % 2) * 3;
  jl(g, [[68, 74], [78, 104 + scratch], [84, 138], [90 + scratch, 152]], 4.5, INK, j, 1.1);
  jl(g, [[86, 142], [92 + scratch, 156]], 1.8, CHALK, j, 0.3);
  // ledger lines covering the coat, fine detail at the expense of structure
  hatch(g, () => polyPath(g, body), 0.05, 4, 0.8, GREY, j, 96, 160, 0.55);
  for (let k = 0; k < 8; k++) jl(g, [[28 + j() * 38, 76 + k * 9], [34 + j() * 38, 77 + k * 9]], 0.7, LGREY, j, 0.4);
  void base;
}

/** Stand-ins (final: Blender models). A knee-high heap of riveted shells. */
function drawTickHeap(g: G, f: number, base: Rng, j: Rng) {
  for (let i = 0; i < 46; i++) {
    const a = base() * Math.PI, r = Math.sqrt(base()) * 52;
    const x = 64 + Math.cos(a) * r + (j() - 0.5) * 3, y = 82 - Math.sin(a) * r * 0.75 + Math.sin(f * 2 + i) * 1.5;
    g.fillStyle = i % 3 ? CHAR : GREY; g.beginPath(); ellipsePath(g, x, y, 9, 6.5, (i % 5) * 0.25); g.fill();
    g.strokeStyle = INK; g.lineWidth = 1.2; g.beginPath(); ellipsePath(g, x, y, 9, 6.5, (i % 5) * 0.25); g.stroke();
    g.fillStyle = i % 4 ? LGREY : CHALK; g.beginPath(); g.arc(x, y - 1, 1.2, 0, 7); g.fill();
  }
}

/** A sagging tarpaulin-and-sandbag mass with too many short arms and no face. */
function drawWeight(g: G, f: number, base: Rng, j: Rng) {
  const sag = Math.sin(f * 1.6) * 3;
  for (let i = 0; i < 11; i++) { const x = 16 + i * 13; jl(g, [[x, 56], [x + (i < 5 ? -8 : 8), 72 + sag], [x + (i < 5 ? -3 : 3), 90]], 5, INK, j, 1.4); }
  const tarp: Pt[] = [[8, 56], [30, 24], [80, 10 + sag], [130, 24], [152, 56], [110, 68 + sag], [50, 68 + sag]];
  g.fillStyle = CHAR; g.beginPath(); polyPath(g, wobblePoly(tarp, j, 2)); g.fill();
  g.strokeStyle = INK; g.lineWidth = 2.5; g.beginPath(); polyPath(g, tarp); g.closePath(); g.stroke();
  hatch(g, () => polyPath(g, tarp), 1.45, 6, 1.1, GREY, j, 160, 96, 0.8);
  for (let k = 0; k < 14; k++) jl(g, [[24 + k * 8, 58 + sag * 0.5], [27 + k * 8, 66 + sag * 0.5]], 1.2, LGREY, j, 0.3);
  void base;
}

/** A thin hunched body with a carbide lamp for a head and a fan of cut tin turning before the lens. */
function drawShadowcaster(g: G, f: number, base: Rng, j: Rng) {
  jl(g, [[40, 188], [44, 140], [52, 108]], 7, INK, j, 1.2); jl(g, [[70, 188], [62, 142], [54, 108]], 7, INK, j, 1.2);
  jl(g, [[53, 110], [40, 78], [46, 50]], 11, INK, j, 1.6);
  jl(g, [[46, 70], [24, 104], [30, 132]], 4, INK, j, 1.2); jl(g, [[46, 70], [72, 96], [78, 126]], 4, INK, j, 1.2);
  g.fillStyle = CHAR; g.beginPath(); ellipsePath(g, 50, 36, 22, 19); g.fill(); g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); ellipsePath(g, 50, 36, 22, 19); g.stroke();
  g.fillStyle = "#fff8dc"; g.beginPath(); g.arc(50, 36, 9, 0, 7); g.fill();
  for (let i = 0; i < 6; i++) { // the turning tin fan
    const a = i * 1.047 + f * 0.17;
    g.fillStyle = i % 2 ? GREY : LGREY; g.beginPath(); g.moveTo(50 + Math.cos(a) * 11, 36 + Math.sin(a) * 11);
    g.lineTo(50 + Math.cos(a - 0.22) * 29, 36 + Math.sin(a - 0.22) * 29); g.lineTo(50 + Math.cos(a + 0.22) * 29, 36 + Math.sin(a + 0.22) * 29); g.fill();
  }
  void base;
}

/** A walking frame of straight rods at right angles with a plumb bob for a head. */
function drawSurveyor(g: G, f: number, base: Rng, j: Rng) {
  const rod = (pts: Pt[]) => { jl(g, pts, 6, INK, j, 0.5); jl(g, pts, 1.6, LGREY, j, 0.4); };
  rod([[22, 250], [22, 150], [48, 150], [48, 96]]); rod([[74, 250], [74, 150], [48, 150]]);
  rod([[18, 96], [78, 96]]); rod([[18, 96], [18, 168]]); rod([[78, 96], [78, 140]]); rod([[48, 96], [48, 30], [70, 30]]);
  for (let y = 104; y < 146; y += 7) jl(g, [[42, y], [54, y + 4]], 1.2, CHALK, j, 0.2);
  const sway = Math.sin(f * 1.5) * 8;
  jl(g, [[70, 30], [70 + sway, 62]], 1.2, GREY, j, 0.2);
  g.fillStyle = INK; g.beginPath(); g.moveTo(70 + sway - 8, 62); g.lineTo(70 + sway + 8, 62); g.lineTo(70 + sway, 82); g.fill();
  g.fillStyle = CHALK; g.beginPath(); g.arc(70 + sway, 67, 2, 0, 7); g.fill();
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
  occupant: drawOccupant, lamp_eater: drawLampEater, hollow_miner: drawHollowMiner, tessellate: drawTessellate, scrivener: drawScrivener,
  tick_heap: drawTickHeap, weight: drawWeight, shadowcaster: drawShadowcaster, surveyor: drawSurveyor,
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

function canvasTex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  return t;
}
/** Compute 0..1 headlamp reveal factor for a world position relative to camera position & forward vector. Pure. */
export function beamReveal(
  cam: { x: number; z: number } | undefined,
  fwd: { x: number; z: number } | undefined,
  pos: readonly [number, number, number],
): number {
  if (!cam || !fwd) return 0;
  const dx = pos[0] - cam.x, dz = pos[2] - cam.z;
  const d = Math.hypot(dx, dz), fl = Math.hypot(fwd.x, fwd.z);
  if (d < 0.001 || fl < 0.001 || d > 18) return 0;
  const cos = (dx * fwd.x + dz * fwd.z) / (d * fl);
  const cone = Math.max(0, Math.min(1, (cos - 0.76) / 0.2));
  const distK = Math.max(0, Math.min(1, 1 - Math.max(0, d - 4) / 14));
  return cone * cone * (3 - 2 * cone) * distK;
}

/**
 * Murk falloff for monster visuals: 1 up close, sinking to ~0.12 past 18 m. Sprites have fog disabled, so distance has to be
 * applied by hand; every part of a monster (body, mesh, haze, eyes, deco) multiplies by this so they sink into the dark together.
 */
let sightK = 1, highVisEnemies = false;
const murkAt = (camD: number) => visibility(camD, sightK, highVisEnemies);
const rimAt = (camD: number) => rimVisibility(camD, sightK, highVisEnemies);

/** Stronger silhouette (ink rim) + a second hatch layer in the lower body, clipped to the sprite alpha. */
function enrich(src: HTMLCanvasElement, j: Rng, soft = false): HTMLCanvasElement {
  const W = src.width, H = src.height, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const rim = document.createElement("canvas"); rim.width = W; rim.height = H; const rg = rim.getContext("2d")!;
  const o = Math.max(2, Math.round(W / 56));
  const pale = document.createElement("canvas"); pale.width = W; pale.height = H; const pg = pale.getContext("2d")!;
  const o2 = o + Math.max(1, Math.round(o * 0.7));
  for (const [dx, dy] of [[-o2, 0], [o2, 0], [0, -o2], [0, o2], [-o2, -o2], [o2, o2], [-o2, o2], [o2, -o2]] as Pt[]) pg.drawImage(src, dx, dy);
  pg.globalCompositeOperation = "source-in"; pg.fillStyle = "rgba(190,190,200,0.75)"; pg.fillRect(0, 0, W, H); // pale chalk edge reads against dark walls
  g.drawImage(pale, 0, 0);
  for (const [dx, dy] of [[-o, 0], [o, 0], [0, -o], [0, o], [-o, -o], [o, o], [-o, o], [o, -o]] as Pt[]) rg.drawImage(src, dx, dy);
  rg.globalCompositeOperation = "source-in"; rg.fillStyle = "#050506"; rg.fillRect(0, 0, W, H);
  g.drawImage(rim, 0, 0); g.drawImage(src, 0, 0);
  if (soft) return c; // the Occupant keeps its smooth mask: rim only, no extra body hatching
  g.globalCompositeOperation = "source-atop";
  g.strokeStyle = "rgba(4,4,6,0.34)"; g.lineWidth = 1.4; g.lineCap = "round";
  for (let k = -H; k < W + H; k += 5) { const y0 = H * 0.42 + j() * 6; g.beginPath(); g.moveTo(k, y0); g.lineTo(k - (H - y0) * 0.7 + (j() - 0.5) * 4, H); g.stroke(); }
  g.strokeStyle = "rgba(0,0,0,0.22)";
  for (let k = 0; k < W; k += 7) { g.beginPath(); g.moveTo(k + j() * 4, H * 0.7); g.lineTo(k + 10 + j() * 4, H); g.stroke(); }
  g.globalCompositeOperation = "source-over";
  return c;
}
function shiver(src: HTMLCanvasElement, f: number): HTMLCanvasElement {
  const W = src.width, H = src.height, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  for (let y = 0; y < H; y += 4) g.drawImage(src, 0, y, W, 4, Math.round(Math.sin(y * 0.21 + f * 1.9) * 2.2), y, W, 4);
  return c;
}
/** White outline-only ring of a sprite (for the whisperer's flickering humanoid edge). */
function outlineTexture(src: HTMLCanvasElement): THREE.CanvasTexture {
  const W = src.width, H = src.height, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-2, -2], [2, 2], [-2, 2], [2, -2]] as Pt[]) g.drawImage(src, dx, dy);
  g.globalCompositeOperation = "source-in"; g.fillStyle = "#cfd6dc"; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = "destination-out"; g.drawImage(src, 0, 0);
  return canvasTex(c);
}
function smearTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = 128; c.height = 32; const g = c.getContext("2d")!;
  let s = 7; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 9; i++) { const y = 4 + r() * 24, grd = g.createLinearGradient(0, 0, 128, 0); grd.addColorStop(0, "rgba(10,10,14,0)"); grd.addColorStop(0.3, `rgba(14,14,18,${0.5 + r() * 0.4})`); grd.addColorStop(1, "rgba(10,10,14,0)"); g.strokeStyle = grd; g.lineWidth = 1.5 + r() * 3; g.beginPath(); g.moveTo(0, y); g.lineTo(128, y + (r() - 0.5) * 8); g.stroke(); }
  return canvasTex(c);
}

function makeFrames(arch: EnemyId): THREE.CanvasTexture[] {
  const s = SPECS[arch];
  const out: THREE.CanvasTexture[] = [];
  let seed = 0; for (let i = 0; i < arch.length; i++) seed = (seed * 31 + arch.charCodeAt(i)) >>> 0;
  for (let f = 0; f < s.frames; f++) {
    const c = document.createElement("canvas"); c.width = s.cw; c.height = s.ch;
    const g = c.getContext("2d")!;
    DRAW[arch](g, f, mulberry32(seed), mulberry32(seed + (f + 1) * 977));
    if (arch === "whisperer") { out.push(canvasTex(c)); continue; }
    const base = enrich(c, mulberry32(seed + f * 31), arch === "occupant");
    out.push(canvasTex(base));
    out.push(canvasTex(shiver(base, f))); // in-between "shiver" frame: doubles the animation set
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

/**
 * Fail-safe for the intermittent "solid cream rectangle" report (P1, Gemini visual QA): the cut-out never depends on the alphaTest define alone. A sprite program that
 * lacks USE_MAP (white * lamp colour = a lit cream quad) discards every fragment, and alpha < 0.3 is discarded explicitly after the map sample, so the worst case is an
 * invisible sprite, never an opaque rectangle. Lambert billboard material with emissive highlights (white chalk, eyes, searchlight stay visible in the dark while keeping ink bodies deep black). */
function spriteMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ transparent: false, alphaTest: 0.3, fog: false, side: THREE.DoubleSide, emissive: 0x09090c });
  const glow = { value: 0.65 }, fade = { value: 1 };
  m.userData.glow = glow; m.userData.fade = fade;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = glow; sh.uniforms.uFade = fade;
    // stipple fade (interleaved-gradient noise): no transparency, so no sorting / blending cost and it matches the dithered look
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uGlow;\nuniform float uFade;")
      .replace("#include <alphatest_fragment>", "#include <alphatest_fragment>\n#ifndef USE_MAP\n discard;\n#endif\n if (diffuseColor.a < 0.3) discard;\n if (uFade < 0.999 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > uFade) discard;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * smoothstep(0.45, 0.88, dot(diffuseColor.rgb, vec3(0.333))) * uGlow + diffuseColor.rgb * 0.24 + vec3(0.005, 0.005, 0.007);")
      .replace("#include <opaque_fragment>", DIM_ENEMY_GLSL + "\n#include <opaque_fragment>");
  };
  m.customProgramCacheKey = () => "sprite";
  return m;
}

// ───────────────────────── EntityRenderer ─────────────────────────
interface Deco { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }
interface Ghost { rig?: MonsterRig; yaw: number; arch: EnemyId; mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; t: number; dur: number; dir: 1 | -1; pos: Vec3; apex: boolean; dust: number; seed: number }
interface SpriteVis { kind: "sprite"; arch: EnemyId; rig?: MonsterRig; rigId?: ModelId; motion?: Motion; animRaw: string; animKind: AnimKind; animSince: number; animDur: number; ceilY: number; ember?: Deco; ashAt: number; mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial; seed: number; jx: number; jy: number; jr: number; js: number; lastStep: number; born: number; lastPos: Vec3; scope: string; foot?: Foot; glints?: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; nx: number; ny: number }>; blink?: number; lastHp?: number; hitAt: number; hitK?: number; haze?: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial } }
interface AvatarVis { kind: "avatar"; avatar: Avatar; cfgKey: string; spider?: SpriteVis; born: number; lastPos: Vec3; jit: number; scope: string }
interface MarkVis { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; max: number; vx?: number; vz?: number; smear?: boolean }
interface WhispVis { kind: "whisper"; rig?: MonsterRig; ghost?: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }; group: THREE.Group; marks: MarkVis[]; spawn: number; lastPos: Vec3; scope: string; born: number }
type EntVis = SpriteVis | AvatarVis | WhispVis;

interface ItemVis {
  group: THREE.Group; model?: ItemModel; kindv: ItemView["kind"]; glint?: THREE.Mesh; base: Vec3; fake: boolean; seed: number;
  flareGlow?: THREE.Mesh; extraDispose: Array<() => void>;
  born: number; toss?: { from: Vec3; k: number };
}

const DEFAULT_CFG: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 1, skinTone: "#c68642", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#5a6b4a", gloveStyle: 0, charm: 0, trait: "skeptic" };
const EYES: Partial<Record<EnemyId, Array<[number, number]>>> = {
  shadow_tall: [[-0.07, 0.87], [0.07, 0.87]], static_husk: [[-0.1, 0.83], [0.1, 0.83]], grinning_man: [[-0.1, 0.82], [0.1, 0.82]],
  spiral_hound: [[-0.22, 0.62], [-0.04, 0.64]], foreman: [[-0.06, 0.89], [0.06, 0.89]],
};
/** Dead-miner view: hallucinations that belong to another player read pale green so the dead can tell what is unreal. */
const UNREAL_TINT = new THREE.Color(0.55, 1.15, 0.8);
const HALLUCINATIONS = new Set<EnemyId>(["shadow_tall", "eye_cluster", "whisperer"]);

const SHADOW_MAX = 96;
const MODEL_STANDOFF_M = 2.1, SPRITE_STANDOFF_M = 1.2;
/** A monster a wall keeps closer than its standoff is drawn narrower instead, down to this. */
const LENS_MIN_SCALE = 0.4;
/** Height to go with a narrowed body: mostly kept, so its face stays up where yours is instead of turning into a dwarf, but a giant comes down to fit the view. */
const narrowedY = (s: number, tall: number) => s >= 1 ? 1 : Math.max(s, Math.min(0.85, 2.3 / tall));

export class EntityRenderer {
  readonly group = new THREE.Group();
  private camera: THREE.Camera | null = null;
  private frames = new Map<EnemyId, THREE.CanvasTexture[]>();
  private pool = new Map<EnemyId, Array<{ mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial }>>();
  private ents = new Map<string, EntVis>();
  private items = new Map<string, ItemVis>();
  private players = new Map<string, CharacterConfig>();
  private playerCfgKeys = new Map<string, string>();
  private readonly defaultCfgKey = JSON.stringify(DEFAULT_CFG);
  private t = 0;
  /** One InstancedMesh (1 draw call, no lights) of flat dark blobs under monsters and remote players; the dither blit stipples it. */
  private shMesh: THREE.InstancedMesh; private shN = 0; private shTex: THREE.CanvasTexture; private shMat: THREE.MeshBasicMaterial; private shGeo: THREE.PlaneGeometry;
  private shM = new THREE.Matrix4(); private shQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)); private shP = new THREE.Vector3(); private shS = new THREE.Vector3();
  private addShadow(x: number, y: number, z: number, r: number, a: number) {
    if (this.shN >= SHADOW_MAX || r <= 0) return;
    this.shM.compose(this.shP.set(x, y + 0.03, z), this.shQ, this.shS.set(r * 2 * a, r * 2 * a, 1));
    this.shMesh.setMatrixAt(this.shN++, this.shM);
  }
  private flushShadows() { this.shMesh.count = this.shN; this.shMesh.visible = this.shN > 0; this.shMesh.instanceMatrix.needsUpdate = true; }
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
  private lightPool: Array<{ pos: THREE.Vector3; color: number; intensity: number; dist: number; id: string }> = [];
  private lightCount = 0;
  private zeroCam = new THREE.Vector3();
  private deadIds: string[] = [];
  private pushLight(x: number, y: number, z: number, color: number, intensity: number, dist: number, id: string) {
    let s = this.lightPool[this.lightCount];
    if (!s) { s = { pos: new THREE.Vector3(x, y, z), color, intensity, dist, id }; this.lightPool.push(s); }
    else { s.pos.set(x, y, z); s.color = color; s.intensity = intensity; s.dist = dist; s.id = id; }
    this.lightCount++;
  }
  private particles = new Particles();
  private markTex: THREE.CanvasTexture[] = [];
  private smearTex: THREE.CanvasTexture | null = null;
  private ghostTex: THREE.CanvasTexture[] = [];
  private lock = 0;
  private notes: MarkVis[] = [];
  private hazeTex = radialTexture([[0, "rgba(170,176,190,0.5)"], [0.5, "rgba(120,126,140,0.18)"], [1, "rgba(90,95,110,0)"]]);
  private fwd = new THREE.Vector3();
  private lowTier = quality.level === "low";
  /** 3D monster layer: meshes for the nearest ~6 monsters, sprites for the rest / for low tier / Scares Off / load failures (docs/monsters/MODELS.md). */
  private models = new MonsterModels();
  private modelSet = new Set<string>();
  private modelForce = typeof location !== "undefined" ? new URLSearchParams(location.search).get("models") : null;
  private poseTex = new Map<EnemyId, Map<PoseCanvasKind, THREE.CanvasTexture>>();
  private ghosts: Ghost[] = [];
  private recentDeaths: Array<{ x: number; z: number; until: number }> = [];
  /** Den props (lockers / vents / doorways) for the Occupant; see denVisuals.ts. Wire fx den_tell / den_open to `denTell` / `denOpen`. */
  readonly dens: DenLayer;

  constructor() {
    this.group.name = "entities";
    this.group.userData.fogCull = true;
    { const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d")!; const gr = g.createRadialGradient(16, 16, 1, 16, 16, 16); gr.addColorStop(0, "rgba(0,0,0,0.85)"); gr.addColorStop(0.55, "rgba(0,0,0,0.5)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
      this.shTex = new THREE.CanvasTexture(c); this.shGeo = new THREE.PlaneGeometry(1, 1);
      this.shMat = new THREE.MeshBasicMaterial({ map: this.shTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false });
      this.shMesh = new THREE.InstancedMesh(this.shGeo, this.shMat, SHADOW_MAX); this.shMesh.count = 0; this.shMesh.frustumCulled = false; this.shMesh.renderOrder = -2; this.group.add(this.shMesh); }
    this.dens = new DenLayer(this.group, { dust: (pos, n) => this.dissolve(pos, "graphite", n) });
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xff5a2a, 0, 10, 2); this.group.add(l); this.lights.push({ light: l, k: 0, src: -1 }); }
    this.group.add(this.particles.group);
  }

  setCamera(cam: THREE.Camera) { this.camera = cam; }
  setModelWarmer(warm: (o: THREE.Object3D) => void) { this.models.warm = warm; }
  /**
   * Whisperer `chalk_note` fx (owner-only, from the server): a handful of chalk scratches / graphite smears appear around `pos`
   * and drift toward the player; `stage` (1..4) feeds the screen-edge ink creep. Purely cosmetic and short-lived.
   */
  chalkNote(pos: Vec3, stage: number) {
    if (!this.markTex.length) this.markTex = this.framesFor("whisperer");
    if (!this.smearTex) this.smearTex = smearTexture();
    const cam = this.camera?.position;
    this.lock = Math.max(this.lock, Math.min(1, stage * 0.22));
    const n = 2 + Math.min(4, Math.round(stage));
    for (let i = 0; i < n && this.notes.length < 24; i++) {
      const smear = Math.random() < 0.35;
      const mat = new THREE.MeshBasicMaterial({ map: smear ? this.smearTex : this.markTex[Math.floor(Math.random() * this.markTex.length)]!, transparent: true, depthWrite: false, opacity: 0 });
      const mesh = new THREE.Mesh(this.centerGeo, mat);
      const x = pos[0] + (Math.random() - 0.5) * 2.4, z = pos[2] + (Math.random() - 0.5) * 2.4, y = 0.5 + Math.random() * 1.6;
      mesh.position.set(x, y, z);
      mesh.scale.set(smear ? 1.5 + Math.random() : 0.5 + Math.random() * 0.5, smear ? 0.35 : 0.5 + Math.random() * 0.5, 1);
      mesh.rotation.z = smear ? 0 : (Math.random() - 0.5) * 1.2;
      const L = cam ? Math.hypot(cam.x - x, cam.z - z) || 1 : 1, sp = 0.8 + stage * 0.7;
      this.group.add(mesh);
      this.notes.push({ mesh, mat, life: 0, max: 0.9 + Math.random() * 0.9, vx: cam ? ((cam.x - x) / L) * sp : 0, vz: cam ? ((cam.z - z) / L) * sp : 0, smear });
    }
  }
  private updateNotes(dt: number) {
    const cam = this.camera?.position;
    for (let i = this.notes.length - 1; i >= 0; i--) {
      const m = this.notes[i]!; m.life += dt;
      const k = m.life / m.max;
      m.mesh.position.x += (m.vx ?? 0) * dt; m.mesh.position.z += (m.vz ?? 0) * dt;
      m.mat.opacity = (k < 0.15 ? k / 0.15 : Math.max(0, 1 - (k - 0.15) / 0.85)) * (m.smear ? 0.8 : 1);
      if (cam) m.mesh.rotation.y = Math.atan2(cam.x - m.mesh.position.x, cam.z - m.mesh.position.z);
      if (m.life >= m.max) { m.mesh.removeFromParent(); m.mat.dispose(); this.notes.splice(i, 1); }
    }
  }
  setPlayerConfigs(m: Map<string, CharacterConfig> | Record<string, CharacterConfig>) {
    this.players = m instanceof Map ? m : new Map(Object.entries(m));
    this.playerCfgKeys.clear();
    for (const [id, cfg] of this.players) this.playerCfgKeys.set(id, id + JSON.stringify(cfg));
  }
  /** Pocket watch active: real items' glints freeze; fake items jitter. */
  setWatchActive(on: boolean) { this.watch = on; }
  /** Lamp-driven enemy sight range scale (see fx/enemyVisibility) and the accessibility restore of the old readable look. */
  setSight(scale: number, highVis = false) { sightK = scale; highVisEnemies = highVis; }

  // ───── dissolve / particles ─────
  /** Chalk-dust pop at pos (reality check shatter). Pass kind "graphite" for darker dust, "spark" for flare embers. */
  /** Long-lived cached textures owned by this layer (excluded from per-floor texture leak accounting). */
  ownedTextures(): Set<THREE.Texture> {
    const s = new Set<THREE.Texture>([this.glintTex, this.glowTex, this.amberTex, this.crateTex, this.woodTex]);
    for (const f of this.frames.values()) for (const t of f) s.add(t);
    for (const t of this.markTex) s.add(t);
    for (const t of this.ghostTex) s.add(t);
    s.add(this.hazeTex); if (this.smearTex) s.add(this.smearTex);
    for (const m of this.poseTex.values()) for (const t of m.values()) s.add(t);
    for (const t of this.dens.ownedTextures()) s.add(t);
    for (const t of this.particles.textures) s.add(t);
    return s;
  }
  /** performance.now() at which the local player's swing arrives (game.ts). */
  hitsLandAt = 0;
  /** Seconds to hold a hit reaction at `pos` so it starts when your own tool gets there. */
  private hitHold(pos: Vec3): number {
    const c = this.camera?.position;
    if (!c || Math.hypot(pos[0] - c.x, pos[2] - c.z) > 4.5) return 0;
    return Math.max(0, Math.min(0.6, (this.hitsLandAt - performance.now()) / 1000));
  }
  dissolve(pos: Vec3, kind: "chalk" | "graphite" | "spark" = "chalk", count = 46) { this.particles.puff(pos, kind, count); }
  /** Powder smoke at a teammate's gun. */
  muzzleSmoke(pos: Vec3) { this.particles.smoke(pos, 5); }
  /** A blow landing on something: spatter, splinters or rock chips, sprayed back toward the camera. */
  impact(pos: Vec3, kind: ImpactKind, count: number) { this.particles.impact(pos, kind, count, this.camera?.position); }
  /** Remove (and dissolve) the nearest entity within radius of pos right now. */
  dissolveNear(pos: Vec3, radius = 2.5) {
    let best: string | null = null, bd = radius * radius;
    for (const [id, v] of this.ents) { const lp = v.lastPos; const d = (lp[0] - pos[0]) ** 2 + (lp[2] - pos[2]) ** 2; if (d < bd) { bd = d; best = id; } }
    if (best) { this.removeEntity(best, true); }
    else this.dissolve(pos);
  }

  // ───── sprites ─────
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
    s.mesh.visible = false; (s.mat.userData.fade as { value: number }).value = 1; s.mat.color.setScalar(1);
    let arr = this.pool.get(arch); if (!arr) { arr = []; this.pool.set(arch, arr); }
    arr.push(s);
  }
  private removeEntity(id: string, dissolveFx: boolean) {
    const v = this.ents.get(id); if (!v) return;
    if (dissolveFx) this.dissolve(v.lastPos, v.kind === "sprite" && v.arch === "eye_cluster" ? "graphite" : "chalk");
    else if (v.kind === "sprite" && v.scope !== "private" && this.camera && Math.hypot(v.lastPos[0] - this.camera.position.x, v.lastPos[2] - this.camera.position.z) < 9
      && !this.recentDeaths.some((d) => d.until > this.t && Math.hypot(d.x - v.lastPos[0], d.z - v.lastPos[2]) < 3)) {
      this.dissolve(v.lastPos, "graphite", 34); this.dissolve(v.lastPos, "chalk", 12); // death: ink bursts apart
    }
    if (v.kind === "sprite") { if (v.ember) { v.ember.mesh.removeFromParent(); v.ember.mat.dispose(); v.ember = undefined; } }
    if (v.kind === "sprite") { v.glints?.forEach((gl) => { gl.mesh.removeFromParent(); gl.mat.dispose(); }); v.glints = undefined; if (v.haze) { v.haze.mesh.removeFromParent(); v.haze.mat.dispose(); v.haze = undefined; } }
    if (v.kind === "sprite") { if (v.rig) { this.models.release(v.rig); v.rig = undefined; } this.releaseSprite(v.arch, { mesh: v.mesh, mat: v.mat }); }
    else if (v.kind === "avatar") { v.avatar.dispose(); if (v.spider) this.releaseSprite("mimic", { mesh: v.spider.mesh, mat: v.spider.mat }); }
    else { v.marks.forEach((m) => { m.mesh.removeFromParent(); m.mat.dispose(); }); v.ghost?.mat.dispose(); if (v.rig) { this.models.release(v.rig); v.rig = undefined; } v.group.removeFromParent(); }
    this.ents.delete(id);
  }

  // ───── 3D models ─────
  /** Fetch a model ahead of an entity that will appear without warning. */
  preload(arch: EnemyId) { if (modelAllowed(this.modelGate(), arch)) this.models.request(modelIdFor(arch, 0)); }
  private modelGate() {
    const f = this.modelForce;
    return { enabled: f === "0" ? false : f === "1" ? true : prefs.data.monsterModels, lowTier: this.lowTier && f !== "1", scare: prefs.data.scare, reducedFlicker: prefs.data.reducedFlicker };
  }
  /** Choose which entities draw as meshes this frame (nearest few, hysteresis) and warm the files they will need. */
  private pickModels(entities: readonly EntityView[], cam: THREE.Vector3 | undefined) {
    this.modelSet.clear();
    const gate = this.modelGate();
    const cands: Array<{ id: string; dist: number; boss?: boolean; had?: boolean }> = [];
    for (const e of entities) {
      if (e.archetype === "whisperer" || !modelAllowed(gate, e.archetype)) continue;
      const v = this.ents.get(e.id); if (v?.kind === "avatar") continue;
      const dist = cam ? Math.hypot(cam.x - e.pos[0], cam.z - e.pos[2]) : 0;
      if (dist < 40) this.models.request(modelIdFor(e.archetype, e.el ?? 0));
      cands.push({ id: e.id, dist, boss: e.boss, had: v?.kind === "sprite" && !!v.rig });
    }
    for (const id of pickModelEntities(cands)) this.modelSet.add(id);
  }
  /** false for the death beat: there the killer is meant to fill the lens */
  holdOff = true;
  /** Walls, barricades and props no monster may be drawn inside. Set with the floor. */
  world: World | null = null;
  /**
   * Final flat placement of a monster. `p` arrives where the pose wants it and `from` is the server position.
   * A monster in melee is held `min` metres off the lens (straight away from the eye, so it stays under the same crosshair),
   * but never into a wall or prop: there it is drawn narrower instead. Returns the width scale to apply.
   */
  private place(p: THREE.Vector3, from: Vec3, min: number, yaw: number, foot: Foot): number {
    const c = this.camera?.position;
    if (c && this.holdOff && min > 0) {
      let dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
      if (d < min) {
        if (d < 0.3) { dx = Math.sin(yaw); dz = Math.cos(yaw); d = 1; } // it stands inside you (hounds do): draw it back the way it came (yaw 0 faces -Z)
        p.x = c.x + (dx / d) * min; p.z = c.z + (dz / d) * min;
      }
    }
    let scale = 1;
    if (this.world) {
      const fit = fitMonster(this.world, [from[0], from[2]], [p.x, p.z], yaw, foot);
      p.x = fit.x; p.z = fit.z; scale = fit.scale;
    }
    if (c && this.holdOff && min > 0) scale *= Math.max(LENS_MIN_SCALE, Math.min(1, Math.hypot(p.x - c.x, p.z - c.z) / min));
    return scale;
  }
  /** Rig for a one-off visual (death ghost) if allowed and loaded; same gate and the same live-mesh ceiling as the entities. */
  private ghostRig(arch: EnemyId, el: number, pos: Vec3): MonsterRig | null {
    if (arch === "whisperer" || !modelAllowed(this.modelGate(), arch)) return null;
    const cam = this.camera?.position; if (cam && Math.hypot(cam.x - pos[0], cam.z - pos[2]) > 25) return null;
    if (this.models.stats().live >= 9) return null;
    const rig = this.models.acquire(modelIdFor(arch, el)); if (rig) this.group.add(rig.root);
    return rig;
  }
  /**
   * Draw this sprite entity as a mesh when it was picked (see pickModels) and its file is loaded; otherwise leaves the sprite alone.
   * All the sprite-side bookkeeping (pose clock, hit flash, shadow blob, haze, lamp light) already ran, so the mesh only replaces the quad.
   */
  private updateModel(v: SpriteVis, e: EntityView, dt: number, age: number, pose: Pose, look: MutationLook, kind: AnimKind, tMs: number, camD: number, yawToCam: number, bossK: number, df: number, litK: number, reveal: number) {
    const want = this.modelSet.has(e.id), id = modelIdFor(v.arch, e.el ?? 0);
    if (v.rig && (!want || v.rigId !== id)) { this.models.release(v.rig); v.rig = undefined; }
    if (want && !v.rig) { const r = this.models.acquire(id); if (r) { v.rig = r; v.rigId = id; v.motion = undefined; this.group.add(r.root); } }
    const rig = v.rig;
    if (!rig) return;
    const halluc = HALLUCINATIONS.has(v.arch) && v.scope === "private";
    // placement: the server owns the position, yaw 0 = -Z (same as the model's front). Mimic ceiling / drop keep the sprite's anchor logic.
    let y = e.pos[1];
    if (kind === "ceiling") y = v.ceilY; else if (pose.fall >= 0) y = v.ceilY * (1 - pose.fall);
    // a strike throws itself at you and a blow throws it back; neither ever goes through the lens
    const lunge = Math.min(pose.toCam, Math.max(0, camD - (v.arch === "occupant" ? 2.2 : 1.1)));
    rig.root.position.set(e.pos[0] + Math.sin(yawToCam) * lunge, y, e.pos[2] + Math.cos(yawToCam) * lunge);
    const floored = kind === "knocked" || kind === "banish"; // no clip for these: the mesh takes the sprite's squash and stretch
    const mo = (v.motion ??= newMotion(e.pos[0], e.pos[2], e.yaw));
    stepMotion(mo, e.pos[0], e.pos[2], e.yaw, dt, kind);
    const lean = v.hitAt >= 0 ? hitLean((this.t - v.hitAt) * 1000).rz * (v.hitK ?? 1) : 0; // a hit rocks the body back on its heels, flinch or not
    // front is -Z, so leaning toward its front is a negative turn about X; up close it eases off so a head never goes through the lens
    const post = postureFor(id, kind, tMs, v.animDur, mo.speed, this.t + v.seed), room = Math.max(0, Math.min(1, (camD - 1.2) / 1.5));
    rig.root.position.y += post.hop;
    rig.root.rotation.set((kind === "knocked" ? -0.35 : 0) + lean * 1.5 - post.pitch * (post.pitch > 0 ? room : 1), mo.yaw, lean * 0.5 * (Math.sin(yawToCam - mo.yaw) >= 0 ? 1 : -1) + post.roll, "YXZ");
    const far = v.arch === "surveyor" && camD > SURVEYOR.farNearM // it keeps the same size on screen as it recedes: you cannot judge how far it is
      ? 1 + (Math.min(SURVEYOR.maxScale, camD / SURVEYOR.farNearM) - 1) * Math.max(0, Math.min(1, (SURVEYOR.farM + 3 - camD) / 3)) : 1;
    let slim = 1, short = 1;
    const k = (isApexModel(id) ? 1 : bossK) * far; // the apex meshes are already apex-sized
    // the reach of the pose it is in, eased so a long swing does not snap the body across the floor
    const base = footOf(id, "*"), want4 = footOf(id, rig.clip) ?? base;
    if (base && want4) {
      const foot = (v.foot ??= [...want4] as Foot);
      for (let i = 0; i < 4; i++) { const grow = Math.abs(want4[i]!) > Math.abs(foot[i]!), step = dt * (grow ? 10 : 2); foot[i] = foot[i]! + Math.max(-step, Math.min(step, want4[i]! - foot[i]!)); }
      const sx = k * look.sx * (floored ? pose.sx : 1), eye = this.camera ? Math.hypot(rig.root.position.x - this.camera.position.x, rig.root.position.z - this.camera.position.z) : Infinity;
      // whatever reaches past the player is behind the lens, so it does not count against the wall behind them
      const front = Math.max(foot[2] * sx, Math.min(base[2] * sx, -eye));
      const min = v.arch === "occupant" ? 0 : MODEL_STANDOFF_M * bossK, wx = rig.root.position.x, wz = rig.root.position.z;
      slim = this.place(rig.root.position, e.pos, min, mo.yaw, [foot[0] * sx, foot[1] * sx, front, foot[3] * sx]);
      // a long low body (a hound) pinned between a wall and you would have its head under your chin: draw it shorter nose to tail
      const c = this.camera?.position;
      if (c && min > 0 && this.holdOff) {
        const d = Math.hypot(rig.root.position.x - c.x, rig.root.position.z - c.z), nose = -base[2] * sx * slim;
        if (d > 0.6 && d - nose < 0.5) {
          short = Math.max(0.55, (d - 0.5) / nose);
          rig.root.position.x = wx; rig.root.position.z = wz;
          slim = this.place(rig.root.position, e.pos, min, mo.yaw, [foot[0] * sx, foot[1] * sx, front * short, foot[3] * sx * short]);
        }
      }
    }
    rig.root.scale.set(slim * k * look.sx * (floored ? pose.sx : 1), narrowedY(slim, SPECS[v.arch].h * bossK) * k * look.sy * (floored ? pose.sy : 1) * post.squash, slim * short * k * look.sx * (floored ? pose.sx : 1));
    const fade = Math.min(pose.alpha, Math.min(1, age * 4));
    if (v.arch === "mimic" && age < 0.3 && rig.hasClip("break")) rig.poseClip(dt, "break", age * 1000, 300); // the disguise bursts open
    else {
      const th = (this.t - v.hitAt) * 1000;
      if (v.hitAt >= 0 && v.arch !== "foreman" && showsFlinch(kind, th) && rig.hasClip("stagger")) rig.poseClip(dt, "stagger", th, 420);
      else rig.pose(dt, kind, tMs, v.animDur, e.anim, mo.speed);
    }
    // material: same tint / ink-silhouette / emissive lift as the sprite so a mesh and a sprite of one monster read alike
    rig.mat.color.setRGB(look.tint[0] * df * litK * (halluc ? 0.9 : 1), look.tint[1] * df * litK * (1 - pose.tint * 0.5) * (halluc ? 0.9 : 1), look.tint[2] * df * litK * (1 - pose.tint * 0.55) * (halluc ? 0.9 : 1));
    if (e.unreal) rig.mat.color.multiply(UNREAL_TINT);
    rig.mat.emissive.setScalar(v.arch === "occupant" ? 0.04 + pose.flash * 0.5 : 0.018 + Math.min(1, Math.max(0, (camD - 6) / 12)) * 0.04 + reveal * 0.012 + pose.flash * 0.75);
    const u = rig.u;
    u.uFade.value = fade; u.uTime.value = this.t; u.uJit.value = halluc ? 1 : 0; u.uGlowK.value = 1;
    u.uBody.value = bodyLight(id) + (1 - bodyLight(id)) * Math.min(1, pose.flash * 2); // a hit still flashes the whole body
    u.uEmberK.value = look.ember || id === "matron_static" ? 1 : 0;
    if (look.eyeColor !== null) { u.uEyeCol.value.setHex(look.eyeColor); u.uEyeMix.value = 1; } else u.uEyeMix.value = 0;
    rig.root.visible = v.mesh.visible; // the sprite already decided (alpha, hallucination flicker)
    // the mesh carries its own eyes and seams: silence the sprite quad and its additive eye / ember glows
    v.mesh.visible = false;
    for (const gl of v.glints ?? []) gl.mat.opacity = 0;
    if (v.ember) v.ember.mat.opacity = 0;
  }

  private seenEntIds = new Set<string>();
  private seenItemIds = new Set<string>();

  // ───── main sync ─────
  /** Call every frame with interpolated entity states and the latest items list. dt in seconds. */
  sync(entities: readonly EntityView[], items: readonly ItemView[], dt: number) {
    this.t += dt;
    const cam = this.camera?.position;
    const seen = this.seenEntIds;
    seen.clear();
    this.lightCount = 0;
    this.shN = 0;
    const fwd = this.fwd;
    if (this.camera) this.camera.getWorldDirection(fwd);
    this.pickModels(entities, cam);
    for (const e of entities) {
      seen.add(e.id);
      let v = this.ents.get(e.id);
      const spec = SPECS[e.archetype];
      const disg = e.archetype === "mimic" || e.archetype === "hollow_miner";
      const broken = disg && (e.archetype === "hollow_miner" ? !e.disguise : !!e.anim && (/spider|broken|reveal|unmask|ceiling|drop/.test(e.anim) || (!e.disguise && /attack|stagger/.test(e.anim))));
      if (v && ((v.kind === "avatar" && broken) || (v.kind === "sprite" && (v.arch === "mimic" || v.arch === "hollow_miner") && !broken) || (v.kind === "sprite" && v.arch !== e.archetype))) { this.removeEntity(e.id, false); v = undefined; }
      if (!v) v = this.spawn(e, broken);
      v.lastPos[0] = e.pos[0]; v.lastPos[1] = e.pos[1]; v.lastPos[2] = e.pos[2];
      const age = this.t - v.born;
      if (v.kind === "whisper") { this.updateWhisper(v, e, dt, cam); continue; }
      const yawToCam = cam ? Math.atan2(cam.x - e.pos[0], cam.z - e.pos[2]) : 0;
      let watched = false;
      if (cam && mutHas(e.mu, MUT.hollow)) { // local gaze within 30 degrees of the monster (the server tracks every player's gaze; this is the local tell)
        const dx = e.pos[0] - cam.x, dz = e.pos[2] - cam.z, L = Math.hypot(dx, dz) || 1, fl = Math.hypot(fwd.x, fwd.z) || 1;
        watched = (dx * fwd.x + dz * fwd.z) / (L * fl) > 0.866;
      }
      if (v.kind === "avatar") {
        const cfgKey = e.disguise ?? "";
        const fullKey = this.playerCfgKeys.get(cfgKey) ?? (cfgKey + this.defaultCfgKey);
        if (v.cfgKey !== fullKey) { const cfg = this.players.get(cfgKey) ?? DEFAULT_CFG; v.avatar.dispose(); const a = new Avatar(cfg, { beam: true }); a.stepFps = 6; a.neckOffset = 0.24; this.group.add(a.group); v.avatar = a; v.cfgKey = fullKey; }
        const step = Math.floor(this.t * 6);
        if (step !== v.jit) { v.jit = step; v.avatar.neckOffset = e.archetype === "hollow_miner" ? 0.24 : 0.16 + Math.random() * 0.2; } // the Hollow Miner never turns its head
        v.avatar.update(dt, { pos: e.pos, yaw: e.yaw, pitch: 0.05, headlamp: true, crouch: false, state: "alive", distortion: 0 });
        v.avatar.group.scale.setScalar(Math.min(1, age * 5));
        // same light and lamp glint as a real friend: the mimic and the lookalike are told by the walk, the neck and the missing name
        v.avatar.setFriendLook(cam ? Math.hypot(cam.x - e.pos[0], cam.z - e.pos[2]) : 0, { highVis: highVisEnemies });
        this.addShadow(e.pos[0], e.pos[1], e.pos[2], 0.42 * Math.min(1, age * 5), 1);
        continue;
      }
      // sprite
      this.updateSprite(v, e, spec, dt, age, yawToCam, cam, watched, beamReveal(cam, fwd, e.pos));
    }
    this.deadIds.length = 0;
    for (const id of this.ents.keys()) if (!seen.has(id)) this.deadIds.push(id);
    for (let i = 0; i < this.deadIds.length; i++) { const id = this.deadIds[i]!; const v = this.ents.get(id)!; this.removeEntity(id, v.scope === "private" && v.lastPos != null && HALLUCINATIONS.has(v.kind === "sprite" ? v.arch : "whisperer")); }
    inkState.edge += (this.lock - inkState.edge) * Math.min(1, dt * (this.lock > inkState.edge ? 3 : 1.2)); this.lock = 0;
    this.syncInk(entities);
    this.syncCasts(entities, dt);
    this.updateNotes(dt);
    this.updateGhosts(dt, cam);
    this.dens.update(dt);
    this.syncItems(items, dt);
    this.flushShadows();
    this.updateLights(dt);
    this.particles.update(dt);
  }

  private spawn(e: EntityView, broken: boolean): EntVis {
    const pos: Vec3 = [e.pos[0], e.pos[1], e.pos[2]];
    let seed = 0; for (let i = 0; i < e.id.length; i++) seed = (seed * 31 + e.id.charCodeAt(i)) >>> 0;
    let v: EntVis;
    if (e.archetype === "whisperer") {
      const group = new THREE.Group(); this.group.add(group);
      v = { kind: "whisper", group, marks: [], spawn: 0, lastPos: pos, scope: e.scope ?? "private", born: this.t };
    } else if ((e.archetype === "mimic" || e.archetype === "hollow_miner") && !broken) {
      const cfg = this.players.get(e.disguise ?? "") ?? DEFAULT_CFG;
      const avatar = new Avatar(cfg, { beam: true }); avatar.stepFps = 6; avatar.neckOffset = 0.24; this.group.add(avatar.group);
      v = { kind: "avatar", avatar, cfgKey: this.playerCfgKeys.get(e.disguise ?? "") ?? ((e.disguise ?? "") + this.defaultCfgKey), born: this.t, lastPos: pos, jit: 0, scope: e.scope ?? "shared" };
    } else {
      const s = this.takeSprite(e.archetype);
      if ((e.scope ?? "shared") !== "private") { this.dissolve(pos, "graphite", 16); }
      v = { kind: "sprite", arch: e.archetype, animRaw: "\u0000", animKind: "walk", animSince: this.t, animDur: 1000, ceilY: 2.3, ashAt: 0, hitAt: -1, mesh: s.mesh, mat: s.mat, seed: seed % 7, jx: 0, jy: 0, jr: 0, js: 1, lastStep: -1, born: this.t, lastPos: pos, scope: e.scope ?? "shared" };
    }
    this.ents.set(e.id, v);
    return v;
  }

  // ───── pose layer ─────
  /** Low render tier: fewer pose canvases (tell + stagger only), no strike smear, no death canvases. */
  setLowTier(low: boolean) { this.lowTier = low; }
  private poseTexture(arch: EnemyId, kind: PoseCanvasKind): THREE.CanvasTexture | null {
    if (arch === "whisperer" || !poseCanvasPlan(this.lowTier).includes(kind)) return null;
    let m = this.poseTex.get(arch); if (!m) { m = new Map(); this.poseTex.set(arch, m); }
    let t = m.get(kind);
    if (!t) {
      const fr = this.framesFor(arch);
      const src = fr[kind === "tell2" ? Math.min(2, fr.length - 1) : 0]?.image as HTMLCanvasElement | undefined;
      if (!src || !src.width) return null;
      t = canvasTex(buildPoseCanvas(src, kind, arch.length * 977)); m.set(kind, t);
    }
    return t;
  }
  private disposePose() {
    for (const m of this.poseTex.values()) for (const t of m.values()) t.dispose();
    this.poseTex.clear();
    for (const g of this.ghosts) { g.mesh.removeFromParent(); g.mat.dispose(); if (g.rig) this.models.release(g.rig); }
    this.ghosts.length = 0; this.recentDeaths.length = 0;
  }
  /** Floor swap: free pose canvases, mark textures and ghosts (frames stay cached) and clear the den props. Call before building the next floor. */
  // ───── Scrivener ink rings (floor decals; shared geometry/materials, one small group per ring) ─────
  private ink = new Map<string, THREE.Group[]>();
  private liveInkIds = new Set<string>();
  private inkGeo: THREE.BufferGeometry | null = null;
  private inkFillGeo: THREE.BufferGeometry | null = null;
  private inkMat: THREE.MeshBasicMaterial | null = null;
  private inkFillMat: THREE.MeshBasicMaterial | null = null;
  private syncInk(entities: readonly EntityView[]) {
    const live = this.liveInkIds;
    live.clear();
    for (const e of entities) {
      if (e.archetype !== "scrivener" || !e.rg || e.rg.length < RG_STRIDE) continue;
      live.add(e.id);
      if (!this.inkGeo) {
        this.inkGeo = new THREE.RingGeometry(0.9, 1, 40); this.inkFillGeo = new THREE.CircleGeometry(1, 32);
        this.inkMat = new THREE.MeshBasicMaterial({ color: 0x08080a, transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide, fog: false });
        this.inkFillMat = new THREE.MeshBasicMaterial({ color: 0x101014, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, fog: false });
      }
      let arr = this.ink.get(e.id); if (!arr) { arr = []; this.ink.set(e.id, arr); }
      const n = Math.floor(e.rg.length / RG_STRIDE);
      while (arr.length < n) {
        const gr = new THREE.Group(); gr.rotation.x = -Math.PI / 2;
        const ring = new THREE.Mesh(this.inkGeo!, this.inkMat!), fill = new THREE.Mesh(this.inkFillGeo!, this.inkFillMat!);
        ring.renderOrder = 2; fill.renderOrder = 1; fill.position.z = -0.005;
        gr.add(ring, fill); this.group.add(gr); arr.push(gr);
      }
      while (arr.length > n) arr.pop()!.removeFromParent();
      for (let i = 0; i < n; i++) {
        const o = i * RG_STRIDE, x = e.rg[o]!, z = e.rg[o + 1]!, r = e.rg[o + 2]!, closing = e.rg[o + 3]!;
        const gr = arr[i]!; gr.position.set(x, 0.04, z);
        // while it writes, the line races inward from twice the radius; the shaking edge is the tell
        const k = closing > 0 ? 1 + Math.min(1, closing / 2000) * 1.1 + Math.sin(this.t * 40) * 0.015 : 1;
        gr.scale.set(r * k, r * k, 1);
      }
    }
    for (const [id, arr] of this.ink) if (!live.has(id)) { arr.forEach((g) => g.removeFromParent()); this.ink.delete(id); }
  }
  private disposeInk() {
    for (const arr of this.ink.values()) arr.forEach((g) => g.removeFromParent());
    this.ink.clear();
    this.inkGeo?.dispose(); this.inkFillGeo?.dispose(); this.inkMat?.dispose(); this.inkFillMat?.dispose();
    this.inkGeo = this.inkFillGeo = null; this.inkMat = this.inkFillMat = null;
  }

  // ───── Shadowcaster: its beam, and the harmless shapes it throws on walls ─────
  private casts = new Map<string, { beam?: THREE.Mesh; shape?: THREE.Mesh; fade: number }>();
  private liveCastIds = new Set<string>();
  private beamGeo: THREE.BufferGeometry | null = null;
  private beamMat: THREE.MeshBasicMaterial | null = null;
  private shapeTex: THREE.CanvasTexture[] = [];
  private lineGeo: THREE.BufferGeometry | null = null;
  private lineMat: THREE.MeshBasicMaterial | null = null;
  private syncCasts(entities: readonly EntityView[], dt: number) {
    const live = this.liveCastIds;
    live.clear();
    for (const e of entities) {
      if (e.archetype === "surveyor" && e.bm) { // the chalk line snapping along the axis it is about to strike
        live.add(e.id);
        let c = this.casts.get(e.id); if (!c) { c = { fade: 0 }; this.casts.set(e.id, c); }
        if (!c.beam) {
          if (!this.lineGeo) {
            const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); g.translate(0, 0, -0.5); this.lineGeo = g; // runs along -Z, the model's forward
            this.lineMat = new THREE.MeshBasicMaterial({ color: 0xece9dd, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, fog: false });
          }
          c.beam = new THREE.Mesh(this.lineGeo, this.lineMat!); this.group.add(c.beam);
        }
        c.beam.position.set(e.pos[0], 0.05, e.pos[2]); c.beam.rotation.set(0, e.yaw, 0); c.beam.scale.set(0.14, 1, e.bm);
        continue;
      }
      if (e.archetype !== "shadowcaster" || (!e.bm && !e.sw)) continue;
      live.add(e.id);
      let c = this.casts.get(e.id); if (!c) { c = { fade: 0 }; this.casts.set(e.id, c); }
      if (e.bm) {
        if (!c.beam) {
          if (!this.beamGeo) {
            // unit cone: apex at the origin, opening along -Z (the model's forward), length 1
            const g = new THREE.ConeGeometry(1, 1, 16, 1, true); g.rotateX(Math.PI / 2); g.translate(0, 0, -0.5); this.beamGeo = g;
            this.beamMat = new THREE.MeshBasicMaterial({ color: 0xfff1c4, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
          }
          c.beam = new THREE.Mesh(this.beamGeo, this.beamMat!); c.beam.rotation.order = "YXZ"; this.group.add(c.beam);
        }
        const len = Math.max(0.5, e.bm);
        c.beam.position.set(e.pos[0], 1.75, e.pos[2]); c.beam.rotation.set(Math.atan2(-0.35, len), e.yaw, 0); c.beam.scale.set(0.9, 0.9, len);
      } else if (c.beam) { c.beam.removeFromParent(); c.beam = undefined; }
      if (e.sw) {
        const [x, z, yaw, k] = e.sw as [number, number, number, number];
        if (!c.shape) {
          c.shape = new THREE.Mesh(this.planeGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, alphaTest: 0.05, depthWrite: false, side: THREE.DoubleSide, fog: false }));
          this.group.add(c.shape);
        }
        if (!this.shapeTex.length) this.shapeTex = (["grinning_man", "static_husk", "shadow_tall", "foreman"] as const).map((a) => canvasTex(archetypeSketch(a, 1)));
        const m = c.shape, mat = m.material as THREE.MeshBasicMaterial;
        if (mat.map !== this.shapeTex[k % 4]) { mat.map = this.shapeTex[k % 4]!; mat.needsUpdate = true; c.fade = 0; }
        // a lamp held on the wall erases the shape (local to the viewer: it is only light and tin)
        let lit = false;
        const cam = this.camera;
        if (cam) { const dx = x - cam.position.x, dz = z - cam.position.z, d = Math.hypot(dx, dz) || 1; lit = d < 9 && (dx * this.fwd.x + dz * this.fwd.z) / (d * (Math.hypot(this.fwd.x, this.fwd.z) || 1)) > 0.93; }
        c.fade = Math.max(0, Math.min(1, c.fade + (lit ? -dt * 2.5 : dt * 0.8)));
        mat.opacity = 0.82 * c.fade;
        m.position.set(x, 1.45 + Math.sin(this.t * 1.3) * 0.08, z); m.rotation.y = yaw; m.scale.set(1.5, 2.6, 1);
      } else if (c.shape) { this.dropShape(c.shape); c.shape = undefined; }
    }
    for (const [id, c] of this.casts) if (!live.has(id)) { c.beam?.removeFromParent(); if (c.shape) this.dropShape(c.shape); this.casts.delete(id); }
  }
  private dropShape(m: THREE.Mesh) { m.removeFromParent(); (m.material as THREE.Material).dispose(); }
  private disposeCasts() {
    for (const c of this.casts.values()) { c.beam?.removeFromParent(); if (c.shape) this.dropShape(c.shape); }
    this.casts.clear(); this.beamGeo?.dispose(); this.beamMat?.dispose(); this.beamGeo = null; this.beamMat = null;
    this.shapeTex.forEach((t) => t.dispose()); this.shapeTex = [];
    this.lineGeo?.dispose(); this.lineMat?.dispose(); this.lineGeo = null; this.lineMat = null;
  }

  resetFloor() {
    this.particles.clear();
    this.disposeCasts();
    this.disposeInk();
    this.disposePose(); this.dens.clear();
    for (const v of this.ents.values()) if (v.kind === "sprite" && v.rig) { this.models.release(v.rig); v.rig = undefined; }
    this.models.disposeAll(); // skeletons, materials and geometry of the last floor's monsters; the next floor loads only what it spawns
  }
  // ───── den + death fx entry points (wired by game.ts / fx registry) ─────
  buildDens(list: readonly DenLike[]) { this.dens.build(list); }
  denTell(id: number | string, ms: number) { this.dens.tell(id, ms); }
  denOpen(id: number | string, variant?: number) { this.dens.open(id, variant); }
  /**
   * fx `mon_death`: a pooled ghost sprite plays the death over 900 ms (apex 2 s): collapses, tilts, band-shifts and stipple-fades while graphite dust
   * rises. Max 4 live ghosts (oldest finishes immediately). Returns the duration in ms so the caller can pair a lamp flicker with an apex death.
   */
  deathFx(pos: Vec3, yaw: number, archetype: string, el = 0): number {
    const arch = archetype as EnemyId;
    if (!(arch in SPECS) || arch === "whisperer" || arch === "occupant") return 0;
    const apex = el === 2, dur = apex ? 2000 : 900;
    if (this.ghosts.length >= 4) { const g = this.ghosts.shift()!; if (g.rig) this.models.release(g.rig); this.releaseSprite(g.arch, g); }
    const s = this.takeSprite(arch);
    const rig = this.ghostRig(arch, el, pos) ?? undefined;
    if (rig) s.mesh.visible = false;
    this.ghosts.push({ arch, rig, yaw, mesh: s.mesh, mat: s.mat, t: -this.hitHold(pos) * 1000, dur, dir: yaw >= 0 ? 1 : -1, pos: [pos[0], pos[1], pos[2]], apex, dust: 0, seed: Math.floor(Math.abs(pos[0] * 31 + pos[2] * 17)) % 7 });
    this.dissolve(pos, "graphite", this.lowTier ? 12 : 20); if (!this.lowTier) this.dissolve(pos, "chalk", 6);
    this.recentDeaths.push({ x: pos[0], z: pos[2], until: this.t + 1.5 });
    if (this.recentDeaths.length > 8) this.recentDeaths.shift();
    return dur;
  }
  private updateGhosts(dt: number, cam: THREE.Vector3 | undefined) {
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i]!; g.t += dt * 1000;
      if (g.t >= g.dur) { if (g.rig) this.models.release(g.rig); this.releaseSprite(g.arch, g); this.ghosts.splice(i, 1); continue; }
      const spec = SPECS[g.arch], pose = deathPose(g.t, g.dur, g.dir), yawToCam = cam ? Math.atan2(cam.x - g.pos[0], cam.z - g.pos[2]) : 0;
      if (g.t < 0) pose.flash = 0; // still standing: the killing blow has not arrived
      if (g.rig) { // the mesh plays its own `death` clip (900 ms, apex 2 s, ends collapsed) and stipple-fades with the sprite's curve
        const r = g.rig, k = g.apex && !isApexModel(r.id) ? 1.4 : 1;
        const f = footOf(r.id, "death");
        r.root.position.set(g.pos[0], g.pos[1], g.pos[2]); r.root.rotation.y = g.yaw;
        r.root.scale.setScalar(k * (f ? this.place(r.root.position, g.pos, 0, g.yaw, f.map((n) => n * k) as Foot) : 1));
        r.poseClip(dt, "death", g.t, g.dur);
        r.mat.color.setScalar(0.85); r.mat.emissive.setScalar(0.05 + pose.flash * 0.75);
        r.u.uFade.value = pose.alpha; r.u.uTime.value = this.t; r.u.uBody.value = bodyLight(r.id);
        g.dust -= dt;
        if (g.dust <= 0) { g.dust = 0.09; this.dissolve([g.pos[0], g.pos[1] + 1, g.pos[2]], "graphite", g.apex ? 3 : this.lowTier ? 1 : 2); }
        continue;
      }
      const frames = this.framesFor(g.arch);
      let tex: THREE.Texture | null = null;
      if (pose.deathFrame >= 2) tex = this.poseTexture(g.arch, "death");
      if (!tex && pose.deathFrame >= 1) tex = this.poseTexture(g.arch, "stagger");
      g.mat.map = tex ?? frames[(g.seed % spec.frames) * 2]!;
      const k = g.apex ? 1.4 : 1, m = g.mesh;
      m.visible = true;
      m.position.set(g.pos[0] + Math.cos(yawToCam) * Math.sin(g.t * 0.09) * 0.03 * pose.jit, g.pos[1], g.pos[2] - Math.sin(yawToCam) * Math.sin(g.t * 0.09) * 0.03 * pose.jit);
      m.rotation.set(0, yawToCam, pose.rz);
      m.scale.set(spec.w * pose.sx * k, spec.h * pose.sy * k, 1);
      g.mat.color.setScalar(1);
      g.mat.emissive.setScalar(0.1 + pose.flash);
      (g.mat.userData.glow as { value: number }).value = 0.6 + pose.glow;
      (g.mat.userData.fade as { value: number }).value = pose.alpha;
      g.dust -= dt;
      if (g.dust <= 0) { g.dust = 0.09; this.dissolve([g.pos[0], g.pos[1] + spec.h * pose.sy * 0.4, g.pos[2]], "graphite", g.apex ? 3 : this.lowTier ? 1 : 2); }
    }
  }

  private updateSprite(v: SpriteVis, e: EntityView, spec: Spec, dt: number, age: number, yawToCam: number, cam: THREE.Vector3 | undefined, watched: boolean, reveal = 0) {
    // ── anim phase tracking: reset the clock whenever the server's anim changes ──
    const rawKey = e.anim ?? (e.staggered ? "\u0001" : "");
    const tl = e.tl ?? 0;
    if (v.animRaw !== rawKey) {
      v.animRaw = rawKey; v.animKind = canonAnim(e.anim, e.staggered); v.animSince = this.t;
      v.animDur = v.animKind === "tell" && tl > 0 ? Math.max(60, tl) : defaultDurMs(v.animKind, v.arch);
      if (v.animKind === "ceiling" && e.pos[1] > 0.5) v.ceilY = e.pos[1];
      if (v.animKind === "emerge" && v.scope !== "private") this.dissolve(e.pos, "graphite", 10);
      if (v.animKind === "howl" && cam && Math.hypot(cam.x - e.pos[0], cam.z - e.pos[2]) < 25) this.dissolve([e.pos[0], e.pos[1] + 0.4, e.pos[2]], "graphite", 4);
    }
    const kind = v.animKind;
    let tMs = (this.t - v.animSince) * 1000;
    if (kind === "tell" && tl > 0) tMs = Math.max(tMs, v.animDur - tl);
    const mu = e.mu ?? 0, el = e.el ?? 0, look = mutationLook(mu, el);
    const side: 1 | -1 = Math.sin(e.yaw - yawToCam) >= 0 ? 1 : -1;
    const pose = poseFor(e.anim, tMs, v.animDur, v.arch, mu, el, { time: this.t, watched, side }, !!e.staggered);
    const threat = isThreatAnim(kind);
    if (e.hp != null) { if (v.lastHp != null && e.hp < v.lastHp - 1e-6) { v.hitAt = this.t + this.hitHold(e.pos); v.hitK = 0.7 + Math.min(1.3, ((v.lastHp - e.hp) / Math.max(1, e.maxHp ?? 100)) * 2.6); } v.lastHp = e.hp; }
    if (v.hitAt >= 0) {
      const th = (this.t - v.hitAt) * 1000, hl = hitLean(th);
      if (th >= 0 && showsFlinch(kind, th) && v.arch !== "foreman") pose.jit = Math.max(pose.jit, 3);
      pose.flash = Math.max(pose.flash, hitFlash(th)); const hk = v.hitK ?? 1; pose.rz += hl.rz * side * hk; pose.ox += hl.ox * hk; pose.toCam += hl.toCam * hk;
    }

    // ── frame choice ──
    const frames = this.framesFor(v.arch);
    const fps = spec.fps * pose.fpsK * (1 + (e.alert ?? 0) * 0.3);
    const step = Math.floor(this.t * fps);
    let tex: THREE.Texture | null = null;
    if (pose.hold >= 0) {
      const f = Math.min(pose.hold, spec.frames - 1) * 2;
      tex = frames[f + (kind === "jolt" && tMs > 80 && Math.floor(this.t * 16) % 2 ? 1 : 0)] ?? frames[0]!;
    } else {
      if (pose.frameSet === "tell") tex = this.poseTexture(v.arch, step % 2 ? "tell2" : "tell") ?? this.poseTexture(v.arch, "tell");
      else if (pose.frameSet === "strike") tex = this.poseTexture(v.arch, "strike");
      else if (pose.frameSet === "stagger") tex = this.poseTexture(v.arch, "stagger");
      if (!tex) tex = frames[(step + (e.frame ?? 0) + v.seed) % frames.length]!;
    }
    v.mat.map = tex as THREE.CanvasTexture;
    v.mat.needsUpdate = false;
    if (step !== v.lastStep) {
      v.lastStep = step;
      const jm = spec.jitter * (e.staggered ? 2.5 : 1) * (1 + (e.alert ?? 0)) * pose.jit * look.jit;
      v.jx = (Math.random() - 0.5) * jm * 2; v.jy = (Math.random() - 0.5) * jm; v.jr = (Math.random() - 0.5) * jm * 1.6; v.js = 1 + (Math.random() - 0.5) * jm * 1.4;
    }
    if (pose.jit === 0) { v.jx = v.jy = v.jr = 0; v.js = 1; }

    // ── transform ──
    const m = v.mesh;
    const camD = cam ? Math.hypot(cam.x - e.pos[0], cam.z - e.pos[2]) : 5;
    const farK = 1; // no distance enlargement: far monsters stay small and sink into the murk
    const alert = Math.max(e.alert ?? 0, threat ? 1 : 0);
    const sizeK = e.archetype === "shadow_tall" ? 1 + alert * 0.1 : 1;
    const emerging = kind === "emerge" || kind === "retreat";
    const pk = Math.min(1, age * 3.2), pop = emerging ? 1 : pk < 1 ? 1 + 2.2 * Math.pow(pk - 1, 3) + 1.2 * Math.pow(pk - 1, 2) : 1; // ease-out-back overshoot on spawn
    const bossK = Math.max(e.boss ? 1.5 : 1, look.size);
    const sxK = spec.w * v.js * pop * bossK * farK * pose.sx * look.sx, syK = spec.h * v.js * sizeK * pop * bossK * farK * pose.sy * look.sy;
    const rx = Math.cos(yawToCam), rz = -Math.sin(yawToCam), tx = Math.sin(yawToCam), tz = Math.cos(yawToCam);
    const toCam = Math.min(pose.toCam * (v.arch === "occupant" ? 1 : bossK > 1 ? 1.1 : 1), camD * 0.6);
    let baseY = e.pos[1] + v.jy + pose.oy;
    let flipK = pose.flipY ? -1 : 1;
    if (pose.fall >= 0) { // drop: fall from the ceiling anchor to the floor (ease-in), card-flip upright through the middle of the fall
      const fk = Math.sqrt(pose.fall);
      baseY = v.ceilY * (1 - pose.fall) + v.jy; flipK = fk < 0.4 ? -1 : fk > 0.7 ? 1 : -1 + 2 * ((fk - 0.4) / 0.3);
    }
    const sH = syK * flipK;
    m.position.set(e.pos[0] + rx * (v.jx + pose.ox) + tx * toCam, baseY + (syK - sH) / 2, e.pos[2] + rz * (v.jx + pose.ox) + tz * toCam);
    const half = Math.abs(sxK) * 0.42; // the painted body, not the whole card
    const fit = this.place(m.position, e.pos, v.arch === "occupant" ? 0 : SPRITE_STANDOFF_M * bossK, yawToCam, [-half, half, -0.05, 0.05]);
    m.rotation.set(0, yawToCam, v.jr + pose.rz);
    m.scale.set(sxK * fit, sH * narrowedY(fit, Math.abs(sH)), 1);
    if (pose.fall < 0 && pose.alpha > 0.3 && v.arch !== "eye_cluster" && !emerging) this.addShadow(e.pos[0], e.pos[1], e.pos[2], spec.w * 0.5 * bossK * pop, Math.min(1, pose.alpha));
    if (v.arch === "eye_cluster") m.position.y += 0.2;
    if (v.arch === "spiral_hound") m.position.y += 0.02;
    if (v.arch === "grinning_man") m.position.y += 0.06 + Math.sin(this.t * 1.6) * 0.03;

    // ── material: tint, glow, flash, stipple fade (reveal-by-light + silhouette) ──
    const df = murkAt(camD); // far monsters sink into murk (fog is off for sprites)
    // ink silhouette darkens only NEAR monsters outside the beam; it fades out by 12 m so a threat seen across a lit room is never harder to read than before
    const nearInk = 1 - Math.min(1, Math.max(0, (camD - 6) / 6));
    const litK = 1 - 0.32 * nearInk * (1 - reveal);
    v.mat.color.setRGB(look.tint[0] * df * litK, look.tint[1] * df * litK * (1 - pose.tint * 0.5), look.tint[2] * df * litK * (1 - pose.tint * 0.55));
    if (e.unreal) v.mat.color.multiply(UNREAL_TINT);
    v.mat.emissive.setScalar(0.018 + Math.min(1, Math.max(0, (camD - 6) / 12)) * 0.04 + reveal * 0.012 + pose.flash * 0.75); // near: deep ink black; the lamp itself reveals detail
    (v.mat.userData.glow as { value: number }).value = (0.65 + alert * 0.9 + (e.archetype === "foreman" ? 0.6 : 0) + Math.min(1, Math.max(0, (camD - 6) / 10)) * 0.15 + reveal * 0.1 + pose.glow + look.glow) * (0.25 + 0.75 * rimAt(camD)) * Math.max(0.2, Math.min(1, camD / 2.5)); // near fade: a lunge at the lens must not glow into a white wash. pale rims/eyes pop against dark walls while ink bodies stay charcoal-black
    (v.mat.userData.fade as { value: number }).value = pose.alpha;
    if (v.arch === "occupant") { // huge pale mask at the lens: keep it shaded (no distance glow, no wash-out) so the face reads instead of blowing out in the dither
      v.mat.color.multiplyScalar(0.72); v.mat.emissive.setScalar(0.04 + pose.flash * 0.5);
      (v.mat.userData.glow as { value: number }).value = 0.05 + pose.glow * 0.3;
    }
    // hallucinations flicker occasionally
    m.visible = pose.alpha > 0.02 && !(HALLUCINATIONS.has(v.arch) && v.scope === "private" && Math.sin(this.t * 13 + v.seed) * Math.sin(this.t * 3.1) > 0.97);
    this.updateHaze(v, spec, bossK * farK * Math.max(pose.sx, pose.sy), yawToCam, camD, alert, look, pose.alpha);
    this.updateGlints(v, e, alert, yawToCam, pop, look, pose, flipK, camD);
    this.updateDeco(v, spec, look, pose, yawToCam, camD, e.pos[1], sxK, syK);
    this.updateModel(v, e, dt, age, pose, look, kind, tMs, camD, yawToCam, bossK, df, litK, reveal);
    if (look.ash && cam && camD < 24 && this.t - v.ashAt > (this.lowTier ? 0.3 : 0.14) && (kind === "walk" || kind === "stalk" || kind === "rush" || kind === "flee")) {
      v.ashAt = this.t; this.dissolve([e.pos[0], e.pos[1] - 0.2, e.pos[2]], "graphite", 1);
    }
    void dt;
    if (e.archetype === "foreman") this.pushLight(e.pos[0], 1.9, e.pos[2], 0xffa030, 28, 13, e.id);
  }

  /** Slag ember seam (additive glow on the chest). At most 1 extra draw call per mutated monster. */
  private updateDeco(v: SpriteVis, spec: Spec, look: MutationLook, pose: Pose, yawToCam: number, camD: number, footY: number, sx: number, sy: number) {
    const murk = murkAt(camD);
    if (look.ember) {
      if (!v.ember) {
        const mat = new THREE.MeshBasicMaterial({ map: this.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false, color: 0xff7a30 });
        const mesh = new THREE.Mesh(this.centerGeo, mat); mesh.frustumCulled = false; this.group.add(mesh); v.ember = { mesh, mat };
      }
      const d = v.ember;
      const flick = 0.75 + 0.25 * Math.sin(this.t * 13 + v.seed) * Math.sin(this.t * 5.3);
      d.mesh.position.set(v.mesh.position.x, v.mesh.position.y + v.mesh.scale.y * 0.6, v.mesh.position.z);
      d.mesh.rotation.y = yawToCam; d.mesh.scale.set(sx * 0.9, sy * 0.38, 1);
      d.mat.opacity = Math.min(1, (0.4 + pose.glow * 0.3) * flick) * pose.alpha * Math.min(1, camD / 3) * murk;
    } else if (v.ember) { v.ember.mesh.removeFromParent(); v.ember.mat.dispose(); v.ember = undefined; }
    void spec;
  }

  private updateHaze(v: SpriteVis, spec: Spec, k: number, yaw: number, camD: number, alert: number, look: MutationLook, alpha: number) {
    if (v.arch === "whisperer") return;
    if (!v.haze) {
      const mat = new THREE.MeshBasicMaterial({ map: this.hazeTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false });
      const mesh = new THREE.Mesh(this.centerGeo, mat); mesh.frustumCulled = false; mesh.renderOrder = -1; this.group.add(mesh); v.haze = { mesh, mat };
    }
    const h = v.haze, m = v.mesh;
    h.mesh.position.set(m.position.x, m.position.y + m.scale.y * 0.5, m.position.z);
    h.mesh.rotation.y = yaw; h.mesh.scale.set(spec.w * k * 1.9, spec.h * k * 1.25, 1);
    h.mat.color.setRGB(look.haze[0] / 0.66, look.haze[1] / 0.69, look.haze[2] / 0.75).multiplyScalar(0.9);
    h.mat.opacity = (v.arch === "occupant" ? 0.35 : 1) * (0.11 + alert * 0.08 + 0.03 * Math.sin(this.t * 3 + v.seed)) * (0.6 + Math.min(1.4, camD / 10)) * Math.min(1, k) * look.hazeK * alpha * murkAt(camD);
  }
  private updateGlints(v: SpriteVis, e: EntityView, alert: number, yawToCam: number, pop: number, look: MutationLook, pose: Pose, flipK: number, camD: number) {
    const eyes = EYES[v.arch]; if (!eyes) return;
    const spec = SPECS[v.arch];
    if (!v.glints) {
      v.glints = eyes.map(([nx, ny]) => {
        const mat = new THREE.MeshBasicMaterial({ map: this.amberTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, color: v.arch === "foreman" ? 0xffa040 : 0xff6a4a });
        const mesh = new THREE.Mesh(this.centerGeo, mat); mesh.frustumCulled = false; this.group.add(mesh);
        return { mesh, mat, nx, ny };
      });
      v.blink = 0;
    }
    v.blink = (v.blink ?? 0) - 1 / 60;
    if (!look.noBlink && Math.sin(this.t * 2.3 + v.seed * 5) * Math.sin(this.t * 0.7 + v.seed) > 0.96) v.blink = 0.12;
    const rx = Math.cos(yawToCam), rz = -Math.sin(yawToCam);
    const sw = v.mesh.scale.x, sh = v.mesh.scale.y; // signed: follows the pose (squash, stretch, ceiling flip)
    const sizeK = Math.min(2, Math.abs(sh) / spec.h);
    const murk = murkAt(camD);
    for (const gl of v.glints) {
      const sc = (0.16 + alert * 0.12) * spec.h * 0.45 * Math.min(1.6, sizeK) * look.eyeScale;
      gl.mesh.scale.setScalar(sc);
      const ox = pose.ox * 0.6 + gl.nx * sw;
      gl.mesh.position.set(v.mesh.position.x + rx * ox, v.mesh.position.y + gl.ny * sh, v.mesh.position.z + rz * ox);
      gl.mesh.rotation.y = yawToCam;
      if (look.eyeColor !== null) gl.mat.color.setHex(look.eyeColor); else if (v.arch !== "foreman") gl.mat.color.setHex(0xff6a4a);
      gl.mat.opacity = (v.blink! > 0 ? 0 : 0.9 + alert * 0.1) * Math.min(1, pop) * pose.glintK * look.eyeDim * pose.alpha * murk;
    }
    void e;
  }

  /**
   * Whisperer: scratches and graphite smears race in across the nearby walls toward the player (private, owner-only entity), a faint
   * humanoid outline flickers at the lamp edge, and as alert -> 1 (lock-on) everything converges and ink creeps in from the screen edge.
   */
  private updateWhisper(v: WhispVis, e: EntityView, dt: number, cam?: THREE.Vector3) {
    if (!this.markTex.length) this.markTex = this.framesFor("whisperer");
    if (!this.smearTex) this.smearTex = smearTexture();
    const alert = Math.min(1, e.alert ?? 0);
    const cx = cam?.x ?? e.pos[0], cz = cam?.z ?? e.pos[2];
    const dist = Math.hypot(e.pos[0] - cx, e.pos[2] - cz);
    // lock-on telegraph value (closest whisperer wins; decays on its own when it leaves)
    const near = dist < 20 ? Math.max(0.12 * (1 - dist / 20), alert * (1 - dist / 40)) : 0;
    this.lock = Math.max(this.lock, near);
    // flickering humanoid outline at the lamp edge
    if (!v.ghost) {
      if (!this.ghostTex.length) { const a = archetypeSketch("shadow_tall", 0), b = archetypeSketch("shadow_tall", 3); this.ghostTex = [outlineTexture(a), outlineTexture(b)]; }
      const mat = new THREE.MeshBasicMaterial({ map: this.ghostTex[0]!, transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(this.planeGeo, mat); mesh.frustumCulled = false; mesh.scale.set(1.1, 2.7, 1); v.group.add(mesh); v.ghost = { mesh, mat };
    }
    {
      const g = v.ghost, ph = Math.sin(this.t * 17 + e.pos[0]) * Math.sin(this.t * 4.3);
      g.mat.map = this.ghostTex[Math.floor(this.t * 6) % 2]!;
      g.mat.opacity = ph > 0.35 && dist < 16 ? (0.07 + 0.25 * alert) * Math.min(1, ph * 1.5) : 0;
      g.mesh.position.set(e.pos[0], 0, e.pos[2]);
      if (cam) g.mesh.rotation.y = Math.atan2(cam.x - e.pos[0], cam.z - e.pos[2]);
    }
    // 3D chalk mark at the whisperer itself: the pack's three decal nodes share one origin, so exactly one shows at a time
    if (modelAllowed(this.modelGate(), "whisperer") && dist < 14) {
      if (!v.rig) { const r = this.models.acquire("whisperer"); if (r) { v.rig = r; v.group.add(r.root); } else this.models.request("whisperer"); }
      if (v.rig) {
        const r = v.rig, ph = Math.sin(this.t * 17 + e.pos[0]) * Math.sin(this.t * 4.3);
        r.root.position.set(e.pos[0], 1, e.pos[2]);
        r.root.rotation.y = (cam ? Math.atan2(cam.x - e.pos[0], cam.z - e.pos[2]) : 0) + Math.PI; // model front is -Z
        r.showMark(whisperMarkAt(this.t, Math.floor(Math.abs(e.pos[0] * 7))));
        r.mat.color.setScalar(0.9); r.u.uFade.value = (0.3 + 0.7 * alert) * (ph > 0.9 ? 0 : 1); r.u.uTime.value = this.t; r.u.uJit.value = 1;
      }
    } else if (v.rig) { this.models.release(v.rig); v.rig = undefined; }
    v.spawn -= dt;
    const maxMarks = Math.round(7 + 13 * alert);
    if (v.spawn <= 0 && v.marks.length < maxMarks && dist < 28) {
      v.spawn = (0.1 - alert * 0.07) * (0.5 + Math.random());
      const smear = Math.random() < 0.4;
      const mat = new THREE.MeshBasicMaterial({ map: smear ? this.smearTex : this.markTex[Math.floor(Math.random() * this.markTex.length)]!, transparent: true, depthWrite: false, opacity: 0 });
      const mesh = new THREE.Mesh(this.centerGeo, mat);
      // spawn on a ring of "wall" around the player, biased toward the whisperer, converging fully as alert -> 1
      const toW = Math.atan2(e.pos[2] - cz, e.pos[0] - cx), spread = 1.3 + alert * 4.9;
      const a = toW + (Math.random() - 0.5) * spread, r = 2.4 + Math.random() * 2.6;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = 0.4 + Math.random() * 1.9;
      const sp = 1.6 + alert * 5 + Math.random() * 1.5, L = Math.hypot(cx - x, cz - z) || 1;
      mesh.position.set(x, y, z);
      mesh.scale.set(smear ? 1.6 + Math.random() * 1.2 : 0.5 + Math.random() * 0.6, smear ? 0.35 : 0.5 + Math.random() * 0.6, 1);
      mesh.rotation.z = smear ? 0 : (Math.random() - 0.5) * 1.2;
      v.group.add(mesh); v.marks.push({ mesh, mat, life: 0, max: 0.7 + Math.random() * 0.8, vx: ((cx - x) / L) * sp, vz: ((cz - z) / L) * sp, smear });
    }
    for (let i = v.marks.length - 1; i >= 0; i--) {
      const m = v.marks[i]!; m.life += dt;
      const k = m.life / m.max;
      m.mesh.position.x += (m.vx ?? 0) * dt; m.mesh.position.z += (m.vz ?? 0) * dt;
      m.mat.opacity = (k < 0.15 ? k / 0.15 : Math.max(0, 1 - (k - 0.15) / 0.85)) * (m.smear ? 0.8 : 1);
      if (cam) {
        m.mesh.rotation.y = Math.atan2(cam.x - m.mesh.position.x, cam.z - m.mesh.position.z);
        if (Math.hypot(cam.x - m.mesh.position.x, cam.z - m.mesh.position.z) < 0.7) m.life = m.max;
      }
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
    const addGlint = (y: number, sc: number, color = 0xfff0c0) => {
      const m = new THREE.MeshBasicMaterial({ map: this.glintTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color, side: THREE.DoubleSide });
      vis.extraDispose.push(() => m.dispose());
      const g = new THREE.Mesh(this.centerGeo, m); g.position.y = y; g.scale.setScalar(sc); group.add(g); vis.glint = g;
    };
    switch (iv.kind) {
      case "loot": {
        const gs = lootGlintStyle(iv.value ?? 0);
        vis.model = buildItemModel(iv.itemId); vis.model.group.scale.setScalar(1.7); vis.model.group.position.y = 0.2; group.add(vis.model.group);
        addGlint(0.42, gs.scale, gs.color);
        // a soft pool of light under it, in its value colour: finds it among rubble without waiting for the glint to flash
        const pm = new THREE.MeshBasicMaterial({ map: this.glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: gs.color, opacity: 0.55, side: THREE.DoubleSide });
        vis.extraDispose.push(() => pm.dispose());
        const pool = new THREE.Mesh(this.centerGeo, pm); pool.rotation.x = -Math.PI / 2; pool.position.y = 0.05 - iv.pos[1]; pool.scale.setScalar(0.7 + gs.scale); group.add(pool);
        break; }
      case "tool": {
        vis.model = buildItemModel(iv.itemId); vis.model.group.position.y = 0.12; vis.model.group.rotation.set(0, 0, 0);
        if (["pickaxe", "shovel"].includes(iv.itemId)) { vis.model.group.rotation.set(0.0, 0.6, 0); vis.model.group.position.y = 0.05; vis.model.group.scale.setScalar(1.0); }
        group.add(vis.model.group); addGlint(0.45, 0.3); break; }
      case "crate": {
        const tmp = new THREE.Group();
        const body = this.itemMat(0xe8e0d8, { map: this.crateTex }), frame = this.itemMat(0xb09878, { map: this.woodTex }), iron = this.itemMat(0x3c3d42);
        const put: kit.Put<THREE.Material> = (m, geo, pos, rot = [0, 0, 0]) => { const me = new THREE.Mesh(geo, m); me.rotation.order = "YXZ"; me.position.set(...pos); me.rotation.set(...rot); tmp.add(me); };
        // an ammunition chest: framed planks, a proud lid, iron straps and a hasp
        put(body, kit.chamferBox(0.7, 0.42, 0.5, 0.02), [0, 0.23, 0]);
        put(frame, kit.chamferBox(0.76, 0.07, 0.56, 0.022), [0, 0.475, 0]);
        put(frame, kit.chamferBox(0.74, 0.05, 0.54, 0.014), [0, 0.035, 0]);
        for (const x of [-0.345, 0.345]) for (const z of [-0.245, 0.245]) put(frame, kit.chamferBox(0.06, 0.44, 0.06, 0.012), [x, 0.23, z]);
        for (const x of [-0.19, 0.19]) { put(iron, kit.chamferBox(0.06, 0.45, 0.53, 0.01), [x, 0.23, 0]); put(iron, kit.chamferBox(0.065, 0.025, 0.58, 0.006), [x, 0.515, 0]); }
        put(iron, kit.chamferBox(0.11, 0.12, 0.04, 0.008), [0, 0.42, 0.285]);
        const baked = kit.bake(tmp);
        vis.extraDispose.push(() => baked.geos.forEach((g) => g.dispose()));
        group.add(baked.group);
        addGlint(0.72, 0.36); break; }
      case "barricade": {
        // A solid, cell-filling timber bulwark (the cell is impassable): dark core so there are no see-through gaps, four boarded
        // faces with a diagonal brace each (reads as "nailed shut, break it"), plank ends splintered at uneven lengths.
        const tmp = new THREE.Group();
        const wood = this.itemMat(0xd8c4a8, { map: this.woodTex });
        const dark = this.itemMat(0x6a5238, { map: this.woodTex });
        const nail = this.itemMat(0x3a3a3e);
        let s = (Math.abs(iv.pos[0] * 31 + iv.pos[2] * 17) | 0) >>> 0;
        const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
        const H = 2.7, HALF = 1.92; // cell is 4.0; leave a sliver so it never z-fights with neighbours
        const core = new THREE.Mesh(this.boxGeo, dark); core.scale.set(HALF * 2 - 0.1, H, HALF * 2 - 0.1); core.position.y = H / 2; tmp.add(core);
        for (let face = 0; face < 4; face++) {
          const f = new THREE.Group(); f.rotation.y = (face * Math.PI) / 2; tmp.add(f); // local +z is the face normal
          const rows = 7;
          for (let i = 0; i < rows; i++) {
            const len = HALF * 2 * (0.82 + r() * 0.18);
            const p = new THREE.Mesh(this.boxGeo, wood); p.scale.set(len, 0.3, 0.14);
            p.position.set((r() - 0.5) * (HALF * 2 - len), 0.2 + i * 0.37, HALF + 0.02 + (i % 2) * 0.06); p.rotation.z = (r() - 0.5) * 0.05; f.add(p);
            for (const sx of [-1, 1]) { const n = new THREE.Mesh(this.boxGeo, nail); n.scale.setScalar(0.07); n.position.set(p.position.x + sx * (len / 2 - 0.15), p.position.y, HALF + 0.12); f.add(n); }
          }
          for (const sg of [-1, 1]) { // crossing diagonal braces on every face: the classic boarded-up "X"
            const br = new THREE.Mesh(this.boxGeo, wood); br.scale.set(4.4, 0.22, 0.16);
            br.position.set(0, H / 2, HALF + 0.17); br.rotation.z = sg * 0.62; f.add(br);
          }
        }
        // jagged top boards
        for (let i = 0; i < 5; i++) { const t = new THREE.Mesh(this.boxGeo, wood); t.scale.set(0.2, 0.9 + r() * 0.7, 0.16); t.position.set((r() - 0.5) * 3, H + 0.2, (r() - 0.5) * 3); t.rotation.set((r() - 0.5) * 0.5, r() * 3, (r() - 0.5) * 0.5); tmp.add(t); }
        // Bake the ~100 boards/nails into one mesh per material (3 draw calls per barricade instead of ~100).
        tmp.updateMatrixWorld(true);
        const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
        tmp.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const g = this.boxGeo.clone(); g.applyMatrix4(m.matrixWorld); const k = m.material as THREE.Material; (buckets.get(k) ?? buckets.set(k, []).get(k)!).push(g); });
        for (const [mat, geos] of buckets) { const mg = mergeGeometries(geos, false); geos.forEach((g) => g.dispose()); if (!mg) continue; vis.extraDispose.push(() => mg.dispose()); group.add(new THREE.Mesh(mg, mat)); }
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
    const seen = this.seenItemIds;
    seen.clear();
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
      v.base[0] = iv.pos[0]; v.base[1] = iv.pos[1]; v.base[2] = iv.pos[2];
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
        if (iv.kind === "loot") {
          v.model.group.rotation.y = this.watch && !iv.fake ? v.model.group.rotation.y : v.model.group.rotation.y + dt * 0.9;
          v.model.group.position.y = 0.22 + (this.watch ? 0 : Math.sin(t * 2) * 0.03);
          const age = (performance.now() - v.born) / 1000;
          const pop = age < 0.28 ? 0.65 + 0.52 * Math.sin((age / 0.28) * Math.PI * 0.85) : 1;
          v.model.group.scale.setScalar(1.7 * pop);
        }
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
        this.pushLight(v.base[0], 0.6, v.base[2], 0xff5a2a, 20 * f, 10, iv.id);
        if (Math.random() < dt * 14) this.dissolve([v.base[0], v.base[1] - 0.2, v.base[2]], "spark", 1);
      }
      if (ITEM_SHADOW[iv.kind] && !v.toss) this.addShadow(v.base[0], v.base[1], v.base[2], ITEM_SHADOW[iv.kind]!, 1);
      if (iv.kind === "crate" && !iv.fake) v.group.rotation.y = (v.seed % 6.28) * 0.1;
    }
    this.deadIds.length = 0;
    for (const id of this.items.keys()) if (!seen.has(id)) this.deadIds.push(id);
    for (let i = 0; i < this.deadIds.length; i++) this.removeItem(this.deadIds[i]!);
  }
  private removeItem(id: string) {
    const v = this.items.get(id); if (!v) return;
    v.model?.dispose(); v.extraDispose.forEach((f) => f()); v.group.removeFromParent();
    this.items.delete(id);
  }

  // ───── lights/particles ─────
  private updateLights(dt: number) {
    const cam = this.camera?.position ?? this.zeroCam;
    let s0: { pos: THREE.Vector3; color: number; intensity: number; dist: number; id: string } | undefined;
    let s1: { pos: THREE.Vector3; color: number; intensity: number; dist: number; id: string } | undefined;
    let d0 = Infinity, d1 = Infinity;
    for (let i = 0; i < this.lightCount; i++) {
      const s = this.lightPool[i]!;
      const d = s.pos.distanceToSquared(cam);
      if (d < d0) { s1 = s0; d1 = d0; s0 = s; d0 = d; }
      else if (d < d1) { s1 = s; d1 = d; }
    }
    for (let i = 0; i < this.lights.length; i++) {
      const slot = this.lights[i]!;
      const s = i === 0 ? s0 : i === 1 ? s1 : undefined;
      if (s) { slot.light.position.copy(s.pos); slot.light.color.setHex(s.color); slot.light.distance = s.dist; slot.k = Math.min(1, slot.k + dt * 4); slot.light.intensity = s.intensity * slot.k; }
      else { slot.k = Math.max(0, slot.k - dt * 4); slot.light.intensity *= slot.k > 0 ? 1 : 0; }
    }
  }
  /** Number of live entity/item visuals (debug). */
  get counts() { return { entities: this.ents.size, items: this.items.size }; }

  dispose() {
    this.disposeCasts();
    this.disposeInk();
    for (const id of [...this.ents.keys()]) this.removeEntity(id, false);
    for (const id of [...this.items.keys()]) this.removeItem(id);
    for (const arr of this.pool.values()) arr.forEach((s) => { s.mesh.removeFromParent(); s.mat.dispose(); });
    this.pool.clear();
    for (const m of this.notes) { m.mesh.removeFromParent(); m.mat.dispose(); } this.notes.length = 0;
    for (const f of this.frames.values()) f.forEach((t) => t.dispose());
    this.frames.clear();
    this.disposePose(); this.dens.dispose();
    this.hazeTex.dispose(); this.smearTex?.dispose(); this.ghostTex.forEach((t) => t.dispose()); inkState.edge = 0;
    this.shGeo.dispose(); this.shTex.dispose(); this.shMat.dispose(); this.shMesh.dispose();
    this.planeGeo.dispose(); this.centerGeo.dispose(); this.boxGeo.dispose();
    this.glintTex.dispose(); this.glowTex.dispose(); this.amberTex.dispose(); this.crateTex.dispose(); this.woodTex.dispose();
    this.mats.forEach((m) => m.dispose());
    this.particles.dispose();
    this.lights.forEach((l) => l.light.dispose());
    this.group.removeFromParent(); this.group.clear();
  }
}
void ENEMY_STATS;
