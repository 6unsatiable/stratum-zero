/**
 * NEXT_WORK E: Dead-miner spectate / ghost haunt cooldown & label helper.
 * Mirrors the server's 20 s haunt cooldown so dead players get immediate countdown feedback
 * and downed players (watchingWhileDown) don't see unavailable ghost actions.
 */

export const HAUNT_COOLDOWN_MS = 20_000;
export type HauntKind = "flicker" | "knock";
export type SpectatePlayerState = "alive" | "down" | "dead";

export class HauntCooldown {
  private nextAt = 0;

  /** Only dead miners outside cooldown may trigger a ghost nudge. */
  canHaunt(state: SpectatePlayerState, nowMs: number): boolean {
    return state === "dead" && nowMs >= this.nextAt;
  }

  /** Whole seconds left on cooldown (0 when ready). */
  remainingSec(nowMs: number): number {
    return Math.ceil(Math.max(0, this.nextAt - nowMs) / 1000);
  }

  /** Attempt to consume the haunt cooldown. Returns true if allowed. */
  trigger(state: SpectatePlayerState, nowMs: number): boolean {
    if (!this.canHaunt(state, nowMs)) return false;
    this.nextAt = nowMs + HAUNT_COOLDOWN_MS;
    return true;
  }

  /** Button label with keyboard hint (desktop) or countdown seconds. */
  label(kind: HauntKind, nowMs: number, touch: boolean): string {
    const base = kind === "flicker" ? "Flicker" : "Knock";
    const rem = this.remainingSec(nowMs);
    if (rem > 0) return `${base} (${rem}s)`;
    if (touch) return base;
    return `${base} [${kind === "flicker" ? "1" : "2"}]`;
  }

  reset(): void {
    this.nextAt = 0;
  }
}
