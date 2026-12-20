import type { BarkLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts).

/** Dispatch radio (S05): calm, procedural, honest. Each line answers one server radio id (RADIO_IDS in shared/soulEvents.ts). Deep floors may curdle (floorMin). */
// prettier-ignore
export const DISPATCH_LINES: readonly BarkLine[] = [
  // A0 seed lines (preserved verbatim)
  { id: "disp_floor_open", text: "Dispatch to crew: the shaft is yours. Mind the lamps.", reg: "radio", on: "radio", when: { radioId: ["floor_open"] }, soothing: true },
  { id: "disp_collapse_half", text: "Dispatch: the roof reports half its patience. Plan your exit.", reg: "radio", on: "radio", when: { radioId: ["collapse_half"] } },
  { id: "disp_foreman_loose", text: "Dispatch: the Foreman is off his chain. Move together.", reg: "radio", on: "radio", when: { radioId: ["foreman_loose"] } },
  // Remaining RADIO_IDS coverage
  { id: "disp_floor_open_oil", text: "Dispatch to crew. Lamp oil is a privilege. Return with it.", reg: "radio", on: "radio", when: { radioId: ["floor_open"] }, soothing: true },
  { id: "disp_floor_open_deep", text: "Deep sector. Signal thinning. Keep your own count.", reg: "radio", on: "radio", when: { radioId: ["floor_open"], floorMin: 7 } },
  { id: "disp_collapse_half_adv", text: "Structural advisory: the mine is, ah, reconsidering.", reg: "radio", on: "radio", when: { radioId: ["collapse_half"] } },
  { id: "disp_collapse_quarter", text: "Props singing. Head for the lift, not the ore.", reg: "radio", on: "radio", when: { radioId: ["collapse_quarter"] } },
  { id: "disp_collapse_final", text: "Dispatch: last call on this shaft. Get aboard.", reg: "radio", on: "radio", when: { radioId: ["collapse_final"] } },
  { id: "disp_foreman_garrick", text: "Garrick has left the building. Please do not follow.", reg: "radio", on: "radio", when: { radioId: ["foreman_loose"] } },
  { id: "disp_blackout", text: "Breaker tripped. Stand still, count lamps, listen first.", reg: "radio", on: "radio", when: { radioId: ["blackout"] } },
  { id: "disp_held_breath", text: "Dispatch: sudden quiet on the line. Stay alert.", reg: "radio", on: "radio", when: { radioId: ["held_breath"] }, soothing: true },
];
