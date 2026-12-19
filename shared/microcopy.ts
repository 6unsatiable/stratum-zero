import type { MicroLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts). Stub: three sample lines only, Gemini fills the rest.

/** Warm UI strings (S19), looked up by id with `micro(MICROCOPY, id, fallback)`. <= 20 words each. */
// prettier-ignore
export const MICROCOPY: readonly MicroLine[] = [
  { id: "ui_go_down", text: "Go down" },
  { id: "ui_connection_lost", text: "Connection lost. They are still down there. Retry?" },
  { id: "pause_someone", text: "Someone stopped for you." },
];
