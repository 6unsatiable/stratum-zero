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
  extracted: boolean;
  /** cash earned by this player this run (banked + extracted payout) */
  lootValue: number;
  hallucinationsDissolved: number;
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
  tier?: number;
}

export const emptyRunStats = (mode: RunMode = "normal", dailyId?: string): RunStats => ({
  mode, dailyId, kills: {}, killsTotal: 0, bossesKilled: 0, floorReached: 1, extracted: false, lootValue: 0, hallucinationsDissolved: 0,
  deaths: 0, downs: 0, revives: 0, oreMined: 0, secretsFound: 0, doorsUnlocked: 0, fusesInserted: 0, hazardHits: 0, gasMaskSeconds: 0,
  eventsSurvived: 0, damageTaken: 0, timeMs: 0, seen: [],
  cards: [], contractsDone: 0, clasps: 0, tier: 0,
});

// ───────────── Persistent profile (what accounts will store) ─────────────
export interface BestiaryEntry { seen: boolean; kills: number }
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
}
export const emptyProfile = (): ProfileData => ({
  runs: 0, extractions: 0, wipes: 0, bestFloor: 0, bestEndlessFloor: 0, totalEarned: 0, totalKills: 0, totalDissolved: 0, totalOre: 0, totalSecrets: 0,
  deaths: 0, achievements: [], bestiary: {}, dailyBest: {},
  maxTier: 0, totalContracts: 0, totalClasps: 0, cardsTaken: {},
});

// ───────────── Journal blob (client-side collectibles, persisted per account) ─────────────
/** Cosmetic collection progress the client tracks itself (mine logs, "c_*" achievements and their counters, per-creature encounter counts). */
export interface JournalData {
  logs: string[];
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
  { id: "grinning_man", name: "The Grinner", blurb: "A white chalk smile at waist height in a trench coat.", tip: "It flees from two or more lamps, or a burning flare." },
  { id: "spiral_hound", name: "Spiral Crawler", blurb: "Knotted wire on four legs that walks the ceiling.", tip: "Drawn by noise. Crouch-walk past it." },
  { id: "foreman", name: "The Foreman", blurb: "Giant. Chain. Amber searchlight for a face. Cannot be killed.", tip: "Do not fight. Reach the lift." },
];
export const bestiaryDef = (id: string): BestiaryDef | undefined => BESTIARY.find((b) => b.id === id);

// ───────────── Achievements ─────────────
export interface AchievementDef {
  id: string; name: string; description: string;
  /** "run": decidable from one run's stats (may fire mid-run). "meta": needs cumulative profile totals (evaluated at run end). */
  scope: "run" | "meta";
  secret?: boolean;
  condition: (s: RunStats, p: ProfileData) => boolean;
}

const seenCount = (p: ProfileData) => Object.values(p.bestiary).filter((e) => e?.seen).length;

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "first_blood", name: "First Blood", description: "Kill something real.", scope: "run", condition: (s) => s.killsTotal >= 1 },
  { id: "exterminator", name: "Exterminator", description: "Kill 25 creatures in one run.", scope: "run", condition: (s) => s.killsTotal >= 25 },
  { id: "first_descent", name: "Going Down", description: "Reach floor 2.", scope: "run", condition: (s) => s.floorReached >= 2 },
  { id: "deep_diver", name: "Deep Diver", description: "Reach floor 6.", scope: "run", condition: (s) => s.floorReached >= 6 },
  { id: "the_bottom", name: "The Bottom", description: "Extract from floor 12.", scope: "run", condition: (s) => s.mode !== "endless" && s.floorReached >= 12 && s.extracted },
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
  { id: "pacifist", name: "Quiet Footsteps", description: "Extract from floor 4 or deeper without killing anything.", scope: "run", secret: true, condition: (s) => s.extracted && s.floorReached >= 4 && s.killsTotal === 0 },
  { id: "deathless", name: "Deathless", description: "Extract from floor 6 or deeper without dying.", scope: "run", condition: (s) => s.extracted && s.floorReached >= 6 && s.deaths === 0 },
  { id: "lights_out_survivor", name: "Eyes Adjusted", description: "Live through 3 scripted events in one run.", scope: "run", condition: (s) => s.eventsSurvived >= 3 },
  { id: "daily_driver", name: "Daily Driver", description: "Extract from a Daily run.", scope: "run", condition: (s) => s.mode === "daily" && s.extracted },
  { id: "field_guide", name: "Field Guide", description: "Discover 7 creatures in the bestiary.", scope: "meta", condition: (_s, p) => seenCount(p) >= 7 },
  { id: "veteran", name: "Veteran", description: "Complete 10 runs.", scope: "meta", condition: (_s, p) => p.runs >= 10 },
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
    bestiary: Object.fromEntries(Object.entries(profile.bestiary).map(([k, v]) => [k, { ...v! }])),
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
