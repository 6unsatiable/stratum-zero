import { INTERP_DELAY_MS, type Vec3 } from "@stratum/shared";

/**
 * Snapshot interpolation. Push each snapshot's array of states (keyed by id); sample() returns the
 * states as they were `delayMs` ago, linearly interpolated (yaw/pitch use shortest arc). Times are the server's (ServerClock).
 * If the buffer runs dry, movement carries on for at most COAST_MS and then holds.
 *
 *   const remote = new Interpolator<RemotePlayer>();
 *   remote.push(snapshot.players);              // on every snapshot
 *   for (const p of remote.sample()) draw(p)    // every frame
 */
export interface Interpolatable { id: string; pos: Vec3; yaw: number; pitch?: number }

interface Sample<T> { t: number; v: T }

/** how long a mover keeps going on its last heading when the next snapshot is late */
const COAST_MS = 100;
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
  private latest = -Infinity;

  constructor(private now: () => number = () => performance.now()) {}

  push(states: readonly T[], t = this.now()) {
    if (t < this.latest - 1000) this.clear(); // the timeline restarted
    this.latest = t;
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
  clear() { this.buf.clear(); this.lastSeen.clear(); this.latest = -Infinity; }

  /** Interpolated states at (now - delay). Entities with no data for this timestamp are held at their last state. */
  sample(t = this.now()): T[] {
    const target = t - this.delayMs;
    const out: T[] = [];
    for (const [id, b] of this.buf) {
      // judged against the newest snapshot, not the clock: a stalled connection must not empty the screen
      if ((this.lastSeen.get(id) ?? 0) < this.latest - this.retainMs) continue;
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
    const last = b[b.length - 1]!, prev = b[b.length - 2]!, span = last.t - prev.t;
    const dx = last.v.pos[0] - prev.v.pos[0], dz = last.v.pos[2] - prev.v.pos[2];
    if (span <= 0 || Math.hypot(dx, dz) > span * 0.012) return last.v; // over 12 m/s is a teleport, not a heading
    const k = Math.min(target - last.t, COAST_MS) / span;
    return { ...last.v, pos: [last.v.pos[0] + dx * k, last.v.pos[1], last.v.pos[2] + dz * k] };
  }
}
