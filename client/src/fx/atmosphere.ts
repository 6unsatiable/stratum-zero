import type { Renderer } from "../engine/renderer";
import type { AudioEngine } from "../engine/audio";

/**
 * Workstream B atmosphere handlers (blackout, lull/swell, steam vents, collapse strobe, floor darkness/theme).
 *
 * HOOKUP (game.ts is C's): once fx/registry.ts exists, replace the local shim below with
 *   import { registerFx, registerFrame } from "./registry";
 * (same signatures) and call `installAtmosphere(ctx)` once after Renderer/AudioEngine are created.
 * Until then game.ts can call `atmosphere.handleFx(msg)` from onFx's default branch and `atmosphere.frame(dt, s)` each frame.
 */
export interface FxMsg { kind: string; pos?: readonly [number, number, number]; value?: number; text?: string }
export type FxHandler = (m: FxMsg, ctx: AtmoCtx) => void;
export interface AtmoCtx { renderer: Renderer; audio: AudioEngine; reducedFlicker?: boolean; reducedShake?: boolean; shake?: (v: number) => void; dust?: (pos: readonly [number, number, number], n: number) => void }

// ── tiny local registry shim (mirrors C's registerFx / registerFrame) ──
const fxHandlers = new Map<string, FxHandler>();
const frameFns: Array<(dt: number, ctx: AtmoCtx, s: AtmoFrame) => void> = [];
export const registerFx = (kind: string, h: FxHandler) => { fxHandlers.set(kind, h); };
export const registerFrame = (fn: (dt: number, ctx: AtmoCtx, s: AtmoFrame) => void) => { frameFns.push(fn); };

export interface AtmoFrame { floor: number; collapse01: number; lucidity: number; lamp01?: number; theme?: { fogMul?: number; fogColor?: string; amb?: string; ambMul?: number } | null; darkness?: 0 | 1 | 2; foremanDist?: number }

let ctxRef: AtmoCtx | null = null;
let lastFloor = -1, lastTheme: unknown = undefined;

registerFx("blackout", (m, c) => {
  const sec = Math.max(0.5, Math.min(4, (m.value ?? 1500) / (m.value && m.value > 20 ? 1000 : 1)));
  c.renderer.lamp.blackout(c.reducedFlicker ? 0.8 : sec, 0.55);
  c.audio.setMuffle(0); c.audio.silence(0.85, sec + 1); // lamp-off hearing sharpens: ambience ducks, positional sfx stay
  if (!c.reducedShake) c.shake?.(0.25);
});
registerFx("lull", (_m, c) => { c.audio.silence(0.7, 5); c.audio.setMusicState({ threat: 0 }); });
registerFx("swell", (_m, c) => { c.audio.setMusicState({ threat: 0.8 }); c.renderer.lamp.flicker(0.4); });
registerFx("steam", (m, c) => { if (m.pos) { c.dust?.(m.pos, 14); c.audio.playAt(m.pos, "zap"); } });
registerFx("foreman_pass", (m, c) => { if (m.pos) c.dust?.(m.pos, 30); if (!c.reducedShake) c.shake?.(0.5); });
registerFx("shock_tick", (_m, c) => { c.audio.gasp(); });
registerFx("heard", (m, c) => { if (m.pos) c.audio.playAt(m.pos, "creak"); });

registerFrame((dt, c, s) => {
  const r = c.renderer;
  if (s.floor !== lastFloor) { lastFloor = s.floor; r.setFloor(s.floor); }
  if (s.darkness !== undefined) r.darkness = s.darkness;
  if (s.theme !== lastTheme) { lastTheme = s.theme; r.setTheme(s.theme ?? null); }
  // collapse -> red emergency strobe (eases in as the timer runs down)
  const target = s.collapse01 > 0.02 ? Math.min(1, 0.25 + s.collapse01 * 0.75) : 0;
  r.lampRed += (target - r.lampRed) * Math.min(1, dt * 2);
  if (s.lamp01 !== undefined) r.lamp.battery = s.lamp01;
  // fractured band: distant sounds drift in pan
  c.audio.setPanDrift(s.lucidity < 60 ? Math.min(1, (60 - s.lucidity) / 30) : 0);
});

export function installAtmosphere(ctx: AtmoCtx) { ctxRef = ctx; lastFloor = -1; lastTheme = undefined; }
export function handleFx(m: FxMsg): boolean { const h = fxHandlers.get(m.kind); if (!h || !ctxRef) return false; h(m, ctxRef); return true; }
export function frame(dt: number, s: AtmoFrame) { if (!ctxRef) return; for (const f of frameFns) f(dt, ctxRef, s); }
