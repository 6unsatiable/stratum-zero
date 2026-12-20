import type { Vec3 } from "@stratum/shared";
import { registerFrame, type FxEnv } from "./registry";
import { prefs } from "../game/prefs";
import { h } from "../ui/dom";
import { DamageArcLayer } from "../ui/damageArc";
import { haptic, resetHaptics } from "./haptics";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Combat / pickup / health "juice" state. game.ts only reads `timeScale()` and `fov()`.
 * Camera punch goes through `Renderer.fovKick` (world camera only, self-restoring), so `fov()` stays 0 and
 * the old additive hook in game.ts is a harmless no-op. Everything honours reducedShake / reducedFlicker / scare.
 */
export const juice = {
  hitstopT: 0,
  nearMissT: 0,
  /** @deprecated punch is applied by Renderer.fovKick now; kept so game.ts compiles unchanged. */
  fovKick: 0,
  /** multiplier for visual/animation dt (hitstop / near-miss slow). Never apply to the network accumulator. */
  timeScale(): number { return this.hitstopT > 0 ? 0.04 : this.nearMissT > 0 ? 0.4 : 1; },
  fov(): number { return 0; },
  /** user effects-intensity scale; motion effects are further collapsed by reducedShake */
  intensity(motion = true): number { return prefs.data.fxIntensity * (motion && prefs.data.reducedShake ? 0.15 : 1); },
  /** Camera punch in degrees over ms. No-op under reducedShake or soft/off scares unless `force` (hit-confirm stays tiny). */
  kick(env: FxEnv, deg: number, ms: number): void {
    if (prefs.data.reducedShake) return;
    env.renderer.fovKick(deg * Math.min(1, prefs.data.fxIntensity), ms);
  },
  /** Brief world freeze for visuals (never for the network clock). */
  hitstop(sec: number): void {
    if (prefs.data.reducedShake) return;
    this.hitstopT = Math.max(this.hitstopT, sec * Math.min(1, prefs.data.fxIntensity));
  },
  /** SOUL A6: brief near-miss slow (250 ms to 0.4). Skipped entirely under reducedShake/motion. */
  nearMissSlow(sec = 0.25): void {
    if (prefs.data.reducedShake) return;
    this.nearMissT = Math.max(this.nearMissT, sec * Math.min(1, prefs.data.fxIntensity));
  },
  /** Short screen flash; skipped entirely under reducedFlicker. */
  flash(env: FxEnv, strength: number, color: string): void {
    if (prefs.data.reducedFlicker) return;
    env.renderer.flashScreen(strength, color);
  },
  reset(): void {
    this.hitstopT = 0; this.nearMissT = 0; this.fovKick = 0;
    for (const n of live) n.el.style.display = "none";
    live.length = 0; comboN = 0; comboAt = 0; lowHp = false;
    arcLayer?.clear(); resetHaptics();
  },
};

// ───────── floating text (pooled DOM, no per-frame allocation beyond the transform string) ─────────
interface Num { el: HTMLElement; x: number; y: number; z: number; age: number; life: number }
const MAX_NUMS = 14;
const pool: Num[] = [];
const live: Num[] = [];
let layer: HTMLElement | null = null;
let arcLayer: DamageArcLayer | null = null;

function ensureArcLayer(env: FxEnv): DamageArcLayer {
  if (!arcLayer) arcLayer = new DamageArcLayer();
  if (arcLayer.el.parentElement !== env.hud.el) env.hud.el.append(arcLayer.el);
  return arcLayer;
}
/** Show a directional edge arc from attacker world position `pos` (no-op if playerPose unavailable). */
export function triggerDamageArc(env: FxEnv, pos: Vec3, opts: { phantom?: boolean; strength?: number } = {}): number | null {
  const pose = env.playerPose?.();
  if (!pose) return null;
  return ensureArcLayer(env).show(pose.x, pose.z, pose.yaw, pos[0], pos[2], opts);
}

function numLayer(env: FxEnv): HTMLElement {
  if (!layer || !layer.isConnected) {
    layer = h("div", { class: "dmgnums" }); env.hud.el.append(layer);
    for (const n of pool) layer.append(n.el); // reattach pooled nodes after the HUD was rebuilt
  }
  return layer;
}
/** Floating popup at a world position. `jitter` spreads stacked numbers; callers pass a deterministic 0..1 pair or let it default to cosmetic noise. */
export function floatText(env: FxEnv, text: string, pos: Vec3, cls: string, life = 0.8, color?: string): void {
  const lay = numLayer(env);
  let n: Num;
  if (live.length >= MAX_NUMS) n = live.shift()!;
  else n = pool.pop() ?? { el: h("div", { class: "dmgn" }), x: 0, y: 0, z: 0, age: 0, life: 1 };
  n.el.className = `dmgn ${cls}`; n.el.textContent = text; n.el.style.display = ""; n.el.style.color = color ?? "";
  n.x = pos[0] + (Math.random() - 0.5) * 0.5; n.y = pos[1]; n.z = pos[2] + (Math.random() - 0.5) * 0.5; n.age = 0; n.life = life;
  if (n.el.parentElement !== lay) lay.append(n.el);
  live.push(n);
}
const tmp: Vec3 = [0, 0, 0];
export function installJuiceFrame(): void {
  registerFrame((env, dt) => {
    juice.hitstopT = Math.max(0, juice.hitstopT - dt); // frame hooks get the real dt
    juice.nearMissT = Math.max(0, juice.nearMissT - dt);
    arcLayer?.tick(dt);
    for (let i = live.length - 1; i >= 0; i--) {
      const n = live[i]!; n.age += dt;
      if (n.age >= n.life) { n.el.style.display = "none"; live.splice(i, 1); pool.push(n); continue; }
      const t = n.age / n.life;
      tmp[0] = n.x; tmp[1] = n.y + t * 0.9; tmp[2] = n.z;
      const p = env.project(tmp);
      if (!p) { n.el.style.opacity = "0"; continue; }
      n.el.style.transform = `translate(${p[0].toFixed(0)}px, ${p[1].toFixed(0)}px) translate(-50%, -50%) scale(${(1 + (t < 0.15 ? 0.5 - t * 3 : 0)).toFixed(2)})`;
      n.el.style.opacity = String(t > 0.65 ? 1 - (t - 0.65) / 0.35 : 1);
    }
  });
}

// ───────── pickup combo ─────────
let comboN = 0, comboAt = 0;
const COMBO_WINDOW_MS = 6000;
/** Value tier colour ramp: white -> amber -> gold. */
function tierColor(v: number): string { return v >= 400 ? "#ffd23a" : v >= 150 ? "#ffb347" : v >= 60 ? "#ffe3b0" : "#ffffff"; }
/** Pickup juice: coloured +$ popup and a "xN" combo marker for 3+ relics within 6 s. Returns the combo count (>=1). */
export function pickupCombo(env: FxEnv, pos: Vec3 | undefined, value: number): number {
  const now = performance.now();
  comboN = now - comboAt < COMBO_WINDOW_MS ? comboN + 1 : 1; comboAt = now;
  if (pos && value > 0) floatText(env, `+$${Math.round(value)}`, [pos[0], pos[1] + 0.4, pos[2]], "gain", 1.1, tierColor(value));
  if (comboN >= 3 && pos) floatText(env, `x${Math.min(comboN, 9)}`, [pos[0], pos[1] + 0.85, pos[2]], "crit", 0.9);
  return comboN;
}

// ───────── near-death / release (client-only, driven by self.hp01 from the wiring layer) ─────────
let lowHp = false;
/** Call once per snapshot with hp/maxHp. Plays a single rising "release" cue when hp recovers above 40% after dropping below 20%.
 *  The heartbeat/low-pass stays in the music engine (director review item 8). */
export function noteHp(env: FxEnv, hp01: number): void {
  if (hp01 < 0.2) { lowHp = true; haptic("heartbeat"); return; }
  if (lowHp && hp01 > 0.4) {
    lowHp = false;
    env.audio.playFx("revive");
    juice.flash(env, 0.2, "#bfe8ff");
  }
}

/** Floating popups (+$ etc.) for other modules. */
export function popup(env: FxEnv, text: string, pos: [number, number, number], cls = "gain"): void { floatText(env, text, pos, cls, 1.1); }
