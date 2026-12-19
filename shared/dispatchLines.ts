import type { BarkLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts). Stub: three sample lines only, Gemini fills the rest.

/** Dispatch radio (S05): calm, procedural, honest. Each line answers one server radio id (RADIO_IDS in shared/soulEvents.ts). Deep floors may curdle (floorMin). */
// prettier-ignore
export const DISPATCH_LINES: readonly BarkLine[] = [
  { id: "disp_floor_open", text: "Dispatch to crew: the shaft is yours. Mind the lamps.", reg: "radio", on: "radio", when: { radioId: ["floor_open"] }, soothing: true },
  { id: "disp_collapse_half", text: "Dispatch: the roof reports half its patience. Plan your exit.", reg: "radio", on: "radio", when: { radioId: ["collapse_half"] } },
  { id: "disp_foreman_loose", text: "Dispatch: the Foreman is off his chain. Move together.", reg: "radio", on: "radio", when: { radioId: ["foreman_loose"] } },
];
