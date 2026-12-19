import type { BanterLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts). Stub: three sample lines only, Gemini fills the rest.

/** Squad banter and check-in presets (S15). Crew-chalk and foreman voice: gallows humour about the mine, never about anyone's perception. `trait` ties a line to a CharacterConfig trait id. */
// prettier-ignore
export const BANTER: readonly BanterLine[] = [
  { id: "banter_chalk_coffee", text: "Chalk on the wall: the coffee is down here too. Pity.", reg: "crew", on: "floor_start", when: { party: "party" } },
  { id: "banter_clasp_warm", text: "Hands are warm. That is a fact worth keeping.", reg: "wren", on: "clasp", soothing: true },
  { id: "banter_lift_count", text: "Foreman says count heads. I count four. Good.", reg: "crew", on: "lift_close", when: { party: "party", nearbyMin: 2 } },
];
