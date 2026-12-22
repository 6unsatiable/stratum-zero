import { isMobileDevice } from "../engine/device";

/** Quality presets (low/medium/high), auto-selected by device. Override with ?q=low|medium|high. */
export type QualityLevel = "low" | "medium" | "high";
export interface QualityPreset {
  level: QualityLevel;
  /** multiplier on the user's render-scale setting */
  resMul: number;
  /** max canvas devicePixelRatio (the blit target; the scene RT is already low-res) */
  maxDpr: number;
  shadows: boolean;
  /** MSAA samples on the scene target (0 = off; kept off on phones) */
  msaa: number;
  /** beam dust motes */
  dust: number;
  /** target frame time (ms) for adaptive scaling */
  budgetMs: number;
  /** floor of the adaptive scale */
  minScale?: number;
}
export const PRESETS: Record<QualityLevel, QualityPreset> = {
  low: { level: "low", resMul: 0.7, maxDpr: 1, shadows: false, msaa: 0, dust: 36, budgetMs: 22 },
  medium: { level: "medium", resMul: 1, maxDpr: 1.5, shadows: false, msaa: 0, dust: 80, budgetMs: 18 },
  high: { level: "high", resMul: 1, maxDpr: 2, shadows: true, msaa: 4, dust: 150, budgetMs: 17 },
};

/**
 * A capable phone. Android often caps a page at 30 fps (battery saver, heat), which is not a struggling GPU: only drop below
 * ~25 fps, and never so far that the picture turns to blocks.
 */
export const PHONE: QualityPreset = { ...PRESETS.medium, budgetMs: 34, minScale: 0.6 };

export function detectQuality(): QualityPreset {
  const forced = typeof location !== "undefined" ? new URLSearchParams(location.search).get("q") : null;
  if (forced === "low" || forced === "medium" || forced === "high") return PRESETS[forced];
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4;
  if (isMobileDevice) return cores <= 4 || mem <= 3 ? PRESETS.low : PHONE;
  return cores <= 2 || mem <= 2 ? PRESETS.medium : PRESETS.high;
}
export const quality: QualityPreset = detectQuality();

/**
 * Adaptive render scale: watches smoothed frame time and nudges a 0.33..1 multiplier down when over budget,
 * back up when keeping pace (vsync pins frames at ~16.7 ms, so "keeping pace" counts).
 * It starts below full scale so a slow device never has to dig itself out of the most expensive frame, and climbs
 * quickly until the first time it has to step down. Hysteresis + 1s cooldown avoid oscillating RT re-allocations.
 */
export class AdaptiveScale {
  factor = 0.7;
  private dropped = false;
  private ema = 16;
  private cool = 1.5;
  constructor(public budgetMs: number, public min = 0.33) {}
  /** returns true when factor changed (caller should resize) */
  tick(dtSec: number): boolean {
    const ms = Math.min(dtSec * 1000, 200);
    this.ema += (ms - this.ema) * 0.08;
    this.cool -= dtSec;
    if (this.cool > 0) return false;
    let f = this.factor;
    if (this.ema > this.budgetMs * 1.2 && f > this.min) f = Math.max(this.min, f - (this.ema > this.budgetMs * 2 ? 0.2 : 0.08)); // a slow phone should not stutter for ten seconds first
    else if (this.ema < this.budgetMs && f < 1) f = Math.min(1, f + (this.dropped ? 0.04 : 0.15));
    if (f === this.factor) return false;
    if (f < this.factor) this.dropped = true;
    this.cool = f < this.factor ? 1.2 : this.dropped ? 5 : 1.5; // after a drop, climb back slowly so it does not bounce
    this.factor = f;
    return true;
  }
}
