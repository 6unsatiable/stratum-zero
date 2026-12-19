import type { Rng } from "@stratum/shared";

/**
 * The Occupant: a pale, over-tall figure folded into a locker / vent. Frames (5):
 *   0-1 folded (two slightly different bows), 2 unfolding, 3 lunge (face fills ~70 % of the canvas), 4 reach (hands at the lens).
 * Eyeless smooth mask, a single vertical hairline mouth, white-glove hands far too long. No amber glints (unique read).
 * Canvas 128 x 256. Pure 2D drawing; called by entityVisuals' DRAW table and archetypeSketch (journal).
 */
type G = CanvasRenderingContext2D;
type Pt = [number, number];
const INK = "#0b0b0d", PALE = "#d9d6cb", PALE2 = "#bdbab0", SHADE = "#8d8b84", GLOVE = "#f4f1e6";

function line(g: G, pts: Pt[], w: number, col: string, j: Rng, jit = 1) {
  g.strokeStyle = col; g.lineWidth = w; g.lineCap = "round"; g.lineJoin = "round"; g.beginPath();
  pts.forEach(([x, y], i) => { const px = x + (j() - 0.5) * jit * 2, py = y + (j() - 0.5) * jit * 2; i ? g.lineTo(px, py) : g.moveTo(px, py); });
  g.stroke();
}
function hatchClip(g: G, clip: () => void, angle: number, gap: number, w: number, col: string, j: Rng, alpha: number) {
  g.save(); g.beginPath(); clip(); g.clip();
  g.strokeStyle = col; g.globalAlpha = alpha; g.lineWidth = w; g.lineCap = "round";
  const dx = Math.cos(angle), dy = Math.sin(angle), n = 300;
  for (let o = -n; o < n; o += gap) {
    const cx = 64 + -dy * o, cy = 128 + dx * o;
    g.beginPath(); g.moveTo(cx - dx * n + (j() - 0.5) * 3, cy - dy * n); g.lineTo(cx + dx * n, cy + dy * n + (j() - 0.5) * 3); g.stroke();
  }
  g.restore();
}
function ell(g: G, x: number, y: number, rx: number, ry: number, rot = 0) { g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); }

/** A glove: palm blob + n over-long fingers radiating from (x,y) toward angle `a` (radians, 0 = right). */
function glove(g: G, x: number, y: number, a: number, len: number, j: Rng, spread = 0.2, n = 5) {
  g.save(); g.translate(x, y); g.rotate(a);
  g.fillStyle = GLOVE; g.strokeStyle = INK; g.lineWidth = 1.6;
  g.beginPath(); ell(g, 0, 0, len * 0.2, len * 0.14); g.fill(); g.stroke();
  for (let i = 0; i < n; i++) {
    const t = (i - (n - 1) / 2) * spread, l = len * (0.72 + 0.16 * Math.cos(t * 2.5)) + (j() - 0.5) * 3;
    const fx = Math.cos(t) * l, fy = Math.sin(t) * l;
    g.strokeStyle = INK; g.lineWidth = Math.max(3.4, len * 0.1); g.lineCap = "round";
    g.beginPath(); g.moveTo(Math.cos(t) * len * 0.12, Math.sin(t) * len * 0.12); g.quadraticCurveTo(fx * 0.55 + (j() - 0.5) * 3, fy * 0.55 + (j() - 0.5) * 3, fx, fy); g.stroke();
    g.strokeStyle = GLOVE; g.lineWidth = Math.max(2, len * 0.062);
    g.beginPath(); g.moveTo(Math.cos(t) * len * 0.12, Math.sin(t) * len * 0.12); g.quadraticCurveTo(fx * 0.55, fy * 0.55, fx, fy); g.stroke();
  }
  g.restore();
}

function mask(g: G, cx: number, cy: number, rx: number, ry: number, j: Rng, open: number) {
  // smooth eyeless oval with stronger chiaroscuro shading so it retains porcelain depth under the headlamp
  const grad = g.createLinearGradient(cx - rx, cy - ry * 0.2, cx + rx, cy + ry * 0.25);
  grad.addColorStop(0, "#6d6b64"); grad.addColorStop(0.28, PALE2); grad.addColorStop(0.55, PALE); grad.addColorStop(1, "#7b7870");
  g.fillStyle = grad; g.strokeStyle = INK; g.lineWidth = 2.4; g.beginPath(); ell(g, cx, cy, rx, ry, (j() - 0.5) * 0.04); g.fill(); g.stroke();
  hatchClip(g, () => ell(g, cx, cy, rx, ry), 1.2, 5.5, 0.95, "#5c5a54", j, 0.48);
  // hollow eyeless orbital dimples + faint brow ridge (reads as unsettling absence)
  g.fillStyle = "rgba(58,56,52,0.28)";
  g.beginPath(); ell(g, cx - rx * 0.34, cy - ry * 0.18, rx * 0.18, ry * 0.12); ell(g, cx + rx * 0.34, cy - ry * 0.18, rx * 0.18, ry * 0.12); g.fill();
  line(g, [[cx - rx * 0.55, cy - ry * 0.32], [cx, cy - ry * 0.4], [cx + rx * 0.55, cy - ry * 0.32]], Math.max(1.2, rx * 0.045), "#54524c", j, 0.5);
  // vertical hairline mouth, very slightly open in the lunge frames
  const y0 = cy - ry * 0.1, y1 = cy + ry * 0.78;
  line(g, [[cx, y0], [cx + (j() - 0.5) * 1.6, (y0 + y1) / 2], [cx, y1]], Math.max(1.5, rx * 0.045), INK, j, 0.5);
  if (open > 0) {
    g.fillStyle = INK; g.beginPath(); ell(g, cx, (y0 + y1) / 2 + ry * 0.1, Math.max(1.5, rx * 0.075 * open), (y1 - y0) * 0.42); g.fill();
    for (let i = 0; i < 9; i++) { const y = y0 + (y1 - y0) * (0.1 + i * 0.1); line(g, [[cx - rx * 0.075 * open, y], [cx + rx * 0.075 * open, y + 1]], 0.9, GLOVE, j, 0.3); }
  }
}

export function drawOccupant(g: G, f: number, base: Rng, j: Rng) {
  void base;
  if (f <= 1) {
    // folded: a long narrow body bowed, head tipped, arms crossed with fingers too long
    const bow = f === 0 ? -3 : 3, cx = 64 + bow * 0.4;
    const body: Pt[] = [[cx - 17, 70], [cx + 17, 70], [cx + 22, 150], [cx + 15, 246], [cx - 15, 246], [cx - 22, 150]];
    g.fillStyle = PALE2; g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); body.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke();
    hatchClip(g, () => { body.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }, -0.9, 5, 1.1, SHADE, j, 0.55);
    // folded long legs: knees up at the chest line
    line(g, [[cx - 12, 246], [cx - 26, 190], [cx - 8, 150]], 4, INK, j, 1); line(g, [[cx + 12, 246], [cx + 28, 192], [cx + 10, 152]], 4, INK, j, 1);
    // head, tipped forward
    g.save(); g.translate(cx + bow, 44); g.rotate(bow * 0.03); mask(g, 0, 0, 15, 26, j, 0); g.restore();
    // crossed arms + gloves resting on the shoulders
    line(g, [[cx - 22, 82], [cx - 12, 120], [cx + 16, 112]], 4, INK, j, 1); line(g, [[cx + 22, 82], [cx + 12, 124], [cx - 16, 116]], 4, INK, j, 1);
    glove(g, cx + 18, 112, -0.5 + bow * 0.02, 30, j, 0.17, 4); glove(g, cx - 18, 116, Math.PI + 0.5, 30, j, 0.17, 4);
    return;
  }
  if (f === 2) {
    // unfolding: head lifts, arms swing open, torso leans toward the viewer
    const body: Pt[] = [[40, 66], [88, 66], [96, 150], [82, 248], [46, 248], [32, 150]];
    g.fillStyle = PALE2; g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); body.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke();
    hatchClip(g, () => { body.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); }, -0.8, 5, 1.1, SHADE, j, 0.5);
    mask(g, 64, 40, 20, 32, j, 0.4);
    line(g, [[38, 80], [14, 120], [8, 168]], 5, INK, j, 1.2); line(g, [[90, 80], [114, 118], [120, 166]], 5, INK, j, 1.2);
    glove(g, 8, 176, Math.PI * 0.5 + 0.2, 52, j, 0.2); glove(g, 120, 174, Math.PI * 0.5 - 0.2, 52, j, 0.2);
    return;
  }
  if (f === 3) {
    // LUNGE: the face fills the canvas (~70 % of its area); gloves flare at the edges
    g.fillStyle = "rgba(20,20,22,0.9)"; g.beginPath(); ell(g, 64, 118, 62, 100); g.fill(); // dark neck / shadow behind the mask
    mask(g, 64, 108, 54, 82, j, 1);
    glove(g, 10, 214, -Math.PI * 0.42, 66, j, 0.24); glove(g, 118, 214, -Math.PI * 0.58, 66, j, 0.24);
    return;
  }
  // f === 4: reach. Face still readable, both gloves enormous and splayed up and outward at the lens, long arms thrown wide
  line(g, [[50, 140], [22, 180], [12, 240]], 9, INK, j, 1.2); line(g, [[78, 140], [106, 180], [116, 240]], 9, INK, j, 1.2);
  mask(g, 64, 84, 36, 58, j, 1);
  glove(g, 16, 214, -Math.PI * 0.62, 78, j, 0.26); glove(g, 112, 214, -Math.PI * 0.38, 78, j, 0.26);
}
