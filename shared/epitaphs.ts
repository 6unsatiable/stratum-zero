import type { EpitaphLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts).

export type EpitaphTag =
  | "foreman"
  | "hound"
  | "husk"
  | "mimic"
  | "grinning"
  | "phantom"
  | "bleed"
  | "collapse"
  | "extract_solo"
  | "extract_squad"
  | "extract_collapse"
  | "wipe"
  | "any";

export interface TaggedEpitaph extends EpitaphLine {
  /** Optional specific death/extract cause tag so two deaths rarely read the same. */
  tag?: EpitaphTag;
}

/** Recap epitaphs (S10): one line on the run summary, chosen by how the run ended. <= 30 words. */
// prettier-ignore
export const EPITAPHS: readonly TaggedEpitaph[] = [
  // A0 seed lines (preserved verbatim)
  { id: "epi_extract_lamp", text: "Came up with the lamp still lit. That counts for more than the cash.", cause: "extract" },
  { id: "epi_wipe_count", text: "The squad went quiet at the third bend. Wren counted the lamp ticks until the last one.", cause: "wipe" },
  { id: "epi_any_notebook", text: "Another shift in the notebook. Facts first, fear second, both written down.", cause: "any" },
  // extract (general + solo + squad + collapse)
  { id: "epi_extract_rain", text: "Surface air tastes like tin and rain. Home.", cause: "extract", tag: "extract_solo" },
  { id: "epi_extract_math", text: "One lamp up, one lamp down. You did the arithmetic.", cause: "extract", tag: "extract_solo" },
  { id: "epi_extract_solo_keys", text: "One pair of boots on the cage floor. Still steady when the latch clicked.", cause: "extract", tag: "extract_solo" },
  { id: "epi_extract_solo_quiet", text: "No one to check your shoulder, so you checked it twice. That was enough.", cause: "extract", tag: "extract_solo" },
  { id: "epi_extract_solo_chalk", text: "Left your own chalk marks and followed every one of them home.", cause: "extract", tag: "extract_solo" },
  { id: "epi_extract_names", text: "Lift full. Every name accounted for.", cause: "extract", tag: "extract_squad" },
  { id: "epi_extract_count", text: "Same count going up as going down. Good shift.", cause: "extract", tag: "extract_squad" },
  { id: "epi_extract_grate", text: "Boots clattered on the surface grate. Nobody missing.", cause: "extract", tag: "extract_squad" },
  { id: "epi_extract_believed", text: "You believed each other. That brought you home.", cause: "extract", tag: "extract_squad" },
  { id: "epi_extract_squad_hands", text: "Four lamps in the cage, all burning. Nobody had to carry a spare helmet.", cause: "extract", tag: "extract_squad" },
  { id: "epi_extract_collapse_dust", text: "The cage rose out of the dust with two seconds to spare. Chalk still on your sleeves.", cause: "extract", tag: "extract_collapse" },
  { id: "epi_extract_collapse_timber", text: "The timbers gave behind your heels. The winch held anyway.", cause: "extract", tag: "extract_collapse" },
  { id: "epi_extract_collapse_breath", text: "Outran the ceiling and kept your haul. Dispatch wrote down the time twice.", cause: "extract", tag: "extract_collapse" },
  // foreman deaths
  { id: "epi_wipe_foreman_whistle", text: "The shift whistle blew where no whistle hangs. Nobody outruns the Foreman twice.", cause: "wipe", tag: "foreman" },
  { id: "epi_wipe_foreman_badge", text: "He checked your brass tag and did not like the number on it.", cause: "wipe", tag: "foreman" },
  { id: "epi_wipe_foreman_steps", text: "Heavy boots on iron grating. By the time the lamp shook, he had the corridor.", cause: "wipe", tag: "foreman" },
  { id: "epi_wipe_foreman_overtime", text: "The Foreman calls overtime when the shaft goes cold. Nobody clocks out early.", cause: "wipe", tag: "foreman" },
  // spiral hound deaths
  { id: "epi_wipe_hound_pack", text: "Low breath in the side drift. One hound holds your lamp while the second takes the corner.", cause: "wipe", tag: "hound" },
  { id: "epi_wipe_hound_collar", text: "Claws on wet slate, too fast to reload. Next shift, keep your back to stone.", cause: "wipe", tag: "hound" },
  { id: "epi_wipe_hound_scent", text: "It found the corner you hid in last floor. The dark remembers.", cause: "wipe", tag: "hound" },
  { id: "epi_wipe_hound_bend", text: "A growl from two drifts at once. Never let a hound choose the hallway.", cause: "wipe", tag: "hound" },
  // static husk deaths
  { id: "epi_wipe_husk_hum", text: "Radio snow in a miner's coat. It kept walking after the light hit it.", cause: "wipe", tag: "husk" },
  { id: "epi_wipe_husk_helmet", text: "An old lamp that never blinks. You gave it half a second too much room.", cause: "wipe", tag: "husk" },
  { id: "epi_wipe_husk_drift", text: "Slow boots in a narrow drift. Still faster than a jammed reload.", cause: "wipe", tag: "husk" },
  { id: "epi_wipe_husk_static", text: "It sounded like an open channel until it was at arm's reach.", cause: "wipe", tag: "husk" },
  // mimic deaths
  { id: "epi_wipe_mimic_voice", text: "It wore a familiar silhouette down to the tool belt. Check the shadow next time.", cause: "wipe", tag: "mimic" },
  { id: "epi_wipe_mimic_ceiling", text: "You checked every doorway and forgot to check the timber overhead.", cause: "wipe", tag: "mimic" },
  { id: "epi_wipe_mimic_alone", text: "It waited until the squad rounded the bend. Patience is its sharpest tooth.", cause: "wipe", tag: "mimic" },
  // grinning man deaths
  { id: "epi_wipe_grinning_blink", text: "You looked away for one step. That was the whole distance.", cause: "wipe", tag: "grinning" },
  { id: "epi_wipe_grinning_lamp", text: "Wide smile at the edge of the beam. Keep your eyes on it while you back out.", cause: "wipe", tag: "grinning" },
  { id: "epi_wipe_grinning_turn", text: "Never turn your back on a still figure in a lit hall.", cause: "wipe", tag: "grinning" },
  // phantom / lucidity deaths
  { id: "epi_wipe_phantom_edge", text: "The room showed two doors and both felt solid. Hold a teammate's hand before you choose.", cause: "wipe", tag: "phantom" },
  { id: "epi_wipe_phantom_hum", text: "When the hum splits in two, check the room together before you swing.", cause: "wipe", tag: "phantom" },
  { id: "epi_wipe_phantom_shadow", text: "A tall shadow in the oil smoke. A clear eye beside you would have dissolved it.", cause: "wipe", tag: "phantom" },
  { id: "epi_wipe_phantom_whisper", text: "The tunnel spoke your name first. Next shift, answer with a Reality Check.", cause: "wipe", tag: "phantom" },
  // bleed out deaths
  { id: "epi_wipe_bleed_clock", text: "You held on with one hand on the wall. Help was two bends short.", cause: "wipe", tag: "bleed" },
  { id: "epi_wipe_bleed_kit", text: "A clean bandage buys five minutes. The drift only gave you three.", cause: "wipe", tag: "bleed" },
  { id: "epi_wipe_bleed_signal", text: "Your lamp stayed upright on the gravel so the crew would find the spot.", cause: "wipe", tag: "bleed" },
  // collapse deaths
  { id: "epi_wipe_collapse_seal", text: "The shaft took its supports back on schedule. Leave earlier when the timber ticks.", cause: "wipe", tag: "collapse" },
  { id: "epi_wipe_collapse_lift", text: "Ten steps from the cage when the dust wall closed the drift.", cause: "wipe", tag: "collapse" },
  { id: "epi_wipe_collapse_bell", text: "The collapse bell rings once for warning and once for stone. You stayed for one more crate.", cause: "wipe", tag: "collapse" },
  // general wipe
  { id: "epi_wipe_four", text: "Four of you went in. The mine counts four.", cause: "wipe", tag: "wipe" },
  { id: "epi_wipe_together", text: "The crew stayed together till the lamps went out.", cause: "wipe", tag: "wipe" },
  { id: "epi_wipe_banked", text: "Banked ore came home. So did your notes.", cause: "wipe", tag: "wipe" },
  { id: "epi_wipe_corner", text: "Hard shift. Everyone covered their corner.", cause: "wipe", tag: "wipe" },
  { id: "epi_wipe_garrick", text: "Garrick signs your card. He always signs it.", cause: "wipe", tag: "wipe" },
  { id: "epi_wipe_ledger", text: "The mountain closed its ledger on time.", cause: "wipe", tag: "wipe" },
  { id: "epi_wipe_canary", text: "The canary had more sense and less company.", cause: "wipe", tag: "wipe" },
  // any
  { id: "epi_any_stone", text: "The mine keeps the stone. You keep the lesson.", cause: "any", tag: "any" },
  { id: "epi_any_sharp", text: "Sharp eyes, hard shaft. Rest up.", cause: "any", tag: "any" },
  { id: "epi_any_depth", text: "Log the depth. Check the oil. Try again.", cause: "any", tag: "any" },
  { id: "epi_any_habit", text: "Every floor teaches one honest habit.", cause: "any", tag: "any" },
  { id: "epi_any_nerve", text: "You checked every shadow twice. That takes nerve.", cause: "any", tag: "any" },
  { id: "epi_any_rest", text: "Rest at surface. The shaft keeps nothing you remember.", cause: "any", tag: "any" },
  { id: "epi_any_marl", text: "Marl would have said: you went back, so he did too.", cause: "any", tag: "any" },
  { id: "epi_any_map", text: "Dispatch: loss of orientation. The mine took your map, not your name.", cause: "any", tag: "any" },
];
