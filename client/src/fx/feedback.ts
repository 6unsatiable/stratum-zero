import { ITEMS, parsePingHint } from "@stratum/shared";
import { registerFx } from "./registry";
import { prefs } from "../game/prefs";
import { money } from "../ui/dom";
import { juice, floatText, installJuiceFrame, pickupCombo, triggerDamageArc } from "./juice";
import { haptic, setHapticFallback } from "./haptics";
import { hitWeight } from "../game/weaponFeel";
import { denIdAt } from "../game/featureLayer";

export { juice, noteHp, popup } from "./juice";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lastHit = { x: 0, z: 0, at: 0 };
let lastTellAt = 0, lastVariant = 0;
let lastStandScars = 0;
export const getLastStandScars = (): number => lastStandScars;
export const resetLastStandScars = (): void => { lastStandScars = 0; };

/**
 * Workstream C feedback layer: registry handlers for the core fx kinds plus the Occupant / monster fx
 * (den_tell, den_open, jolt, mon_death, peek_hint). Juice state lives in juice.ts; game.ts only reads it.
 */
export function installFeedback() {
  installJuiceFrame();
  let crossEl: HTMLElement | null = null;
  setHapticFallback((kind) => {
    if (kind === "hurt" || kind === "crit") {
      if (!crossEl?.isConnected) crossEl = document.querySelector(".hud .cross") as HTMLElement | null;
      if (crossEl) { crossEl.classList.remove("hit"); void crossEl.offsetWidth; crossEl.classList.add("hit"); }
    }
  });

  registerFx("hurt", ({ m, pos, env }) => {
    const dmg = m.value ?? 10; const phantom = m.text === "phantom";
    env.hud.hurt(phantom ? 12 : Math.max(8, dmg)); if (m.text !== "bleed") env.viewTrigger("hurt"); env.trauma(clamp(dmg / 30, m.text === "bleed" ? 0.25 : 0.5, 1));
    if (m.text !== "bleed") { // a blow snaps the head back and to one side, and the world catches for a beat
      const k = clamp(dmg / 25, 0.5, 1.4);
      env.jolt?.(0.07 * k, (Math.random() < 0.5 ? -0.09 : 0.09) * k); juice.hitstop(0.07);
    }
    // B10: cap full-screen hurt wash at 0.35 opacity; pair with directional damage arc when attacker pos is present
    const wash = Math.min(0.35, phantom ? 0.25 : clamp(0.16 + dmg / 110, 0.16, 0.35));
    env.renderer.flashScreen(wash, phantom ? "#7cffc0" : "#ff2a1a");
    if (pos && m.text !== "bleed") triggerDamageArc(env, pos, { phantom, strength: clamp(0.45 + dmg / 40, 0.45, 0.85) });
    if (m.text !== "bleed") { env.audio.hurt(phantom ? 8 : dmg); haptic("hurt"); }
  });
  registerFx("hit", ({ m, pos, d, env }) => {
    const barricade = m.text === "barricade";
    const mine = env.recentOwnAction() ? env.ownWeapon?.() : undefined;
    if (pos && !(!barricade && env.guessedHit?.(pos))) { env.audio.playFx("hit", pos, barricade ? "wood" : m.text === "ore" ? "stone" : "flesh", mine); env.entities.impact(pos, barricade ? "wood" : m.text === "ore" ? "stone" : "flesh", m.text === "crit" || m.text === "backstab" ? 60 : 34); }
    const own = env.recentOwnAction(), crit = m.text === "crit" || m.text === "backstab", k = juice.intensity();
    if (d >= (own ? 45 : 14)) return; // your own long shots (crossbow, revolver) still confirm
    if (own && !barricade) env.hud.hitMarker(crit ? "crit" : "hit"); // a teammate's hit is not yours
    if (pos && !barricade && (m.value ?? 0) > 0) {
      floatText(env, String(Math.round(m.value!)), [pos[0], pos[1] + 0.3, pos[2]], crit ? "crit" : "dmg");
      lastHit.x = pos[0]; lastHit.z = pos[2]; lastHit.at = performance.now();
    }
    if (own && barricade) {
      env.trauma(0.1 * k);
      haptic("hit");
    } else if (own && !barricade) { // hit-confirm: only the player's own strikes
      const w = hitWeight(m.value ?? 30); // a shotgun at arm's length stops the world longer than a nail
      juice.hitstop(0.055 + 0.06 * w + (crit ? 0.03 : 0)); juice.kick(env, 1.5 + 3 * w, 160);
      env.jolt?.(-0.028 * w * (crit ? 1.3 : 1), (Math.random() < 0.5 ? -0.02 : 0.02) * w); // the weight follows through
      env.trauma((0.26 + 0.2 * w) * k * (crit ? 1.3 : 1));
      haptic(crit || w > 1.2 ? "crit" : "hit");
    }
  });
  registerFx("shatter", ({ m, pos, d, env }) => {
    if (pos) { env.entities.dissolve(pos, m.text === "graphite" ? "graphite" : "chalk", 36); env.audio.playFx("shatter", pos); env.noteDissolve(); }
    if (m.text === "spread") env.renderer.flashScreen(0.3, "#7cffc0");
    // a shatter right after a hit at the same spot is a kill: red X
    if (pos && d < 14 && performance.now() - lastHit.at < 150 && Math.hypot(pos[0] - lastHit.x, pos[2] - lastHit.z) < 1.2) {
      floatText(env, "\u2715", [pos[0], pos[1] + 0.2, pos[2]], "kill", 0.9);
      if (env.recentOwnAction()) {
        env.hud.hitMarker("kill"); juice.hitstop(0.16); juice.flash(env, 0.12, "#ffffff");
        juice.kick(env, 7, 260); env.trauma(0.6 * juice.intensity()); haptic("kill");
        env.entities.impact(pos, "flesh", 70); env.audio.playFx("hit", pos, "flesh", "sledgehammer"); // it comes apart
      } // 40 ms white pulse: kill confirm
    }
  });
  registerFx("dust_pop", ({ m, pos, env }) => {
    if (!pos) return;
    env.entities.dissolve(pos, m.text === "graphite" ? "graphite" : "chalk", 36);
    if (m.text === "knockdown") { env.audio.knockdown(pos); env.trauma(0.7 * juice.intensity()); haptic("hit"); return; }
    if (m.text === "banish") { env.audio.banish(pos); env.trauma(0.3 * juice.intensity()); return; }
    if (m.text === "feat:ore_break") env.audio.world("ore_break", pos);
    else if (m.text === "feat:cave_in") env.audio.world("rock_fall", pos);
    else if (m.text === "feat:timber") env.audio.world("timber_snap", pos);
    else if (m.text !== "feat:unlock") env.audio.playFx("dust_pop", pos); // the door has its own sound
    env.noteDissolve();
  });
  registerFx("swing", ({ d, pos, env }) => { if (pos) env.playerAct?.(pos, "swing"); if (d > 1.4 && pos) env.audio.weapon("pickaxe", "swing", pos); });
  registerFx("gunshot", ({ m, d, pos, env }) => {
    if (pos) env.playerAct?.(pos, "fire");
    if (d > 1.6 && pos) env.audio.weapon(m.text ?? "rusty_revolver", "fire", pos);
    if (pos && d >= 1.6) env.entities.muzzleSmoke(pos); // your own flash and smoke are on the viewmodel
    if (d < 1.6) { env.trauma(0.24 * juice.intensity()); haptic("hit"); }
    else if (d < 12) env.trauma(0.08 * juice.intensity());
  });
  registerFx("static_shriek", ({ m, pos, d, env }) => {
    if (m.text === "pulse_tell") { // the apex's wind-up: a sound and a lamp tick, no screen flash (the burst only reaches players in its line of sight)
      env.audio.playFx("static_shriek", pos); if (d < 24) { env.renderer.lamp.flicker(0.5); env.trauma(0.12); }
      return;
    }
    env.audio.playFx("static_shriek", pos); env.hud.flash("#dce8ff", 360); env.renderer.flashScreen(0.55, "#dce8ff"); env.renderer.lamp.flicker(1.2); env.trauma(0.65);
  });
  registerFx("flash", ({ m, pos, d, env }) => {
    if (m.text?.startsWith("ping:") && pos) {
      const [, who = "", kind] = m.text.split(":");
      env.addPing(who, pos, parsePingHint(kind).kind);
    }
    else if (m.text === "feat:charge_broken") env.dropCharge?.();
    else if (m.text === "feat:nail_jam") env.nailJam?.();
    else if (m.text === "feat:unlock") env.audio.world("door_unlock", pos);
    else if (m.text === "feat:fuse") env.audio.world("fuse_seat", pos);
    else if (m.text === "feat:tremor") env.audio.world("rock_warn", pos);
    else if (m.text === "feat:battery") env.audio.playAction("battery_swap", pos);
    else if (m.text === "elevator_power") { env.audio.world("lift_gate", pos); env.audio.playFx("banked", pos); env.renderer.lamp.flicker(0.5); env.hud.flash("#ffd68a", 300); if (d < 18) haptic("crit"); }
    else if (m.text === "salute") { env.audio.playFx("revive", pos); if (d < 4) { env.hud.flash("#ffe9b0", 220); haptic("pickup"); env.hud.notice("Lamps raised — a little steadier", "good"); } }
    else if (m.text === "clasp") { env.audio.playFx("revive", pos); if (d < 4) { env.hud.flash("#ffd98a", 320); haptic("pickup"); env.hud.notice("Hands clasped — steady nerve", "good"); } }
    else if (m.text === "pills") { env.audio.playFx("revive", pos); env.hud.flash("#cfe8ff", 260); if (d < 2) { haptic("pickup"); env.hud.notice("Steadied", "good"); } }
    else if (m.text === "mimic_unmask") { if (pos) env.entities.dissolve(pos, "graphite", 30); env.audio.playFx("static_shriek", pos); env.renderer.flashScreen(0.4, "#dce8ff"); }
    else env.audio.playFx("flash", pos);
  });
  registerFx("pickup", ({ m, pos, d, env }) => {
    const item = Object.values(ITEMS).find((i) => i.name === m.text);
    if (item) env.audio.playPickup(item.id, pos); else env.audio.playFx("pickup", pos); // copper, cloth, glass and paper each sound like themselves
    if (d < 3) haptic("pickup");
    if (pos && (m.value ?? 0) > 0 && d < 3) pickupCombo(env, pos, m.value!);
    if (m.text) env.hud.notice(`+ ${m.text}${m.value ? ` (${money(m.value)})` : ""}`, "good");
  });
  registerFx("drop", ({ m, pos, d, env }) => {
    if (!pos) return;
    env.audio.playFx("drop", pos);
    env.entities.dissolve(pos, "graphite", 5);
    if (d < 1.8) haptic("pickup");
    // my own toss starts at my hand; a teammate's at their body
    const o = m.text ? env.tossOrigin(pos) : null;
    if (o) env.entities.registerToss(pos, o);
  });
  registerFx("down", ({ pos, d, env }) => { env.audio.playFx("down", pos); if (d < 1.5) { env.renderer.flashScreen(0.6, "#500808"); env.trauma(1); } });
  registerFx("revive", ({ m, pos, d, env }) => {
    env.audio.playFx("revive", pos);
    if (m.text === "last_stand" && d < 2.0) {
      lastStandScars = Math.min(2, lastStandScars + 1);
      const reduced = prefs.data.reducedFlicker || prefs.data.scare === 2;
      if (!reduced) {
        env.renderer.flashScreen(0.45, "#701810");
        env.trauma(0.85);
        env.renderer.lamp.flicker(2.4);
      }
      env.hud.flash(reduced ? "#b87a52" : "#8a2018", 1200);
      haptic("hurt");
      return;
    }
    if (d < 1.5) { env.hud.flash("#bfe8ff", 400); haptic("pickup"); env.hud.notice(m.text === "healed" ? "Healed" : "Back on your feet", "good"); }
  });
  registerFx("flare_burst", ({ pos, d, env }) => {
    if (!pos) return;
    env.entities.dissolve(pos, "spark", 44); env.audio.playFx("flare_burst", pos);
    if (d < 9) { env.hud.flash("#ff9a40", 260); env.renderer.flashScreen(0.35, "#ffb060"); env.trauma((d < 5 ? 0.2 : 0.08) * juice.intensity()); }
    if (d < 5) haptic("hit");
  });
  registerFx("break_barricade", ({ m, pos, d, env }) => {
    if (/^feat:(secret|rubble)$/.test(m.text ?? "")) env.audio.world("rock_break", pos); else env.audio.playFx("break_barricade", pos);
    if (pos) env.entities.dissolve(pos, "graphite", 40); env.trauma(d < 8 ? 0.4 : 0.15);
  });
  registerFx("banked", ({ m, pos, env }) => { env.audio.playFx("banked", pos); env.hud.flash("#ffe08a", 300); haptic("pickup"); if (m.text) env.hud.notice(m.text, "good"); });
  registerFx("foreman_roar", ({ pos, env }) => {
    env.audio.playFx("foreman_roar", pos); env.roar(2.4); env.trauma(1); env.renderer.lamp.flicker(2.2); env.hud.flash("#7a1008", 600); env.renderer.flashScreen(0.5, "#601008");
    env.hud.notice("THE FOREMAN HAS ARRIVED", "warn", performance.now(), true);
  });

  // ───────── Occupant / monster fx (server already filtered by range and scare pref; the client never infers more than the message says) ─────────
  registerFx("den_tell", ({ m, pos, d, env }) => {
    if (!pos) return;
    const id = denIdAt(pos);
    if (id >= 0) env.entities.denTell(id, m.value ?? 1000);
    env.audio.playAt(pos, "creak");
    const now = performance.now();
    if (now - lastTellAt > 2500) { lastTellAt = now; if (d < 10) env.renderer.lamp.flicker(0.2); } // one lamp tick per tell sequence
  });
  registerFx("den_open", ({ m, pos, env }) => {
    lastVariant = clamp(Math.round(m.value ?? 0), 0, 3);
    if (m.text) env.entities.denOpen(m.text, lastVariant);
    else if (pos) { const id = denIdAt(pos); if (id >= 0) env.entities.denOpen(id, lastVariant); }
    env.audio.playFx("break_barricade", pos);
  });
  registerFx("jolt", ({ m, pos, env }) => {
    const scare = prefs.data.scare;
    if (scare >= 2) return; // Off: the server never sends this; belt and braces
    const v = clamp(m.value ?? 1, 0.1, 1), soft = scare === 1 || v < 0.75;
    // shake: reducedShake collapses to 25% (game.ts also scales by effects intensity)
    env.trauma(v * (prefs.data.reducedShake ? 0.25 : 1));
    if (!soft) { juice.kick(env, 8 * v, 180); juice.flash(env, 0.35 * v, "#e8e8f0"); }
    env.renderer.lamp.flicker(soft ? 0.3 : 0.6); // lamp flickerScale already zeroes this under reducedFlicker
    const a = env.audio as unknown as { jolt?: (variant: number, value: number) => void };
    if (a.jolt) a.jolt(lastVariant, v); // AudioEngine.jolt(variant, value): value is the fx intensity (0.5 = soft); the engine adds the Scares pref itself
    else { // fallback until audio.jolt lands: hush, one heavy thump, then a muffled heartbeat tail (no extra shriek)
      env.audio.duck(0.9, 0.2); env.audio.playFx("break_barricade", pos); env.audio.duck(0.55, soft ? 1.5 : 3); env.audio.heartbeat(soft ? 0.25 : 0.45);
    }
    if (m.text === "hit") env.hud.hitMarker();
  });
  registerFx("mon_death", ({ m, pos, d, env }) => {
    if (!pos || d > 40) return;
    const [arch = "", tag] = (m.text ?? "").split(":");
    const dur = env.entities.deathFx(pos, m.value ?? 0, arch, tag === "apex" ? 2 : 0);
    if (dur >= 1500) { env.renderer.lamp.flicker(0.4); env.trauma(d < 12 ? 0.3 : 0.1); }
  });
  registerFx("peek_hint", ({ pos, d, env }) => {
    if (!pos || d > 22) return;
    env.audio.playAt(pos, "creak"); env.entities.dissolve(pos, "graphite", 3);
  });
}
