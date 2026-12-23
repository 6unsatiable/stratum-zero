import type { AnimKind } from "./monsterAnim";
import type { ModelId } from "./monsterModelPlan";

/**
 * How a monster mesh moves between the server's 20 Hz states (pure, unit-tested): it turns at a limited rate instead of snapping, and its legs cycle
 * at the speed it really covers ground, so feet do not slide. Visual only: the server's yaw still decides strikes and backstabs.
 */
export interface Motion { x: number; z: number; yaw: number; speed: number }

/** rad/s. Attacks turn faster so the body is lined up with the blow before it lands. */
export const TURN_RATE = 7, TURN_RATE_ATTACK = 16;
const SPEED_TAU = 0.12, TELEPORT_M = 2;

export const newMotion = (x: number, z: number, yaw: number): Motion => ({ x, z, yaw, speed: 0 });

export function stepMotion(m: Motion, x: number, z: number, yaw: number, dt: number, kind: AnimKind): Motion {
  if (!(dt > 0)) return m;
  const moved = Math.hypot(x - m.x, z - m.z);
  if (moved > TELEPORT_M) { m.yaw = yaw; m.speed = 0; }
  else {
    m.speed += (moved / dt - m.speed) * Math.min(1, dt / SPEED_TAU);
    let d = (yaw - m.yaw) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
    const max = (kind === "tell" || kind === "strike" || kind === "jolt" ? TURN_RATE_ATTACK : TURN_RATE) * dt;
    m.yaw += Math.max(-max, Math.min(max, d));
  }
  m.x = x; m.z = z;
  return m;
}

/**
 * Body posture laid over the model's own clip, so a chase, a wind-up and a blow read from the silhouette alone.
 * pitch is radians about the feet, + = toward its front; roll is sideways; hop is metres; squash multiplies height.
 */
export interface Posture { pitch: number; roll: number; hop: number; squash: number }
/** How far each upright body folds (1 = full). Anything not listed (spiders, hounds, the flat and ceiling things) keeps its own shape. */
const LEAN: Partial<Record<ModelId, number>> = {
  static_husk: 1, matron_static: 0.8, grinning_man: 0.8, shadow_tall: 1, foreman: 0.6, hollow_miner: 1.2, scrivener: 1, shadowcaster: 1, surveyor: 0.6, lamp_eater: 0.6,
};
const HUNT_KINDS: ReadonlySet<AnimKind> = new Set<AnimKind>(["walk", "stalk", "rush", "walk_with"]);
export function postureFor(id: ModelId, kind: AnimKind, tMs: number, durMs: number, speed: number, time: number): Posture {
  const p: Posture = { pitch: 0, roll: 0, hop: 0, squash: 1 };
  if (id === "tick_heap" && speed >= STILL_MPS && (kind === "walk" || kind === "idle")) { // a heap with no feet to watch: it lurches
    const s = Math.abs(Math.sin(time * 9));
    p.hop = s * 0.09; p.squash = 0.86 + s * 0.24; p.roll = Math.sin(time * 4.5) * 0.14;
    return p;
  }
  const k = LEAN[id];
  if (!k) return p;
  if (HUNT_KINDS.has(kind) && speed > 2) { // hunting: head first, with a hitch in it
    const run = Math.min(1, (speed - 2) / 2.5);
    p.pitch = (0.34 * run + (Math.sin(time * 11) > 0.6 ? 0.07 : 0)) * k;
    p.roll = (Math.sin(time * 6.3) > 0 ? 0.05 : -0.05) * run * k;
  } else if (kind === "tell") { // draws back, further the closer the blow is
    const e = Math.max(0, Math.min(1, tMs / Math.max(1, durMs)));
    p.pitch = -0.28 * e * k; p.squash = 1 + 0.08 * e; p.roll = Math.sin(time * 43) * 0.035 * e * e * k;
  } else if (kind === "strike") { // and throws itself at you
    const e = Math.max(0, Math.min(1, tMs / 90));
    p.pitch = (-0.28 + 0.8 * e) * k; p.squash = 1.08 - 0.12 * e;
  }
  return p;
}

/**
 * Ground speed (m/s) each model's [walk, run] cycle covers at rate 1: how fast its low (planted) feet travel backwards in the glb. Re-measure
 * if a clip changes. Boosted models (below) are measured after the boost. The Grinner and Tick Heap show no feet (coat, shells), so theirs are set by eye.
 */
const STRIDE: Partial<Record<ModelId, [number, number?]>> = {
  static_husk: [0.87], matron_static: [1.22], mimic: [0.86], grinning_man: [1.6, 4], spiral_hound: [0.9, 3.1], alpha_spiral: [1.23, 4.37],
  shadow_tall: [0.98], foreman: [1, 2.27], lamp_eater: [0.89], hollow_miner: [1.87], tessellate: [1.07], scrivener: [0.6], tick_heap: [1],
  weight: [0.3], shadowcaster: [1.18, 4.7], surveyor: [1.17],
};
/** Short-legged cycles that could not keep up otherwise: the upper legs swing (or slide) this much wider, which lengthens the stride. */
export const STRIDE_BOOST: Partial<Record<ModelId, number>> = { mimic: 1.5, lamp_eater: 1.7, surveyor: 1.7 };
export const isUpperLegTrack = (track: string) => /^(thigh_\w+|leg_\w+_upper(_\w+)?)\.quaternion$/.test(track);
/** The Surveyor's legs are sliding rods: their stride is a translation, not a swing. */
export const isLegSlideTrack = (track: string) => /^thigh_\w+\.position$/.test(track);
export function widenSlide(values: Float32Array | number[], k: number): void {
  for (let j = 0; j < 3; j++) {
    let mean = 0;
    for (let i = j; i < values.length; i += 3) mean += values[i]! / (values.length / 3);
    for (let i = j; i < values.length; i += 3) values[i] = mean + (values[i]! - mean) * k;
  }
}

/** Scale a quaternion track's swing about its average pose by `k` (in place). */
export function widenSwing(values: Float32Array | number[], k: number): void {
  const n = values.length / 4, mean = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const sign = [0, 1, 2, 3].reduce((d, j) => d + values[i * 4 + j]! * values[j]!, 0) < 0 ? -1 : 1;
    for (let j = 0; j < 4; j++) mean[j]! += sign * values[i * 4 + j]!;
  }
  const len = Math.hypot(...mean) || 1;
  const [ax, ay, az, aw] = mean.map((v) => v / len) as [number, number, number, number];
  for (let i = 0; i < n; i++) {
    const [x, y, z, w] = [values[i * 4]!, values[i * 4 + 1]!, values[i * 4 + 2]!, values[i * 4 + 3]!];
    // d = mean^-1 * q, scaled in angle, then q' = mean * d
    let dx = aw * x - ax * w - ay * z + az * y, dy = aw * y + ax * z - ay * w - az * x, dz = aw * z - ax * y + ay * x - az * w, dw = aw * w + ax * x + ay * y + az * z;
    if (dw < 0) { dx = -dx; dy = -dy; dz = -dz; dw = -dw; }
    const sin = Math.hypot(dx, dy, dz);
    if (sin < 1e-6) continue;
    const half = Math.atan2(sin, dw) * k, m = Math.sin(half) / sin;
    dx *= m; dy *= m; dz *= m; dw = Math.cos(half);
    values[i * 4] = aw * dx + ax * dw + ay * dz - az * dy;
    values[i * 4 + 1] = aw * dy - ax * dz + ay * dw + az * dx;
    values[i * 4 + 2] = aw * dz + ax * dy - ay * dx + az * dw;
    values[i * 4 + 3] = aw * dw - ax * dx - ay * dy - az * dz;
  }
}
export const RATE_MIN = 0.6, RATE_MAX = 3.2, SPIDER_RATE_MAX = 4.5, STILL_MPS = 0.15;
const GAIT_KINDS: ReadonlySet<AnimKind> = new Set<AnimKind>(["walk", "stalk", "flee", "rush", "walk_with", "crawl"]);

/** Clip and playback rate for a travelling monster; null when `kind` is not locomotion (the normal clip rules apply). */
export function gaitFor(kind: AnimKind, id: ModelId, has: (clip: string) => boolean, speed: number): { clip: string; rate: number } | null {
  // the Scrivener's writing gesture is also how it shuffles about: moving, its legs have to walk
  if (!GAIT_KINDS.has(kind) && !(kind === "write_wall" && speed >= STILL_MPS)) return null;
  const s = STRIDE[id];
  if (!s) return null;
  if (speed < STILL_MPS) return has("idle") ? { clip: "idle", rate: 1 } : null;
  const [walk, run] = s;
  const runClip = has("run") ? "run" : has("rush") ? "rush" : null;
  const running = !!run && !!runClip && speed > Math.sqrt(walk * run);
  const clip = running ? runClip! : has(kind) && kind !== "write_wall" ? kind : has("walk") ? "walk" : null;
  if (!clip) return null;
  return { clip, rate: Math.max(RATE_MIN, Math.min(id === "mimic" ? SPIDER_RATE_MAX : RATE_MAX, speed / (running ? run! : walk))) };
}
