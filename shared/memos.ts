import type { MemoLine } from "./soulEvents";
// Content table owned by Gemini (docs/SOUL_PLAN.md ownership map). Shape is the contract in shared/soulEvents.ts; docs/SOUL_HOOKS.md says how to add a line.
// Tone bible: docs/SOUL_PLAN.md lines 19-65 (lint: shared/soulCopy.test.ts).

/** Wall text (S09): posters, memos, graffiti and private apophenia notes. <= 30 words each. `theme` limits a line to floor themes. */
// prettier-ignore
export const MEMOS: readonly MemoLine[] = [
  // A0 seed lines (preserved verbatim)
  { id: "memo_poster_lamps", text: "SAFETY NOTICE. Your lamp is not a luxury. Report dim lamps to the lamp room before the lamp room reports you.", kind: "poster" },
  { id: "memo_memo_roster", text: "Shift roster amended. Four went down on the morning cage. Please do not ask how many we expect on the evening one.", kind: "memo", floorMin: 3 },
  { id: "memo_graffiti_doors", text: "Doors do not move. Check anyway. Signed, someone who checked.", kind: "graffiti" },
  // Posters
  { id: "memo_poster_buddy", text: "WHO IS YOUR BUDDY TODAY? If you cannot say, go back up.", kind: "poster" },
  { id: "memo_poster_follow", text: "IF IT FOLLOWS YOU, CHECK TWICE. IF IT FOLLOWS EVERYONE, RUN.", kind: "poster" },
  { id: "memo_poster_resilience", text: "RESILIENCE IS A CHOICE. SO IS THE EXIT.", kind: "poster" },
  { id: "memo_poster_steps", text: "SAFETY NOTICE: Report extra footsteps to your shift lead at surface.", kind: "poster" },
  { id: "memo_poster_property", text: "YOUR LAMP IS COMPANY PROPERTY. PLEASE RETURN INSIDE IT.", kind: "poster" },
  { id: "memo_poster_names", text: "DO NOT NAME THE SOUNDS. NAMES MAKE PAPERWORK.", kind: "poster" },
  { id: "memo_poster_eyes", text: "TWO PAIRS OF EYES BEAT ONE. BRING A SECOND PAIR.", kind: "poster" },
  { id: "memo_poster_quota", text: "ORE QUOTA IS NOT WORTH A BROKEN LEG. BANK EARLY.", kind: "poster" },
  { id: "memo_poster_hour", text: "LOST AN HOUR? LOG IT ON FORM 12-B.", kind: "poster" },
  { id: "memo_poster_rail", text: "CHECK YOUR RAIL BEFORE YOU CHECK YOUR WATCH.", kind: "poster" },
  // Memos
  { id: "memo_room_4b", text: "Re: Room 4B. Please stop referring to it as 4B. Thank you, Management.", kind: "memo" },
  { id: "memo_lift_bell", text: "Maintenance: lift bell rings twice when empty. Normal.", kind: "memo" },
  { id: "memo_hooks", text: "Inventory: 12 lamps signed out, 12 lamps returned, 13 hooks used.", kind: "memo", floorMin: 2 },
  { id: "memo_arrows_94", text: "Shift C left chalk arrows pointing up. Arrow paint was dry in 1994.", kind: "memo", floorMin: 3 },
  { id: "memo_water_boots", text: "The water is not deeper. Check your boots anyway.", kind: "memo", theme: ["flooded_shaft"] },
  { id: "memo_pump_bflat", text: "Pump 3 hums in B-flat. Ignore the one in D.", kind: "memo", theme: ["flooded_shaft"] },
  { id: "memo_basalt_heat", text: "Basalt holds heat for days. Touch nothing without gloves.", kind: "memo", floorMin: 5 },
  { id: "memo_compass_north", text: "Surveyor's note: compass settles north if you hold still for six seconds.", kind: "memo", floorMin: 4 },
  { id: "memo_breaker_latch", text: "Breaker box 2 latches cleanly on the second try.", kind: "memo", floorMin: 2 },
  { id: "memo_unreadable", text: "Memo unreadable except the footer: COUNT THE DOORWAYS.", kind: "memo", floorMin: 7 },
  // Graffiti
  { id: "memo_graf_dobbs", text: "Dobbs was here. Twice, apparently.", kind: "graffiti" },
  { id: "memo_graf_ask", text: "Ask before you swing.", kind: "graffiti" },
  { id: "memo_graf_left_door", text: "LEFT DOOR DRIFTS. RIGHT DOOR HOLDS.", kind: "graffiti" },
  { id: "memo_graf_yellow", text: "Do not chase the yellow lamp.", kind: "graffiti" },
  { id: "memo_graf_timber", text: "Good timber here. Rest a minute.", kind: "graffiti" },
  { id: "memo_graf_drip", text: "Listen for the slow drip. Fast drip is steps.", kind: "graffiti", theme: ["flooded_shaft"] },
  { id: "memo_graf_cold", text: "COLD WALL = OUTSIDE EDGE.", kind: "graffiti" },
  { id: "memo_graf_hoist", text: "If the hoist hums, it is real.", kind: "graffiti", floorMin: 4 },
  { id: "memo_graf_clasp", text: "Hold hands at the lift. Stupid rule. Works.", kind: "graffiti" },
  // Wren's neat block caps (own_hand / note)
  { id: "memo_own_day3", text: "DAY 3. LOGGED 14 ODD THINGS. 11 TURNED OUT TO BE ODD.", kind: "apophenia" },
  { id: "memo_own_oil", text: "LAMP OIL: 3. PICKS: 1. DOBBS: PRESENT. GOOD.", kind: "apophenia" },
  { id: "memo_own_echo", text: "IF A SOUND HAS NO ECHO, STEP BACK AND TEST.", kind: "apophenia" },
  { id: "memo_own_five", text: "FIVE THINGS: IRON, CHALK, DUST, OIL, BREATH.", kind: "apophenia" },
  { id: "memo_own_neat", text: "STILL WRITING NEAT. THAT MEANS STILL STEADY.", kind: "apophenia", floorMin: 4 },
  { id: "memo_own_bank", text: "BANK AT TWO. NEVER WAIT FOR FOUR.", kind: "apophenia" },
  { id: "memo_own_counting", text: "STILL COUNTING.", kind: "apophenia", floorMin: 7 },
  { id: "memo_own_one_lamp", text: "ONE LAMP. STILL LIT.", kind: "apophenia", floorMin: 10 },
];
