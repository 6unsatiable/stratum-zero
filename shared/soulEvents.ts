import type { ScarePref } from "./protocol";

/**
 * SOUL HOOK (docs/SOUL_PLAN.md A0, docs/SOUL_HOOKS.md). The single typed contract between the game (Claude: server, game.ts) and the copy / audio /
 * UI layers (Gemini: shared/{barks,...}.ts, client/src/game/innerVoice.ts, client/src/audio/**). Pure data and pure functions only, no I/O.
 *
 * - `SoulEvent`: things that happened, derived on the client from messages it already receives (plus the server `radio` fx and `pausedBy`).
 * - `SoulCtx`: the local player's own state when an event fires. Everything here is derived from the LOCAL snapshot, so any line chosen from
 *   it is private by construction (docs/SOUL_PLAN.md tone bible rule 12).
 * - `quiet()`: the ENEMIES.md "never while" gates; every on-screen line waits for it (tone bible rule 10).
 * - `BarkLine` + `pickLine()`: the data-driven line shape Gemini's content files fill and the client dispatcher (client/src/game/soul.ts) consumes.
 */

export type SoulBand = "clear" | "fractured" | "psychosis";
export const soulBand = (lucidity: number): SoulBand => (lucidity >= 70 ? "clear" : lucidity >= 30 ? "fractured" : "psychosis");

/** Wren = first person, warm. intrusive = second person, cold (the thin detuned voice). radio = Dispatch. crew = foreman / crew chalk. */
export type SoulRegister = "wren" | "intrusive" | "radio" | "crew";
export const SOUL_REGISTERS: readonly SoulRegister[] = ["wren", "intrusive", "radio", "crew"];
export type SoulRarity = "common" | "uncommon" | "rare";
export type RunEndCause = "extract" | "wipe";

/** Honest radio events (server `fx` kind "radio", text = id). Dispatch only ever reports facts every player could verify. */
export const RADIO_IDS = ["floor_open", "collapse_half", "collapse_quarter", "collapse_final", "foreman_loose", "blackout", "held_breath"] as const;
export type RadioId = (typeof RADIO_IDS)[number];
export const isRadioId = (s: unknown): s is RadioId => typeof s === "string" && (RADIO_IDS as readonly string[]).includes(s);

export type SoulEvent =
  | { k: "floor_start" }
  | { k: "pickup"; rarity: SoulRarity }
  | { k: "kill" }
  | { k: "near_miss" }
  | { k: "check_clear" }
  | { k: "check_real" }
  | { k: "check_dissolved" }
  | { k: "clasp" }
  | { k: "lift_open" }
  | { k: "lift_close" }
  | { k: "lamp_low" }
  /** pct = collapse meter REMAINING when a threshold (50, 25, 10) is crossed */
  | { k: "collapse"; pct: number }
  | { k: "foreman_roar" }
  | { k: "blackout" }
  | { k: "settling" }
  /** by = name of whoever paused; self = it was the local player */
  | { k: "paused"; by: string; self: boolean }
  | { k: "resumed" }
  | { k: "run_end"; cause: RunEndCause }
  | { k: "teammate_down"; name: string }
  | { k: "radio"; id: RadioId }
  // ── added by A8/A9 and the ambush gate (additive) ──
  /** Held Breath (server, squad-wide). ms > 0: the guaranteed calm begins (its length). ms 0: the TELL, the calm is over and a swell may follow in ~3 s. */
  | { k: "held_breath"; ms: number }
  /** A Reality Check dissolved a fake and paid Grounded (owner / verifier only). */
  | { k: "grounded" }
  /** A Reality Check confirmed a real shared threat; the squad sees it marked for ms. */
  | { k: "verified"; ms: number }
  /** A scripted ambush started (only used to arm the quiet window). */
  | { k: "ambush" };

export type SoulEventName = SoulEvent["k"];
const NAME_SET: Record<SoulEventName, true> = {
  floor_start: true, pickup: true, kill: true, near_miss: true, check_clear: true, check_real: true, check_dissolved: true, clasp: true,
  lift_open: true, lift_close: true, lamp_low: true, collapse: true, foreman_roar: true, blackout: true, settling: true, paused: true,
  resumed: true, run_end: true, teammate_down: true, radio: true, held_breath: true, grounded: true, verified: true, ambush: true,
};
export const SOUL_EVENT_NAMES = Object.keys(NAME_SET) as SoulEventName[];

/** Events that fire while the world is frozen / over: they are never held back by the quiet gates. */
export const QUIET_EXEMPT: readonly SoulEventName[] = ["paused", "resumed", "run_end", "lift_open", "lift_close"];

export interface SoulCtx {
  /** 0-100 */
  lucidity: number;
  band: SoulBand;
  /** Settings > Scares: 0 full, 1 soft, 2 off */
  scare: ScarePref;
  /** true when quiet() says a line may show now */
  quiet: boolean;
  floor: number;
  /** floor theme id ("" in the hub) */
  theme: string;
  soloOrParty: "solo" | "party";
  /** alive teammates within 12 m */
  nearbyTeammates: number;
}

// ───────────────────────── quiet gates (docs/ENEMIES.md "never while") ─────────────────────────
export const QUIET = {
  hpFrac: 0.4,
  /** intrusive lines only */
  intrusiveMinLucidity: 20,
  damageMs: 8000,
  collapseFrac: 0.25,
  eventMs: 20_000,
  huntM: 20,
} as const;

/** Local, snapshot-derived state the gates read. Use Infinity for "never happened" / "none". */
export interface QuietInput {
  hp: number; maxHp: number; down: boolean; lucidity: number;
  msSinceDamage: number;
  foremanActive: boolean;
  /** collapse meter remaining, 1..0 */
  collapseFrac: number;
  msSinceRoar: number; msSinceAmbush: number; msSinceBlackout: number;
  /** distance in metres to the nearest hunting / investigating SHARED enemy (Infinity = none) */
  huntingEnemyM: number;
}
export type QuietGate = "hp" | "down" | "lucidity" | "damage" | "foreman" | "collapse" | "roar" | "ambush" | "blackout" | "hunter";

/** First gate that blocks a line, or null when the moment is quiet. `intrusive` adds the lucidity < 20 gate. Pure. */
export function quietBlocker(i: QuietInput, opts: { intrusive?: boolean } = {}): QuietGate | null {
  if (i.down) return "down";
  if (i.maxHp > 0 && i.hp / i.maxHp < QUIET.hpFrac) return "hp";
  if (opts.intrusive && i.lucidity < QUIET.intrusiveMinLucidity) return "lucidity";
  if (i.msSinceDamage < QUIET.damageMs) return "damage";
  if (i.foremanActive) return "foreman";
  if (i.collapseFrac < QUIET.collapseFrac) return "collapse";
  if (i.msSinceRoar < QUIET.eventMs) return "roar";
  if (i.msSinceAmbush < QUIET.eventMs) return "ambush";
  if (i.msSinceBlackout < QUIET.eventMs) return "blackout";
  if (i.huntingEnemyM < QUIET.huntM) return "hunter";
  return null;
}
export const quiet = (i: QuietInput, opts: { intrusive?: boolean } = {}): boolean => quietBlocker(i, opts) === null;

// ───────────────────────── lines (the shape Gemini's content files fill) ─────────────────────────
export interface BarkWhen {
  lucidityMin?: number; lucidityMax?: number;
  band?: SoulBand[];
  theme?: string[];
  floorMin?: number; floorMax?: number;
  party?: "solo" | "party";
  /** pickup */ rarity?: SoulRarity[];
  /** collapse: matches when ev.pct <= pctMax */ pctMax?: number;
  /** run_end */ cause?: RunEndCause[];
  /** radio */ radioId?: RadioId[];
  /** paused: true = you paused, false = a teammate paused */ self?: boolean;
  /** held_breath: "begin" = the guaranteed calm starts, "tell" = the lamp ticks and a swell may follow */ breath?: "begin" | "tell";
  /** teammates within 12 m: at least / at most */ nearbyMin?: number; nearbyMax?: number;
}
export interface BarkLine {
  /** unique across every copy table (lint-enforced) */
  id: string;
  /** on-screen text; `{by}` and `{name}` are filled from the event (paused / teammate_down) */
  text: string;
  reg: SoulRegister;
  on: SoulEventName | SoulEventName[];
  when?: BarkWhen;
  /** kept under Scares: Soft (Wren lines are always kept; other registers only when soothing) */
  soothing?: boolean;
  /** a line that lies about the world: dropped under Scares: Off */
  lie?: boolean;
  /** relative pick weight, default 1 */
  weight?: number;
  /** per-line cooldown in ms (default 90 s) */
  cooldownMs?: number;
  /** show time in ms (default 2500) */
  ms?: number;
}

/** Scares setting filter (tone bible rule 11). Full = all. Soft = Wren and soothing lines (intrusive and lies dropped). Off = no intrusive or lying lines (Wren, radio and crew remain). */
export function scareAllows(line: Pick<BarkLine, "reg" | "soothing" | "lie">, scare: ScarePref): boolean {
  if (scare === 0) return true;
  if (line.reg === "intrusive" || line.lie) return false;
  if (scare === 1) return line.reg === "wren" || !!line.soothing;
  return true;
}

export const eventNames = (l: Pick<BarkLine, "on">): SoulEventName[] => (Array.isArray(l.on) ? l.on : [l.on]);

/** Does `line` apply to this event and context? (Not the scare filter, quiet gate or cooldowns: the dispatcher owns those.) Pure. */
export function lineMatches(line: BarkLine, ev: SoulEvent, ctx: SoulCtx): boolean {
  if (!eventNames(line).includes(ev.k)) return false;
  const w = line.when;
  if (!w) return true;
  if (w.lucidityMin !== undefined && ctx.lucidity < w.lucidityMin) return false;
  if (w.lucidityMax !== undefined && ctx.lucidity > w.lucidityMax) return false;
  if (w.band && !w.band.includes(ctx.band)) return false;
  if (w.theme && !w.theme.includes(ctx.theme)) return false;
  if (w.floorMin !== undefined && ctx.floor < w.floorMin) return false;
  if (w.floorMax !== undefined && ctx.floor > w.floorMax) return false;
  if (w.party && w.party !== ctx.soloOrParty) return false;
  if (w.nearbyMin !== undefined && ctx.nearbyTeammates < w.nearbyMin) return false;
  if (w.nearbyMax !== undefined && ctx.nearbyTeammates > w.nearbyMax) return false;
  if (w.rarity && (ev.k !== "pickup" || !w.rarity.includes(ev.rarity))) return false;
  if (w.pctMax !== undefined && (ev.k !== "collapse" || ev.pct > w.pctMax)) return false;
  if (w.cause && (ev.k !== "run_end" || !w.cause.includes(ev.cause))) return false;
  if (w.radioId && (ev.k !== "radio" || !w.radioId.includes(ev.id))) return false;
  if (w.breath && (ev.k !== "held_breath" || (ev.ms > 0 ? "begin" : "tell") !== w.breath)) return false;
  if (w.self !== undefined && (ev.k !== "paused" || ev.self !== w.self)) return false;
  return true;
}

/** Fill `{by}` / `{name}` placeholders from the event. */
export function fillText(text: string, ev: SoulEvent): string {
  const who = ev.k === "paused" ? ev.by : ev.k === "teammate_down" ? ev.name : "";
  return text.replace(/\{(by|name)\}/g, who || "Someone");
}

/**
 * Pick a line: matching + scare-allowed lines, minus `skip` (cooldowns / recent), weighted by `weight`. `rng` is a 0..1 source (inject a seeded one in
 * tests). Returns null when nothing qualifies. Pure.
 */
export function pickLine(lines: readonly BarkLine[], ev: SoulEvent, ctx: SoulCtx, rng: () => number, skip?: (l: BarkLine) => boolean): BarkLine | null {
  const ok: BarkLine[] = [];
  let total = 0;
  for (const l of lines) {
    if (!lineMatches(l, ev, ctx) || !scareAllows(l, ctx.scare) || skip?.(l)) continue;
    ok.push(l); total += Math.max(0, l.weight ?? 1);
  }
  if (!ok.length) return null;
  if (total <= 0) return ok[0]!;
  let r = rng() * total;
  for (const l of ok) { r -= Math.max(0, l.weight ?? 1); if (r < 0) return l; }
  return ok[ok.length - 1]!;
}

// ───────────────────────── other content shapes (Gemini fills; ids unique across all tables) ─────────────────────────
/** Wall text (S09): posters, memos, graffiti and private apophenia notes. */
export interface MemoLine { id: string; text: string; kind: "poster" | "memo" | "graffiti" | "apophenia"; theme?: string[]; floorMin?: number; floorMax?: number }
/** Recap epitaphs (S10): one line shown at run end. */
export interface EpitaphLine { id: string; text: string; cause: RunEndCause | "any"; floorMin?: number; floorMax?: number }
/** Loading / brief tips (S20). */
export interface TipLine { id: string; text: string; where?: "loading" | "brief" | "any"; floorMin?: number }
/** Microcopy (S19): keyed UI strings; look up by id. */
export interface MicroLine { id: string; text: string }
/** Squad banter and check-in presets (S15): crew voice, optionally by trait. */
export interface BanterLine extends BarkLine { trait?: string }

/** Look up a microcopy line by id (falls back to `fallback` so a missing key never shows a blank). */
export const micro = (table: readonly MicroLine[], id: string, fallback = ""): string => table.find((m) => m.id === id)?.text ?? fallback;
/** Seeded-or-random pick helper for the simple tables (epitaphs, tips, memos): first line whose filter passes, chosen by rng. */
export function pickFrom<T>(items: readonly T[], rng: () => number, ok: (t: T) => boolean = () => true): T | null {
  const c = items.filter(ok);
  return c.length ? c[Math.min(c.length - 1, Math.floor(rng() * c.length))]! : null;
}
