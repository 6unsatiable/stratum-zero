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

/** Ground speed (m/s) each model's [walk, run] cycle covers at rate 1, measured from the planted feet (hand-set where coats, chains or shells hid them). */
const STRIDE: Partial<Record<ModelId, [number, number?]>> = {
  static_husk: [0.9], matron_static: [1.26], mimic: [1.4], grinning_man: [1.6, 4], spiral_hound: [1.1, 3.7], alpha_spiral: [1.24, 5.2],
  shadow_tall: [1], foreman: [1.8, 3.6], lamp_eater: [1.1], hollow_miner: [1.8], tessellate: [1.3], scrivener: [0.7], tick_heap: [1],
  weight: [0.6], shadowcaster: [1.5, 4.7], surveyor: [1.4],
};
export const RATE_MIN = 0.6, RATE_MAX = 2.4, STILL_MPS = 0.15;
const GAIT_KINDS: ReadonlySet<AnimKind> = new Set<AnimKind>(["walk", "stalk", "flee", "rush", "walk_with", "crawl"]);

/** Clip and playback rate for a travelling monster; null when `kind` is not locomotion (the normal clip rules apply). */
export function gaitFor(kind: AnimKind, id: ModelId, has: (clip: string) => boolean, speed: number): { clip: string; rate: number } | null {
  if (!GAIT_KINDS.has(kind)) return null;
  const s = STRIDE[id];
  if (!s) return null;
  if (speed < STILL_MPS) return has("idle") ? { clip: "idle", rate: 1 } : null;
  const [walk, run] = s;
  const runClip = has("run") ? "run" : has("rush") ? "rush" : null;
  const running = !!run && !!runClip && speed > Math.sqrt(walk * run);
  const clip = running ? runClip! : has(kind) ? kind : has("walk") ? "walk" : null;
  if (!clip) return null;
  return { clip, rate: Math.max(RATE_MIN, Math.min(RATE_MAX, speed / (running ? run! : walk))) };
}
