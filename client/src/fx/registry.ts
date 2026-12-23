import type { ServerMsg, Vec3, PingKind } from "@stratum/shared";
import type { Hud } from "../ui/hud";
import type { AudioEngine } from "../engine/audio";
import type { Renderer } from "../engine/renderer";
import type { EntityRenderer } from "../world/entityVisuals";
import type { AtmoFrame } from "./atmosphere";

export type FxMsg = Extract<ServerMsg, { t: "fx" }>;

/** What fx handlers may touch. game.ts builds one and passes it in; handlers never import game.ts. */
export interface FxEnv {
  hud: Hud; audio: AudioEngine; renderer: Renderer; entities: EntityRenderer;
  /** camera trauma 0..1 (squared into shake amplitude, scaled by reducedShake/effects intensity) */
  trauma(n: number): void;
  /** foreman roar window (seconds) */
  roar(sec: number): void;
  /** knock the view: pitch (radians, + is up) and roll; settles by itself, the aim does not move */
  jolt?(pitch: number, roll: number): void;
  /** world point to CSS px inside the HUD box; null if behind camera */
  project(p: Vec3): [number, number] | null;
  /** true when the local player swung / fired within the last ~0.5s */
  recentOwnAction(): boolean;
  /** ping marker helper */
  addPing(who: string, pos: Vec3, kind: PingKind): void;
  noteDissolve(): void;
  /** nearest living player to a drop point (the dropper), hand-height origin for the toss arc */
  tossOrigin(at: Vec3): Vec3 | null;
  /** animate the teammate standing at (or just behind) `at` (optional in tests) */
  playerAct?(at: Vec3, kind: "swing" | "fire"): void;
  /** true once when this blow's thud already played on contact (game/swingPredict.ts) */
  guessedHit?(pos: Vec3): boolean;
  /** the item in the local player's hand, for how their own blows sound (optional in tests) */
  ownWeapon?(): string;
  /** the server says your charged swing was broken */
  dropCharge?(): void;
  /** the server says your nail gun jammed */
  nailJam?(): void;
  /** first-person viewmodel animation trigger (hurt / swing / ...) */
  viewTrigger(name: string): void;
  /** per-frame inputs for the atmosphere layer (floor, collapse, lucidity, lamp battery, theme) */
  atmo(): AtmoFrame;
  /** local player world XZ + yaw (optional in tests; used for directional damage arcs) */
  playerPose?(): { x: number; z: number; yaw: number };
}
export interface FxCtx { m: FxMsg; pos: Vec3 | undefined; d: number; env: FxEnv }
export type FxHandler = (c: FxCtx) => void;
export type FrameFn = (env: FxEnv, dt: number) => void;

const handlers = new Map<string, FxHandler[]>();
const frames: FrameFn[] = [];

/** Register a handler for an fx kind. Multiple handlers per kind all run, in registration order. */
export function registerFx(kind: string, h: FxHandler): void {
  const l = handlers.get(kind); if (l) l.push(h); else handlers.set(kind, [h]);
}
/** Register a per-frame hook (runs every run-mode frame with the visual dt). */
export function registerFrame(fn: FrameFn): void { frames.push(fn); }

/** Dispatch; returns true if any handler existed. Handler errors are isolated so one bad effect can't kill the rest. */
export function dispatchFx(m: FxMsg, env: FxEnv, d: number): boolean {
  const l = handlers.get(m.kind) ?? handlers.get(m.kind.split(":")[0]!);
  if (!l) return false;
  const c: FxCtx = { m, pos: m.pos, d, env };
  for (const h of l) { try { h(c); } catch (e) { console.error("fx handler", m.kind, e); } }
  return true;
}
export function runFrameHooks(env: FxEnv, dt: number): void {
  for (const f of frames) { try { f(env, dt); } catch (e) { console.error("fx frame", e); } }
}
