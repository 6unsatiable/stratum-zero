import type { BarkLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts). Stub: three sample lines only, Gemini fills the rest.

/** Wren's inner voice (S01). reg "wren" = first person, warm italic, bottom-left. reg "intrusive" = second person, cold, thin (dropped under Scares: Soft/Off). */
// prettier-ignore
export const BARKS: readonly BarkLine[] = [
  { id: "bark_floor_start_count", text: "Okay. Breathe. Count the exits.", reg: "wren", on: "floor_start" },
  { id: "bark_dissolved_lighter", text: "Nothing there. Good. One less thing to carry.", reg: "wren", on: "check_dissolved" },
  { id: "bark_lamp_low_facts", text: "Lamp is low. Small facts first: next light, then breathe.", reg: "wren", on: "lamp_low" },
  { id: "bark_grounded_floor", text: "Floor under my boots. Walls where walls go.", reg: "wren", on: "grounded", soothing: true },
  { id: "bark_verified_marked", text: "Real, and now everyone knows where it is.", reg: "wren", on: ["verified", "check_real"] },
  { id: "bark_paused_someone", text: "{by} stopped the clock for you.", reg: "crew", on: "paused", when: { self: false }, soothing: true },
  { id: "bark_breath_begin", text: "Quiet. Good. Breathe out and count the lamp ticks.", reg: "wren", on: "held_breath", when: { breath: "begin" }, soothing: true },
  { id: "bark_breath_tell", text: "Lamp ticked. Okay. Eyes up, hands ready.", reg: "wren", on: "held_breath", when: { breath: "tell" } },
  { id: "bark_blackout_behind", text: "Someone is standing behind you.", reg: "intrusive", on: "blackout", when: { band: ["fractured", "psychosis"] }, lie: true },
];
