import type { TipLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts). Stub: three sample lines only, Gemini fills the rest.

/** Loading and brief tips (S20): teach one true thing and set the mood. <= 20 words. */
// prettier-ignore
export const TIPS: readonly TipLine[] = [
  { id: "tip_back_to_wall", text: "Put your back to a wall to hear more of the room.", where: "loading" },
  { id: "tip_lamp_decision", text: "Your lamp is a decision.", where: "any" },
  { id: "tip_count_heads", text: "Count heads when the lift opens, and again when it closes.", where: "brief" },
];
