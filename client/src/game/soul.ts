import {
  BARKS, DISPATCH_LINES, BANTER, QUIET_EXEMPT, fillText, pickLine, quiet, soulBand,
  type BarkLine, type QuietInput, type SoulCtx, type SoulEvent, type SoulEventName,
} from "@stratum/shared";

/**
 * SOUL DISPATCHER (docs/SOUL_HOOKS.md). game.ts calls `soul.emit(ev)` at the sites where things already happen (no behaviour of its own).
 * This is a DATA-DRIVEN consumer: it holds no copy. It reads the line tables Gemini fills (shared/barks.ts, dispatchLines.ts, banter.ts), keeps only
 * lines that match the event + context, applies the Scares filter and the quiet() gates, rate limits, and hands one resolved line to the sink.
 *
 *   soul.setSink(fn)   Gemini's innerVoice.ts / HUD caption: fn(shown) draws the line (ms = how long). Without a sink lines only land in `soul.log`.
 *   soul.on(fn)        raw events + context (audio reacts, journal credits, ...), fired BEFORE any line selection, ignoring quiet and scares.
 *
 * Privacy: every input is the local player's own snapshot state or a server broadcast that is public by construction, so nothing chosen here can leak
 * another player's private reality. Scares: the filter lives in shared `scareAllows` (client-side for text, tone bible rule 11).
 */
export interface SoulShown { line: BarkLine; text: string; ms: number; ev: SoulEvent; ctx: SoulCtx }
export type SoulSink = (s: SoulShown) => void;
export type SoulBase = Omit<SoulCtx, "quiet" | "band">;
export type SoulQuietBase = Omit<QuietInput, "msSinceDamage" | "msSinceRoar" | "msSinceAmbush" | "msSinceBlackout">;

export const SOUL_DEFAULTS = {
  /** default on-screen time (tone bible rule 10: one line, ~2.5 s) */
  showMs: 2500,
  /** no second line sooner than this after the last one started */
  gapMs: 4000,
  /** default per-line cooldown (a line never repeats inside it) */
  lineCooldownMs: 90_000,
  /** remembered shown lines for debugging / tests */
  logMax: 40,
} as const;

export class SoulDispatcher {
  private sink: SoulSink | null = null;
  private readonly handlers = new Set<(ev: SoulEvent, ctx: SoulCtx) => void>();
  private tables: Array<readonly BarkLine[]> = [BARKS, DISPATCH_LINES, BANTER];
  private base: (() => SoulBase | null) | null = null;
  private quietBase: (() => SoulQuietBase | null) | null = null;
  private readonly marks = { damage: -Infinity, roar: -Infinity, ambush: -Infinity, blackout: -Infinity };
  private readonly lineAt = new Map<string, number>();
  private lastShownAt = -Infinity;
  readonly log: SoulShown[] = [];
  now: () => number = () => performance.now();
  rng: () => number = Math.random;

  /** game.ts: where the local state comes from. Either may return null (not in a run): events are then ignored. */
  configure(base: () => SoulBase | null, quietBase: () => SoulQuietBase | null): void { this.base = base; this.quietBase = quietBase; }
  setSink(sink: SoulSink | null): void { this.sink = sink; }
  /** Replace the line tables (tests; Gemini normally just edits the shared files). */
  setTables(tables: Array<readonly BarkLine[]>): void { this.tables = tables; }
  on(fn: (ev: SoulEvent, ctx: SoulCtx) => void): () => void { this.handlers.add(fn); return () => { this.handlers.delete(fn); }; }
  /** The local player took damage (arms the 8 s quiet gate). */
  noteDamage(): void { this.marks.damage = this.now(); }
  reset(): void { this.marks.damage = this.marks.roar = this.marks.ambush = this.marks.blackout = -Infinity; this.lineAt.clear(); this.lastShownAt = -Infinity; this.log.length = 0; }

  /** Quiet-gate input with the time-since marks filled in. */
  quietInput(): QuietInput | null {
    const q = this.quietBase?.(); if (!q) return null;
    const t = this.now();
    return { ...q, msSinceDamage: t - this.marks.damage, msSinceRoar: t - this.marks.roar, msSinceAmbush: t - this.marks.ambush, msSinceBlackout: t - this.marks.blackout };
  }

  emit(ev: SoulEvent): SoulShown | null {
    const t = this.now();
    if (ev.k === "foreman_roar") this.marks.roar = t; else if (ev.k === "ambush") this.marks.ambush = t; else if (ev.k === "blackout") this.marks.blackout = t;
    const b = this.base?.(); const qi = this.quietInput();
    if (!b || !qi) return null;
    const exempt = QUIET_EXEMPT.includes(ev.k as SoulEventName);
    const quietAny = exempt || quiet(qi), quietIntr = exempt || quiet(qi, { intrusive: true });
    const ctx: SoulCtx = { ...b, band: soulBand(b.lucidity), quiet: quietAny };
    for (const h of this.handlers) { try { h(ev, ctx); } catch (e) { console.error("soul handler", ev.k, e); } }
    if (!quietAny || t - this.lastShownAt < SOUL_DEFAULTS.gapMs) return null;
    const skip = (l: BarkLine) => (l.reg === "intrusive" && !quietIntr) || t - (this.lineAt.get(l.id) ?? -Infinity) < (l.cooldownMs ?? SOUL_DEFAULTS.lineCooldownMs);
    let line: BarkLine | null = null;
    for (const tbl of this.tables) { line = pickLine(tbl, ev, ctx, this.rng, skip); if (line) break; }
    if (!line) return null;
    this.lineAt.set(line.id, t); this.lastShownAt = t;
    const shown: SoulShown = { line, text: fillText(line.text, ev), ms: line.ms ?? SOUL_DEFAULTS.showMs, ev, ctx };
    this.log.push(shown); if (this.log.length > SOUL_DEFAULTS.logMax) this.log.shift();
    try { this.sink?.(shown); } catch (e) { console.error("soul sink", e); }
    return shown;
  }
}

/** The one dispatcher. game.ts configures and emits; Gemini's innerVoice.ts / audio import it to `on()` and `setSink()`. */
export const soul = new SoulDispatcher();
