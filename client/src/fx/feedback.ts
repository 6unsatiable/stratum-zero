import { registerFx, registerFrame, type FxEnv } from "./registry";
import { prefs } from "../game/prefs";
import { h, money } from "../ui/dom";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Workstream C feedback layer: registry handlers for the core fx kinds plus combat "juice"
 * (hitstop, FOV punch, damage numbers, kill X). State lives here; game.ts only reads it.
 */
export const juice = {
  hitstopT: 0, fovKick: 0,
  /** multiplier for visual/animation dt (hitstop). Never apply to the network accumulator. */
  timeScale(): number { return this.hitstopT > 0 ? 0.04 : 1; },
  /** extra degrees to add to the camera fov this frame */
  fov(): number { return this.fovKick; },
  /** user effects-intensity scale; motion effects are further collapsed by reducedShake */
  intensity(motion = true): number { return prefs.data.fxIntensity * (motion && prefs.data.reducedShake ? 0.15 : 1); },
  reset() { this.hitstopT = 0; this.fovKick = 0; for (const n of nums) n.el.remove(); nums.length = 0; },
};

let layer: HTMLElement | null = null;
interface Num { el: HTMLElement; pos: [number, number, number]; age: number; life: number }
const nums: Num[] = [];
const lastHit = { x: 0, z: 0, at: 0 };

function numLayer(env: FxEnv): HTMLElement {
  if (!layer || !layer.isConnected) { layer = h("div", { class: "dmgnums" }); env.hud.el.append(layer); }
  return layer;
}
function floatText(env: FxEnv, text: string, pos: [number, number, number], cls: string, life = 0.8) {
  const el = h("div", { class: `dmgn ${cls}` }, text); numLayer(env).append(el);
  nums.push({ el, pos: [pos[0] + (Math.random() - 0.5) * 0.5, pos[1], pos[2] + (Math.random() - 0.5) * 0.5], age: 0, life });
  while (nums.length > 14) nums.shift()!.el.remove();
}
/** Floating popups (+$ etc.) for other modules. */
export function popup(env: FxEnv, text: string, pos: [number, number, number], cls = "gain") { floatText(env, text, pos, cls, 1.1); }

export function installFeedback() {
  registerFrame((env, dt) => {
    juice.hitstopT = Math.max(0, juice.hitstopT - dt); // frame hooks get the real dt
    juice.fovKick = Math.max(0, juice.fovKick - dt * 40);
    for (let i = nums.length - 1; i >= 0; i--) {
      const n = nums[i]!; n.age += dt;
      if (n.age >= n.life) { n.el.remove(); nums.splice(i, 1); continue; }
      const t = n.age / n.life;
      const p = env.project([n.pos[0], n.pos[1] + t * 0.9, n.pos[2]]);
      if (!p) { n.el.style.opacity = "0"; continue; }
      n.el.style.transform = `translate(${p[0].toFixed(0)}px, ${p[1].toFixed(0)}px) translate(-50%, -50%) scale(${(1 + (t < 0.15 ? 0.5 - t * 3 : 0)).toFixed(2)})`;
      n.el.style.opacity = String(t > 0.65 ? 1 - (t - 0.65) / 0.35 : 1);
    }
  });

  registerFx("hurt", ({ m, env }) => {
    const dmg = m.value ?? 10; const phantom = m.text === "phantom";
    env.hud.hurt(phantom ? 12 : Math.max(8, dmg)); if (m.text !== "bleed") env.viewTrigger("hurt"); env.trauma(clamp(dmg / 30, 0.25, 1));
    env.renderer.flashScreen(phantom ? 0.35 : clamp(0.3 + dmg / 60, 0.3, 0.9), phantom ? "#7cffc0" : "#ff2a1a");
    if (m.text !== "bleed") env.audio.hurt(phantom ? 8 : dmg);
  });
  registerFx("hit", ({ m, pos, d, env }) => {
    const barricade = m.text === "barricade";
    if (pos) { env.audio.playFx("hit", pos); env.entities.dissolve(pos, barricade ? "graphite" : "spark", barricade ? 10 : 7); }
    if (d >= 14) return;
    env.hud.hitMarker();
    const own = env.recentOwnAction(), crit = m.text === "crit", k = juice.intensity();
    if (pos && !barricade && (m.value ?? 0) > 0) {
      floatText(env, String(Math.round(m.value!)), [pos[0], pos[1] + 0.3, pos[2]], crit ? "crit" : "dmg");
      lastHit.x = pos[0]; lastHit.z = pos[2]; lastHit.at = performance.now();
    }
    if (own && !barricade) { // hit-confirm: only the player's own strikes
      if (!prefs.data.reducedShake) { juice.hitstopT = Math.max(juice.hitstopT, (crit ? 0.09 : 0.065) * Math.min(1, prefs.data.fxIntensity)); juice.fovKick = Math.max(juice.fovKick, 2 * k); }
      env.trauma(0.18 * k * (crit ? 1.5 : 1));
    }
  });
  registerFx("shatter", ({ m, pos, d, env }) => {
    if (pos) { env.entities.dissolve(pos, m.text === "graphite" ? "graphite" : "chalk", 36); env.audio.playFx("shatter", pos); env.noteDissolve(); }
    if (m.text === "spread") env.renderer.flashScreen(0.3, "#7cffc0");
    // a shatter right after a hit at the same spot is a kill: red X
    if (pos && d < 14 && performance.now() - lastHit.at < 150 && Math.hypot(pos[0] - lastHit.x, pos[2] - lastHit.z) < 1.2) {
      floatText(env, "\u2715", [pos[0], pos[1] + 0.2, pos[2]], "kill", 0.9);
      if (!prefs.data.reducedShake && env.recentOwnAction()) juice.hitstopT = Math.max(juice.hitstopT, 0.09 * Math.min(1, prefs.data.fxIntensity));
    }
  });
  registerFx("dust_pop", ({ m, pos, env }) => {
    if (pos) { env.entities.dissolve(pos, m.text === "graphite" ? "graphite" : "chalk", 36); env.audio.playFx("dust_pop", pos); env.noteDissolve(); }
  });
  registerFx("swing", ({ d, pos, env }) => { if (d > 1.4 && pos) env.audio.weapon("pickaxe", "swing", pos); });
  registerFx("gunshot", ({ m, d, pos, env }) => { if (d > 1.6 && pos) env.audio.weapon(m.text ?? "rusty_revolver", "fire", pos); });
  registerFx("static_shriek", ({ pos, env }) => {
    env.audio.playFx("static_shriek", pos); env.hud.flash("#e8f0ff", 380); env.renderer.flashScreen(0.9, "#ffffff"); env.renderer.lamp.flicker(1.2); env.trauma(0.7);
  });
  registerFx("flash", ({ m, pos, env }) => {
    if (m.text?.startsWith("ping:") && pos) env.addPing(m.text.slice(5), pos);
    else if (m.text === "elevator_power") { env.audio.playFx("banked", pos); env.renderer.lamp.flicker(0.5); env.hud.flash("#ffd68a", 300); }
    else if (m.text === "pills") { env.audio.playFx("revive", pos); env.hud.flash("#cfe8ff", 260); }
    else if (m.text === "mimic_unmask") { if (pos) env.entities.dissolve(pos, "graphite", 30); env.audio.playFx("static_shriek", pos); env.renderer.flashScreen(0.4, "#ffffff"); }
    else env.audio.playFx("flash", pos);
  });
  registerFx("pickup", ({ m, pos, env }) => {
    env.audio.playFx("pickup", pos);
    if (m.text) env.hud.notice(`+ ${m.text}${m.value ? ` (${money(m.value)})` : ""}`, "good");
  });
  registerFx("drop", ({ m, pos, env }) => {
    if (!pos) return;
    env.audio.playFx("drop", pos);
    env.entities.dissolve(pos, "graphite", 5);
    // my own toss starts at my hand; a teammate's at their body
    const o = m.text ? env.tossOrigin(pos) : null;
    if (o) env.entities.registerToss(pos, o);
  });
  registerFx("down", ({ pos, d, env }) => { env.audio.playFx("down", pos); if (d < 1.5) { env.renderer.flashScreen(0.6, "#500808"); env.trauma(1); } });
  registerFx("revive", ({ m, pos, d, env }) => {
    env.audio.playFx("revive", pos);
    if (d < 1.5) { env.hud.flash("#bfe8ff", 400); env.hud.notice(m.text === "healed" ? "Healed" : "Back on your feet", "good"); }
  });
  registerFx("flare_burst", ({ pos, d, env }) => {
    if (!pos) return;
    env.entities.dissolve(pos, "spark", 44); env.audio.playFx("flare_burst", pos);
    if (d < 9) { env.hud.flash("#ff9a40", 260); env.renderer.flashScreen(0.35, "#ffb060"); }
  });
  registerFx("break_barricade", ({ pos, d, env }) => {
    env.audio.playFx("break_barricade", pos); if (pos) env.entities.dissolve(pos, "graphite", 40); env.trauma(d < 8 ? 0.4 : 0.15);
  });
  registerFx("banked", ({ m, pos, env }) => { env.audio.playFx("banked", pos); env.hud.flash("#ffe08a", 300); if (m.text) env.hud.notice(m.text, "good"); });
  registerFx("foreman_roar", ({ pos, env }) => {
    env.audio.playFx("foreman_roar", pos); env.roar(2.4); env.trauma(1); env.renderer.lamp.flicker(2.2); env.hud.flash("#7a1008", 600); env.renderer.flashScreen(0.5, "#601008");
    env.hud.notice("THE FOREMAN HAS ARRIVED", "warn");
  });
}
