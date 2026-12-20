/**
 * C5: Opening Beat (first 3 minutes teach the premise without walls of text).
 * Five short, calm, Tone Bible-compliant beats triggered purely by player progress
 * (lamp on, first ore/loot, first noise/enemy, first lucidity dip, first lift cue).
 */

export type OpeningBeatId =
  | "premise_lamp"
  | "premise_loot"
  | "premise_sound"
  | "premise_truth"
  | "premise_lift";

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
    sub: "F toggles the lamp. Mine what glints. Bank before the shaft closes.",
    maxTimeS: 20,
  },
  {
    id: "premise_loot",
    order: 1,
    headline: "First haul logged.",
    sub: "Carried ore pays double deeper down — only banked ore survives a wipe.",
    maxTimeS: 75,
  },
  {
    id: "premise_sound",
    order: 2,
    headline: "Something listens in the dark.",
    sub: "Crouch with C to stay quiet. Every swing and sprint carries down the hall.",
    maxTimeS: 120,
  },
  {
    id: "premise_truth",
    order: 3,
    headline: "Trust what you verify.",
    sub: "Hold Reality Check to test a shape. Steady hands spot what does not belong.",
    maxTimeS: 165,
  },
  {
    id: "premise_lift",
    order: 4,
    headline: "Follow the amber marker to the lift.",
    sub: "Bank, push deeper, or extract while the collapse meter still holds.",
    maxTimeS: 180,
  },
];

export interface OpeningBeatState {
  elapsedS: number;
  hasLoot: boolean;
  heardThreat: boolean;
  lucidityDipped: boolean;
  nearLift: boolean;
  seen: ReadonlySet<OpeningBeatId>;
}

/** Return the next single Opening Beat to display, or null if none apply right now. */
export function nextOpeningBeat(state: OpeningBeatState): OpeningBeatDef | null {
  if (state.elapsedS > 180) return null;
  for (const beat of OPENING_BEATS) {
    if (state.seen.has(beat.id)) continue;
    if (beat.id === "premise_lamp" && state.elapsedS >= 2) return beat;
    if (beat.id === "premise_loot" && state.hasLoot) return beat;
    if (beat.id === "premise_sound" && state.heardThreat) return beat;
    if (beat.id === "premise_truth" && state.lucidityDipped) return beat;
    if (beat.id === "premise_lift" && state.nearLift) return beat;
  }
  return null;
}
