/**
 * Light aim assist for touch and gamepad, and "what am I looking at" for typed pings. Pure (no DOM, no three).
 * Callers pass every enemy the client can see, private ones included: assist that skipped hallucinations would
 * give them away.
 */
export interface AimTarget { x: number; z: number }
export interface Aimed<T> { target: T; dist: number; /** signed yaw from where you look to the target */ off: number }

export const ASSIST_RANGE = 11;
export const ASSIST_CONE = 0.17; // ~10 degrees
export const ASSIST_FRICTION = 0.62;
const ASSIST_PULL = 1.1; // rad/s while the attack is held
const ASSIST_SNAP = 0.07; // one-off nudge on the press (~4 degrees)

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The target nearest the centre of view within `cone` radians and `range` metres. */
export function pickAimed<T extends AimTarget>(yaw: number, px: number, pz: number, targets: readonly T[], cone: number, range: number, visible: (t: T) => boolean = () => true): Aimed<T> | null {
  let best: Aimed<T> | null = null;
  for (const t of targets) {
    const dx = t.x - px, dz = t.z - pz, dist = Math.hypot(dx, dz);
    if (dist < 0.5 || dist > range) continue;
    const off = wrap(Math.atan2(-dx, -dz) - yaw);
    if (Math.abs(off) > cone || (best && Math.abs(off) >= Math.abs(best.off)) || !visible(t)) continue;
    best = { target: t, dist, off };
  }
  return best;
}

/** Returns the yaw change to apply this frame instead of the raw `lookDelta`. */
export function assistYaw(off: number, lookDelta: number, press: boolean, held: boolean, dt: number): number {
  const pullMax = press ? ASSIST_SNAP : held ? ASSIST_PULL * dt : 0;
  const look = lookDelta * ASSIST_FRICTION;
  const rest = wrap(off - look);
  return look + Math.sign(rest) * Math.min(Math.abs(rest), pullMax);
}
