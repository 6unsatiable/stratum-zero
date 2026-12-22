import { TICK_MS } from "@stratum/shared";

/**
 * Times snapshots by the server tick that made them instead of by when they arrived, so jitter and a stalled connection (TCP holds
 * everything behind a lost packet, then delivers it in one burst) no longer turn into monsters that freeze and then jump.
 * The fastest delivery seen lately is the zero point; `delayMs` is how far behind it the world is drawn, and grows with jitter.
 */
export const MIN_DELAY_MS = 100, MAX_DELAY_MS = 300;
const WINDOW_MS = 8000;

export class ServerClock {
  delayMs = MIN_DELAY_MS;
  private seen: Array<{ at: number; off: number }> = [];
  private off: number | null = null;
  private lastTick = -1;

  reset() { this.seen.length = 0; this.off = null; this.lastTick = -1; this.delayMs = MIN_DELAY_MS; }

  /** Call for every snapshot with the local (pause-frozen) clock; returns the snapshot's time on the server's timeline. */
  observe(tick: number, now: number): number {
    if (tick < this.lastTick) this.reset(); // a new room or a restarted server counts from zero again
    this.lastTick = tick;
    const t = tick * TICK_MS, sample = now - t;
    this.seen.push({ at: now, off: sample });
    while (this.seen.length > 1 && (this.seen[0]!.at < now - WINDOW_MS || this.seen.length > 200)) this.seen.shift();
    let best = Infinity;
    for (const s of this.seen) best = Math.min(best, s.off);
    // ease toward the best offset so the picture never steps; a large change (long stall, clock jump) is taken at once
    this.off = this.off === null || Math.abs(best - this.off) > 500 ? best : this.off + Math.max(-4, Math.min(4, best - this.off));
    const late = this.seen.map((s) => s.off - best).sort((a, b) => a - b)[Math.floor((this.seen.length - 1) * 0.95)]!;
    const want = Math.max(MIN_DELAY_MS, Math.min(MAX_DELAY_MS, 70 + late));
    this.delayMs += Math.max(-1, Math.min(8, want - this.delayMs)); // open the buffer quickly, close it slowly
    return t;
  }

  /** The server timeline as it stands at local time `local` (what the interpolators sample against). */
  now(local: number): number { return this.off === null ? local : local - this.off; }

  /** The server tick of the world currently on screen: sent with input so the server can judge a swing by what you saw. */
  seenTick(local: number): number | undefined { return this.off === null ? undefined : Math.max(0, Math.round((local - this.off - this.delayMs) / TICK_MS)); }
}
