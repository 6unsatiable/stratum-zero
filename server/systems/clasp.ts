import { TICK_MS } from "@stratum/shared";

/** Clasp hands: 40 s cooldown per PAIR, a 60 s verified ring (game clock, so a pause never burns it) and the per-viewer handprint flag. */
export const CLASP_COOLDOWN_MS = 40_000;
export const CLASP_RING_MS = 60_000;

export class ClaspRing {
  private readonly cd = new Map<string, number>();
  private readonly ring = new Map<string, number>();
  private key(a: string, b: string): string { return a < b ? `${a}|${b}` : `${b}|${a}`; }
  ready(a: string, b: string, tick: number): boolean { return tick >= (this.cd.get(this.key(a, b)) ?? 0); }
  /** Start the pair's cooldown (ticks) and ring (ends at gameNow + 60 s). */
  start(a: string, b: string, tick: number, gameNow: number): number {
    this.cd.set(this.key(a, b), tick + Math.ceil(CLASP_COOLDOWN_MS / TICK_MS));
    const until = gameNow + CLASP_RING_MS;
    this.ring.set(this.key(a, b), until);
    return until;
  }
  /** Is `other` a clasp-verified mate of `viewer` right now? Pair-specific, so only the two who clasped ever see the handprint. */
  handprint(viewer: string, other: string, gameNow: number): boolean { return gameNow < (this.ring.get(this.key(viewer, other)) ?? 0); }
  clear(): void { this.cd.clear(); this.ring.clear(); }
}
