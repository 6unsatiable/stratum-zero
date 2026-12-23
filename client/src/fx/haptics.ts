import { prefs } from "../game/prefs";

/**
 * Haptics map (B13): crisp tactile feedback for Android / Vibration API devices, with a graceful no-op and
 * optional stronger visual-pulse fallback where `navigator.vibrate` is unavailable (e.g. iOS Safari).
 * Honours `prefs.data.haptics` (default on), `prefs.data.reducedShake`, and `prefs.data.reducedFlicker`.
 */
export type HapticKind = "hit" | "crit" | "kill" | "hurt" | "pickup" | "last_round" | "heartbeat";

const PATTERNS: Record<HapticKind, number[]> = {
  hit: [32],
  crit: [40, 20, 45],
  kill: [30, 30, 90],
  hurt: [42, 24, 34],
  pickup: [14],
  last_round: [12, 22, 12],
  heartbeat: [22, 70, 16],
};

let lastHeartbeatAt = 0;
let fallbackPulse: ((kind: HapticKind) => void) | null = null;

/** Optional visual-pulse fallback for platforms without navigator.vibrate (iOS). */
export function setHapticFallback(fn: ((kind: HapticKind) => void) | null) { fallbackPulse = fn; }

/** Trigger a haptic pattern. Returns true if `navigator.vibrate` was invoked, false otherwise. */
export function haptic(kind: HapticKind, now = performance.now()): boolean {
  if (!prefs.data.haptics) return false;
  if (kind === "heartbeat") {
    if (prefs.data.scare === 2) return false; // Scares: Off also silences the horror heartbeat buzz
    if (now - lastHeartbeatAt < 950) return false;
    lastHeartbeatAt = now;
  }
  const base = PATTERNS[kind];
  const pattern = prefs.data.reducedShake ? [Math.min(18, base[0]!)] : base;
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  if (nav && typeof nav.vibrate === "function") {
    try {
      nav.vibrate(pattern);
      return true;
    } catch { /* ignore blocked vibrate */ }
  }
  if (!prefs.data.reducedFlicker) fallbackPulse?.(kind);
  return false;
}

export function resetHaptics() { lastHeartbeatAt = 0; }
