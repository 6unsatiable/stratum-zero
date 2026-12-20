import type { TipLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts).

/** Loading and brief tips (S20): teach one true thing and set the mood. <= 20 words. */
// prettier-ignore
export const TIPS: readonly TipLine[] = [
  // A0 seed lines (preserved verbatim)
  { id: "tip_back_to_wall", text: "Put your back to a wall to hear more of the room.", where: "loading" },
  { id: "tip_lamp_decision", text: "Your lamp is a decision.", where: "any" },
  { id: "tip_count_heads", text: "Count heads when the lift opens, and again when it closes.", where: "brief" },
  // loading / brief / any
  { id: "tip_two_lamps", text: "Two lamps beat a Grinner.", where: "any" },
  { id: "tip_check_free", text: "Asking for a Reality Check costs nothing.", where: "any" },
  { id: "tip_believe_first", text: "Your friend sees what you cannot. Believe them first, argue second.", where: "brief" },
  { id: "tip_bank_early", text: "Bank early at even floors. Unbanked loot stays if you wipe.", where: "loading" },
  { id: "tip_dry_echo", text: "Dry sounds with no room echo deserve a Reality Check.", where: "loading" },
  { id: "tip_pocket_watch", text: "The Pocket Watch freezes real glints. Fakes keep jittering.", where: "any" },
  { id: "tip_flares_luc", text: "Road flares restore lucidity while they burn. Stand close.", where: "loading" },
  { id: "tip_crouch_quiet", text: "Crouching cuts footsteps and buys time near hounds.", where: "any" },
  { id: "tip_pick_timber", text: "A pickaxe breaks rotten timber faster than it breaks rock.", where: "any" },
  { id: "tip_chalk_ward", text: "Chalk Wards stop private illusions from forming inside the ring.", where: "loading" },
  { id: "tip_gun_noise", text: "Heavy gunshots invite every ear on the floor.", where: "any" },
  { id: "tip_noise_maker", text: "Noise-Makers drag hunting ears down empty side shafts.", where: "loading" },
  { id: "tip_smoke_flare", text: "Smoke Flares break line of sight when a hallway pinches.", where: "loading" },
  { id: "tip_gas_mask", text: "Keep a Gas Mask in the hotbar on Seepage levels.", where: "brief" },
  { id: "tip_fuses_loop", text: "Breaker fuses sit near rooms off the main haulage loop.", where: "loading" },
  { id: "tip_sledge_stagger", text: "Sledgehammers stagger hulking threats and smash cracked walls.", where: "any" },
  { id: "tip_blast_clear", text: "Blast Charges clear rubble fast. Stand clear before firing.", where: "any" },
  { id: "tip_settling", text: "When the lamps dip for six seconds, the mine is settling.", where: "loading" },
  { id: "tip_clasp", text: "Press E beside a squadmate to clasp hands and steady nerve.", where: "brief" },
  { id: "tip_revive_first", text: "A downed miner outranks the trader stall. Stabilise first.", where: "brief" },
  { id: "tip_two_press", text: "Two presses confirm PUSH or EXTRACT so nobody gets stranded.", where: "brief" },
  { id: "tip_guide_t", text: "Hold T to flash the path-following guide arrow.", where: "any" },
  { id: "tip_inv_i", text: "Press I to open your pack and stack matching ores.", where: "any" },
  { id: "tip_even_lift", text: "Even floors hold the Freight Elevator. Odd floors descend.", where: "loading" },
  { id: "tip_foreman_tell", text: "The Foreman telegraphs with dust, lamp buzz, and low tremor.", where: "loading" },
  { id: "tip_silence_3s", text: "Three seconds of sudden silence often means he is close.", where: "loading" },
  { id: "tip_blackout_stop", text: "Blackouts are survivable. Stop, listen, and count your exits.", where: "loading" },
  { id: "tip_contact_shadow", text: "Real creatures cast contact shadows under their feet.", where: "any" },
  { id: "tip_battery_30", text: "Under 30% battery, the headlamp cone tightens hard.", where: "any" },
  { id: "tip_pause_squad", text: "Pausing holds the entire mine still for your squad.", where: "brief" },
  { id: "tip_five_things", text: "Five things you can see. Start with your own boots.", where: "any" },
  { id: "tip_check_beats", text: "Checking beats guessing every single shift.", where: "any" },
];
