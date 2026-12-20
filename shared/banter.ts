import type { BanterLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts).

/** Squad banter and check-in presets (S15). Crew-chalk and foreman voice: gallows humour about the mine, never about anyone's perception. `trait` ties a line to a CharacterConfig trait id. */
// prettier-ignore
export const BANTER: readonly BanterLine[] = [
  // A0 seed lines (preserved verbatim)
  { id: "banter_chalk_coffee", text: "Chalk on the wall: the coffee is down here too. Pity.", reg: "crew", on: "floor_start", when: { party: "party" } },
  { id: "banter_clasp_warm", text: "Hands are warm. That is a fact worth keeping.", reg: "wren", on: "clasp", soothing: true },
  { id: "banter_lift_count", text: "Foreman says count heads. I count four. Good.", reg: "crew", on: "lift_close", when: { party: "party", nearbyMin: 2 } },
  // Party & trait banter
  { id: "banter_hauler_pack", text: "Pack straps creak honest. Good weight today.", reg: "crew", on: "pickup", trait: "hauler" },
  { id: "banter_skeptic_check", text: "Told you. Boring is good.", reg: "crew", on: "check_clear", trait: "skeptic", soothing: true },
  { id: "banter_skeptic_real", text: "Two seconds to check beats ten minutes guessing.", reg: "crew", on: "check_real", trait: "skeptic" },
  { id: "banter_quiet_step", text: "Heel first, toe second. Dry timber.", reg: "crew", on: "floor_start", trait: "quiet_step", when: { party: "party" } },
  { id: "banter_hoarder_ours", text: "Mine. Ours. Mine. Okay, ours.", reg: "crew", on: "pickup", trait: "hoarder" },
  { id: "banter_clasp_ready", text: "Warm hands. Ready when you are.", reg: "crew", on: "clasp", when: { party: "party" }, soothing: true },
  { id: "banter_names_go", text: "Everyone say your name. Go.", reg: "crew", on: "blackout", when: { party: "party" }, soothing: true },
  { id: "banter_down_coming", text: "Steady. On my way to {name}.", reg: "crew", on: "teammate_down", when: { party: "party" } },
  { id: "banter_verified_good", text: "Good eye. Logged.", reg: "crew", on: "verified", when: { party: "party" }, soothing: true },
  { id: "banter_grounded_solo", text: "Say my own name aloud. Still here.", reg: "wren", on: "grounded", when: { party: "party" }, soothing: true },
  { id: "banter_lift_open", text: "Count heads once more before we step in.", reg: "crew", on: "lift_open", when: { party: "party" }, soothing: true },
];
