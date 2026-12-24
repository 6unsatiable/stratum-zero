import { mulberry32, rngShuffle } from "./rng";

/**
 * Wall notes: short scraps of a dead crew's lore scattered 2-4 per floor (P17). Some are tied to a floor fact
 * (`need`) and only appear when that thing is really on the floor, so a note is also a fair warning: the hound-pack note exists
 * only on floors where hounds spawned. Pure data + a seeded picker; the server places them, the client journal collects them.
 */
export type NoteFact =
  | "flood" | "gas" | "cave_in" | "timber" | "ore" | "locked_door" | "breaker" | "trader" | "bench" | "altar" | "ambush"
  | "hound" | "husk" | "shadow" | "mimic" | "grinner" | "whisperer" | "dark";
export type LoreThreadId = "alder_survey" | "marl_roster" | "loom_cable";

export interface LoreThreadDef {
  id: LoreThreadId;
  title: string;
  author: string;
  blurb: string;
  noteIds: readonly string[];
}

export interface NoteDef {
  id: string; title: string; by: string; text: string;
  /** only drawn when the floor has this fact */
  need?: NoteFact;
  minFloor?: number; maxFloor?: number;
  /** optional multi-floor serialized lore thread id + 1-based part number */
  thread?: LoreThreadId;
  part?: number;
}

// prettier-ignore
export const NOTES: readonly NoteDef[] = [
  // ── teaching notes (tied to what is actually on the floor) ──
  { id: "note_sump", title: "Do not drink", by: "scratched in chalk", text: "DO NOT DRINK FROM THE SUMP. It is knee deep and it is quiet. Quiet is the good part: wade and nothing hears you.", need: "flood" },
  { id: "note_gas", title: "Canary", by: "Timberman R. Pask", text: "The canary stopped singing at the third bend. A gas mask from the hotbar buys you filter-seconds. Do not stand and admire the haze.", need: "gas" },
  { id: "note_cavein", title: "Roof talk", by: "Shift boss Marl", text: "Dust drifting from the roof, then a tick, then a long breath. Run the moment you hear the tick. It takes a second and a half to fall.", need: "cave_in" },
  { id: "note_timber", title: "Loose prop", by: "Timberman R. Pask", text: "One prop in the drift is only leaning. Step on the planks and the whole run of them kicks, and every ear in the mine hears.", need: "timber" },
  { id: "note_ore", title: "Seam map", by: "Surveyor M. Alder", text: "Rich ore glints in the wall. Three good swings with a pickaxe and it gives up a nugget worth carrying home. A sledgehammer is faster and louder.", need: "ore" },
  { id: "note_door", title: "Key log", by: "Stores clerk A. Finch", text: "Locked doors, two colours. The key is always on the same side of the mine as the door is not. Whatever is behind them was worth locking.", need: "locked_door" },
  { id: "note_breaker", title: "Breaker panel", by: "Eng. P. Loom", text: "The lift will not move without the breaker. Fuses are scattered, I counted. Seat every one and the elevator hums. The hum is a signal. Be somewhere else when it starts.", need: "breaker" },
  { id: "note_trader", title: "The Lamplighter", by: "unsigned", text: "A man with a lantern keeps a stall on these floors. He takes cash you have already banked, and he buys relics at sixty cents on the dollar. He always leaves when the roof starts to go.", need: "trader" },
  { id: "note_bench", title: "Bench rules", by: "Machinist Odd", text: "The workbench needs power. Three scrap copper make two noise-makers. Ore makes batteries. It will also swap a spent lamp cell for a fresh one, for a price.", need: "bench" },
  { id: "note_altar", title: "Offerings", by: "scratched in chalk", text: "The idol takes cash or it takes nerve. It always gives something back. It always sends something after.", need: "altar" },
  { id: "note_ambush", title: "Long drift", by: "Tally clerk H. Odell", text: "The long straight drift is where they wait. Do not walk it all at once. Walk it in pieces and listen between them.", need: "ambush" },
  { id: "note_hound", title: "Pack note", by: "Stableman J. Brannock", text: "Daisy would not go past the bend, and now I know why. They come in pairs, on the ceiling, and they follow sound. Crouch. Walk slowly. Throw something far.", need: "hound" },
  { id: "note_husk", title: "Wire man", by: "Stores clerk A. Finch", text: "The wired men are slow. They are never slow when you are cornered. Flares stagger them for three seconds, enough for one heavy swing.", need: "husk" },
  { id: "note_shadow", title: "Tall quiet", by: "Dr. E. Vane", text: "The tall one only exists for whoever is looking at it. Look away. Put the lamp out. Ask someone beside you if they see it.", need: "shadow" },
  { id: "note_mimic", title: "Roll call", by: "Shift boss Marl", text: "Two of Dobbs on the cage this morning. Only one answered to his name. The other waited to hear mine first.", need: "mimic" },
  { id: "note_grinner", title: "Smile at waist height", by: "Miner T. Wray", text: "It will not come near two lamps. Stand together and it goes. Stand alone and it smiles.", need: "grinner" },
  { id: "note_whisper", title: "Chalk hand", by: "Surveyor M. Alder", text: "If chalk is blooming on the wall faster than you could draw it, do not stop to read. Stand still four seconds and it knows where you are.", need: "whisperer" },
  { id: "note_dark", title: "Dead level", by: "Eng. P. Loom", text: "No lamps on this level, none that work. Keep the beam short and the squad shorter.", need: "dark", minFloor: 5 },
  // ── lore ──
  { id: "note_tally", title: "Tallies", by: "scratched in the wall", text: "Eleven strokes, then a box, then eleven more. The count of men who went down is carved there. The count of men who came up is not." },
  { id: "note_postcard", title: "Postcard", by: "Miner T. Wray", text: "Nell, they say the dark seam pays double. I told them I would take it. I did not say I was afraid. Burn this if I do not write again." },
  { id: "note_roster", title: "Roster", by: "Shift boss Marl", text: "Day shift: forty. Night shift: forty-one. We did not hire a forty-first man. He was very polite." },
  { id: "note_prayer", title: "Shift prayer", by: "Chaplain Dunn", text: "Lord of the low places, count us out as you counted us in. Let the lamp be oil enough. Let the one beside me be the one I came with." },
  { id: "note_lamp", title: "Lamp trade", by: "Machinist Odd", text: "A lamp left lit on a ledge will keep a small room honest for an hour. Do not trust a room with no lamp in it." },
  { id: "note_eyes", title: "Wall drawings", by: "Stratum Survey Co.", text: "The eyes on the north drift are not graffiti. Please do not photograph them. Please do not stare. Please stop sending us letters about them." },
  { id: "note_cage", title: "Cage bell", by: "Tally clerk H. Odell", text: "The cage bell rang at 3 a.m. with nobody on the rope. Garrick says it is the cable settling. The cable is on the floor of my office." },
  { id: "note_pony", title: "Pit pony", by: "Stableman J. Brannock", text: "Daisy has gone to the surface by herself. I do not know how. I know she did not use the lift." },
  { id: "note_lullaby", title: "Lullaby", by: "Doctor Vane", text: "Men hum to themselves down here, always the same four bars, always in the lift. I asked three of them what the tune was. None had heard it before." },
  { id: "note_pay", title: "Pay slip", by: "Stores clerk A. Finch", text: "Dock: one day for unauthorised rest. Bonus: one day for finding the missing crew. They are the same day. Make of that what you will." },
  { id: "note_foreman", title: "Standing order", by: "J. Garrick, Foreman", text: "When the roof starts to talk, you go to the lift. You do not go back for a friend. You go back for a friend and then you are the friend." },
  { id: "note_stair", title: "Stair count", by: "scratched in chalk", text: "There are 214 steps to the surface. There are 214 steps down. On the way up I counted 217." },
  { id: "note_salt", title: "Salt line", by: "Chaplain Dunn", text: "A circle of chalk and salt will keep the quiet things from forming inside it. It will not keep the loud things out." },
  { id: "note_last", title: "Last one in", by: "unsigned", text: "If you are reading this the lamp is still lit and so are you. Keep both going. Count your squad when the lift opens, and again when it closes." },
  { id: "note_echo", title: "Echo", by: "Surveyor M. Alder", text: "I called out and something answered in my own voice, a half second early. It knew what I was going to say. It was right." },
  { id: "note_bank", title: "Cash and carry", by: "Eng. P. Loom", text: "What you carry is lost if you fall. What you bank is yours. The lift will not argue." },
  { id: "note_deep", title: "Deeper", by: "Shift boss Marl", text: "Every floor down the pay goes up and the faces in the cage go down. I used to count them. Now I count the ones that come back.", minFloor: 6 },
  { id: "note_foremans_rest", title: "Rest", by: "J. Garrick, Foreman", text: "At the bottom there is a room with a chair in it. I sat down. I have not been able to stand since.", minFloor: 9 },
  // ── multi-floor lore threads (NEXT_WORK E) ──
  { id: "thread_alder_1", title: "East Drift Tape (1/4)", by: "Surveyor M. Alder", text: "Chained the east drift twice with brass tape. Forty-two metres going in, fifty-six coming back. Check the plumb line next shift.", minFloor: 1, maxFloor: 3, thread: "alder_survey", part: 1 },
  { id: "thread_alder_2", title: "Chalk Benchmark (2/4)", by: "Surveyor M. Alder", text: "Cut a clean arrow into the slate at station four. By midday it sat three paces further down the rib. The rock is not sliding.", minFloor: 3, maxFloor: 5, thread: "alder_survey", part: 2 },
  { id: "thread_alder_3", title: "Fourth Shaft (3/4)", by: "Surveyor M. Alder", text: "Company blueprint shows three shafts below level five. My lamp found timbering for a fourth, older than the hoist house.", minFloor: 6, maxFloor: 8, thread: "alder_survey", part: 3 },
  { id: "thread_alder_4", title: "Final Bearing (4/4)", by: "Surveyor M. Alder", text: "Stopped taping the walls and started timing my boots. Keep the needle north-east when the drift widens. The cage still answers.", minFloor: 9, maxFloor: 12, thread: "alder_survey", part: 4 },
  { id: "thread_marl_1", title: "Extra Brass Check (1/4)", by: "Shift boss Marl", text: "Forty men on the board, forty-one brass tags on the hook. Checked the ink twice. Nobody signed for number forty-one.", minFloor: 1, maxFloor: 3, thread: "marl_roster", part: 1 },
  { id: "thread_marl_2", title: "Crib Room Tin (2/4)", by: "Shift boss Marl", text: "Found an extra lunch tin on the bench, clean lid, dry bread inside. The crew swore it was not theirs. Nobody threw it out.", minFloor: 3, maxFloor: 5, thread: "marl_roster", part: 2 },
  { id: "thread_marl_3", title: "Good Advice (3/4)", by: "Shift boss Marl", text: "Whoever hangs tag forty-one left chalk arrows around a bad roof on six. Polite, careful, never stands in two lamps at once.", minFloor: 6, maxFloor: 8, thread: "marl_roster", part: 3 },
  { id: "thread_marl_4", title: "Cage Weight (4/4)", by: "Shift boss Marl", text: "Scale at the headframe reads one man heavier going down than coming up. Count your squad by voice before you pull the bell.", minFloor: 9, maxFloor: 12, thread: "marl_roster", part: 4 },
  { id: "thread_loom_1", title: "Winding Drum (1/4)", by: "Eng. P. Loom", text: "Winding drum ticked twelve turns at 03:00 with the brake pinned. Grease on the sheave was still warm when I reached the landing.", minFloor: 1, maxFloor: 3, thread: "loom_cable", part: 1 },
  { id: "thread_loom_2", title: "Warm Shoes (2/4)", by: "Eng. P. Loom", text: "Brake shoes smelled of scorched hemp after an empty night shift. Logged the gauge pressure. Garrick told me to oil the bell and forget it.", minFloor: 3, maxFloor: 5, thread: "loom_cable", part: 2 },
  { id: "thread_loom_3", title: "Unbooked Stop (3/4)", by: "Eng. P. Loom", text: "Found a chalk mark on the cable thirty metres past level eight. The hoist has been stopping somewhere between the numbered landings.", minFloor: 6, maxFloor: 8, thread: "loom_cable", part: 3 },
  { id: "thread_loom_4", title: "Manual Cutoff (4/4)", by: "Eng. P. Loom", text: "Wired a brass bypass beside the floor-nine breaker. If the cage tries to move without a bell, pull the handle once and hold your ground.", minFloor: 9, maxFloor: 12, thread: "loom_cable", part: 4 },
];
export const NOTE_BY_ID: ReadonlyMap<string, NoteDef> = new Map(NOTES.map((n) => [n.id, n]));

export const LORE_THREADS: readonly LoreThreadDef[] = [
  {
    id: "alder_survey",
    title: "Surveyor Alder's Drift",
    author: "Surveyor M. Alder",
    blurb: "Four field measurements of a corridor that refused to stay the same length.",
    noteIds: ["thread_alder_1", "thread_alder_2", "thread_alder_3", "thread_alder_4"],
  },
  {
    id: "marl_roster",
    title: "The Forty-First Man",
    author: "Shift boss Marl",
    blurb: "Four shift-board entries tracking an extra brass check nobody signed out.",
    noteIds: ["thread_marl_1", "thread_marl_2", "thread_marl_3", "thread_marl_4"],
  },
  {
    id: "loom_cable",
    title: "Eng. Loom's Hoist Log",
    author: "Eng. P. Loom",
    blurb: "Four hoist-house notes on a cage that kept running after the bell stopped.",
    noteIds: ["thread_loom_1", "thread_loom_2", "thread_loom_3", "thread_loom_4"],
  },
];

export interface LoreThreadProgress {
  thread: LoreThreadDef;
  foundCount: number;
  total: number;
  parts: Array<{ note: NoteDef; found: boolean }>;
}

/** Group found wall note ids into multi-floor lore thread progress (pure). */
export function loreThreadProgress(foundIds: ReadonlySet<string> | readonly string[]): LoreThreadProgress[] {
  const has = Array.isArray(foundIds) ? (id: string) => foundIds.includes(id) : (id: string) => (foundIds as ReadonlySet<string>).has(id);
  return LORE_THREADS.map((thread) => {
    const parts = thread.noteIds
      .map((id) => NOTE_BY_ID.get(id))
      .filter((n): n is NoteDef => !!n)
      .map((note) => ({ note, found: has(note.id) }));
    return { thread, foundCount: parts.filter((p) => p.found).length, total: parts.length, parts };
  });
}

/**
 * Choose `count` notes for a floor. Tied notes whose fact is present are preferred (at most two), followed by at most one
 * in-range serialized lore thread part (advancing threads in order across floors), then seeded standalone lore.
 * `facts` is what the server really put on the floor; `have` are the note ids already used this run so lore does not repeat.
 */
export function pickNotes(seed: number, floor: number, count: number, facts: ReadonlySet<NoteFact>, have: ReadonlySet<string> = new Set()): NoteDef[] {
  const rng = mulberry32((seed ^ 0x6e07e5) >>> 0);
  const ok = (n: NoteDef) => (n.minFloor ?? 0) <= floor && (n.maxFloor ?? 999) >= floor && !have.has(n.id);
  const tied = rngShuffle(rng, NOTES.filter((n) => n.need && facts.has(n.need) && ok(n)));
  const threadCands = rngShuffle(
    rng,
    NOTES.filter((n) => {
      if (!n.thread || !ok(n)) return false;
      if ((n.part ?? 1) <= 1) return true;
      const t = LORE_THREADS.find((x) => x.id === n.thread);
      const prevId = t?.noteIds[(n.part ?? 1) - 2];
      // prefer continuing a started thread, or allow deep-floor pickup even if earlier parts were missed
      return !prevId || have.has(prevId) || floor >= (n.minFloor ?? 1);
    })
  );
  // Put continuations (where previous part is already in `have`) ahead of fresh deep-floor pickups
  threadCands.sort((a, b) => {
    const cont = (n: NoteDef) => {
      if ((n.part ?? 1) <= 1) return 1;
      const t = LORE_THREADS.find((x) => x.id === n.thread);
      const prevId = t?.noteIds[(n.part ?? 1) - 2];
      return prevId && have.has(prevId) ? 2 : 0;
    };
    return cont(b) - cont(a);
  });
  const lore = rngShuffle(rng, NOTES.filter((n) => !n.need && !n.thread && ok(n)));
  const out: NoteDef[] = [];
  for (const n of tied) { if (out.length >= Math.min(2, count)) break; out.push(n); }
  if (out.length < count && threadCands.length > 0) out.push(threadCands[0]!);
  for (const n of lore) { if (out.length >= count) break; out.push(n); }
  for (const n of threadCands.slice(1)) { if (out.length >= count) break; out.push(n); }
  for (const n of tied) { if (out.length >= count) break; if (!out.includes(n)) out.push(n); }
  return out.slice(0, count);
}
