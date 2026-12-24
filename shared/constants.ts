import { floorSeed, mulberry32 } from "./rng";
export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;
export const CELL_SIZE = 4.0;
export const CEILING_HEIGHT = 3.6;
export const KEEPALIVE_MS = 25_000;
export const RECONNECT_GRACE_MS = 30_000;
export const INTERP_DELAY_MS = 100;
export const REALITY_CHECK_RANGE = 12;
export const REALITY_VERIFY_WINDOW_MS = 4000;
export const REALITY_VERIFY_LUCIDITY = 50;
export const MAX_LUCIDITY = 100;
export const collapseMsForFloor = (f: number) => tuningFor(f).collapseMin * 60_000;
export const pushMultiplier = (floor: number) => 1 + 0.2 * Math.floor(floor / 2);

export const BIOMES = ["timber_shafts", "seepage", "sub_basalt", "scribble_core"] as const;
export type Biome = (typeof BIOMES)[number];

export function biomeForFloor(floor: number): Biome {
  if (floor <= 2) return "timber_shafts";
  if (floor <= 4) return "seepage";
  if (floor <= 6) return "sub_basalt";
  return "scribble_core";
}

/** Even floors have the powered freight elevator checkpoint. */
export function hasFreightElevator(floor: number): boolean {
  return floor % 2 === 0;
}

export const ENEMY_STATS = {
  shadow_tall: { hp: 60, dmg: 20, speed: 1.8 },
  eye_cluster: { hp: 0, dmg: 0, speed: 0 },
  static_husk: { hp: 90, dmg: 22, speed: 2.6 },
  mimic: { hp: 75, dmg: 28, speed: 4.0 },
  whisperer: { hp: 0, dmg: 0, speed: 0 },
  grinning_man: { hp: 110, dmg: 30, speed: 3.4 },
  spiral_hound: { hp: 45, dmg: 14, speed: 5.4 },
  foreman: { hp: Infinity, dmg: 45, speed: 3.1 },
  /** Wave 2 (spec values from REFINEMENT_PLAN_v3). Tessellate matches its target up to speed; Scrivener never chases. */
  tessellate: { hp: 100, dmg: 24, speed: 3.2 },
  scrivener: { hp: 60, dmg: 14, speed: 1.4 },
  /** Wave 3. tick_heap dmg = per second once it bites; weight dmg = per second after the breath meter; speeds are the calm speeds. */
  tick_heap: { hp: 50, dmg: 3, speed: 2.2 },
  weight: { hp: 120, dmg: 8, speed: 1.0 },
  shadowcaster: { hp: 85, dmg: 24, speed: 2.0 },
  surveyor: { hp: 100, dmg: 18, speed: 3.6 },
  /** speed is the DARK speed; in light it drops to 1.2 (LAMP_EATER.lightSpeed) */
  lamp_eater: { hp: 80, dmg: 18, speed: 3.0 },
  /** player walk speed; multiplayer only */
  hollow_miner: { hp: 70, dmg: 26, speed: 3.6 },
  /** Never `Infinity` (JSON turns it into null): the Occupant is a normal-looking entity flagged invulnerable server-side. dmg 0: it only drains lucidity. */
  occupant: { hp: 1e9, dmg: 0, speed: 6.5 },
} as const;
/** hp sentinel at/above which an entity is treated as unkillable by UI (health bars, "boss" HP math). */
export const INVULN_HP = 1e8;

// ───────────── Run modes ─────────────
/** normal = 12-floor descent; endless = no bottom, difficulty keeps ramping; daily = normal rules on the UTC-date seed. */
export type RunMode = "normal" | "endless" | "daily";
export const RUN_MODES: readonly RunMode[] = ["normal", "endless", "daily"];
/** Campaign runs bottom out here: the elevator on this floor only offers extraction (the deepest payout). */
export const CAMPAIGN_FLOORS = 12;
export const isFinalFloor = (floor: number, mode: RunMode): boolean => mode !== "endless" && floor >= CAMPAIGN_FLOORS;
/** Floors from which the freight elevator needs its breaker restored (fuses + panel) before it will move. */
export const BREAKER_FROM_FLOOR = 1;
/** Every floor gates its exit/elevator behind the breaker objective: 1 fuse on floors 1-2, 2 on 3-7, 3 from 8. */
export const needsBreaker = (floor: number): boolean => floor >= BREAKER_FROM_FLOOR;
export const fusesNeeded = (floor: number): number => (floor >= 8 ? 3 : floor >= 3 ? 2 : 1);

// ───────────── Difficulty curve ─────────────
export type SpawnArch = "static_husk" | "spiral_hound" | "mimic" | "grinning_man" | "shadow_tall";
export interface FloorTuning {
  /** shared enemies at 1 player (mimics need 2+ players). Scaled up slightly per extra squad member. */
  counts: Record<SpawnArch, number>;
  hpMult: number;
  dmgMult: number;
  /** multiplies the cash value of everything looted on this floor */
  lootMult: number;
  /** structural collapse meter, minutes */
  collapseMin: number;
  /** ambient hazard counts */
  cave_in: number; gas: number; timber: number; flood: number;
  /** ore veins to mine */
  ore: number;
  /** mini-boss variant (a bigger Husk / Grinner) or null */
  miniBoss: "static_husk" | "grinning_man" | null;
  /** chance (0..1) per floor of each scripted event */
  blackout: number; whisperStorm: number;
  /** flat max-HP bonus for every miner (Dread Cards) */
  playerHp: number;
}

type Row = [
  husk: number, hound: number, mimic: number, grin: number, shadow: number,
  hp: number, dmg: number, loot: number, collapse: number,
  cave: number, gas: number, timber: number, flood: number, ore: number,
  blackout: number, storm: number,
];
// prettier-ignore
const TABLE: Row[] = [
  // husk hound mimic grin shadow |  hp    dmg   loot  collapse | cave gas timber flood ore | blackout storm
  [1, 0, 0, 0, 0,   1.00, 1.00, 1.00, 9.00,   0, 0, 1, 0, 3,   0.00, 0.00], // 1
  [2, 1, 0, 0, 0,   1.04, 1.06, 1.05, 9.00,   1, 0, 1, 1, 3,   0.00, 0.00], // 2
  [2, 2, 1, 0, 1,   1.08, 1.08, 1.10, 8.75,   1, 1, 2, 1, 4,   0.30, 0.00], // 3  (mini-boss: husk)
  [3, 2, 1, 1, 1,   1.12, 1.10, 1.15, 8.50,   2, 1, 2, 1, 4,   0.40, 0.00], // 4
  [3, 2, 1, 1, 1,   1.16, 1.10, 1.20, 8.25,   2, 1, 2, 2, 5,   0.50, 0.30], // 5
  [3, 2, 1, 1, 2,   1.20, 1.13, 1.28, 8.00,   3, 2, 3, 2, 5,   0.55, 0.40], // 6  (mini-boss: grinner)
  [3, 3, 2, 2, 2,   1.26, 1.17, 1.36, 7.75,   3, 2, 3, 2, 6,   0.62, 0.50], // 7  (beat table: dark floor; blackout 0.70 -> 0.62 per BALANCE_REPORT duo spike)
  [3, 3, 2, 2, 2,   1.30, 1.20, 1.45, 7.50,   3, 2, 3, 2, 6,   0.62, 0.55], // 8  (smoothed spike: 3 husks, 3 cave-ins, 2 floods, 0.62 blackout; monotonic 7->8->9)
  [4, 3, 2, 2, 2,   1.34, 1.23, 1.55, 7.25,   4, 3, 4, 3, 6,   0.70, 0.60], // 9  (mini-boss: husk)
  [4, 4, 2, 2, 3,   1.48, 1.33, 1.66, 7.00,   5, 3, 4, 3, 7,   0.75, 0.65], // 10
  [4, 4, 2, 2, 3,   1.50, 1.34, 1.78, 6.75,   5, 3, 4, 4, 7,   0.80, 0.70], // 11
  [5, 4, 3, 3, 3,   1.65, 1.50, 1.90, 6.50,   6, 4, 5, 4, 8,   0.85, 0.75], // 12 (mini-boss: grinner; finale loot x1.2 is applied at runtime by the beat table (P5/P6): endless extrapolation and the monotonic loot curve stay on this row)
];

/** Mini-boss cadence: every third floor, alternating Husk / Grinner. */
export function miniBossFor(floor: number): "static_husk" | "grinning_man" | null {
  if (floor < 3 || floor % 3 !== 0) return null;
  return (floor / 3) % 2 === 1 ? "static_husk" : "grinning_man";
}

const rowToTuning = (r: Row, floor: number): FloorTuning => ({
  counts: { static_husk: r[0], spiral_hound: r[1], mimic: r[2], grinning_man: r[3], shadow_tall: r[4] },
  hpMult: r[5], dmgMult: r[6], lootMult: r[7], collapseMin: r[8],
  cave_in: r[9], gas: r[10], timber: r[11], flood: r[12], ore: r[13],
  miniBoss: miniBossFor(floor), blackout: r[14], whisperStorm: r[15], playerHp: 0,
});

/** Per-floor tuning. Floors 1-12 are hand-authored (above); deeper (endless) floors extrapolate with hard caps. */
export function tuningFor(floor: number, cards?: readonly string[], tier = 0, mutators?: readonly string[]): FloorTuning {
  const base = baseTuning(floor);
  const t = tier > 0 ? applyTier(base, tier) : base;
  const c = cards && cards.length ? applyCards(t, cards) : t;
  const out = mutators && mutators.length ? mutatorFold(c, mutators) : c;
  // Total loot multiplier (endless base + cards + mutators) is capped at LOOT_MULT_CAP (4.5x).
  return out.lootMult > LOOT_MULT_CAP ? { ...out, lootMult: LOOT_MULT_CAP } : out;
}

/**
 * Run mutators (modifiers chosen at run start). The real tables live in `shared/mutators.ts` (P5), which calls
 * `registerMutators` at module load (constants.ts cannot import it: mutators.ts imports FloorTuning from here, and shared/index.ts
 * must `export * from "./mutators"` so the registration runs in server and client). Until then every default is neutral and
 * `validate` rejects all ids, so P0 is behaviour-neutral. All four functions must be pure.
 */
export interface MutatorFlags {
  lampDrainMult: number; sprintStaminaMult: number; lucidityDrainMult: number; noiseMult: number; healMult: number;
  /** hunters notice farther / move faster (multiplies speed AFTER epoch scaling, capped by the enemy speed rules) */
  hunterSpeedMult: number; fogMult: number; startHpMult: number;
  /** hallucination (private entity) budget multiplier, and the first floor they may appear on */
  halluMult: number; halluFromFloor: number;
  /** noise radius (m) of picking up loot (0 = silent) */
  pickupNoiseM: number;
  meleeDmgMult: number;
  packCapDelta: number;
  /** 0 = default hotbar slots (4), else the slot count */
  hotbarSlots: number;
  lootRespawn: boolean; noRevives: boolean; oneLife: boolean; singleMelee: boolean;
}
export const DEFAULT_MUTATOR_FLAGS: Readonly<MutatorFlags> = Object.freeze({
  lampDrainMult: 1, sprintStaminaMult: 1, lucidityDrainMult: 1, noiseMult: 1, healMult: 1, hunterSpeedMult: 1, fogMult: 1, startHpMult: 1,
  halluMult: 1, halluFromFloor: 1, pickupNoiseM: 0, meleeDmgMult: 1, packCapDelta: 0, hotbarSlots: 0,
  lootRespawn: false, noRevives: false, oneLife: false, singleMelee: false,
});
export const MAX_MUTATORS = 3;
export interface MutatorRegistry {
  /** pure tuning transform folded after cards */
  fold(t: FloorTuning, ids: readonly string[]): FloorTuning;
  /** pre-folded runtime flags (build once at run start; consumers read ONLY `room.mutatorFlags`) */
  flags(ids: readonly string[]): MutatorFlags;
  /** drop unknown / locked (rank) / conflicting ids, keep order, at most MAX_MUTATORS */
  validate(ids: readonly string[], rank: number): string[];
  /** score multiplier applied to cash payout and xp: 1 + sum(scoreMult), capped 3.0 */
  scoreMult(ids: readonly string[]): number;
}
const NEUTRAL_MUTATORS: MutatorRegistry = {
  fold: (t) => t, flags: () => ({ ...DEFAULT_MUTATOR_FLAGS }), validate: () => [], scoreMult: () => 1,
};
let registry: MutatorRegistry = NEUTRAL_MUTATORS;
export function registerMutators(r: MutatorRegistry): void { registry = r; }
export const mutatorFold: MutatorRegistry["fold"] = (t, ids) => registry.fold(t, ids);
export const mutatorFlagsFor: MutatorRegistry["flags"] = (ids) => registry.flags(ids);
export const validateMutators: MutatorRegistry["validate"] = (ids, rank) => registry.validate(ids, rank);
export const mutatorScoreMult: MutatorRegistry["scoreMult"] = (ids) => Math.max(1, Math.min(3, registry.scoreMult(ids)));

// ───────────── Endless epochs (floor > 12) ─────────────
/** First floor of epochs 1..4; epoch 5+ repeats every 5 floors (see DEPTH_REPLAYABILITY 5.3). 0 = campaign / floors <= 12. */
export const EPOCH_START_FLOORS = [13, 18, 23, 28] as const;
export function epochFor(floor: number): number {
  if (floor < EPOCH_START_FLOORS[0]) return 0;
  return Math.floor((floor - EPOCH_START_FLOORS[0]) / 5) + 1;
}

function baseTuning(floor: number): FloorTuning {
  const f = Math.max(1, Math.floor(floor));
  if (f <= TABLE.length) return rowToTuning(TABLE[f - 1]!, f);
  const extra = f - TABLE.length;
  const last = rowToTuning(TABLE[TABLE.length - 1]!, f);
  const grow = (n: number, per: number, cap: number) => Math.min(cap, n + Math.floor(extra / per));
  return {
    counts: {
      static_husk: grow(last.counts.static_husk, 2, 8), spiral_hound: grow(last.counts.spiral_hound, 2, 7),
      mimic: grow(last.counts.mimic, 3, 5), grinning_man: grow(last.counts.grinning_man, 3, 5), shadow_tall: grow(last.counts.shadow_tall, 3, 6),
    },
    hpMult: last.hpMult * 1.05 ** extra, dmgMult: Math.min(2.6, last.dmgMult * 1.03 ** extra), lootMult: last.lootMult * 1.07 ** extra,
    collapseMin: Math.max(5, last.collapseMin - 0.12 * extra),
    cave_in: grow(last.cave_in, 2, 9), gas: grow(last.gas, 2, 7), timber: grow(last.timber, 3, 7), flood: grow(last.flood, 3, 6), ore: Math.min(10, last.ore + Math.floor(extra / 3)),
    miniBoss: miniBossFor(f), blackout: Math.min(0.95, last.blackout + 0.02 * extra), whisperStorm: Math.min(0.9, last.whisperStorm + 0.02 * extra), playerHp: 0,
  };
}

/** Squad size scaling: each extra miner adds ~25% more roaming shared threats (never mimics: those already need 2+). */
export const SQUAD_COUNT_PER_EXTRA = 0.35;
export function scaledCount(arch: SpawnArch, base: number, players: number): number {
  if (arch === "mimic") return players >= 2 ? base : 0;
  return Math.round(base * (1 + SQUAD_COUNT_PER_EXTRA * (Math.max(1, players) - 1)));
}
/** Squad size scaling of creature hp: every extra miner brings a gun, so creatures soak ~15% more per extra miner (1 at a solo, 1.45 at four). */
export const SQUAD_HP_PER_EXTRA = 0.15;
export const squadHpMult = (players: number): number => 1 + SQUAD_HP_PER_EXTRA * (Math.max(1, Math.min(4, players)) - 1);
export const MAX_SHARED_ENEMIES = 20;

// ───────────── Terrain / hazard rules (used by server authority and client prediction) ─────────────
export const FLOOD_SPEED_MULT = 0.62;
/** Flooded footsteps are muffled to this fraction of their normal noise radius. */
export const FLOOD_NOISE_MULT = 0.35;
export const CAVE_IN_WARN_MS = 2600;
export const CAVE_IN_DAMAGE = 34;
export const CAVE_IN_RADIUS = 2.4; // metres from the cell centre
export const GAS_RADIUS = 3.1;
export const GAS_DPS = 3;          // hp / s
export const GAS_LUCIDITY_DPS = 3; // lucidity / s
export const TIMBER_NOISE = 20;    // metres
export const ORE_HP = 84;
export const CRACK_HP = 40;
export const RUBBLE_HP = 52;
/** UTC-date daily seed lives in shared/daily.ts */


// ───────────── Dread Cards (D1) ─────────────
/** Each card is a boon with a price: a pure transform of the floor tuning, so server and tests agree. */
export interface CardDef { id: string; name: string; desc: string; boon: boolean; apply: (t: FloorTuning) => FloorTuning }
const withCounts = (t: FloorTuning, d: Partial<Record<SpawnArch, number>>): FloorTuning => {
  const counts = { ...t.counts };
  for (const k of Object.keys(d) as SpawnArch[]) counts[k] = Math.max(0, counts[k] + (d[k] ?? 0));
  return { ...t, counts };
};
export const CARDS: readonly CardDef[] = [
  { id: "deep_pockets", name: "Deep Pockets", desc: "+25% loot value. Everything hits 10% harder.", boon: true, apply: (t) => ({ ...t, lootMult: t.lootMult * 1.25, dmgMult: t.dmgMult * 1.1 }) },
  { id: "borrowed_face", name: "Borrowed Face", desc: "+1 mimic walks among you. +20% loot.", boon: false, apply: (t) => ({ ...withCounts(t, { mimic: 1 }), lootMult: t.lootMult * 1.2 }) },
  { id: "quiet_mine", name: "Quiet Mine", desc: "+1 minute before collapse. One more hound hunts.", boon: true, apply: (t) => ({ ...withCounts(t, { spiral_hound: 1 }), collapseMin: t.collapseMin + 1 }) },
  { id: "short_fuse", name: "Short Fuse", desc: "Collapse comes 1.5 min sooner. +30% loot.", boon: false, apply: (t) => ({ ...t, collapseMin: Math.max(4, t.collapseMin - 1.5), lootMult: t.lootMult * 1.3 }) },
  { id: "thick_skin", name: "Thick Skin", desc: "+20 max HP. Creatures have 15% more HP.", boon: true, apply: (t) => ({ ...t, playerHp: t.playerHp + 20, hpMult: t.hpMult * 1.15 }) },
  { id: "gas_leak", name: "Gas Leak", desc: "+2 gas pockets, +2 ore veins.", boon: false, apply: (t) => ({ ...t, gas: t.gas + 2, ore: Math.min(10, t.ore + 2) }) },
  { id: "heavy_hand", name: "Heavy Hand", desc: "+3 ore veins, +1 loose timber.", boon: false, apply: (t) => ({ ...t, ore: Math.min(10, t.ore + 3), timber: t.timber + 1 }) },
  { id: "hollow_choir", name: "Hollow Choir", desc: "+1 shadow, +1 husk. +35% loot.", boon: false, apply: (t) => ({ ...withCounts(t, { shadow_tall: 1, static_husk: 1 }), lootMult: t.lootMult * 1.35 }) },
  { id: "lean_times", name: "Lean Times", desc: "Fewer husks (-1) and -10% loot.", boon: true, apply: (t) => ({ ...withCounts(t, { static_husk: -1 }), lootMult: t.lootMult * 0.9 }) },
  { id: "iron_lungs", name: "Iron Lungs", desc: "-2 gas pockets. +1 loose timber.", boon: true, apply: (t) => ({ ...t, gas: Math.max(0, t.gas - 2), timber: t.timber + 1 }) },
  { id: "brittle_rock", name: "Brittle Rock", desc: "Enemies have -15% HP. +2 cave-ins.", boon: true, apply: (t) => ({ ...t, hpMult: Math.max(0.6, t.hpMult * 0.85), cave_in: t.cave_in + 2 }) },
  { id: "double_shift", name: "Double Shift", desc: "+2 minutes before collapse. +15% enemy HP.", boon: true, apply: (t) => ({ ...t, collapseMin: Math.min(10, t.collapseMin + 2), hpMult: t.hpMult * 1.15 }) },
  { id: "rich_seam", name: "Rich Seam", desc: "+4 ore veins. Enemies hit 12% harder.", boon: false, apply: (t) => ({ ...t, ore: Math.min(10, t.ore + 4), dmgMult: t.dmgMult * 1.12 }) },
  { id: "dead_pump", name: "Dead Pump", desc: "+2 flooded chambers. +25% loot.", boon: false, apply: (t) => ({ ...t, flood: t.flood + 2, lootMult: t.lootMult * 1.25 }) },
  { id: "dry_sump", name: "Dry Sump", desc: "Drains 2 flooded chambers. -10% loot.", boon: true, apply: (t) => ({ ...t, flood: Math.max(0, t.flood - 2), lootMult: t.lootMult * 0.9 }) },
  { id: "soft_blows", name: "Soft Blows", desc: "Enemies hit 15% softer. +1 husk.", boon: true, apply: (t) => ({ ...withCounts(t, { static_husk: 1 }), dmgMult: Math.max(0.6, t.dmgMult * 0.85) }) },
  { id: "gilded_dark", name: "Gilded Dark", desc: "+40% loot value. +1 shadow, +1 gas pocket.", boon: false, apply: (t) => ({ ...withCounts(t, { shadow_tall: 1 }), gas: t.gas + 1, lootMult: t.lootMult * 1.4 }) },
  { id: "second_bracing", name: "Second Bracing", desc: "-2 cave-ins, -1 timber. +10% enemy HP.", boon: true, apply: (t) => ({ ...t, cave_in: Math.max(0, t.cave_in - 2), timber: Math.max(0, t.timber - 1), hpMult: t.hpMult * 1.1 }) },
  { id: "pack_trail", name: "Pack Trail", desc: "+2 hounds. +30% loot value.", boon: false, apply: (t) => ({ ...withCounts(t, { spiral_hound: 2 }), lootMult: t.lootMult * 1.3 }) },
  { id: "calm_shaft", name: "Calm Shaft", desc: "-1 hound, -1 cave-in. -15% loot.", boon: true, apply: (t) => ({ ...withCounts(t, { spiral_hound: -1 }), cave_in: Math.max(0, t.cave_in - 1), lootMult: t.lootMult * 0.85 }) },
  { id: "brass_nerve", name: "Brass Nerve", desc: "+15 max HP. +1 grinning man.", boon: true, apply: (t) => ({ ...withCounts(t, { grinning_man: 1 }), playerHp: t.playerHp + 15 }) },
  { id: "grinning_ledger", name: "Grinning Ledger", desc: "+2 grinning men. +35% loot.", boon: false, apply: (t) => ({ ...withCounts(t, { grinning_man: 2 }), lootMult: t.lootMult * 1.35 }) },
  { id: "overtime_bell", name: "Overtime Bell", desc: "Collapse comes 1 min sooner. +2 ore veins.", boon: false, apply: (t) => ({ ...t, collapseMin: Math.max(4, t.collapseMin - 1), ore: Math.min(10, t.ore + 2) }) },
  { id: "old_props", name: "Old Props", desc: "+3 loose timber, -1 cave-in. +15% loot.", boon: false, apply: (t) => ({ ...t, timber: t.timber + 3, cave_in: Math.max(0, t.cave_in - 1), lootMult: t.lootMult * 1.15 }) },
  { id: "clean_draft", name: "Clean Draft", desc: "-1 gas pocket, +1 min collapse. +1 shadow.", boon: true, apply: (t) => ({ ...withCounts(t, { shadow_tall: 1 }), gas: Math.max(0, t.gas - 1), collapseMin: Math.min(10, t.collapseMin + 1) }) },
  { id: "heavy_haul", name: "Heavy Haul", desc: "+25 max HP, +20% loot. +1 husk, +1 gas.", boon: true, apply: (t) => ({ ...withCounts(t, { static_husk: 1 }), playerHp: t.playerHp + 25, lootMult: t.lootMult * 1.2, gas: t.gas + 1 }) },
  { id: "glass_teeth", name: "Glass Teeth", desc: "Enemies hit 20% harder and have -20% HP.", boon: false, apply: (t) => ({ ...t, dmgMult: t.dmgMult * 1.2, hpMult: Math.max(0.6, t.hpMult * 0.8) }) },
  { id: "copper_rain", name: "Copper Rain", desc: "+3 ore veins, +10% loot. +1 cave-in.", boon: false, apply: (t) => ({ ...t, ore: Math.min(10, t.ore + 3), lootMult: t.lootMult * 1.1, cave_in: t.cave_in + 1 }) },
  { id: "silent_vein", name: "Silent Vein", desc: "-1 shadow, -1 mimic. -12% loot.", boon: true, apply: (t) => ({ ...withCounts(t, { shadow_tall: -1, mimic: -1 }), lootMult: t.lootMult * 0.88 }) },
  { id: "red_tally", name: "Red Tally", desc: "+50% loot value. +1 mimic, +15% dmg, -1 min.", boon: false, apply: (t) => ({ ...withCounts(t, { mimic: 1 }), lootMult: t.lootMult * 1.5, dmgMult: t.dmgMult * 1.15, collapseMin: Math.max(4, t.collapseMin - 1) }) },
];
export const CARD_BY_ID: ReadonlyMap<string, CardDef> = new Map(CARDS.map((c) => [c.id, c]));
export const CARD_SALT = 0x0dd5ca4d;
export const CARD_OFFER_COUNT = 3;
export const CARD_DRAFT_MS = 20_000;
export const SOLO_DRAFT_MS = 60_000;
export const LOOT_MULT_CAP = 4.5;
export function applyCards(t: FloorTuning, cards: readonly string[]): FloorTuning {
  let out = t;
  for (const id of cards) { const c = CARD_BY_ID.get(id); if (c) out = c.apply(out); }
  if (out.lootMult > LOOT_MULT_CAP) out = { ...out, lootMult: LOOT_MULT_CAP };
  return out;
}
/** Deterministic offer: identical for every squad on the same daily seed. Never offers an owned card. */
export function offerCards(seed: number, floor: number, owned: readonly string[], n = CARD_OFFER_COUNT): string[] {
  const rng = mulberry32((floorSeed(seed, floor) ^ CARD_SALT) >>> 0);
  const pool = CARDS.filter((c) => !owned.includes(c.id)).map((c) => c.id);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
  return pool.slice(0, n);
}

// ───────────── Difficulty tiers (D4) ─────────────
export const MAX_TIER = 3;
export const TIER_NAMES = ["Standard", "Dread I", "Dread II", "Dread III"] as const;
/** Higher tiers: tougher, deadlier creatures and richer loot. Tier 0 returns the table unchanged. */
export function applyTier(t: FloorTuning, tier: number): FloorTuning {
  const k = Math.max(0, Math.min(MAX_TIER, Math.floor(tier)));
  if (k === 0) return t;
  return { ...t, hpMult: t.hpMult * (1 + 0.15 * k), dmgMult: t.dmgMult * (1 + 0.1 * k), lootMult: t.lootMult * (1 + 0.15 * k), collapseMin: Math.max(4, t.collapseMin - 0.25 * k) };
}

// ───────────── Floor themes (D5) ─────────────
export interface ThemeDef { id: string; title: string; fog: string }
export const THEMES: readonly ThemeDef[] = [
  { id: "flooded_shaft", title: "The Drowned Level", fog: "#1c3038" },
  { id: "rust_gallery", title: "Rust Gallery", fog: "#3a2318" },
  { id: "bone_cellar", title: "The Bone Cellar", fog: "#2b2a22" },
  { id: "crimson_vein", title: "Crimson Vein", fog: "#3a1416" },
  { id: "static_hall", title: "Hall of Static", fog: "#222a3a" },
  { id: "foremans_rest", title: "Foreman's Rest", fog: "#1a1a1a" },
];
/** Deterministic per (runSeed, floor); never the same theme on consecutive floors. Floor 12 is always the finale. */
export function themeFor(runSeed: number, floor: number): ThemeDef {
  if (floor === CAMPAIGN_FLOORS) return THEMES[THEMES.length - 1]!;
  const pick = (f: number) => Math.floor(mulberry32((floorSeed(runSeed, f) ^ 0x7e3e5eed) >>> 0)() * (THEMES.length - 1));
  let idx = pick(floor);
  if (floor > 1 && floor - 1 !== CAMPAIGN_FLOORS) {
    // walk the chain so consecutive floors differ regardless of how each floor's roll lands
    let prev = pick(1);
    for (let f = 2; f <= floor; f++) { let cur = pick(f); if (cur === prev) cur = (cur + 1) % (THEMES.length - 1); prev = cur; }
    idx = prev;
  }
  return THEMES[idx]!;
}

/** Share of the unbanked haul a squad wipe still pays out, so an early death leaves something for the shop. Banking is still worth four times more. */
export const WIPE_SALVAGE = 0.25;
