import { ENEMY_STATS, LAMP_EATER, type EnemyId } from "@stratum/shared";

/** Static copy for the journal, loading screens and hints. Pure data: no DOM, no storage. */

export interface BeastEntry {
  id: EnemyId; name: string; alias: string; reality: "Shared" | "Private" | "Private / Shared" | "Shared (disguised)" | "Shared (timer)";
  motif: string;
  /** shown only once the creature has been met */
  lore: string[];
  /** always shown: this is the game teaching you, not hiding from you */
  counter: string[];
  /** one-line first-encounter hint */
  hint: string;
  /** wording for a lone miner, where `hint` or the first counter asks for a second person */
  soloHint?: string; soloCounter?: string;
  danger: 1 | 2 | 3 | 4 | 5;
  /** how to read it apart from the real thing */
  tell: string;
}

const ALL_BEASTS: BeastEntry[] = [
  {
    id: "shadow_tall", name: "Shadow Person", alias: "The Tall Quiet", reality: "Private / Shared",
    motif: "A faceless ink silhouette nearly three metres tall. Fingers too long. Two pinpricks of white where eyes would be.",
    lore: [
      "Every shift crew has a name for it. The day shift called it the Tall Quiet. The night shift stopped calling it anything.",
      "It never rushes. It stands where a timber prop should be and waits for you to notice. The ones who stared back were found sitting very still, hands folded, eyes open.",
      "Survey note, 14th: it was not there when I held the lamp on the wall. It was there when I looked away. Both are true. I am writing both down.",
    ],
    counter: ["Do not stare. Looking straight at it builds its anger for about two and a half seconds, then it lunges.", "Cut your headlamp and walk past. In the dark it loses interest.", "If it is private, a clear-minded teammate can shatter it with a Reality Check."],
    hint: "A tall shape that only you can see? Look away and kill your lamp. Do not stare.", danger: 3,
    tell: "Pinprick white eyes and fingers that reach the knees. It makes no footsteps.",
  },
  {
    id: "eye_cluster", name: "Wall Watcher", alias: "The Scratched Eyes", reality: "Private",
    motif: "A mass of a dozen frantic ballpoint eyes scratched into the tunnel wall, all of them following you.",
    lore: [
      "Found on the north drift, level 3. Whoever drew them used a ballpoint pen pressed hard enough to tear the plaster. The ink is still wet.",
      "They do not move. They do not need to. Nothing in the dark is as tiring as being looked at by something that cannot blink.",
      "Foreman's order, posted by the cage: any man who sees the eyes is to report to the surface. The order is signed in the same ink.",
    ],
    counter: ["Break line of sight. Step round a corner and the drain stops.", "It cannot move, so you can always leave. Do not stand and argue with it.", "A teammate's Reality Check dissolves it for good."],
    hint: "Eyes on the wall are draining your Lucidity. Break line of sight or have a teammate check it.", soloHint: "Eyes on the wall are draining your Lucidity. Break line of sight or hold the eye on them.", danger: 2,
    tell: "It sits flat on the wall like a decal and drains Lucidity fast while it can see you.",
  },
  {
    id: "static_husk", name: "Static Husk", alias: "The Wired Man", reality: "Shared",
    motif: "A tall skeletal figure wrapped in scribbled barbed wire and jittering vertex spikes. Everyone sees it. Everyone bleeds for it.",
    lore: [
      "The company issued wire for the tunnel guides. Somewhere below level 2, the wire started issuing itself.",
      "It walks slowly, which is the cruel part. You always have time to see it coming and never enough to feel safe about it.",
      "It is not a hallucination. Ask anyone who has stood in its way. The scars are real.",
    ],
    counter: ["It is real and shared, so fight it. A heavy swing from the pickaxe hurts it badly.", "A flare staggers it for about three seconds. Use that window.", "It is slow. Back down a corridor while a teammate hits it from behind."],
    hint: "A wired husk is real and everyone can see it. Stagger it with a flare and hit it hard.", soloHint: "A wired husk is real. Hit it with the heavy swing; a flare staggers it.", soloCounter: "It is real, so fight it. A heavy swing from the pickaxe hurts it badly.", danger: 3,
    tell: "Everyone in the squad can see it, and it throws sparks when struck.",
  },
  {
    id: "mimic", name: "Doppelganger", alias: "The Borrowed Face", reality: "Shared (disguised)",
    motif: "It wears a teammate's coat, helmet and walk. The walk is wrong: six frames a second, the neck turned a few degrees too far.",
    lore: [
      "It learns you by standing near you. The voice comes later, played backwards, like a tape rewound against the grain.",
      "Two men came up on the same cage in the same coat. Only one of them signed the log. The other one smiled when we asked.",
      "A strike breaks the disguise. What is underneath is thin, many-legged and very fast.",
    ],
    counter: ["Ask a question only your real teammate can answer, or watch for the stiff six-frame walk.", "Any hit breaks the disguise. Strike first if you are unsure.", "Its voice is reversed. If a teammate sounds wrong, trust the sound."],
    hint: "A teammate that moves wrong may not be a teammate. Hit them or ask them something.", soloHint: "You came down alone. Whoever that is, hit it.", danger: 4,
    tell: "Jerky animation, a wrong neck angle, and speech that sounds like a rewound tape.",
  },
  {
    id: "whisperer", name: "Tunnel Whisperer", alias: "The Chalk Hand", reality: "Private",
    motif: "You never see it. You see chalk scratches blooming across the walls around you, and you hear it in one ear.",
    lore: [
      "Chalk marks to guide a man home. That was the original use. Now they appear faster than anyone can draw.",
      "It speaks in your own voice, slightly ahead of you. If you stop to listen it learns where you are.",
      "Old Brannock held still for the count of four, to hear what it said. We did not find what it said. We found Brannock.",
    ],
    counter: ["Keep moving. Standing still for four seconds inside its radius locks it onto you.", "The Pocket Watch slows its lock-on.", "It gives up after about eighteen seconds of chase."],
    hint: "Chalk scratches and a whisper in one ear. Keep moving, do not stand still.", danger: 2,
    tell: "Fresh chalk scratches spreading across nearby walls while you hear a directional whisper.",
  },
  {
    id: "grinning_man", name: "The Grinner", alias: "The Lantern Smile", reality: "Shared",
    motif: "An oversized grin drawn in white chalk, floating at waist height inside a tattered trench silhouette.",
    lore: [
      "It prefers the man at the back. It always has. A squad that stays together never meets it properly.",
      "Light is the only argument it respects. Two lamps, or a flare, and it recoils like something struck.",
      "I counted the teeth. I counted them again. The number is not a thing I will write down.",
    ],
    counter: ["Group your headlamps. Two or more lamps on it makes it flee.", "A burning flare drives it off, too.", "It hunts isolated players. Never wander alone on a floor where it has been seen."],
    hint: "The Grinner flees from groups and flares. Stay together and keep a flare ready.", soloHint: "The Grinner holds still while your lamp is on it from a few steps back. A flare drives it off.", soloCounter: "Keep your lamp on it from a few steps back and it holds still. A burning flare drives it off.", danger: 4,
    tell: "A floating chalk smile at waist height. It circles the player who is furthest from the squad.",
  },
  {
    id: "spiral_hound", name: "Spiral Crawler", alias: "The Knot", reality: "Shared",
    motif: "A four-legged tangle of knotted wire that climbs ceilings and pours down walls without a sound until it is on you.",
    lore: [
      "Wire rope, pit ponies' harness, a whole shift's worth of steel cable, all tied into something with a direction.",
      "It listens. Running, gunfire, a dropped pick: it comes straight at the noise and nothing short of a wall stops it.",
      "The ponies went quiet the day before. We should have asked why the ponies went quiet.",
    ],
    counter: ["It is drawn to noise. Crouch-walk past it and it will slip right by.", "Do not sprint or fire if you can help it while one is hunting.", "A rivet or flare shot stops it. The wounds it leaves keep bleeding, so stabilise yourself."],
    hint: "Spiral Crawlers hunt by sound. Crouch and walk quietly.", danger: 3,
    tell: "A scrabble on the ceiling, a tangle of wire dropping from above. It is fast.",
  },
  {
    id: "foreman", name: "The Foreman", alias: "The Man With The Chain", reality: "Shared (timer)",
    motif: "A giant, distorted miner dragging a screaming chain. His face is a searchlight the colour of old amber.",
    lore: [
      "He built the mine. He signed every contract. He is still on shift, because no one ever told him the shift was over.",
      "When the structure gives, he wakes. He knows exactly where you are and exactly how long you have been late.",
      "Do not fight the Foreman. Do not hide from the Foreman. Be gone before he arrives, or do not be.",
    ],
    counter: ["He cannot be killed. Do not fight him: run for the lift.", "He only appears once the floor's collapse meter reaches zero. Watch the meter and leave early.", "Sprint for the lift. Every second spent looting after the collapse is a second he gains."],
    hint: "The Foreman cannot be killed. Run for the lift.", danger: 5,
    tell: "An amber searchlight where a face should be, and a chain dragging on stone. The ground shakes.",
  },
  {
    id: "tessellate", name: "Tessellate", alias: "The Wall Panel", reality: "Shared",
    motif: "A ring of overlapping sheet-metal plates around a small dark core. No head, no front. It looks the same from every side.",
    lore: [
      "Patterned tin, nailed up to cover a crack. It was there on the left wall at the start of the shift. It was on the right wall at the end.",
      "It does not run at you. It copies you. Step left and it steps with you, back off and it keeps pace, as if you were walking towards your own reflection.",
      "It only has one reflection to give. That has to mean something. I have written it down in case it does.",
    ],
    counter: ["Walk at it. It backs away from anyone who advances, so push it into a wall or a corner and break the rhythm.", "It can only mirror one miner. Let a teammate come at it from the side.", "Plates clattering open means a 1.2 second wind-up. Step out of the arc in front of it. Blunt tools shatter it, piercing ones barely mark it."],
    hint: "A wall panel that follows your steps? Do not back away from it. Walk at it.", danger: 3,
    tell: "Plates clatter open and the pattern rotates, with a ring of sheet metal, just before it snaps shut.",
  },
  {
    id: "scrivener", name: "Scrivener", alias: "The Ledger", reality: "Shared",
    motif: "A stooped bundle of rolled survey maps and shift ledgers, one very long arm ending in a nib, a paper cone for a head bent over the page.",
    lore: [
      "Every shift logged in its own hand. It never learned that the shifts ended.",
      "It keeps its distance and writes. A fast scratch, then ink racing across the floor, round and round you, until the line meets itself.",
      "Where a ring has closed the floor stays wrong. Heavy. The longer it writes, the less of the room is yours.",
    ],
    counter: ["It never chases. Step out of the ink ring before it closes: the lines visibly converge for 2 seconds.", "A flare, or a headlamp held on the script, burns it away.", "Kill it and every ring it wrote is erased. Fire works fast, blunt tools slowly."],
    hint: "A pen scratching and ink racing across the floor? Step out of the circle.", danger: 3,
    tell: "A fast pen scratch and ink lines racing along the floor towards you.",
  },
  {
    id: "tick_heap", name: "Tick Heap", alias: "The Count", reality: "Shared",
    motif: "A knee-high mound of identical riveted shells, the same shape over and over until the space is full. No head.",
    lore: [
      "It cannot see. It does not need to. Somebody always drops something.",
      "When it has you it does not hurry. It clicks, and the whole floor learns where you are standing.",
    ],
    counter: ["It hunts noise. Stay quiet and it wanders off. A thrown noisemaker or a loud shot elsewhere leads it away.", "If it latches, a teammate's swing knocks it off. A flare makes it drop.", "Fire and blasts clear it fast; blades and hammers slowly."],
    hint: "Clicking on your back? Get a teammate to hit it off, or strike a flare.", soloHint: "Clicking on your back? Strike a flare.", danger: 3,
    tell: "The clicking speeds up and the heap rears into a column.",
  },
  {
    id: "weight", name: "The Weight", alias: "The Sag", reality: "Shared",
    motif: "A sagging tarpaulin-and-sandbag mass with too many short arms around its rim and no face.",
    lore: [
      "Over every narrow place the roof is a little low. Once it was not roof.",
      "It does not strike. It lies on you, and waits for you to run out of breath.",
    ],
    counter: ["Look up. Never stop under a ceiling that trickles dust and creaks.", "Pinned, you can still swing and use your lamp. A teammate standing with you lifts it off; a flare rolls it off.", "Piercing tools kill it fast, blunt ones slowly."],
    hint: "Dust falling and timber creaking overhead? Keep moving.", danger: 4,
    tell: "Dust trickles, timber creaks, something breathes slowly above you.",
  },
  {
    id: "shadowcaster", name: "Shadowcaster", alias: "The Projectionist", reality: "Shared",
    motif: "A thin hunched body with a carbide lamp for a head and a fan of cut tin turning in front of the lens.",
    lore: [
      "The shapes on the wall are tin and light. Knowing that helps less than you would think.",
      "It wants you to walk away from the shadows, and toward where it is standing.",
    ],
    counter: ["Break line of sight when your view begins to pale.", "A hard hit cracks the lens and ends the beam. Piercing tools are best.", "The wall shapes are harmless. Hold your lamp on one and it is gone."],
    hint: "Pinned in a beam? Get behind a wall, or shoot the lamp.", danger: 4,
    tell: "A ratcheting projector, and a beam that finds you and stays.",
  },
  {
    id: "surveyor", name: "Surveyor", alias: "The Rook", reality: "Shared",
    motif: "A walking frame of straight rods at right angles, part survey tripod and part levelling staff, a plumb bob where a head would be.",
    lore: [
      "It was measuring the drift when the roof came in. It has not finished.",
      "It only ever goes straight. The trouble is that you cannot tell how far off it is.",
    ],
    counter: ["It moves and strikes only along the tunnel axes. A chalk line shows where the rod will go: step off it.", "Stand on the diagonal and it has to stop and re-align.", "A shotgun breaks it fast; rivets and picks slowly."],
    hint: "A chalk line at your feet? Step sideways.", danger: 4,
    tell: "Rods clack square and a chalk line snaps along the floor.",
  },
  {
    id: "lamp_eater", name: "Lamp Eater", alias: "The Wick", reality: "Shared",
    motif: "Squat and round-backed, with a swollen throat that holds every light it has swallowed. The throat is the only lit thing on it. It dims when it is hungry.",
    lore: [
      "It keeps to the unlit drifts and follows the smell of carbide. Your lamp dims a few seconds before you see it.",
      "It will not step into a bright beam or a flare's circle. Nobody knows why, and nobody who has tried to ask has stayed to hear.",
    ],
    counter: ["Keep your lamp bright and pointed at it. It backs away, slowly.", "A flare makes a safe circle. A teammate's light covers you too.", "Pierce weapons find the throat fast. Fire does very little."],
    hint: "Your lamp is dimming. Something is feeding on the light. Turn the lamp up and face it.", danger: 3,
    tell: "Lamps near it dim, then gutter for a second and a half. A wet inhale. Then the lamp goes out for four seconds.",
  },
  {
    id: "hollow_miner", name: "Hollow Miner", alias: "The Headcount", reality: "Shared (disguised)",
    motif: "It wears a squad-mate's face and walks with the squad. The head never turns. The feet make no sound. Underneath it is a plain, rigid, upright figure.",
    lore: [
      "It is always in the count. It is never on the squad cards.",
      "When it stops pretending, the face goes slack for a second, and then it swings once. It leaves afterwards and comes back wearing someone else.",
    ],
    counter: ["Roll Call exposes it.", "Watch the head and listen for footsteps. A real miner turns to look at things.", "Strike first if you are sure. There is no friendly fire, so a wrong guess never hurts a real teammate."],
    hint: "Someone beside you makes no sound when they walk. Count heads.", danger: 3,
    tell: "No footsteps, a head that never turns, missing from the squad cards. Roll Call counts it.",
  },
];
export const BEASTS: BeastEntry[] = ALL_BEASTS.filter((b) => b.id !== "lamp_eater" || LAMP_EATER.released);

export const BEAST_BY_ID = new Map(BEASTS.map((b) => [b.id, b]));

export function statRows(id: EnemyId): Array<[string, string]> {
  const s = ENEMY_STATS[id];
  const hp = !Number.isFinite(s.hp) ? "Unkillable" : s.hp > 0 ? String(s.hp) : "Not targetable";
  return [["Health", hp], ["Damage", s.dmg > 0 ? String(s.dmg) : "Drains Lucidity"], ["Speed", s.speed > 0 ? `${s.speed.toFixed(1)} m/s` : "Immobile"]];
}

export interface MineLog { id: string; title: string; by: string; day: string; lines: string[] }
export const MINE_LOGS: MineLog[] = [
  { id: "log_01", title: "Shift Ledger", by: "Tally clerk H. Odell", day: "Day 3", lines: ["Count at the cage: eleven down, eleven expected.", "Count at the cage, second shift: twelve up. I counted again. Eleven. The twelfth coat is still on the hook."] },
  { id: "log_02", title: "Roof Inspection", by: "Timberman R. Pask", day: "Day 9", lines: ["Props in the east drift are sweating. Not water. It leaves a dark stain, and it is warm.", "I told the Foreman. He said, 'Then you are not shoring deep enough.'"] },
  { id: "log_03", title: "Survey Note", by: "Surveyor M. Alder", day: "Day 14", lines: ["Compass reads true on the surface and four degrees off at the cage. Ten degrees off at level 3. At level 5 it points down.", "I have stopped using it. It has not stopped pointing."] },
  { id: "log_04", title: "Letter, Unsent", by: "Miner T. Wray", day: "Day 17", lines: ["Dear Nell. They have us working the dark seam now. The lamp helps but I do not like what it lights.", "If you hear my voice on the telephone line, do not answer it. I am not calling."] },
  { id: "log_05", title: "Company Memo", by: "Stratum Survey Co.", day: "Day 20", lines: ["REMINDER: the Wall Watcher drawings are not to be photographed, copied or discussed.", "Any employee found to be 'seeing' them will be reassigned to the surface at once. Reassignment is not a punishment."] },
  { id: "log_06", title: "Pit Pony Log", by: "Stableman J. Brannock", day: "Day 22", lines: ["Daisy would not go past the third bend. Would not be led, would not be pushed.", "I went on myself with the lamp. I will count to four and listen, as the lads say. Then I will know."] },
  { id: "log_07", title: "Shift Ledger", by: "Tally clerk H. Odell", day: "Day 26", lines: ["Brannock did not come up. We found his lamp. It was lit and set down carefully, the way a man sets down something he means to come back for.", "Chalk marks on every wall around it. All of them his handwriting."] },
  { id: "log_08", title: "Engineer's Report", by: "Eng. P. Loom", day: "Day 31", lines: ["The elevator should not run. The cable parted in the second week. It runs, and it runs on time, and it asks us to choose.", "Bank. Push. Extract. Somebody wrote those buttons in chalk on the panel, because nobody could remember the old names."] },
  { id: "log_09", title: "Foreman's Standing Order", by: "J. Garrick, Foreman", day: "Day 35", lines: ["No man is to leave his post until his post has been relieved.", "No man is to relieve another man's post until the lamp is out. Lamp is NOT to be out. I will check."] },
  { id: "log_10", title: "Doctor's Note", by: "Dr. E. Vane", day: "Day 38", lines: ["Seventeen men in the surface ward with the same complaint: they do not recognise one another.", "Treatment: sit them in a lit room together and have them say each other's names aloud. It helps. It helps for a while."] },
  { id: "log_11", title: "Wire Inventory", by: "Stores clerk A. Finch", day: "Day 41", lines: ["Barbed wire, 400 yards, signed out. Returned: 0. Used: unknown.", "The wire on the east face is not the wire I signed out. It is thicker. I think it is growing."] },
  { id: "log_12", title: "Last Entry", by: "Unsigned", day: "Day ?", lines: ["If you are reading this you have the lamp. Good. Keep it lit.", "Check what you see with someone you trust. Check them as well. And when the ground shakes, do not look back for the pack. Just go up."] },
];
export const LOG_BY_ID = new Map(MINE_LOGS.map((l) => [l.id, l]));

/** Short excerpts (first line) used on loading and transition screens. */
export function randomExcerpt(rand = Math.random): { text: string; by: string } {
  const l = MINE_LOGS[Math.floor(rand() * MINE_LOGS.length)]!;
  return { text: l.lines[Math.floor(rand() * l.lines.length)]!, by: `${l.by}, ${l.day}` };
}

export const TIPS: string[] = [
  "Cut your headlamp when a Shadow Person looks at you. It loses interest in the dark.",
  "A teammate with a clear mind (Lucidity 50+) can shatter a hallucination you point out. Ask first, check second.",
  "Bank at the Freight Elevator before you push. Unbanked loot dies with you.",
  "Crouch-walk past Spiral Crawlers. They hunt by sound, not sight.",
  "The Foreman cannot be killed. Keep an eye on the collapse meter and leave early.",
  "Road flares grant the whole squad calm: stand in the light to recover Lucidity.",
  "Loud guns drain Lucidity and draw real threats. Use the pickaxe when you can.",
  "A shaken teammate (Lucidity under 50) can make a hallucination spread when they check it. Stabilise yourself first.",
  "The Pocket Watch makes fake loot crates jitter. Check before you open a suspicious crate.",
  "Ping what you see. Saying 'do you see that?' is the best weapon you have.",
  "Rx Pills are the emergency button: Lucidity returns over ten seconds, but your vision blurs.",
  "A downed teammate has 45 seconds. A Med Kit brings them back. Do not wander off.",
  "Two or more headlamps together scare the Grinner away.",
  "Darkness drains Lucidity faster when you are alone. Stay near your squad.",
  "Dead players drop their unbanked pack as a crate. Carry it to the next elevator.",
  "Even floors have a Freight Elevator. Odd floors end at a Descent Lift.",
  "If a teammate's head is tilted wrong, your Lucidity is low. Or they are not your teammate.",
  "The deeper you push, the better the multiplier. And the worse the mine becomes.",
  "Barricaded rooms hide richer loot. A pickaxe will open them, noisily.",
  "Sprinting is loud. Reinforced Boots from the Surface Hub make it quieter.",
];

export const randomTip = (rand = Math.random) => TIPS[Math.floor(rand() * TIPS.length)]!;

export interface AchDef { id: string; name: string; desc: string; goal: number; secret?: boolean }
/**
 * Client-observed "field marks": things the player does that the client can see for itself (first loot, first bank, reading logs...).
 * The server's own achievements (shared/achievements.ts) are listed next to these and recorded when `achievement` messages arrive.
 */
export const ACHIEVEMENTS: AchDef[] = [
  { id: "c_first_descent", name: "Hard Hat Required", desc: "Begin your first descent.", goal: 1 },
  { id: "c_first_loot", name: "Finders Keepers", desc: "Pick up a piece of loot.", goal: 1 },
  { id: "c_first_bank", name: "Safe Deposit", desc: "Bank loot at a Freight Elevator.", goal: 1 },
  { id: "c_floor_3", name: "Seepage", desc: "Reach floor 3.", goal: 3 },
  { id: "c_floor_7", name: "The Scribble Core", desc: "Reach floor 7.", goal: 7 },
  { id: "c_shatter", name: "It Was Not There", desc: "Dissolve a hallucination with a Reality Check.", goal: 1 },
  { id: "c_contagion", name: "Shared Delusion", desc: "Watch a hallucination spread to a teammate's view.", goal: 1 },
  { id: "c_fake_crate", name: "Too Good To Be True", desc: "Open a false loot crate.", goal: 1, secret: true },
  { id: "c_foreman", name: "Shift Is Over", desc: "Be in the mine when the Foreman arrives.", goal: 1 },
  { id: "c_revived", name: "Back From the Brink", desc: "Be brought back after going down.", goal: 1 },
  { id: "c_naturalist", name: "Field Naturalist", desc: "Encounter four different creatures.", goal: 4 },
  { id: "c_bestiary", name: "Everything Down There", desc: "Encounter all eight creatures.", goal: 8 },
  { id: "c_readers", name: "Night Reader", desc: "Recover three mine logs.", goal: 3 },
  { id: "c_archivist", name: "Archivist", desc: "Recover every mine log.", goal: 12 },
  { id: "c_squad", name: "Safety in Numbers", desc: "Extract in a squad of three or more.", goal: 1 },
  { id: "c_trained", name: "Briefed", desc: "Finish the training walkthrough.", goal: 1 },
  { id: "c_late_exit", name: "Cutting It Fine", desc: "Extract after the structure has collapsed.", goal: 1, secret: true },
];
export const ACH_BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

export const SUBTITLE_FX: Record<string, string> = {
  gunshot: "gunshot", swing: "tool swing", hit: "impact", shatter: "glass of chalk shattering", dust_pop: "chalk dust bursting",
  static_shriek: "static shriek", down: "someone collapses", revive: "a gasp of breath", flare_burst: "flare igniting",
  break_barricade: "timber splintering", banked: "elevator bell", foreman_roar: "the Foreman roars", pickup: "item picked up", hurt: "pained grunt", flash: "sharp flash",
  heard: "sharp knock in the shaft", blackout: "breaker clicks out", chalk_note: "chalk scraping", shock_tick: "lamp sputters",
  den_tell: "scraping behind the frame", den_open: "a latch snaps open", drop: "gear hits stone", radio: "radio crackles",
  haunt_flicker: "your lamp stutters", haunt_knock: "a faint knock", chalk_mark: "chalk scraping", chalk_dissolve: "chalk crumbles away", lamp_pop: "a lamp pops behind you", last_lamp: "the lamps go out", cave_arm: "grit trickles overhead",
  ink_ring: "a pen scratching on stone", shutter: "sheet metal ringing", cue: "something stirs",
};
