// SOUL A2: Environmental wall text, posters, company memos, graffiti, tallies, and Wren's own neat hand.
// Deterministic per-floor selection; cosmetic only; Tone Bible compliant.

export type MemoKind = "poster" | "memo" | "graffiti" | "tally" | "own_hand";

export interface WallMemo {
  id: string;
  kind: MemoKind;
  biome?: string;
  minFloor?: number;
  text: string;
}

export const WALL_MEMOS: readonly WallMemo[] = [
  // posters (company bureaucratic gallows humour)
  { id: "p01", kind: "poster", text: "WHO IS YOUR BUDDY TODAY? If you cannot say, go back up." },
  { id: "p02", kind: "poster", text: "IF IT FOLLOWS YOU, CHECK TWICE. IF IT FOLLOWS EVERYONE, RUN." },
  { id: "p03", kind: "poster", text: "RESILIENCE IS A CHOICE. SO IS THE EXIT." },
  { id: "p04", kind: "poster", text: "SAFETY NOTICE: Report extra footsteps to your shift lead at surface." },
  { id: "p05", kind: "poster", text: "YOUR LAMP IS COMPANY PROPERTY. PLEASE RETURN INSIDE IT." },
  { id: "p06", kind: "poster", text: "DO NOT NAME THE SOUNDS. NAMES MAKE PAPERWORK." },
  { id: "p07", kind: "poster", text: "TWO PAIRS OF EYES BEAT ONE. BRING A SECOND PAIR." },
  { id: "p08", kind: "poster", text: "ORE QUOTA IS NOT WORTH A BROKEN LEG. BANK EARLY." },
  { id: "p09", kind: "poster", text: "LOST AN HOUR? LOG IT ON FORM 12-B." },
  { id: "p10", kind: "poster", text: "CHECK YOUR RAIL BEFORE YOU CHECK YOUR WATCH." },
  // memos
  { id: "m01", kind: "memo", text: "Re: Room 4B. Please stop referring to it as 4B. Thank you, Management." },
  { id: "m02", kind: "memo", text: "Maintenance: lift bell rings twice when empty. Normal." },
  { id: "m03", kind: "memo", text: "Inventory: 12 lamps signed out, 12 lamps returned, 13 hooks used." },
  { id: "m04", kind: "memo", text: "Shift C left chalk arrows pointing up. Arrow paint was dry in 1994." },
  { id: "m05", kind: "memo", biome: "seepage", text: "The water is not deeper. Check your boots anyway." },
  { id: "m06", kind: "memo", biome: "seepage", text: "Pump 3 hums in B-flat. Ignore the one in D." },
  { id: "m07", kind: "memo", biome: "sub_basalt", text: "Basalt holds heat for days. Touch nothing without gloves." },
  { id: "m08", kind: "memo", biome: "sub_basalt", text: "Surveyor's note: compass settles north if you hold still for six seconds." },
  { id: "m09", kind: "memo", biome: "scribble_core", minFloor: 7, text: "Memo unreadable except the footer: COUNT THE DOORWAYS." },
  { id: "m10", kind: "memo", minFloor: 5, text: "Breaker box 2 latches cleanly on the second try." },
  // graffiti (crew voice)
  { id: "g01", kind: "graffiti", text: "Dobbs was here. Twice, apparently." },
  { id: "g02", kind: "graffiti", text: "Ask before you swing." },
  { id: "g03", kind: "graffiti", text: "LEFT DOOR DRIFTS. RIGHT DOOR HOLDS." },
  { id: "g04", kind: "graffiti", text: "Don't chase the yellow lamp." },
  { id: "g05", kind: "graffiti", text: "Good timber here. Rest a minute." },
  { id: "g06", kind: "graffiti", biome: "seepage", text: "Listen for the slow drip. Fast drip is steps." },
  { id: "g07", kind: "graffiti", biome: "sub_basalt", text: "COLD WALL = OUTSIDE EDGE." },
  { id: "g08", kind: "graffiti", minFloor: 6, text: "If the hoist hums, it's real." },
  { id: "g09", kind: "graffiti", minFloor: 7, text: "WE LEFT A FUSE BY THE PIPE. CHECK." },
  { id: "g10", kind: "graffiti", text: "Hold hands at the lift. Stupid rule. Works." },
  // own_hand (Wren's neat block caps — grounding, factual, careful)
  { id: "o01", kind: "own_hand", text: "DAY 3. LOGGED 14 ODD THINGS. 11 TURNED OUT TO BE ODD." },
  { id: "o02", kind: "own_hand", text: "LAMP OIL: 3. PICKS: 1. DOBBS: PRESENT. GOOD." },
  { id: "o03", kind: "own_hand", text: "EXITS FACE NORTH ON ODD FLOORS. CHECK ANYWAY." },
  { id: "o04", kind: "own_hand", text: "IF A SOUND HAS NO ECHO, STEP BACK AND TEST." },
  { id: "o05", kind: "own_hand", text: "FIVE THINGS: IRON, CHALK, DUST, OIL, BREATH." },
  { id: "o06", kind: "own_hand", minFloor: 4, text: "STILL WRITING NEAT. THAT MEANS STILL STEADY." },
  { id: "o07", kind: "own_hand", minFloor: 7, text: "BENCH ON LEFT. NOTE: I CHECKED THE HINGES." },
  { id: "o08", kind: "own_hand", text: "BANK AT TWO. NEVER WAIT FOR FOUR." },
  // tallies (thin deep floors)
  { id: "t01", kind: "tally", minFloor: 3, text: "||||  ||||  ||" },
  { id: "t02", kind: "tally", minFloor: 5, text: "FOUR." },
  { id: "t03", kind: "tally", minFloor: 7, text: "STILL COUNTING." },
  { id: "t04", kind: "tally", minFloor: 9, text: "FIVE?" },
  { id: "t05", kind: "tally", minFloor: 11, text: "ONE LAMP. STILL LIT." },
];
