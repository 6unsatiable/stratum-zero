import type { RunMode } from "./constants";
import type { EnemyId } from "./types";

/**
 * Meta-progression data layer. Pure data + pure functions so the accounts branch can persist `ProfileData` however it
 * likes: `applyRunResult(profile, stats)` is the single entry point (no store lives here).
 */

// ───────────── Run stats (collected server-side per player, emitted in run_end) ─────────────
export interface RunStats {
  mode: RunMode;
  dailyId?: string;
  kills: Partial<Record<EnemyId, number>>;
  killsTotal: number;
  bossesKilled: number;
  floorReached: number;
  /** elevator stop the run started from (omitted for floor 1); skipped floors earn nothing */
  startFloor?: number;
  extracted: boolean;
  /** cash earned by this player this run (banked + extracted payout) */
  lootValue: number;
  hallucinationsDissolved: number;
  /** Truth Dividend: fakes shown to this player (private entities + fake crates), fakes this player helped dissolve, and dissolves they verified for a teammate */
  fakesTotal?: number; fakesSpotted?: number; anchored?: number;
  deaths: number;
  downs: number;
  revives: number;
  oreMined: number;
  secretsFound: number;
  doorsUnlocked: number;
  fusesInserted: number;
  hazardHits: number;
  gasMaskSeconds: number;
  eventsSurvived: number;
  damageTaken: number;
  timeMs: number;
  /** creatures this player laid eyes on (first sighting only) */
  seen: EnemyId[];
  /** Dread Cards chosen this run, contracts completed, mate clasps, difficulty tier */
  cards?: string[];
  contractsDone?: number;
  clasps?: number;
  /** mutual salutes ("Raise lamp") this run */
  salutes?: number;
  tier?: number;
  // ── enemies batch (all default 0 in emptyRunStats; server increments) ──
  /** Occupant jolts this player was hit by (fired within 3.2 m) / jolts they struck during the lunge */
  jolts: number; joltsHit: number;
  /** elite / apex monsters this player saw die by their hand or squad (kill credit) */
  elites: number; apexKilled: number;
  /** archetype -> mutation indexes (shared/evolution MUTATIONS idx) this player saw or killed this run */
  muts?: Partial<Record<EnemyId, number[]>>;
  /** archetype -> apex kills */
  apexKills?: Partial<Record<EnemyId, number>>;
  // ── depth batch (all default 0 / [] in emptyRunStats) ──
  /** times this player alerted a hunter (stealth achievements) */
  alerts: number;
  /** Foreman chases survived to the lift */
  foremanEscapes: number;
  shotsFired: number; shotsHit: number;
  /** longest run of consecutive ranged hits */
  bestHitStreak: number;
  crafted: number;
  /** run cash spent at the Lamplighter */
  spentTrader: number;
  altarsUsed: number; vaultsOpened: number;
  /** kills made by thrown items / traps / hazards (no melee or gun) */
  thrownKills: number;
  /** wall notes read this run */
  notesRead: number;
  /** cursed trades accepted */
  cursedBuys: number;
  /** hits on a squadmate */
  friendlyHits: number;
  /** blackout events survived with the lamp off */
  blackoutsLampOff: number;
  /** mutator ids active this run (score multiplier already applied by the server) */
  mutators: string[];
  /** distinct relic item ids carried at some point this run */
  relicTypes: string[];
  /** squad size at run start; first-floor-4 time (ms into the run) once reached */
  squadSize?: number;
  floor4Ms?: number;
  /** weekly contract run flag (mode stays "daily") */
  weekly?: boolean;
}

export const emptyRunStats = (mode: RunMode = "normal", dailyId?: string): RunStats => ({
  mode, dailyId, kills: {}, killsTotal: 0, bossesKilled: 0, floorReached: 1, extracted: false, lootValue: 0, hallucinationsDissolved: 0, fakesTotal: 0, fakesSpotted: 0, anchored: 0,
  deaths: 0, downs: 0, revives: 0, oreMined: 0, secretsFound: 0, doorsUnlocked: 0, fusesInserted: 0, hazardHits: 0, gasMaskSeconds: 0,
  eventsSurvived: 0, damageTaken: 0, timeMs: 0, seen: [],
  cards: [], contractsDone: 0, clasps: 0, tier: 0,
  jolts: 0, joltsHit: 0, elites: 0, apexKilled: 0,
  alerts: 0, foremanEscapes: 0, shotsFired: 0, shotsHit: 0, bestHitStreak: 0, crafted: 0, spentTrader: 0, altarsUsed: 0, vaultsOpened: 0,
  thrownKills: 0, notesRead: 0, cursedBuys: 0, friendlyHits: 0, blackoutsLampOff: 0, mutators: [], relicTypes: [],
});

// ───────────── Persistent profile (what accounts will store) ─────────────
export interface BestiaryEntry {
  seen: boolean; kills: number;
  /** mutation indexes (shared/evolution) ever seen or killed on this archetype */
  muts?: number[];
  /** apex kills */
  apex?: number;
}
/** Daily "Shift Orders" progress (rolled per account per UTC day by server/accounts/progression.ts). Opaque to the contract beyond this shape. */
export interface QuestProgress { id: string; progress: number; target: number; done?: boolean; claimed?: boolean; weekly?: boolean }
export interface QuestState { day: string; week?: string; active: QuestProgress[]; rerolled?: boolean }
export interface StreakState { day: string; n: number; best: number }
export interface ProfileData {
  runs: number; extractions: number; wipes: number;
  bestFloor: number; bestEndlessFloor: number;
  totalEarned: number; totalKills: number; totalDissolved: number; totalOre: number; totalSecrets: number; deaths: number;
  achievements: string[];
  bestiary: Partial<Record<EnemyId, BestiaryEntry>>;
  /** dailyId -> best payout that day */
  dailyBest: Record<string, number>;
  /** highest difficulty tier cleared (extracted) so far; gates the tier selector */
  maxTier?: number;
  /** career counters for cards / contracts / clasps */
  totalContracts?: number;
  totalClasps?: number;
  cardsTaken?: Record<string, number>;
  // ── depth batch (all optional: old saves load unchanged; migration xp = runs * 250 happens in server/accounts/progression.ts) ──
  xp?: number; rank?: number;
  /** unlock ids earned by rank (generated from shared/progression UNLOCKS + MUTATORS) */
  unlocks?: string[];
  quests?: QuestState;
  streak?: StreakState;
  /** mutator id -> extractions with it active */
  mutatorWins?: Record<string, number>;
  /** weekId -> best weekly score */
  weeklyBest?: Record<string, number>;
  descents?: number;
  /** wall notes read over the career (lorekeeper) */
  totalNotes?: number;
}
export const emptyProfile = (): ProfileData => ({
  runs: 0, extractions: 0, wipes: 0, bestFloor: 0, bestEndlessFloor: 0, totalEarned: 0, totalKills: 0, totalDissolved: 0, totalOre: 0, totalSecrets: 0,
  deaths: 0, achievements: [], bestiary: {}, dailyBest: {},
  maxTier: 0, totalContracts: 0, totalClasps: 0, cardsTaken: {},
  xp: 0, rank: 0, unlocks: [], mutatorWins: {}, weeklyBest: {}, descents: 0, totalNotes: 0,
});
/** Defaulted view of the optional depth fields (never mutates; use when reading a possibly-old profile). */
export const profileXp = (p: ProfileData): number => Math.max(0, p.xp ?? 0);
export const profileRank = (p: ProfileData): number => Math.max(0, Math.floor(p.rank ?? 0));

// ───────────── Journal blob (client-side collectibles, persisted per account) ─────────────
/** Cosmetic collection progress the client tracks itself (mine logs, "c_*" achievements and their counters, per-creature encounter counts). */
export interface JournalData {
  logs: string[];
  /** wall notes found (P17); optional so older saves and clients keep working */
  notes?: string[];
  ach: Record<string, number>;
  progress: Record<string, number>;
  seen: Record<string, { count: number; first: number; floor: number }>;
}
export const emptyJournal = (): JournalData => ({ logs: [], ach: {}, progress: {}, seen: {} });
const ID_RE = /^[a-z0-9_]{1,40}$/;
/** Defensive parse of an untrusted journal blob (size- and shape-bounded). */
export function sanitizeJournal(raw: unknown): JournalData {
  const out = emptyJournal();
  if (!raw || typeof raw !== "object") return out;
  const o = raw as Record<string, unknown>;
  const num = (v: unknown, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(hi, v)) : 0);
  if (Array.isArray(o.logs)) for (const x of o.logs.slice(0, 64)) if (typeof x === "string" && ID_RE.test(x) && !out.logs.includes(x)) out.logs.push(x);
  if (Array.isArray(o.notes)) { out.notes = []; for (const x of o.notes.slice(0, 96)) if (typeof x === "string" && ID_RE.test(x) && !out.notes.includes(x)) out.notes.push(x); }
  for (const [k, v] of Object.entries(o.ach && typeof o.ach === "object" ? (o.ach as object) : {}).slice(0, 96)) if (ID_RE.test(k) && k.startsWith("c_")) out.ach[k] = num(v, 4e12);
  for (const [k, v] of Object.entries(o.progress && typeof o.progress === "object" ? (o.progress as object) : {}).slice(0, 96)) if (ID_RE.test(k)) out.progress[k] = num(v, 1e6);
  for (const [k, v] of Object.entries(o.seen && typeof o.seen === "object" ? (o.seen as object) : {}).slice(0, 24)) {
    if (!ID_RE.test(k) || !v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    out.seen[k] = { count: Math.round(num(r.count, 1e7)), first: num(r.first, 4e12), floor: Math.round(num(r.floor, 999)) };
  }
  return out;
}

// ───────────── Bestiary ─────────────
export interface BestiaryDef { id: EnemyId; name: string; blurb: string; tip: string }
export const BESTIARY: BestiaryDef[] = [
  { id: "shadow_tall", name: "Shadow Person", blurb: "Two and a half metres of ink with pinprick eyes. It is only ever there for the one who sees it.", tip: "Do not stare. Cut the headlamp and let it walk past." },
  { id: "eye_cluster", name: "Wall Watcher", blurb: "A dozen ballpoint eyes scratched into the rock, all turned your way.", tip: "Break line of sight, or have a teammate check it." },
  { id: "static_husk", name: "Static Husk", blurb: "Barbed wire and vertex spikes wearing the shape of a miner.", tip: "Slow. Flares stagger it. Hit it with the pickaxe heavy swing." },
  { id: "mimic", name: "Doppelganger", blurb: "It wears a squadmate's face and gets the neck wrong.", tip: "Verify, or strike: a hit breaks the disguise." },
  { id: "whisperer", name: "Tunnel Whisperer", blurb: "Chalk marks appear on the walls faster than anyone could draw them.", tip: "Keep moving. Standing still locks it on." },
  { id: "grinning_man", name: "The Grinner", blurb: "A white chalk smile at waist height in a trench coat.", tip: "A burning flare drives it off. A lamp held on it keeps it still." },
  { id: "spiral_hound", name: "Spiral Crawler", blurb: "Knotted wire on four legs that walks the ceiling.", tip: "Drawn by noise. Crouch-walk past it." },
  { id: "foreman", name: "The Foreman", blurb: "Giant. Chain. Amber searchlight for a face. Cannot be killed.", tip: "Reach the lift. Heavy fire drops him for a few seconds, then not again for a while." },
  { id: "occupant", name: "The Occupant", blurb: "Folded into somewhere too small. It never wants your blood. It wants your nerve.", tip: "Hear the scratching? Look away from the dead ends or hit it when it shows: one blow sends it away. It cannot kill you." },
  { id: "tessellate", name: "Tessellate", blurb: "Sheet-metal plates in a ring around a dark core. It rests folded flat on the wall like a patterned panel.", tip: "It copies your steps. Walk at it to push it back, or let a teammate come at it from the side." },
  { id: "scrivener", name: "Scrivener", blurb: "A stooped bundle of rolled survey maps and shift ledgers, one long arm ending in a nib. It never chases.", tip: "Step out of the ink ring before it closes. Flares and a steady lamp burn the script away." },
  { id: "tick_heap", name: "Tick Heap", blurb: "A blind mound of riveted shells that goes to whatever made a noise.", tip: "Stay quiet. If it latches, a teammate hits it off, or strike a flare." },
  { id: "weight", name: "The Weight", blurb: "A sagging mass on the ceiling that drops and pins one miner.", tip: "Look up. Do not stop under falling dust." },
  { id: "surveyor", name: "Surveyor", blurb: "A frame of rods that walks and strikes only in straight lines, and looks the same size near or far.", tip: "Step off the chalk line. Fight it on the diagonal." },
  { id: "shadowcaster", name: "Shadowcaster", blurb: "A lamp-headed thing that holds you in its beam, then rushes down it.", tip: "Break line of sight, or crack the lens with a hard hit." },
];
export const bestiaryDef = (id: string): BestiaryDef | undefined => BESTIARY.find((b) => b.id === id);

// ───────────── Achievements ─────────────
export interface AchievementDef {
  id: string; name: string; description: string;
  /** "run": decidable from one run's stats (may fire mid-run). "meta": needs cumulative profile totals (evaluated at run end). */
  scope: "run" | "meta";
  secret?: boolean;
  condition: (s: RunStats, p: ProfileData) => boolean;
  /** 1 bronze / 2 silver / 3 gold. Members of one `family` show only the highest earned tier in UI lists. */
  tier?: 1 | 2 | 3;
  family?: string;
  /** explicit reward; otherwise `achievementReward` derives it from `tier` (undefined tier on legacy defs = no reward) */
  reward?: AchievementReward;
  /** progress bar source: [current, target] */
  progress?: (s: RunStats, p: ProfileData) => [number, number];
}
export interface AchievementReward { cash?: number; xp?: number; unlock?: string }
/** Bronze 50 cash / 40 xp, silver 150 / 100, gold 400 / 250. Legacy (untiered, no explicit reward) achievements pay nothing. */
export const TIER_REWARDS: Record<1 | 2 | 3, { cash: number; xp: number }> = { 1: { cash: 50, xp: 40 }, 2: { cash: 150, xp: 100 }, 3: { cash: 400, xp: 250 } };
export function achievementReward(a: AchievementDef): { cash: number; xp: number; unlock?: string } {
  const t = a.tier ? TIER_REWARDS[a.tier] : { cash: 0, xp: 0 };
  return { cash: a.reward?.cash ?? t.cash, xp: a.reward?.xp ?? t.xp, unlock: a.reward?.unlock };
}

/** Distinct mutation indexes recorded across every archetype's bestiary entry. */
export const distinctMutations = (p: ProfileData): number => {
  const set = new Set<number>();
  for (const e of Object.values(p.bestiary)) for (const m of e?.muts ?? []) set.add(m);
  return set.size;
};
const seenCount = (p: ProfileData) => Object.values(p.bestiary).filter((e) => e?.seen).length;

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "first_blood", name: "First Blood", description: "Kill something real.", scope: "run", condition: (s) => s.killsTotal >= 1 },
  { id: "exterminator", name: "Exterminator", description: "Kill 25 creatures in one run.", scope: "run", condition: (s) => s.killsTotal >= 25 },
  { id: "first_descent", name: "Going Down", description: "Reach floor 2.", scope: "run", condition: (s) => s.floorReached >= 2 },
  { id: "deep_diver", name: "Deep Diver", description: "Reach floor 6.", scope: "run", tier: 2, family: "depth", condition: (s) => s.floorReached >= 6 },
  { id: "the_bottom", name: "The Bottom", description: "Extract from floor 12.", scope: "run", condition: (s) => !s.startFloor && s.mode !== "endless" && s.floorReached >= 12 && s.extracted },
  { id: "abyss_walker", name: "Abyss Walker", description: "Reach floor 15 in Endless.", scope: "run", condition: (s) => s.mode === "endless" && s.floorReached >= 15 },
  { id: "card_shark", name: "Card Shark", description: "Take 3 Dread Cards in one run.", scope: "run", condition: (s) => (s.cards?.length ?? 0) >= 3 },
  { id: "contractor", name: "Contractor", description: "Complete 3 contracts in one run.", scope: "run", condition: (s) => (s.contractsDone ?? 0) >= 3 },
  { id: "hand_in_hand", name: "Hand in Hand", description: "Clasp hands with a squadmate.", scope: "run", condition: (s) => (s.clasps ?? 0) >= 1 },
  { id: "dread_walker", name: "Dread Walker", description: "Extract on Dread I or higher.", scope: "run", condition: (s) => s.extracted && (s.tier ?? 0) >= 1 },
  { id: "home_safe", name: "Home Safe", description: "Extract from a run.", scope: "run", condition: (s) => s.extracted },
  { id: "big_haul", name: "Big Haul", description: "Earn $2,000 in one run.", scope: "run", condition: (s) => s.lootValue >= 2000 },
  { id: "tycoon", name: "Tycoon", description: "Earn $25,000 over your career.", scope: "meta", condition: (_s, p) => p.totalEarned >= 25_000 },
  { id: "rock_hound", name: "Rock Hound", description: "Mine 8 ore veins in one run.", scope: "run", condition: (s) => s.oreMined >= 8 },
  { id: "vein_baron", name: "Vein Baron", description: "Mine 100 ore veins over your career.", scope: "meta", condition: (_s, p) => p.totalOre >= 100 },
  { id: "secret_keeper", name: "Secret Keeper", description: "Break into a secret room.", scope: "run", condition: (s) => s.secretsFound >= 1 },
  { id: "locksmith", name: "Locksmith", description: "Unlock 3 doors in one run.", scope: "run", condition: (s) => s.doorsUnlocked >= 3 },
  { id: "lights_on", name: "Lights On", description: "Restore elevator power at a breaker panel.", scope: "run", condition: (s) => s.fusesInserted >= 2 },
  { id: "myth_buster", name: "Myth Buster", description: "Dissolve 5 hallucinations in one run.", scope: "run", condition: (s) => s.hallucinationsDissolved >= 5 },
  { id: "reality_anchor", name: "Reality Anchor", description: "Dissolve 50 hallucinations over your career.", scope: "meta", condition: (_s, p) => p.totalDissolved >= 50 },
  { id: "boss_slayer", name: "Giant Killer", description: "Kill a mini-boss.", scope: "run", condition: (s) => s.bossesKilled >= 1 },
  { id: "deep_breath", name: "Deep Breath", description: "Spend 15 seconds in toxic gas wearing a mask.", scope: "run", condition: (s) => s.gasMaskSeconds >= 15 },
  { id: "pacifist", name: "Quiet Footsteps", description: "Extract from floor 4 or deeper without killing anything.", scope: "run", secret: true, condition: (s) => !s.startFloor && s.extracted && s.floorReached >= 4 && s.killsTotal === 0 },
  { id: "deathless", name: "Deathless", description: "Extract from floor 6 or deeper without dying.", scope: "run", condition: (s) => !s.startFloor && s.extracted && s.floorReached >= 6 && s.deaths === 0 },
  { id: "lights_out_survivor", name: "Eyes Adjusted", description: "Live through 3 scripted events in one run.", scope: "run", condition: (s) => s.eventsSurvived >= 3 },
  { id: "daily_driver", name: "Daily Driver", description: "Extract from a Daily run.", scope: "run", condition: (s) => s.mode === "daily" && s.extracted },
  { id: "field_guide", name: "Field Guide", description: "Discover 7 creatures in the bestiary.", scope: "meta", condition: (_s, p) => seenCount(p) >= 7 },
  { id: "veteran", name: "Veteran", description: "Complete 10 runs.", scope: "meta", condition: (_s, p) => p.runs >= 10 },
  // ───────────── depth batch: ladder, mastery, skill, collection, secret ─────────────
  { id: "floor_3", name: "Third Level", description: "Reach floor 3.", scope: "run", tier: 1, family: "depth", condition: (s) => s.floorReached >= 3, progress: (s) => [Math.min(s.floorReached, 3), 3] },
  { id: "floor_9", name: "Nine Down", description: "Reach floor 9.", scope: "run", tier: 3, family: "depth", condition: (s) => s.floorReached >= 9, progress: (s) => [Math.min(s.floorReached, 9), 9] },
  { id: "epoch_1", name: "The Shallows Below", description: "Reach floor 13 in Endless.", scope: "run", tier: 1, family: "epoch", condition: (s) => s.mode === "endless" && s.floorReached >= 13 },
  { id: "epoch_2", name: "Static Tide", description: "Reach floor 18 in Endless.", scope: "run", tier: 2, family: "epoch", condition: (s) => s.mode === "endless" && s.floorReached >= 18 },
  { id: "epoch_3", name: "Hollow Hours", description: "Reach floor 23 in Endless.", scope: "run", tier: 3, family: "epoch", condition: (s) => s.mode === "endless" && s.floorReached >= 23 },
  { id: "tier2_extract", name: "Dread Veteran", description: "Extract on Dread II or higher.", scope: "run", tier: 2, family: "dread", condition: (s) => s.extracted && (s.tier ?? 0) >= 2 },
  { id: "tier3_extract", name: "Dread Master", description: "Extract on Dread III.", scope: "run", tier: 3, family: "dread", condition: (s) => s.extracted && (s.tier ?? 0) >= 3 },
  { id: "mutator_clean", name: "Handicapped", description: "Extract with 3 mutators active.", scope: "run", tier: 2, condition: (s) => s.extracted && s.mutators.length >= 3 },
  { id: "daily_streak_3", name: "Three Days Down", description: "Complete Daily runs on 3 different days.", scope: "meta", tier: 1, family: "streak", condition: (_s, p) => (p.streak?.best ?? 0) >= 3, progress: (_s, p) => [Math.min(p.streak?.best ?? 0, 3), 3] },
  { id: "daily_streak_7", name: "A Full Shift Week", description: "Complete Daily runs on 7 different days.", scope: "meta", tier: 3, family: "streak", condition: (_s, p) => (p.streak?.best ?? 0) >= 7, progress: (_s, p) => [Math.min(p.streak?.best ?? 0, 7), 7] },
  { id: "weekly_clear", name: "Foreman's Contract", description: "Complete a Weekly contract run.", scope: "meta", tier: 2, condition: (_s, p) => Object.keys(p.weeklyBest ?? {}).length >= 1 },
  { id: "ghost", name: "Ghost", description: "Extract from floor 8 or deeper without alerting a single hunter.", scope: "run", tier: 3, condition: (s) => !s.startFloor && s.extracted && s.floorReached >= 8 && s.alerts === 0 },
  { id: "outrun_foreman", name: "Outrun the Count", description: "Survive a Foreman chase all the way to the lift.", scope: "run", tier: 2, condition: (s) => s.foremanEscapes >= 1 },
  { id: "dead_eye", name: "Dead Eye", description: "Land 5 ranged hits in a row.", scope: "run", tier: 2, condition: (s) => s.bestHitStreak >= 5, progress: (s) => [Math.min(s.bestHitStreak, 5), 5] },
  { id: "hands_off", name: "Hands Off", description: "Extract from floor 6 or deeper with only thrown or trap kills.", scope: "run", tier: 2, condition: (s) => !s.startFloor && s.extracted && s.floorReached >= 6 && s.thrownKills >= 1 && s.thrownKills >= s.killsTotal },
  { id: "speedrunner", name: "Clocked In Early", description: "Reach floor 4 in under 12 minutes.", scope: "run", tier: 2, condition: (s) => s.floor4Ms !== undefined && s.floor4Ms > 0 && s.floor4Ms < 12 * 60_000 },
  { id: "cardholder", name: "Cardholder", description: "Take 12 different Dread Cards over your career.", scope: "meta", tier: 2, condition: (_s, p) => Object.keys(p.cardsTaken ?? {}).length >= 12, progress: (_s, p) => [Math.min(Object.keys(p.cardsTaken ?? {}).length, 12), 12] },
  { id: "lorekeeper", name: "Lorekeeper", description: "Read 40 wall notes and logs.", scope: "meta", tier: 2, condition: (_s, p) => (p.totalNotes ?? 0) >= 40, progress: (_s, p) => [Math.min(p.totalNotes ?? 0, 40), 40] },
  { id: "curator", name: "Curator", description: "Carry 5 different relic types in one run.", scope: "run", tier: 1, condition: (s) => s.relicTypes.length >= 5, progress: (s) => [Math.min(s.relicTypes.length, 5), 5] },
  { id: "trader_regular", name: "Regular", description: "Spend $1,500 at the Lamplighter in one run.", scope: "run", tier: 2, condition: (s) => s.spentTrader >= 1500 },
  { id: "smith", name: "Bench Smith", description: "Craft 5 items in one run.", scope: "run", tier: 1, condition: (s) => s.crafted >= 5 },
  { id: "rich_vault", name: "Cracked Open", description: "Open a Sealed Vault.", scope: "run", tier: 2, condition: (s) => s.vaultsOpened >= 1 },
  { id: "lamp_out", name: "Eyes Closed", description: "Survive a full blackout with your lamp off.", scope: "run", tier: 1, condition: (s) => s.blackoutsLampOff >= 1 },
  { id: "last_one_out", name: "Last One Out", description: "Extract alone from floor 8 or deeper.", scope: "run", secret: true, tier: 3, condition: (s) => !s.startFloor && s.extracted && s.floorReached >= 8 && (s.squadSize ?? 1) <= 1 },
  { id: "bad_trade", name: "Bad Trade", description: "Take the cursed idol.", scope: "run", secret: true, tier: 1, condition: (s) => s.cursedBuys >= 1 },
  { id: "friendly_fire", name: "Friendly Fire", description: "Hit a squadmate with a pickaxe.", scope: "run", secret: true, tier: 1, condition: (s) => s.friendlyHits >= 1 },
  // ───────────── enemies batch ─────────────
  { id: "nerves", name: "Nerves of Graphite", description: "Hit the Occupant during its lunge.", scope: "run", tier: 2, condition: (s) => s.joltsHit >= 1 },
  { id: "flinch_free", name: "Not Even Flinched", description: "Survive 3 jolts in one run.", scope: "run", tier: 1, condition: (s) => s.jolts >= 3 },
  { id: "tamed_apex", name: "Apex Predator", description: "Kill an apex creature.", scope: "run", tier: 3, condition: (s) => s.apexKilled >= 1 },
  { id: "field_notes_ii", name: "Field Notes II", description: "Record 8 different mutations in your journal.", scope: "meta", tier: 2, condition: (_s, p) => distinctMutations(p) >= 8, progress: (_s, p) => [Math.min(distinctMutations(p), 8), 8] },
];
export const achievementDef = (id: string): AchievementDef | undefined => ACHIEVEMENTS.find((a) => a.id === id);

/** Achievements newly satisfied. `scopes` limits evaluation (mid-run events use ["run"]). */
export function evaluateAchievements(stats: RunStats, profile: ProfileData, owned: ReadonlySet<string> | readonly string[] = profile.achievements, scopes: ReadonlyArray<"run" | "meta"> = ["run", "meta"]): AchievementDef[] {
  const have = owned instanceof Set ? owned : new Set(owned as readonly string[]);
  return ACHIEVEMENTS.filter((a) => scopes.includes(a.scope) && !have.has(a.id) && a.condition(stats, profile));
}

export interface RunResult {
  profile: ProfileData;
  /** achievements unlocked by this run (not previously in profile.achievements) */
  newAchievements: AchievementDef[];
  /** creatures whose bestiary entry was created or first seen/killed by this run */
  newBestiary: EnemyId[];
}

/**
 * Fold one finished run into a profile. Pure: returns a new profile. The accounts layer persists `result.profile`
 * and may show `newAchievements`/`newBestiary`. Cash is NOT touched here (the hub stash is the existing `earned`
 * payout handled by whoever owns the wallet).
 */
export function applyRunResult(profile: ProfileData, stats: RunStats): RunResult {
  const p: ProfileData = {
    ...profile, achievements: [...profile.achievements], dailyBest: { ...profile.dailyBest }, cardsTaken: { ...(profile.cardsTaken ?? {}) },
    bestiary: Object.fromEntries(Object.entries(profile.bestiary).map(([k, v]) => [k, { ...v!, ...(v!.muts ? { muts: [...v!.muts] } : {}) }])),
    ...(profile.unlocks ? { unlocks: [...profile.unlocks] } : {}),
    ...(profile.mutatorWins ? { mutatorWins: { ...profile.mutatorWins } } : {}),
    ...(profile.weeklyBest ? { weeklyBest: { ...profile.weeklyBest } } : {}),
    ...(profile.streak ? { streak: { ...profile.streak } } : {}),
    ...(profile.quests ? { quests: { ...profile.quests, active: profile.quests.active.map((q) => ({ ...q })) } } : {}),
  };
  p.runs++;
  if (stats.extracted) p.extractions++; else p.wipes++;
  if (stats.mode === "endless") p.bestEndlessFloor = Math.max(p.bestEndlessFloor, stats.floorReached);
  else p.bestFloor = Math.max(p.bestFloor, stats.floorReached);
  p.totalEarned += stats.lootValue;
  p.totalKills += stats.killsTotal;
  p.totalDissolved += stats.hallucinationsDissolved;
  p.totalOre += stats.oreMined;
  p.totalSecrets += stats.secretsFound;
  p.deaths += stats.deaths;
  p.maxTier ??= 0;
  p.totalNotes = (p.totalNotes ?? 0) + Math.max(0, stats.notesRead ?? 0);
  p.totalContracts = (p.totalContracts ?? 0) + Math.max(0, stats.contractsDone ?? 0);
  p.totalClasps = (p.totalClasps ?? 0) + Math.max(0, stats.clasps ?? 0);
  for (const c of stats.cards ?? []) p.cardsTaken![c] = (p.cardsTaken![c] ?? 0) + 1;
  if (stats.extracted && stats.mode !== "daily") p.maxTier = Math.max(p.maxTier ?? 0, Math.min(3, Math.max(0, stats.tier ?? 0)));
  if (stats.mode === "daily" && stats.dailyId) p.dailyBest[stats.dailyId] = Math.max(p.dailyBest[stats.dailyId] ?? 0, stats.lootValue);

  const newBestiary: EnemyId[] = [];
  for (const id of stats.seen) {
    const e = (p.bestiary[id] ??= { seen: false, kills: 0 });
    if (!e.seen) { e.seen = true; newBestiary.push(id); }
  }
  for (const [id, n] of Object.entries(stats.kills) as Array<[EnemyId, number]>) {
    const e = (p.bestiary[id] ??= { seen: true, kills: 0 });
    if (!e.seen) { e.seen = true; if (!newBestiary.includes(id)) newBestiary.push(id); }
    if (e.kills === 0 && n > 0 && !newBestiary.includes(id)) newBestiary.push(id);
    e.kills += n;
  }
  // mutations seen/killed and apex kills fold into the per-archetype bestiary (xp / rank / streak are folded by server/accounts/progression.ts)
  for (const [id, list] of Object.entries(stats.muts ?? {}) as Array<[EnemyId, number[]]>) {
    const e = (p.bestiary[id] ??= { seen: true, kills: 0 });
    const set = new Set(e.muts ?? []);
    for (const m of list.slice(0, 32)) if (Number.isInteger(m) && m > 0 && m <= 30) set.add(m);
    if (set.size) e.muts = [...set].sort((a, b) => a - b);
  }
  for (const [id, n] of Object.entries(stats.apexKills ?? {}) as Array<[EnemyId, number]>) {
    if (n > 0) { const e = (p.bestiary[id] ??= { seen: true, kills: 0 }); e.apex = (e.apex ?? 0) + n; }
  }
  const newAchievements = evaluateAchievements(stats, p, new Set(p.achievements));
  for (const a of newAchievements) p.achievements.push(a.id);
  return { profile: p, newAchievements, newBestiary };
}

// ───────────── Trait unlock progression ─────────────
export type Trait = "hypervigilant" | "skeptic" | "hauler" | "quiet_step";
export interface TraitUnlock { trait: Trait; hint: string; unlocked: (p: ProfileData) => boolean }
export const TRAIT_UNLOCKS: TraitUnlock[] = [
  { trait: "skeptic", hint: "Available from the start.", unlocked: () => true },
  { trait: "hypervigilant", hint: "Available from the start.", unlocked: () => true },
  { trait: "hauler", hint: "Complete 3 runs.", unlocked: (p) => p.runs >= 3 },
  { trait: "quiet_step", hint: "Reach floor 4.", unlocked: (p) => Math.max(p.bestFloor, p.bestEndlessFloor) >= 4 },
];
export const unlockedTraits = (p: ProfileData): Trait[] => TRAIT_UNLOCKS.filter((t) => t.unlocked(p)).map((t) => t.trait);
export const traitUnlocked = (p: ProfileData, trait: Trait): boolean => !!TRAIT_UNLOCKS.find((t) => t.trait === trait)?.unlocked(p);
