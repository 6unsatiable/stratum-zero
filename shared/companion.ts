/**
 * The radio: a solo miner's one companion. Ask it about what you are looking at and it says whether that is really
 * there. Asking costs lamp and makes noise. Late in a run the mine sometimes answers in its voice; the tell is that
 * the real voice clicks before it talks. It is never named here: floor 12 is where Wren learns who it is (shared/story.ts).
 * Pure data and rules.
 */
export const RADIO = {
  cooldownMs: 20_000,
  /** share of a full headlamp cell */
  lampCost: 0.06,
  noiseM: 14,
  /** lies start on this floor (the campaign has 12) */
  lieFromFloor: 7,
  lieChance: 0.3,
} as const;

/** What the miner is pointing the radio at. */
export type RadioTruth = "real" | "false" | "nothing" | "steps";

export const RADIO_INTRO = "Radio check. I click before I talk. Not sure of something? Point and ask.";
export const RADIO_LINES = {
  real: ["That's real. Keep your distance.", "Yes. That one's there.", "Real. I'd go round it."],
  false: ["Nothing there. Just you.", "Not real. Walk through it.", "That isn't there. I'd know."],
  nothing: ["I've got nothing there.", "Just rock, far as I can tell."],
  steps: ["Those aren't boots. Keep walking.", "Nobody's behind you. Not really."],
} as const;

export interface RadioAnswer { text: string; click: boolean }

/** `roll` and `pick` are 0..1 draws. `liedLast` stops two lies in a row. Only full scares get lied to. */
export function radioAnswer(truth: RadioTruth, floor: number, scarePref: 0 | 1 | 2, liedLast: boolean, roll: number, pick: number): RadioAnswer {
  const lie = (truth === "real" || truth === "false") && scarePref === 0 && floor >= RADIO.lieFromFloor && !liedLast && roll < RADIO.lieChance;
  const says: RadioTruth = lie ? (truth === "real" ? "false" : "real") : truth;
  const pool = RADIO_LINES[says];
  return { text: pool[Math.min(pool.length - 1, Math.floor(pick * pool.length))]!, click: !lie };
}
