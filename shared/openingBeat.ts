/**
 * C5: Opening Beat (first 3 minutes teach the premise without walls of text).
 * Two short, calm, Tone Bible-compliant beats triggered purely by player progress
 * (lamp on, first noise/enemy); loot, checking and the lift are taught by the one-time tips.
 */

export type OpeningBeatId = "premise_lamp" | "premise_sound";

export interface OpeningBeatDef {
  id: OpeningBeatId;
  order: number;
  headline: string;
  sub: string;
  soloOnly?: boolean;
  partyOnly?: boolean;
  maxTimeS: number;
}

export const OPENING_BEATS: readonly OpeningBeatDef[] = [
  {
    id: "premise_lamp",
    order: 0,
    headline: "Lamp up. Watch your shadow.",
    sub: "Mine what glints. Bank before the shaft closes.",
    maxTimeS: 20,
  },
  {
    id: "premise_sound",
    order: 1,
    headline: "Something listens in the dark.",
    sub: "Crouch to stay quiet. Swings and sprints carry.",
    maxTimeS: 120,
  },
];

export interface OpeningBeatState {
  elapsedS: number;
  heardThreat: boolean;
  seen: ReadonlySet<OpeningBeatId>;
}

/** Return the next single Opening Beat to display, or null if none apply right now. */
export function nextOpeningBeat(state: OpeningBeatState): OpeningBeatDef | null {
  if (state.elapsedS > 180) return null;
  for (const beat of OPENING_BEATS) {
    if (state.seen.has(beat.id)) continue;
    if (beat.id === "premise_lamp" && state.elapsedS >= 2) return beat;
    if (beat.id === "premise_sound" && state.heardThreat) return beat;
  }
  return null;
}
