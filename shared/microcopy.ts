import type { MicroLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts).

/** Warm UI strings (S19), looked up by id with `micro(MICROCOPY, id, fallback)`. <= 20 words each. */
// prettier-ignore
export const MICROCOPY: readonly MicroLine[] = [
  // A0 seed lines (preserved verbatim)
  { id: "ui_go_down", text: "Go down" },
  { id: "ui_connection_lost", text: "Connection lost. They are still down there. Retry?" },
  { id: "pause_someone", text: "Someone stopped for you." },
  // Additional A4 microcopy
  { id: "ui_go_up", text: "Go back up" },
  { id: "pause_wait", text: "The mine waits. You do not have to." },
  { id: "scares_explain", text: "Wren hears and sees things others cannot. It is also why Wren notices what others miss." },
  { id: "check_good", text: "Cleared. Thank you for checking." },
  { id: "check_real", text: "Confirmed solid. You are steady." },
  { id: "bank_safe", text: "Sent up to the surface vault." },
  { id: "empty_pack", text: "Pack empty. Good room for ore." },
  { id: "lift_count", text: "Count heads before the gate shuts." },
  { id: "recap_retry", text: "Rest up, then go back down." },
];
