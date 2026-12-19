import assert from "node:assert/strict";

// Minimal DOM + navigator stub for headless GC unit test.
class FakeEl {
  tagName: string; className = ""; textContent = "";
  style: Record<string, any> = { setProperty: (k: string, v: string) => { this.style[k] = v; } };
  children: FakeEl[] = []; parent: FakeEl | null = null;
  classList = {
    add: (...cs: string[]) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.add(c)); this.className = [...s].join(" "); },
    remove: (...cs: string[]) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); this.className = [...s].join(" "); },
    toggle: (c: string, v?: boolean) => { const has = this.classList.contains(c); const on = v === undefined ? !has : !!v; if (on) this.classList.add(c); else this.classList.remove(c); return on; },
    contains: (c: string) => this.className.split(/\s+/).includes(c),
  };
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  append(...kids: Array<FakeEl | string>) { for (const k of kids) { if (typeof k === "string") this.textContent += k; else { k.parent = this; this.children.push(k); } } }
  get parentElement() { return this.parent; }
  setAttribute(k: string, v: string) { if (k === "class") this.className = v; }
  addEventListener() {}
  querySelector() { return null; }
  getContext() { return { clearRect() {}, fillRect() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}, fillStyle: "", strokeStyle: "" }; }
}

const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
(globalThis as any).location = { search: "" };
(globalThis as any).window = { matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} };
(globalThis as any).matchMedia = (globalThis as any).window.matchMedia;
(globalThis as any).document = { body: new FakeEl("body"), head: new FakeEl("head"), createElement: (t: string) => new FakeEl(t), createTextNode: (s: string) => s, getElementById: () => null, querySelector: () => null };

const vibrates: Array<number | number[]> = [];
Object.defineProperty(globalThis, "navigator", { value: { maxTouchPoints: 0, userAgent: "node", vibrate: (p: number | number[]) => { vibrates.push(p); return true; } }, configurable: true });

const { relativeDamageAngle, DamageArcLayer } = await import("../src/ui/damageArc");
const { haptic, setHapticFallback, resetHaptics } = await import("../src/fx/haptics");
const { prefs } = await import("../src/game/prefs");
const { Hud } = await import("../src/ui/hud");
const { installFeedback } = await import("../src/fx/feedback");
const { dispatchFx } = await import("../src/fx/registry");

// 1) B10: 4 cardinal directions rotate damage arc correctly (yaw 0 looks toward -Z)
const deg = (r: number | null) => (r === null ? NaN : Math.round((r * 180) / Math.PI));
assert.equal(deg(relativeDamageAngle(0, 0, 0, 0, -5)), 0, "ahead = 0 deg");
assert.equal(deg(relativeDamageAngle(0, 0, 0, 5, 0)), 90, "right = +90 deg");
assert.equal(deg(relativeDamageAngle(0, 0, 0, -5, 0)), -90, "left = -90 deg");
assert.equal(Math.abs(deg(relativeDamageAngle(0, 0, 0, 0, 5))), 180, "behind = +-180 deg");
assert.equal(relativeDamageAngle(0, 0, 0, 0, 0), null, "coincident position returns null");

// Facing east (yaw = -PI/2 -> forward = +X, right = +Z): source at +X is ahead (0 deg)
assert.equal(deg(relativeDamageAngle(0, 0, -Math.PI / 2, 5, 0)), 0, "yaw-rotated ahead = 0 deg");

const arcs = new DamageArcLayer();
assert.equal(Math.round(arcs.show(0, 0, 0, 5, 0)!), 90);
assert.equal(arcs.activeAngles().length, 1);
arcs.tick(1.0);
assert.equal(arcs.activeAngles().length, 0, "arc expires after life");

// 2) B10: Hurt wash opacity NEVER exceeds 0.35 even on huge damage (both HUD vignette & renderer flash)
const hud = new Hud();
let maxFlash = 0;
installFeedback();
const fakeEnv: any = {
  hud,
  audio: { hurt() {}, playFx() {} },
  renderer: { flashScreen: (s: number) => { maxFlash = Math.max(maxFlash, s); }, fovKick() {} },
  entities: { dissolve() {} },
  trauma() {}, roar() {}, project: () => null, recentOwnAction: () => true, addPing() {}, noteDissolve() {}, tossOrigin: () => null, viewTrigger() {},
  atmo: () => ({ floor: 1, collapse01: 0, lucidity: 100 }),
  playerPose: () => ({ x: 0, z: 0, yaw: 0 }),
};
dispatchFx({ t: "fx", kind: "hurt", value: 99, pos: [5, 0, 0] }, fakeEnv, 5);
const vigOp = Number(((hud as any).vignette as FakeEl).style.opacity);
assert.ok(vigOp <= 0.35 + 1e-9, `HUD hurt vignette capped <= 0.35 (got ${vigOp})`);
assert.ok(maxFlash <= 0.35 + 1e-9, `Renderer hurt flash capped <= 0.35 (got ${maxFlash})`);

// 3) B13: Haptics map fires vibrate when enabled, stops when toggled off, and calls fallback when vibrate missing
vibrates.length = 0; resetHaptics();
prefs.data.haptics = true;
assert.equal(haptic("hit"), true);
assert.equal(haptic("hurt"), true);
assert.equal(haptic("pickup"), true);
assert.equal(haptic("last_round"), true);
assert.equal(haptic("heartbeat", 2000), true);
assert.equal(haptic("heartbeat", 2100), false, "heartbeat rate-limited");
assert.equal(vibrates.length, 5);

prefs.data.haptics = false;
assert.equal(haptic("hit"), false);
assert.equal(haptic("hurt"), false);
assert.equal(vibrates.length, 5, "toggling haptics off stops all vibrate calls");

// iOS fallback (no navigator.vibrate)
prefs.data.haptics = true;
let fallbackCount = 0;
setHapticFallback(() => { fallbackCount++; });
Object.defineProperty(globalThis, "navigator", { value: { maxTouchPoints: 5, userAgent: "iPhone" }, configurable: true });
assert.equal(haptic("hurt"), false);
assert.equal(fallbackCount, 1, "missing vibrate triggers iOS visual fallback");

// 4) Scares Soft/Off: no phantom arc, no desaturate pulse, no heartbeat buzz (Off); real hits keep a directional arc
{
  const arcs = new DamageArcLayer();
  prefs.data.scare = 1 as any;
  assert.equal(arcs.show(0, 0, 0, 5, 0, { phantom: true }), null, "phantom arc suppressed under Soft");
  assert.notEqual(arcs.show(0, 0, 0, 5, 0), null, "real hit arc still shown under Soft");
  (globalThis as any).document?.body?.classList?.remove?.("hurt-desat");
  hud.hurt(30);
  assert.ok(!(globalThis as any).document?.body?.classList?.contains?.("hurt-desat"), "no desaturate pulse under Soft");
  prefs.data.scare = 2 as any; prefs.data.haptics = true; resetHaptics();
  Object.defineProperty(globalThis, "navigator", { value: { vibrate: () => true }, configurable: true });
  assert.equal(haptic("heartbeat", 9000), false, "heartbeat haptic off under Scares: Off");
  prefs.data.scare = 0 as any;
}

console.log("combatFeedback tests ok (4-dir arcs, wash <= 0.35, haptics + toggle + fallback)");
