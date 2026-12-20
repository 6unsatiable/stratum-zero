/**
 * E: Shareable plain-text run recap card + Tone Bible epitaph selector.
 * Pure, deterministic helpers usable in both client UI and Node tests.
 */
import { EPITAPHS } from "./epitaphs";

export interface ShareRecapInput {
  kind: "extract" | "wipe" | "died";
  floor: number;
  earned: number;
  banked: number;
  kills?: number;
  revives?: number;
  clasps?: number;
  causeLabel?: string;
}

/** Pick a deterministic epitaph matching extract / wipe / any. */
export function pickEpitaph(kind: "extract" | "wipe" | "died", seed: number): string {
  const want = kind === "extract" ? "extract" : "wipe";
  const pool = EPITAPHS.filter((e) => e.cause === want || e.cause === "any");
  const idx = Math.abs(Math.floor(seed)) % Math.max(1, pool.length);
  return pool[idx]?.text ?? "The mine keeps the stone. You keep the lesson.";
}

/** Format a compact, spoiler-free shareable run recap card. */
export function formatShareRecapCard(r: ShareRecapInput): string {
  const head =
    r.kind === "extract"
      ? "STRATUM ZERO — EXTRACTED"
      : r.kind === "died"
        ? "STRATUM ZERO — SHIFT LOST"
        : "STRATUM ZERO — SQUAD LOST";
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
