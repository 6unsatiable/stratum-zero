/**
 * SOUL B5: Voices that lie (owner-only plausible voice/radio lines) and deep-floor Dispatch miscount.
 * Strict rules:
 *  - Only fires in the SHAKY lucidity band (40-70)
 *  - Scares Full: "lie" | "soothe"; Scares Soft: "soothe" only; Scares Off: disabled
 *  - 150 s per-player cooldown; never in blocked windows (roar/ambush/blackout/down/low hp)
 *  - Always resolvable for +lucidity and "Caught it" pip; never forces movement or harm
 */

export const PRIVATE_VOICE_COOLDOWN_S = 150;
export const PRIVATE_VOICE_MIN_LUCIDITY = 40;
export const PRIVATE_VOICE_MAX_LUCIDITY = 70;
export const PRIVATE_VOICE_CAUGHT_LUCIDITY = 6;
export const DISPATCH_MISCOUNT_MIN_FLOOR = 9;

export type PrivateVoiceKind = "lie" | "soothe";
export type PrivateVoiceScareMode = "full" | "soft" | "off";

export interface PrivateVoiceLine {
  id: string;
  kind: PrivateVoiceKind;
  text: string;
}

export const PRIVATE_VOICE_LINES: readonly PrivateVoiceLine[] = [
  { id: "pv_lie_over_here", kind: "lie", text: "{name}? Over here. Near the north timber." },
  { id: "pv_lie_elev_ready", kind: "lie", text: "[DISPATCH] Elevator is ready. Proceed alone if clear." },
  { id: "pv_lie_lamp_west", kind: "lie", text: "Saw a steady lamp just past the west turn." },
  { id: "pv_lie_headcount", kind: "lie", text: "[DISPATCH] Signal strong. Crew ahead by two rooms." },
  { id: "pv_soothe_steady", kind: "soothe", text: "Hold a second. Count your lamp ticks. You are fine." },
  { id: "pv_soothe_radio", kind: "soothe", text: "[DISPATCH] Static on this band. Wait for a clean ping." },
  { id: "pv_soothe_breath", kind: "soothe", text: "Slow breath. Trust the slate you can double-check." },
];

export interface PrivateVoiceGateInput {
  lucidity: number;
  scareMode: PrivateVoiceScareMode;
  secondsSinceLast: number;
  inBlockedWindow: boolean;
}

/** Check whether an owner-only PrivateVoice line is permitted right now. */
export function canFirePrivateVoice(input: PrivateVoiceGateInput): boolean {
  if (input.scareMode === "off") return false;
  if (input.inBlockedWindow) return false;
  if (input.secondsSinceLast < PRIVATE_VOICE_COOLDOWN_S) return false;
  if (input.lucidity < PRIVATE_VOICE_MIN_LUCIDITY || input.lucidity > PRIVATE_VOICE_MAX_LUCIDITY) return false;
  return true;
}

function hashSeed(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/** Pick a PrivateVoice line respecting Scares mode (Full=all, Soft=soothe only, Off=null). */
export function pickPrivateVoice(
  scareMode: PrivateVoiceScareMode,
  seed: number,
  name = "Dobbs"
): PrivateVoiceLine | null {
  if (scareMode === "off") return null;
  const pool =
    scareMode === "soft"
      ? PRIVATE_VOICE_LINES.filter((l) => l.kind === "soothe")
      : PRIVATE_VOICE_LINES;
  const picked = pool.length > 0 ? pool[hashSeed(seed) % pool.length] : undefined;
  if (!picked) return null;
  return { ...picked, text: picked.text.replaceAll("{name}", name) };
}

/**
 * Deep-floor (9+) Dispatch miscount broadcast helper.
 * Always produces an off-by-one count checkable against the real crew size.
 */
export function formatDeepDispatchMiscount(floor: number, actualCount: number): string | null {
  if (floor < DISPATCH_MISCOUNT_MIN_FLOOR || actualCount < 1) return null;
  const wrong = actualCount + 1;
  return `[DISPATCH] Floor ${floor} telemetry confirms ${wrong} active lamps.`;
}
