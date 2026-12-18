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
  /** beam dust motes */
  dust: number;
  /** target frame time (ms) for adaptive scaling */
  budgetMs: number;
}
export const PRESETS: Record<QualityLevel, QualityPreset> = {
  low: { level: "low", resMul: 0.8, maxDpr: 1, shadows: false, dust: 36, budgetMs: 22 },
  medium: { level: "medium", resMul: 1, maxDpr: 1.5, shadows: false, dust: 80, budgetMs: 18 },
  high: { level: "high", resMul: 1, maxDpr: 2, shadows: true, dust: 150, budgetMs: 17 },
};

export function detectQuality(): QualityPreset {
  const forced = typeof location !== "undefined" ? new URLSearchParams(location.search).get("q") : null;
  if (forced === "low" || forced === "medium" || forced === "high") return PRESETS[forced];
  const cores = navigator.hardwareConcurrency ?? 4;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 4;
  if (isMobileDevice) return cores <= 4 || mem <= 3 ? PRESETS.low : PRESETS.medium;
  return cores <= 2 || mem <= 2 ? PRESETS.medium : PRESETS.high;
}
export const quality: QualityPreset = detectQuality();

/**
 * Adaptive render scale: watches smoothed frame time and nudges a 0.55..1 multiplier down when over budget,
 * back up when comfortably under. Hysteresis + 1s cooldown avoid oscillating RT re-allocations.
 */
export class AdaptiveScale {
  factor = 1;
  private ema = 16;
  private cool = 1.5;
  constructor(public budgetMs: number, public min = 0.55) {}
  /** returns true when factor changed (caller should resize) */
  tick(dtSec: number): boolean {
    const ms = Math.min(dtSec * 1000, 200);
    this.ema += (ms - this.ema) * 0.08;
    this.cool -= dtSec;
    if (this.cool > 0) return false;
    let f = this.factor;
    if (this.ema > this.budgetMs * 1.2 && f > this.min) f = Math.max(this.min, f - 0.08);
    else if (this.ema < this.budgetMs * 0.7 && f < 1) f = Math.min(1, f + 0.04);
    if (f === this.factor) return false;
    this.factor = f; this.cool = 1.2;
    return true;
  }
}
