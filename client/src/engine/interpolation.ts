import { INTERP_DELAY_MS, type Vec3 } from "@stratum/shared";

/**
 * Snapshot interpolation. Push each snapshot's array of states (keyed by id); sample() returns the
 * states as they were INTERP_DELAY_MS (100ms) ago, linearly interpolated (yaw/pitch use shortest arc).
 * Extrapolation is clamped: if the buffer runs dry the last known state is held.
 *
 *   const remote = new Interpolator<RemotePlayer>();
 *   remote.push(snapshot.players);              // on every snapshot
 *   for (const p of remote.sample()) draw(p)    // every frame
 */
export interface Interpolatable { id: string; pos: Vec3; yaw: number; pitch?: number }

interface Sample<T> { t: number; v: T }

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpAngle = (a: number, b: number, k: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
};

export class Interpolator<T extends Interpolatable> {
  private buf = new Map<string, Sample<T>[]>();
  /** ids absent for longer than this (ms) are dropped */
  retainMs = 600;
  delayMs = INTERP_DELAY_MS;
  /** discontinuity threshold (metres): larger jumps are snapped, not blended (teleports / elevator) */
  snapDistance = 8;
  private lastSeen = new Map<string, number>();

  constructor(private now: () => number = () => performance.now()) {}

  push(states: readonly T[], t = this.now()) {
    for (const s of states) {
      let b = this.buf.get(s.id);
      if (!b) { b = []; this.buf.set(s.id, b); }
      b.push({ t, v: s });
      if (b.length > 16) b.shift();
      this.lastSeen.set(s.id, t);
    }
    for (const [id, seen] of this.lastSeen) {
      if (t - seen > this.retainMs) { this.buf.delete(id); this.lastSeen.delete(id); }
    }
  }

  /** Remove everything (floor change). */
  clear() { this.buf.clear(); this.lastSeen.clear(); }

  /** Interpolated states at (now - delay). Entities with no data for this timestamp are held at their last state. */
  sample(t = this.now()): T[] {
    const target = t - this.delayMs;
    const out: T[] = [];
    for (const [id, b] of this.buf) {
      if ((this.lastSeen.get(id) ?? 0) < t - this.retainMs) continue;
      out.push(this.sampleOne(b, target));
    }
    return out;
  }

  get(id: string, t = this.now()): T | undefined {
    const b = this.buf.get(id);
    return b ? this.sampleOne(b, t - this.delayMs) : undefined;
  }

  private sampleOne(b: Sample<T>[], target: number): T {
    if (b.length === 1 || target <= b[0]!.t) return b[0]!.v;
    for (let i = b.length - 1; i > 0; i--) {
      const a = b[i - 1]!, c = b[i]!;
      if (target >= a.t && target <= c.t) {
        const k = (target - a.t) / Math.max(1, c.t - a.t);
        const d = Math.hypot(c.v.pos[0] - a.v.pos[0], c.v.pos[2] - a.v.pos[2]);
        if (d > this.snapDistance) return k < 0.5 ? a.v : c.v;
        const out: T = { ...c.v, pos: [lerp(a.v.pos[0], c.v.pos[0], k), lerp(a.v.pos[1], c.v.pos[1], k), lerp(a.v.pos[2], c.v.pos[2], k)], yaw: lerpAngle(a.v.yaw, c.v.yaw, k) };
        if (a.v.pitch !== undefined && c.v.pitch !== undefined) out.pitch = lerp(a.v.pitch, c.v.pitch, k);
        return out;
      }
    }
    return b[b.length - 1]!.v;
  }
}
