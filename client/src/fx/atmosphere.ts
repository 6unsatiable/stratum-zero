import { registerFx, registerFrame } from "./registry";
import { prefs } from "../game/prefs";

/**
 * Workstream B atmosphere handlers (blackout, lull/swell, steam vents, collapse strobe, floor darkness/theme, Whisperer chalk notes),
 * registered on C's fx registry. game.ts only calls `installAtmosphere()` once; per-frame inputs come from `env.atmo()`.
 * `lull` / `swell` arrive as director `event` messages; game.ts forwards them into the registry as synthetic fx.
 */
export interface AtmoFrame { floor: number; collapse01: number; lucidity: number; lamp01?: number; theme?: { fogMul?: number; fogColor?: string; amb?: string; ambMul?: number } | null; darkness?: 0 | 1 | 2 }

let lastFloor = -1; let lastTheme: unknown = undefined; let installed = false;
let blackoutLeft = 0; let propShiftPending = false; let forePulse = 0;
let lastLampLeft = 0;
export const isLastLampActive = (): boolean => lastLampLeft > 0;

export function resetAtmosphere() { lastFloor = -1; lastTheme = undefined; blackoutLeft = 0; propShiftPending = false; forePulse = 0; lastLampLeft = 0; }

export function installAtmosphere() {
  resetAtmosphere();
  if (installed) return; installed = true;
  const calm = () => prefs.data.reducedFlicker;
  registerFx("blackout", ({ m, pos, env }) => {
    const rawSec = Math.max(0.5, Math.min(4, (m.value ?? 1500) / (m.value && m.value > 20 ? 1000 : 1)));
    const sec = calm() ? Math.min(0.9, rawSec) : rawSec;
    blackoutLeft = sec; propShiftPending = true;
    env.renderer.lamp.blackout(sec, 0.55);
    env.audio.setMuffle(0); env.audio.silence(0.95, sec + 0.8); // real hear-only dark: ambience drops, directional sfx sharp
    env.audio.setMusicState({ powerless: true });
    if (pos) env.audio.playAt(pos, "zap");
    env.trauma(prefs.data.reducedShake ? 0 : 0.25);
  });
  registerFx("lull", ({ env }) => { env.audio.silence(0.7, 5); env.audio.setMusicState({ threat: 0 }); });
  registerFx("hush" as never, ({ m, env }) => { env.audio.dropout((m.value ?? 6000) / 1000); });
  registerFx("swell", ({ env }) => { env.audio.setMusicState({ threat: 0.8 }); if (!calm()) env.renderer.lamp.flicker(0.4); });
  registerFx("steam", ({ m, pos, env }) => { if (pos) { env.entities.dissolve(pos, "chalk", 14); env.audio.playAt(pos, "zap"); } void m; });
  registerFx("foreman_pass", ({ pos, env }) => {
    if (pos) { env.entities.dissolve(pos, "graphite", 30); env.audio.playAt(pos, "thud"); }
    if (!prefs.data.reducedShake) env.trauma(0.55);
    if (!calm()) env.renderer.lamp.flicker(0.5);
  });
  registerFx("shock_tick", ({ env }) => { env.audio.gasp(); });
  registerFx("heard", ({ m, pos, d, env }) => {
    if (!pos) return;
    env.audio.playAt(pos, "creak");
    if (m.text === "skitter" && d < 22) env.entities.dissolve([pos[0], pos[1], pos[2]], "graphite", 3); // grit falls from where it hangs
  });
  // Whisperer (A's owner-only fx) -> chalk scratches converging on the player + ink creeping in from the screen edge (B's renderer)
  registerFx("chalk_note", ({ m, pos, env }) => { if (pos) env.entities.chalkNote(pos, m.value ?? 1); });

  // S21 + S23: Chalk social & Collapse chase FX (respect Scares Soft/Off, reducedFlicker, reducedShake)
  registerFx("chalk_mark", ({ pos, env }) => {
    if (!pos) return;
    env.entities.dissolve(pos, "chalk", 6);
    env.audio.playAt(pos, "creak");
  });
  registerFx("chalk_dissolve", ({ pos, env }) => {
    if (!pos) return;
    env.entities.dissolve(pos, "chalk", 18);
    env.audio.playAt(pos, "creak");
  });
  // wave 2: Scrivener ink rings + Tessellate shutter. The in-entity tell sounds come from audio/enemies.ts; these are the discrete beats.
  registerFx("ink_ring", ({ m, pos, env }) => {
    if (!pos) return;
    if (m.text === "write") env.audio.enemy("scrivener", "alert", pos);
    else if (m.text === "close") { env.entities.dissolve(pos, "graphite", 14); env.audio.playAt(pos, "thud"); }
    else if (m.text === "burn") { env.entities.dissolve(pos, "spark", 8); env.audio.playAt(pos, "zap"); }
  });
  // SOUND HOOK for the wave 3 enemies (and any later discrete beat): m.text = "<archetype>:<event>".
  // tick_heap: rear leap latch click off | weight: creak land crush roll climb | shadowcaster: aim expose rush break lost | surveyor: line align thrust
  registerFx("cue", ({ m, pos, env }) => {
    if (!pos) return;
    const [arch = "", ev = ""] = (m.text ?? "").split(":");
    const tell = ev === "rear" || ev === "creak" || ev === "aim" || ev === "click" || ev === "line" || ev === "align";
    const quiet = ev === "climb" || ev === "roll" || ev === "off" || ev === "lost"; // letting go or backing off: not a strike
    env.audio.enemy(arch, tell ? "alert" : quiet ? "idle" : "attack", pos);
    if (ev === "creak" || ev === "land") env.entities.dissolve([pos[0], ev === "creak" ? 2.4 : 0.2, pos[2]], "graphite", ev === "land" ? 16 : 10);
    if (ev === "break") env.entities.dissolve([pos[0], 1.7, pos[2]], "spark", 10);
  });
  registerFx("shutter", ({ m, pos, env }) => {
    if (!pos) return;
    if (m.text === "unfold") env.audio.enemy("tessellate", "alert", pos);
    else if (m.text === "snap") { env.entities.dissolve(pos, "graphite", 10); env.audio.playAt(pos, "thud"); }
  });
  // Dead-miner role: a teammate who is down or dead reaches you weakly. Private to you; no ids. Calm modes skip the flicker.
  registerFx("haunt_flicker", ({ env }) => { if (!calm()) env.renderer.lamp.flicker(0.4); });
  registerFx("haunt_knock", ({ pos, env }) => { if (pos) env.audio.playAt(pos, "creak"); });
  registerFx("lamp_pop", ({ pos, d, env }) => {
    if (pos) {
      env.entities.dissolve(pos, "spark", 12);
      env.audio.playAt(pos, "zap");
    }
    if (!calm() && d < 22) env.renderer.lamp.flicker(0.35);
    if (!prefs.data.reducedShake && d < 12) env.trauma(0.16);
  });
  registerFx("last_lamp", ({ m, env }) => {
    const end = m.text === "end";
    if (end) {
      lastLampLeft = 0;
      env.audio.setMusicState({ powerless: false });
      env.audio.setMuffle(0);
      return;
    }
    const durSec = Math.max(4, Math.min(40, (m.value ?? 25_000) / 1000));
    lastLampLeft = durSec;
    const scare = prefs.data.scare;
    if (!calm()) env.renderer.lamp.blackout(Math.min(2.2, durSec * 0.08), 0.35);
    env.audio.setMusicState({ powerless: true });
    if (scare === 0) {
      env.audio.setMuffle(0.35);
      env.audio.heartbeat(0.55);
    } else if (scare === 1) {
      env.audio.heartbeat(0.25); // gentler on Soft
    }
    // Scares Off (2): no intrusive audio drone or heartbeat
  });
  registerFx("cave_arm", ({ pos, d, env }) => {
    if (pos) {
      env.entities.dissolve(pos, "graphite", 16);
      env.audio.playAt(pos, "thud");
    }
    if (!prefs.data.reducedShake && d < 18) env.trauma(0.22);
  });

  registerFrame((env, dt) => {
    const s = env.atmo(), r = env.renderer;
    if (s.floor !== lastFloor) { lastFloor = s.floor; r.setFloor(s.floor); }
    if (s.darkness !== undefined) r.darkness = s.darkness;
    if (s.theme !== lastTheme) { lastTheme = s.theme; r.setTheme(s.theme ?? null); }
    // B14: during blackout, play an unseen spatialized prop shift in the dark and restore powerless state at end
    if (blackoutLeft > 0) {
      blackoutLeft = Math.max(0, blackoutLeft - dt);
      if (propShiftPending && blackoutLeft < 0.75) {
        propShiftPending = false;
        const pose = (env as { playerPose?: () => { x: number; z: number; yaw: number } }).playerPose?.();
        const px = pose?.x ?? 0, pz = pose?.z ?? 0;
        const a = (pose?.yaw ?? 0) + Math.PI * 0.65;
        const sp: [number, number, number] = [px - Math.sin(a) * 4.5, 0.4, pz - Math.cos(a) * 4.5];
        env.audio.playAt(sp, "creak");
        env.entities.dissolve(sp, "graphite", 6);
      }
      if (blackoutLeft === 0) env.audio.setMusicState({ powerless: false });
    }
    if (lastLampLeft > 0) {
      lastLampLeft = Math.max(0, lastLampLeft - dt);
      if (lastLampLeft === 0) {
        env.audio.setMusicState({ powerless: false });
        env.audio.setMuffle(0);
      }
    }
    // B15: Foreman proximity telegraph (dust, lamp buzz/flicker, subtle tremor scaled by distance)
    const fd = env.audio.foremanDistance;
    if (fd < 36) {
      const k = Math.max(0, Math.min(1, 1 - fd / 36));
      forePulse -= dt;
      if (forePulse <= 0) {
        forePulse = 0.65 - k * 0.4;
        const pose = (env as { playerPose?: () => { x: number; z: number; yaw: number } }).playerPose?.();
        if (pose) env.entities.dissolve([pose.x, 2.7, pose.z], "graphite", Math.max(2, Math.round(k * 8)));
        if (!calm() && k > 0.2) r.lamp.flicker(0.18 + k * 0.25);
        if (!prefs.data.reducedShake && k > 0.15) env.trauma(k * 0.22);
      }
    } else forePulse = 0;
    // collapse -> red emergency strobe (eases in as the timer runs down)
    const target = s.collapse01 > 0.02 ? Math.min(1, 0.25 + s.collapse01 * 0.75) : 0;
    r.lampRed += (target - r.lampRed) * Math.min(1, dt * 2);
    if (s.lamp01 !== undefined) r.lamp.battery = s.lamp01;
    r.rollScale = prefs.data.reducedShake ? 0 : 1; // fractured-band camera sway (applied in game.updateCamera)
    // fractured band: distant sounds drift in pan
    env.audio.setPanDrift(s.lucidity < 60 ? Math.min(1, (60 - s.lucidity) / 30) : 0);
  });
}
