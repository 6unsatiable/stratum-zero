/** Shared look of everything held up to the lens: baked key + rim light per vertex and one grain/scratch texture. */
import * as THREE from "three";

let grime: THREE.Texture | null = null;
/** Cloth-and-metal grain with a few bright wear scratches. Averages ~0.86, so materials are lifted to match. */
export function grimeTexture(): THREE.Texture {
  if (grime) return grime;
  const n = 64, data = new Uint8Array(n * n * 4);
  let s = 99; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const lum = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) lum[i] = 0.78 + r() * 0.18;
  for (let k = 0; k < 40; k++) { // blotches
    const cx = r() * n, cy = r() * n, rad = 3 + r() * 8, d = r() < 0.6 ? -0.14 : 0.08;
    for (let y = -11; y <= 11; y++) for (let x = -11; x <= 11; x++) { const q = Math.hypot(x, y) / rad; if (q < 1) lum[((Math.floor(cy + y) + n) % n) * n + ((Math.floor(cx + x) + n) % n)]! += d * (1 - q); }
  }
  for (let k = 0; k < 26; k++) { // scratches
    let x = r() * n, y = r() * n; const a = r() * 6.283, len = 3 + r() * 10;
    for (let i = 0; i < len; i++) { lum[((Math.floor(y) + n) % n) * n + ((Math.floor(x) + n) % n)] = 1; x += Math.cos(a); y += Math.sin(a); }
  }
  for (let i = 0; i < n * n; i++) { const v = Math.round(255 * Math.max(0.5, Math.min(1, lum[i]!))); data.set([v, v, v, 255], i * 4); }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  grime = t;
  return t;
}

const KEY = new THREE.Vector3(-0.35, 0.75, 0.55).normalize();
const RIM = new THREE.Vector3(0.8, 0.25, -0.55).normalize();
/** Write vertex colours: warm key from the lamp side, a cool edge from the far side, chamfers catching both. */
export function bakeLight(g: THREE.BufferGeometry, fade?: (p: THREE.Vector3) => number): void {
  const n = g.attributes.normal!, pos = g.attributes.position!, cols = new Float32Array(n.count * 3), v = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < n.count; i++) {
    v.fromBufferAttribute(n, i);
    const key = Math.max(0, v.dot(KEY)), rim = Math.max(0, v.dot(RIM));
    const edge = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) < 0.93 && key > 0.35 ? 0.14 : 0;
    const f = fade ? fade(p.fromBufferAttribute(pos, i)) : 1;
    const l = (0.3 + 0.62 * key + edge) * f;
    cols[i * 3] = l + rim * 0.1 * f; cols[i * 3 + 1] = l + rim * 0.14 * f; cols[i * 3 + 2] = l + rim * 0.2 * f;
  }
  g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
}

let flash: THREE.Texture | null = null;
/** A ragged star with a hot core, for muzzle flashes. */
export function flashTexture(): THREE.Texture {
  if (flash) return flash;
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (x - 31.5) / 31.5, dy = (y - 31.5) / 31.5, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const spikes = 0.42 + 0.5 * Math.pow(Math.abs(Math.cos(a * 3)), 6) + 0.14 * Math.sin(a * 11);
    const k = Math.max(0, 1 - d / spikes), core = Math.max(0, 1 - d / 0.3);
    data.set([255, Math.round(150 + 105 * core), Math.round(50 + 190 * core * core), Math.round(255 * Math.min(1, k * 1.6 + core))], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(data, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  flash = t;
  return t;
}

/** Muzzle flash and the thread of smoke after it. Lives in the viewmodel group; call fire() then update() each frame. */
export class MuzzleFx {
  readonly group = new THREE.Group();
  private flashMat = new THREE.SpriteMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  private flash = new THREE.Sprite(this.flashMat);
  private smoke: Array<{ s: THREE.Sprite; m: THREE.SpriteMaterial; t: number; dx: number }> = [];
  private flashT = 0;
  private soft: THREE.DataTexture;
  constructor() {
    const n = 32, data = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) data.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - Math.hypot(x - 15.5, y - 15.5) / 15.5) ** 1.5)], (y * n + x) * 4);
    this.soft = new THREE.DataTexture(data, n, n); this.soft.magFilter = this.soft.minFilter = THREE.LinearFilter; this.soft.needsUpdate = true;
    this.flash.visible = false; this.flash.renderOrder = 300; this.group.add(this.flash);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.SpriteMaterial({ map: this.soft, color: 0x6a625a, depthWrite: false, transparent: true, opacity: 0 });
      const s = new THREE.Sprite(m); s.visible = false; s.renderOrder = 299; this.group.add(s);
      this.smoke.push({ s, m, t: 9, dx: 0 });
    }
  }
  /** `at` is the muzzle in the viewmodel group's space. */
  fire(at: THREE.Vector3, size = 1) {
    this.flash.position.copy(at); this.flash.scale.setScalar(0.26 * size); this.flashMat.rotation = Math.random() * 6.283; this.flash.visible = true; this.flashT = 0.07;
    this.smoke.forEach((p, i) => { p.t = -i * 0.045; p.dx = (Math.random() - 0.5) * 0.09; p.s.position.copy(at); });
  }
  update(dt: number) {
    if (this.flashT > 0 && (this.flashT -= dt) <= 0) this.flash.visible = false;
    for (const p of this.smoke) {
      if (p.t > 0.7) { p.s.visible = false; continue; }
      p.t += dt;
      if (p.t < 0) continue;
      p.s.visible = true; p.s.position.x += p.dx * dt; p.s.position.y += 0.17 * dt;
      p.s.scale.setScalar(0.04 + p.t * 0.17); p.m.opacity = 0.3 * Math.max(0, 1 - p.t / 0.7);
    }
  }
  dispose() { this.group.removeFromParent(); this.soft.dispose(); this.flashMat.dispose(); this.smoke.forEach((p) => p.m.dispose()); }
}
