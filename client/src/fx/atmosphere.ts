import { registerFx, registerFrame } from "./registry";
import { prefs } from "../game/prefs";

/**
 * Workstream B atmosphere handlers (blackout, lull/swell, steam vents, collapse strobe, floor darkness/theme, Whisperer chalk notes),
 * registered on C's fx registry. game.ts only calls `installAtmosphere()` once; per-frame inputs come from `env.atmo()`.
 * `lull` / `swell` arrive as director `event` messages; game.ts forwards them into the registry as synthetic fx.
 */
export interface AtmoFrame { floor: number; collapse01: number; lucidity: number; lamp01?: number; theme?: { fogMul?: number; fogColor?: string; amb?: string; ambMul?: number } | null; darkness?: 0 | 1 | 2 }

let lastFloor = -1; let lastTheme: unknown = undefined; let installed = false;

export function installAtmosphere() {
  lastFloor = -1; lastTheme = undefined;
  if (installed) return; installed = true;
  const calm = () => prefs.data.reducedFlicker;
  registerFx("blackout", ({ m, env }) => {
    const sec = Math.max(0.5, Math.min(4, (m.value ?? 1500) / (m.value && m.value > 20 ? 1000 : 1)));
    env.renderer.lamp.blackout(calm() ? 0.8 : sec, 0.55);
    env.audio.setMuffle(0); env.audio.silence(0.85, sec + 1); // lamp-off hearing sharpens: ambience ducks, positional sfx stay
    env.trauma(0.25);
  });
  registerFx("lull", ({ env }) => { env.audio.silence(0.7, 5); env.audio.setMusicState({ threat: 0 }); });
  registerFx("swell", ({ env }) => { env.audio.setMusicState({ threat: 0.8 }); if (!calm()) env.renderer.lamp.flicker(0.4); });
  registerFx("steam", ({ m, pos, env }) => { if (pos) { env.entities.dissolve(pos, "chalk", 14); env.audio.playAt(pos, "zap"); } void m; });
  registerFx("foreman_pass", ({ pos, env }) => { if (pos) env.entities.dissolve(pos, "graphite", 30); env.trauma(0.5); });
  registerFx("shock_tick", ({ env }) => { env.audio.gasp(); });
  registerFx("heard", ({ m, pos, d, env }) => {
    if (!pos) return;
    env.audio.playAt(pos, "creak");
    if (m.text === "skitter" && d < 22) env.entities.dissolve([pos[0], pos[1], pos[2]], "graphite", 3); // grit falls from where it hangs
  });
  // Whisperer (A's owner-only fx) -> chalk scratches converging on the player + ink creeping in from the screen edge (B's renderer)
  registerFx("chalk_note", ({ m, pos, env }) => { if (pos) env.entities.chalkNote(pos, m.value ?? 1); });

  registerFrame((env, dt) => {
    const s = env.atmo(), r = env.renderer;
    if (s.floor !== lastFloor) { lastFloor = s.floor; r.setFloor(s.floor); }
    if (s.darkness !== undefined) r.darkness = s.darkness;
    if (s.theme !== lastTheme) { lastTheme = s.theme; r.setTheme(s.theme ?? null); }
    // collapse -> red emergency strobe (eases in as the timer runs down)
    const target = s.collapse01 > 0.02 ? Math.min(1, 0.25 + s.collapse01 * 0.75) : 0;
    r.lampRed += (target - r.lampRed) * Math.min(1, dt * 2);
    if (s.lamp01 !== undefined) r.lamp.battery = s.lamp01;
    r.rollScale = prefs.data.reducedShake ? 0 : 1; // fractured-band camera sway (applied in game.updateCamera)
    // fractured band: distant sounds drift in pan
    env.audio.setPanDrift(s.lucidity < 60 ? Math.min(1, (60 - s.lucidity) / 30) : 0);
  });
}
