import type { EpitaphLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts). Stub: three sample lines only, Gemini fills the rest.

/** Recap epitaphs (S10): one line on the run summary, chosen by how the run ended. <= 30 words. */
// prettier-ignore
export const EPITAPHS: readonly EpitaphLine[] = [
  { id: "epi_extract_lamp", text: "Came up with the lamp still lit. That counts for more than the cash.", cause: "extract" },
  { id: "epi_wipe_count", text: "The squad went quiet at the third bend. Wren counted the lamp ticks until the last one.", cause: "wipe" },
  { id: "epi_any_notebook", text: "Another shift in the notebook. Facts first, fear second, both written down.", cause: "any" },
];
