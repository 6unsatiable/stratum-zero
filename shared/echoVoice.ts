// SOUL B1: Tone Bible-compliant echo notes, chalk silhouette tags, and memorial epitaph lines.

export interface EchoNoteDef {
  id: string;
  cause?: string;
  text: string;
}

export const ECHO_NOTES: readonly EchoNoteDef[] = [
  { id: "en_lit", text: "Left the lamp lit. Take the pack. Mind the east door." },
  { id: "en_count", text: "Check the seam before you swing. We counted four." },
  { id: "en_bank", text: "Should have banked at two. Take the copper." },
  { id: "en_east", cause: "hounds", text: "Wire claws in the bend. Keep the flare ready." },
  { id: "en_gas", cause: "gas", text: "Yellow haze settled low. Keep the mask on." },
  { id: "en_foreman", cause: "foreman", text: "Chain drag stopped three seconds before. Remember that." },
  { id: "en_collapse", cause: "collapse", text: "Clock ran short. Leave the heavy rocks." },
  { id: "en_warm", text: "We held hands at the gate. Good shift anyway." },
];

export const CHALK_SILHOUETTE_TAGS: readonly string[] = [
  "WHAT GOT ME",
  "LEFT THE LAMP LIT",
  "MIND THE BEND",
  "COUNT AGAIN",
  "BANK EARLY",
];

export const MEMORIAL_EPITHETS: readonly string[] = [
  "THE ONE WHO COUNTED.",
  "CHECKED EVERY DOOR.",
  "HELD THE LAMP STEADY.",
  "WENT BACK FOR THE CREW.",
  "KEPT NEAT NOTES.",
];

export function pickEchoNote(seed: number, cause?: string): EchoNoteDef {
  const exact = cause ? ECHO_NOTES.filter((n) => n.cause === cause) : [];
  const pool = exact.length ? exact : ECHO_NOTES.filter((n) => !n.cause);
  return pool[(Math.abs(Math.floor(seed)) >>> 0) % pool.length]!;
}
