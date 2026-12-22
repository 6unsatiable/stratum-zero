/**
 * E + S10: Shareable plain-text run recap card, cause-keyed Tone Bible epitaph selector,
 * and "what you noticed" perception line. Pure, deterministic helpers usable in client UI and Node tests.
 */
import { EPITAPHS, type EpitaphTag } from "./epitaphs";

export interface ShareRecapInput {
  kind: "extract" | "wipe" | "died";
  floor: number;
  earned: number;
  banked: number;
  kills?: number;
  revives?: number;
  clasps?: number;
  causeLabel?: string;
  /** a run of one */
  solo?: boolean;
}

export interface EpitaphPickContext {
  killId?: string;
  killKind?: "entity" | "phantom" | "bleed" | "collapse" | "unknown";
  collapsed?: boolean;
  solo?: boolean;
  lowestLucidity?: number;
}

function resolveTag(kind: "extract" | "wipe" | "died", ctx?: EpitaphPickContext): EpitaphTag | null {
  if (!ctx) return null;
  if (kind === "extract") {
    if (ctx.collapsed) return "extract_collapse";
    if (ctx.solo === true) return "extract_solo";
    if (ctx.solo === false) return "extract_squad";
    return null;
  }
  if (ctx.killKind === "collapse" || ctx.collapsed) return "collapse";
  if (ctx.killKind === "bleed") return "bleed";
  if (ctx.killKind === "phantom") return "phantom";
  switch (ctx.killId) {
    case "foreman": return "foreman";
    case "spiral_hound": return "hound";
    case "static_husk": return "husk";
    case "mimic": return "mimic";
    case "grinning_man": return "grinning";
    case "shadow_tall":
    case "eye_cluster":
    case "whisperer": return "phantom";
    default: break;
  }
  if (ctx.lowestLucidity !== undefined && ctx.lowestLucidity <= 15) return "phantom";
  return null;
}

/** Pick a deterministic epitaph matching death/extract cause (falls back cleanly to extract / wipe / any). */
export function pickEpitaph(kind: "extract" | "wipe" | "died", seed: number, ctx?: EpitaphPickContext): string {
  const want = kind === "extract" ? "extract" : "wipe";
  const tag = resolveTag(kind, ctx);
  const specific = tag ? EPITAPHS.filter((e) => e.tag === tag) : [];
  const pool = specific.length > 0 ? specific : EPITAPHS.filter((e) => e.cause === want || e.cause === "any");
  const idx = Math.abs(Math.floor(seed)) % Math.max(1, pool.length);
  return pool[idx]?.text ?? "The mine keeps the stone. You keep the lesson.";
}

export interface PerceptionStats {
  fakesTotal?: number;
  fakesSpotted?: number;
  anchored?: number;
  secretsFound?: number;
}

/** S10 "what you noticed" line framing perception as a strength (Tone Bible). Returns null if nothing notable was logged. */
export function formatWhatYouNoticed(s?: PerceptionStats): string | null {
  if (!s) return null;
  const spotted = Math.max(0, Math.floor(s.fakesSpotted ?? 0));
  const total = Math.max(0, Math.floor(s.fakesTotal ?? 0));
  const anchored = Math.max(0, Math.floor(s.anchored ?? 0));
  const secrets = Math.max(0, Math.floor(s.secretsFound ?? 0));
  if (spotted > 0 && total >= spotted) {
    if (anchored > 0) return `You spotted ${spotted} of ${total} fakes and steadied ${anchored} for the squad. Eyes like that are rare.`;
    return `You spotted ${spotted} of ${total} fakes. Eyes like that are rare.`;
  }
  if (spotted > 0) {
    return `You caught ${spotted} false ${spotted === 1 ? "sign" : "signs"} before the mine could use ${spotted === 1 ? "it" : "them"}. Sharp eye.`;
  }
  if (anchored > 0) {
    return `You steadied ${anchored} false ${anchored === 1 ? "sight" : "sights"} for your squad. They trusted your read.`;
  }
  if (secrets > 0) {
    return `You spotted ${secrets} hidden ${secrets === 1 ? "cache" : "caches"} in the dark. Nothing gets past a steady lamp.`;
  }
  return null;
}

/** Format a compact, spoiler-free shareable run recap card. */
export function formatShareRecapCard(r: ShareRecapInput): string {
  const head =
    r.kind === "extract"
      ? "STRATUM ZERO — EXTRACTED"
      : r.kind === "died"
        ? "STRATUM ZERO — SHIFT LOST"
        : r.solo ? "STRATUM ZERO — LOST BELOW" : "STRATUM ZERO — SQUAD LOST";
  const stats = [
    `Floor ${Math.max(1, Math.round(r.floor))}`,
    `Earned $${Math.max(0, Math.round(r.earned))}`,
    `Banked $${Math.max(0, Math.round(r.banked))}`,
  ];
  if (r.kills !== undefined) stats.push(`Kills ${r.kills}`);
  if (r.revives !== undefined) stats.push(`Revives ${r.revives}`);
  if (r.clasps !== undefined) stats.push(`Clasps ${r.clasps}`);
  const lines = [head, stats.join(" · ")];
  if (r.causeLabel) lines.push(r.causeLabel);
  lines.push(`"${pickEpitaph(r.kind, r.floor * 31 + r.earned)}"`);
  return lines.join("\n");
}
