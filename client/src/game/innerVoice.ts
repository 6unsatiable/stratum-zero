// SOUL A1: Client-side inner voice controller for Wren (owner-only, zero network messages).
// Enforces cooldown (40-70 s), no repeat per run, quiet-window gating, Scares Off/Soft/Full,
// and 50% delayed grounding line 6 s after an intrusive line.
import { BARKS, type BarkLine, type BarkReg } from "../../../shared/barks";

export type ScaresLevel = 0 | 1 | 2; // 0 = Full, 1 = Soft, 2 = Off

export interface QuietState {
  hpPct: number;        // 0..100
  down: boolean;
  lucidity: number;     // 0..100
  secSinceDamage: number;
  collapsePct: number;  // 0..1
  secSinceRoarOrBlackout: number;
  nearestHuntDist: number;
}

export function isQuietForBark(q: QuietState): boolean {
  if (q.down) return false;
  if (q.hpPct < 40) return false;
  if (q.secSinceDamage < 8) return false;
  if (q.collapsePct < 0.25) return false;
  if (q.secSinceRoarOrBlackout < 20) return false;
  if (q.nearestHuntDist < 20) return false;
  return true;
}

export function barkAllowedForScares(line: BarkLine, scares: ScaresLevel): boolean {
  if (scares === 2) return line.voice !== "intrusive"; // Off: Wren + grounding only
  if (scares === 1) return line.voice !== "intrusive"; // Soft: Wren + grounding only
  return true;
}

export class InnerVoice {
  private seen = new Set<string>();
  private nextAllowedSec = 0;
  private pendingGroundAt = -1;
  private rngState: number;

  constructor(seed = 1) {
    this.rngState = (seed ^ 0x4b415242) >>> 0;
  }

  private rnd(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  reset(seed = 1) {
    this.seen.clear();
    this.nextAllowedSec = 0;
    this.pendingGroundAt = -1;
    this.rngState = (seed ^ 0x4b415242) >>> 0;
  }

  /** Pick a bark for the current state/event, or null if gated, on cooldown, or exhausted. */
  pick(
    nowSec: number,
    quiet: QuietState,
    scares: ScaresLevel,
    ev?: string,
  ): BarkLine | null {
    // Check delayed grounding line after an intrusive thought (6 s later)
    if (this.pendingGroundAt >= 0 && nowSec >= this.pendingGroundAt) {
      this.pendingGroundAt = -1;
      if (!isQuietForBark(quiet)) return null;
      const gPool = BARKS.filter((b) => b.voice === "ground" && !b.ev && !this.seen.has(b.id));
      if (gPool.length) {
        const g = gPool[Math.floor(this.rnd() * gPool.length)]!;
        this.seen.add(g.id);
        this.nextAllowedSec = nowSec + 40 + this.rnd() * 30;
        return g;
      }
    }

    if (!isQuietForBark(quiet)) return null;
    if (nowSec < this.nextAllowedSec) return null;

    let pool: BarkLine[];
    if (ev) {
      pool = BARKS.filter((b) => b.ev === ev && barkAllowedForScares(b, scares) && !this.seen.has(b.id));
    } else {
      const reg: BarkReg = quiet.lucidity < 40 ? "frayed" : quiet.lucidity < 70 ? "shaky" : "clear";
      pool = BARKS.filter((b) => {
        if (b.ev || this.seen.has(b.id) || !barkAllowedForScares(b, scares)) return false;
        if (reg === "frayed" && scares === 0 && quiet.lucidity < 20) return b.reg === "frayed" || b.voice === "ground";
        if (reg === "frayed") return b.reg === "shaky" || b.voice === "ground";
        return b.reg === reg;
      });
    }
    if (!pool.length) return null;
    const chosen = pool[Math.floor(this.rnd() * pool.length)]!;
    this.seen.add(chosen.id);
    this.nextAllowedSec = nowSec + 40 + this.rnd() * 30;
    if (chosen.voice === "intrusive" && this.rnd() < 0.5) {
      this.pendingGroundAt = nowSec + 6;
    }
    return chosen;
  }
}
