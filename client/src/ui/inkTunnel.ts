/**
 * Animated title backdrop: a procedural mine drift rendered per-pixel at ~256x144, drifting slowly forward under a flickering
 * headlamp, then quantised through a 4x4 Bayer matrix into an ink-and-bone palette. Dust motes drift through the beam.
 * Pure canvas 2D (no WebGL), so it costs the GPU nothing and the real 3D renderer can sleep while the title is open.
 */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const LEVELS = 7;
// ink -> bone ramp with a warm lamp bias in the highlights
const RAMP: Array<[number, number, number]> = [[4, 3, 3], [20, 15, 11], [44, 33, 22], [82, 62, 38], [138, 108, 62], [196, 168, 108], [236, 224, 186]];

const hash = (x: number, y: number) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };

interface Mote { x: number; y: number; z: number; v: number }

export class InkTunnel {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private img: ImageData;
  private W: number; private H: number;
  private dirX!: Float32Array; private dirY!: Float32Array;
  private t = 0; private flick = 1; private flickT = 0; private raf = 0; private running = false; private last = 0;
  private motes: Mote[] = [];
  private fig = 0; private figT = 9;
  private reduced = false;

  constructor(W = 256, H = 144) {
    this.W = W; this.H = H;
    this.canvas = document.createElement("canvas"); this.canvas.width = W; this.canvas.height = H; this.canvas.className = "ink-tunnel";
    this.g = this.canvas.getContext("2d")!;
    this.img = this.g.createImageData(W, H);
    this.resize(W / H);
    for (let i = 0; i < 46; i++) this.motes.push({ x: (Math.random() - 0.5) * 1.8, y: (Math.random() - 0.5) * 1.2, z: 0.4 + Math.random() * 5, v: 0.02 + Math.random() * 0.05 });
  }
  /** reduced-flicker accessibility: keep a steady lamp and no apparition */
  setReduced(v: boolean) { this.reduced = v; }

  /** precompute ray directions for the current aspect ratio */
  resize(aspect: number) {
    const { W, H } = this;
    this.dirX = new Float32Array(W * H); this.dirY = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { this.dirX[y * W + x] = ((x + 0.5) / W - 0.5) * 2 * Math.min(aspect, 2.2) * 0.62; this.dirY[y * W + x] = ((y + 0.5) / H - 0.5) * 2 * 0.62; }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.frame(0);
      return;
    }
    const loop = (n: number) => { if (!this.running) return; this.raf = requestAnimationFrame(loop); this.frame(Math.min(0.1, (n - this.last) / 1000)); this.last = n; };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf); }

  private frame(dt: number) {
    this.t += dt;
    // lamp flicker: slow wobble + occasional stutter
    this.flickT -= dt;
    if (!this.reduced && this.flickT <= 0) { this.flick = Math.random() < 0.25 ? 0.25 + Math.random() * 0.4 : 0.85 + Math.random() * 0.2; this.flickT = Math.random() < 0.2 ? 0.05 : 0.08 + Math.random() * 0.35; }
    if (this.reduced) this.flick = 0.95;
    this.figT -= dt;
    if (!this.reduced && this.figT <= 0) { this.figT = 28 + Math.random() * 20; this.fig = 3.2; }
    this.fig = Math.max(0, this.fig - dt);
    const { W, H } = this, d = this.img.data;
    const sway = Math.sin(this.t * 0.31) * 0.05, bob = Math.sin(this.t * 0.7) * 0.012;
    const z0 = this.t * 0.55;
    const lamp = this.flick * (1 + Math.sin(this.t * 2.1) * 0.04);
    const hw = 1.0, hh = 0.62; // tunnel half width / half height
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const k = y * W + x;
        const nx = this.dirX[k]! + sway, ny = this.dirY[k]! + bob;
        const tx = hw / Math.max(1e-4, Math.abs(nx)), ty = hh / Math.max(1e-4, Math.abs(ny));
        const side = tx < ty;
        const tt = side ? tx : ty;
        const z = tt + z0;                       // position along the drift (moves toward us as z0 grows)
        const px = nx * tt, py = ny * tt;        // hit point
        let tex: number;
        if (side) {
          // timber ribs every 3 units, vertical posts at ribs, planking grain, coal blotches
          const rib = ((z % 3) + 3) % 3 < 0.28 ? 1 : 0;
          const grain = hash(Math.floor(z * 6), Math.floor(py * 9)) * 0.4;
          const plank = Math.abs(((py * 3.2) % 1)) < 0.06 ? 0.35 : 0;
          tex = rib ? 0.78 + grain * 0.4 - plank : 0.30 + grain * 0.55 - plank * 0.5;
        } else if (py > 0) {
          // floor: sleepers + two rails + gravel
          const sleeper = ((z * 1.6) % 1 + 1) % 1 < 0.2 ? 0.62 : 0;
          const rail = Math.abs(Math.abs(px) - 0.34) < 0.025 ? 0.95 : 0;
          tex = Math.max(sleeper * (Math.abs(px) < 0.5 ? 1 : 0), rail) + hash(Math.floor(px * 14), Math.floor(z * 10)) * 0.32 + 0.12;
        } else {
          // ceiling: cross-beams every 3 units
          const beam = ((z % 3) + 3) % 3 < 0.35 ? 0.85 : 0;
          tex = beam + hash(Math.floor(px * 8), Math.floor(z * 8)) * 0.3 + 0.1;
        }
        // chalk spirals / marks on the side wall every so often
        if (side) {
          const cell = Math.floor(z / 9), cx = (cell * 7.13) % 1;
          const dz = ((z / 9) % 1) - 0.5, dy = py + 0.1 + cx * 0.1;
          const rr = Math.hypot(dz * 3.2, dy * 2.2), ang = Math.atan2(dy, dz);
          if (nx > 0 !== cx > 0.5 && rr < 0.55 && Math.abs(((rr * 11 - ang * 1.2) % 3 + 3) % 3 - 1.5) < 0.18) tex = 1.2;
        }
        // lamp falloff + vignette; far distance fades to black with a tiny glow at the vanishing point
        let I = lamp * 2.6 / (1 + tt * tt * 0.55);
        const rr2 = nx * nx + ny * ny;
        I *= 1.15 - rr2 * 0.65;
        let v = tex * I;
        v += lamp * 0.22 * Math.exp(-rr2 * 160); // far-end glow
        v = Math.max(0, v);
        const q = Math.floor(Math.min(1, v) * (LEVELS - 1) + BAYER4[(y & 3) * 4 + (x & 3)]!);
        const c = RAMP[Math.min(LEVELS - 1, q)]!;
        const o = k * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
      }
    }
    // the figure at the end of the drift
    if (this.fig > 0) {
      const a = Math.min(1, this.fig, (3.2 - this.fig) * 3) * (this.flick < 0.5 ? 1 : 0.6);
      const cx = Math.floor(W / 2 + Math.sin(this.t * 0.31) * 0.05 * W), top = Math.floor(H * 0.34), bot = Math.floor(H * 0.58);
      for (let y = top; y < bot; y++) {
        const w = y < top + 6 ? 1 : 2;
        for (let x = cx - w; x <= cx + w; x++) { const o = (y * W + x) * 4; d[o] = d[o]! * (1 - a) + 2 * a; d[o + 1] = d[o + 1]! * (1 - a) + 2 * a; d[o + 2] = d[o + 2]! * (1 - a) + 2 * a; }
      }
      if (a > 0.5) for (const ex of [cx - 1, cx + 1]) { const o = ((top + 2) * W + ex) * 4; d[o] = 255; d[o + 1] = 255; d[o + 2] = 245; }
    }
    // dust motes drifting through the beam
    for (const m of this.motes) {
      m.z -= m.v * dt * 6; m.x += Math.sin(this.t * 0.6 + m.y * 9) * 0.02 * dt; m.y += 0.012 * dt;
      if (m.z < 0.35 || m.y > 0.7) { m.z = 4 + Math.random() * 3; m.x = (Math.random() - 0.5) * 1.8; m.y = -0.6 + Math.random() * 0.5; }
      const sx = Math.floor((m.x / m.z / (1.24 * Math.min(W / H, 2.2) / 2) * 0.5 + 0.5) * W), sy = Math.floor((m.y / m.z / 1.24 * 0.5 + 0.5) * H);
      if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
      const b = Math.min(1, (1.2 / m.z) * lamp);
      const o = (sy * W + sx) * 4; d[o] = Math.min(255, d[o]! + 160 * b); d[o + 1] = Math.min(255, d[o + 1]! + 150 * b); d[o + 2] = Math.min(255, d[o + 2]! + 120 * b);
    }
    this.g.putImageData(this.img, 0, 0);
  }
}
