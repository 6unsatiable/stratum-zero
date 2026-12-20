import type { EpitaphLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts).

/** Recap epitaphs (S10): one line on the run summary, chosen by how the run ended. <= 30 words. */
// prettier-ignore
export const EPITAPHS: readonly EpitaphLine[] = [
  // A0 seed lines (preserved verbatim)
  { id: "epi_extract_lamp", text: "Came up with the lamp still lit. That counts for more than the cash.", cause: "extract" },
  { id: "epi_wipe_count", text: "The squad went quiet at the third bend. Wren counted the lamp ticks until the last one.", cause: "wipe" },
  { id: "epi_any_notebook", text: "Another shift in the notebook. Facts first, fear second, both written down.", cause: "any" },
  // extract
  { id: "epi_extract_rain", text: "Surface air tastes like tin and rain. Home.", cause: "extract" },
  { id: "epi_extract_math", text: "One lamp up, one lamp down. You did the arithmetic.", cause: "extract" },
  { id: "epi_extract_names", text: "Lift full. Every name accounted for.", cause: "extract" },
  { id: "epi_extract_count", text: "Same count going up as going down. Good shift.", cause: "extract" },
  { id: "epi_extract_grate", text: "Boots clattered on the surface grate. Nobody missing.", cause: "extract" },
  { id: "epi_extract_believed", text: "You believed each other. That brought you home.", cause: "extract" },
  // wipe
  { id: "epi_wipe_four", text: "Four of you went in. The mine counts four.", cause: "wipe" },
  { id: "epi_wipe_together", text: "The crew stayed together till the lamps went out.", cause: "wipe" },
  { id: "epi_wipe_banked", text: "Banked ore came home. So did your notes.", cause: "wipe" },
  { id: "epi_wipe_corner", text: "Hard shift. Everyone covered their corner.", cause: "wipe" },
  { id: "epi_wipe_garrick", text: "Garrick signs your card. He always signs it.", cause: "wipe" },
  { id: "epi_wipe_ledger", text: "The mountain closed its ledger on time.", cause: "wipe" },
  { id: "epi_wipe_canary", text: "The canary had more sense and less company.", cause: "wipe" },
  // any
  { id: "epi_any_stone", text: "The mine keeps the stone. You keep the lesson.", cause: "any" },
  { id: "epi_any_sharp", text: "Sharp eyes, hard shaft. Rest up.", cause: "any" },
  { id: "epi_any_depth", text: "Log the depth. Check the oil. Try again.", cause: "any" },
  { id: "epi_any_habit", text: "Every floor teaches one honest habit.", cause: "any" },
  { id: "epi_any_nerve", text: "You checked every shadow twice. That takes nerve.", cause: "any" },
  { id: "epi_any_rest", text: "Rest at surface. The shaft keeps nothing you remember.", cause: "any" },
  { id: "epi_any_marl", text: "Marl would have said: you went back, so he did too.", cause: "any" },
  { id: "epi_any_map", text: "Dispatch: loss of orientation. The mine took your map, not your name.", cause: "any" },
];
