/**
 * Progression spine (pure): XP -> rank, the unlock table, per-run XP, and the server-side gates for tier / trait / mutator / loadout.
 * `UNLOCKS` mutator rows are GENERATED from MUTATORS (single source of truth for ranks). No Math.random, no I/O.
 */
import { MAX_TIER } from "./constants";
import { dayDiff } from "./daily";
import { MUTATORS } from "./mutators";
import type { ProfileData, RunStats, StreakState } from "./achievements";

// ───────────── XP / rank ─────────────
/** Cost of rank r -> r+1. Flat 1320 from rank 30. rank 30 = 21,000 xp total, rank 60 = 60,600. */
export const XP_PER_RANK = (r: number): number => 120 + 40 * Math.min(Math.max(0, Math.floor(r)), 30);
export const MAX_RANK = 60;

/** Total xp needed to REACH rank r (rank 0 = 0). Monotonic. */
export function xpToReach(rank: number): number {
  const r = Math.max(0, Math.min(MAX_RANK, Math.floor(rank)));
  const a = Math.min(r, 30);
  // sum_{i<a} (120 + 40 i) + (r-a) * 1320
  return 120 * a + 20 * a * (a - 1) + (r - a) * XP_PER_RANK(30);
}
/** Rank for a total xp. `into` = xp earned toward the next rank, `need` = the span of the current rank (0 at MAX_RANK). */
export function rankFor(xp: number): { rank: number; into: number; need: number } {
  const x = Math.max(0, Number.isFinite(xp) ? Math.floor(xp) : 0);
  let rank = 0;
  if (x >= xpToReach(30)) rank = Math.min(MAX_RANK, 30 + Math.floor((x - xpToReach(30)) / XP_PER_RANK(30)));
  else { let lo = 0, hi = 30; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (xpToReach(mid) <= x) lo = mid; else hi = mid - 1; } rank = lo; }
  if (rank >= MAX_RANK) return { rank: MAX_RANK, into: 0, need: 0 };
  return { rank, into: x - xpToReach(rank), need: XP_PER_RANK(rank) };
}
/** One-time migration for saves without xp: a veteran keeps ~their standing. 20 runs -> 5000 xp -> rank 13. */
export const migrateXp = (runs: number): number => Math.max(0, Math.floor(runs)) * 250;

// ───────────── XP for a run ─────────────
export interface XpBreakdown { floor: number; loot: number; kills: number; contracts: number; achievements: number; mutator: number; streak: number; total: number }
export const XP_FLOOR = (f: number): number => Math.round(25 * Math.max(1, f) ** 1.15);
export const XP_KILL = 3;
export const XP_KILL_CAP = 40;
export const XP_CONTRACT = 40;
export const XP_EXTRACT_MULT = 1.25;
export const XP_WIPE_KEEP = 0.7;
export const STREAK_BONUS_PER_DAY = 0.05;
export const STREAK_BONUS_CAP = 0.25;

/** +5% per day worked, capped +25%; no bonus on day 1. */
export const streakBonus = (n: number): number => (n > 1 ? Math.min(STREAK_BONUS_CAP, STREAK_BONUS_PER_DAY * n) : 0);

/**
 * XP of a finished run. `achievementXp` is the summed xp reward of achievements this run newly unlocked.
 * Extraction pays x1.25; a wipe keeps 70% (never zero because the floor term always counts). The mutator multiplier (cap 3.0) and
 * the streak bonus are applied to the total.
 */
export function xpForRun(s: RunStats, mutatorMult = 1, achievementXp = 0, streakDays = 0): XpBreakdown {
  const floor = XP_FLOOR(s.floorReached) - (s.startFloor ? XP_FLOOR(s.startFloor) : 0);
  const loot = Math.round(Math.max(0, s.lootValue) / 8);
  const kills = Math.min(XP_KILL_CAP, Math.max(0, s.killsTotal)) * XP_KILL;
  const contracts = Math.max(0, s.contractsDone ?? 0) * XP_CONTRACT;
  const achievements = Math.max(0, Math.round(achievementXp));
  const raw = floor + loot + kills + contracts + achievements;
  const outcome = s.extracted ? XP_EXTRACT_MULT : XP_WIPE_KEEP;
  const base = raw * outcome;
  const mult = Math.max(1, Math.min(3, mutatorMult));
  const withMut = base * mult;
  const withStreak = withMut * (1 + streakBonus(streakDays));
  return {
    floor, loot, kills, contracts, achievements,
    mutator: Math.round(withMut - base), streak: Math.round(withStreak - withMut), total: Math.round(withStreak),
  };
}

// ───────────── Unlocks ─────────────
export type UnlockKind = "item" | "startgear" | "cosmetic" | "mutator" | "tier" | "perk_slot" | "card" | "trait";
export interface UnlockDef { id: string; rank: number; kind: UnlockKind; name: string; desc: string; ref?: string }

/** Starting-gear picks: free, one per run, a sidegrade (never pay-to-win). id = item id. */
export const START_ITEMS: ReadonlyArray<{ id: string; rank: number }> = [
  { id: "med_kit", rank: 1 }, { id: "battery", rank: 1 }, { id: "shovel", rank: 2 }, { id: "noise_maker", rank: 3 },
  { id: "chalk_ward", rank: 7 }, { id: "flare_gun", rank: 9 },
];
export const MAX_LOADOUT_PERKS = 3;

const STATIC_UNLOCKS: UnlockDef[] = [
  { id: "start_med_kit", rank: 1, kind: "startgear", name: "Start with a Med Kit", desc: "Pick a free starting item in your loadout.", ref: "med_kit" },
  { id: "start_battery", rank: 1, kind: "startgear", name: "Start with a Spare Battery", desc: "Pick a free starting item in your loadout.", ref: "battery" },
  { id: "start_shovel", rank: 2, kind: "startgear", name: "Start with a Shovel", desc: "Lighter and quieter than the pick.", ref: "shovel" },
  { id: "start_noise_maker", rank: 3, kind: "startgear", name: "Start with a Noise-Maker", desc: "Throw it to pull ears away.", ref: "noise_maker" },
  { id: "item_noise_maker", rank: 3, kind: "item", name: "Noise-Maker in the Mine", desc: "Noise-makers now turn up in loot and trader stock.", ref: "noise_maker" },
  { id: "cosmetics_1", rank: 4, kind: "cosmetic", name: "Cosmetic Pack I", desc: "Two helmets and two coats, free.", ref: "pack_1" },
  { id: "trait_scavenger", rank: 5, kind: "trait", name: "Trait: Scavenger", desc: "Loot you carry is worth 10% more.", ref: "scavenger" },
  { id: "slot_loadout_2", rank: 5, kind: "perk_slot", name: "Loadout Slot 2", desc: "A second loadout slot.", ref: "2" },
  { id: "tier_1", rank: 6, kind: "tier", name: "Dread I", desc: "Harder mine, richer loot. Also unlocked by extracting once.", ref: "1" },
  { id: "cards_a", rank: 8, kind: "card", name: "Dread Card Pack A", desc: "Four more cards join the draft.", ref: "A" },
  { id: "trader_tier2", rank: 10, kind: "item", name: "Lamplighter: Tier 2 Stock", desc: "Shotguns and spare batteries on offer.", ref: "trader_tier2" },
  { id: "start_chalk_ward", rank: 7, kind: "startgear", name: "Start with a Chalk Ward", desc: "A free circle of salt.", ref: "chalk_ward" },
  { id: "start_flare_gun", rank: 9, kind: "startgear", name: "Start with a Flare Gun", desc: "One shot of light and noise.", ref: "flare_gun" },
  { id: "tier_2", rank: 12, kind: "tier", name: "Dread II", desc: "Requires a Dread I extraction.", ref: "2" },
  { id: "slot_perk_1", rank: 12, kind: "perk_slot", name: "Perk Slot 1", desc: "Choose one passive perk.", ref: "1" },
  { id: "trait_ironlung", rank: 15, kind: "trait", name: "Trait: Ironlung", desc: "Gas hurts half as much.", ref: "ironlung" },
  { id: "cards_b", rank: 18, kind: "card", name: "Dread Card Pack B", desc: "Four more cards join the draft.", ref: "B" },
  { id: "tier_3", rank: 20, kind: "tier", name: "Dread III", desc: "Requires a Dread II extraction.", ref: "3" },
  { id: "slot_perk_2", rank: 20, kind: "perk_slot", name: "Perk Slot 2", desc: "Choose a second passive perk.", ref: "2" },
  { id: "cosmetic_hardhat", rank: 25, kind: "cosmetic", name: "Foreman's Hardhat", desc: "A rank trophy for your helmet slot.", ref: "foremans_hardhat" },
  { id: "deep_access", rank: 30, kind: "tier", name: "The Deep", desc: "Endless Epoch 3+ and the third perk slot.", ref: "deep" },
  { id: "slot_perk_3", rank: 30, kind: "perk_slot", name: "Perk Slot 3", desc: "Choose a third passive perk.", ref: "3" },
  { id: "title_40", rank: 40, kind: "cosmetic", name: "Title: Deep Hand", desc: "Shown in the lobby.", ref: "Deep Hand" },
  { id: "title_50", rank: 50, kind: "cosmetic", name: "Title: Stratum Walker", desc: "Shown in the lobby.", ref: "Stratum Walker" },
  { id: "title_60", rank: 60, kind: "cosmetic", name: "Title: Zero Hour", desc: "Maximum rank. Descend again is available.", ref: "Zero Hour" },
];
const MUTATOR_UNLOCKS: UnlockDef[] = MUTATORS.map((m) => ({
  id: `mut_${m.id}`, rank: m.unlockRank, kind: "mutator" as const, name: `Mutator: ${m.name}`, desc: m.desc, ref: m.id,
}));
/** Sorted by rank (stable by id). Mutator rows are generated from MUTATORS. */
export const UNLOCKS: readonly UnlockDef[] = [...STATIC_UNLOCKS, ...MUTATOR_UNLOCKS].sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : 1));
export const UNLOCK_BY_ID: ReadonlyMap<string, UnlockDef> = new Map(UNLOCKS.map((u) => [u.id, u]));

/** Everything unlocked at exactly `rank`. */
export const unlockedAt = (rank: number): UnlockDef[] => UNLOCKS.filter((u) => u.rank === rank);
/** Ids of every unlock at or below `rank` (rank 0 -> none unlocked by rank). */
export const unlockIdsFor = (rank: number): string[] => UNLOCKS.filter((u) => u.rank <= rank).map((u) => u.id);
/** Ids newly unlocked going from rank `from` to rank `to`. */
export const unlocksBetween = (from: number, to: number): string[] => UNLOCKS.filter((u) => u.rank > from && u.rank <= to).map((u) => u.id);
/** The next unlock above `rank` (for the recap "next unlock" tease). */
export const nextUnlock = (rank: number): UnlockDef | undefined => UNLOCKS.find((u) => u.rank > rank);

/** Fill xp / rank / unlocks on a profile saved before ranks existed (xp = runs * 250), and keep rank + unlocks consistent with xp. Idempotent. */
export function migrateProfile(p: ProfileData): ProfileData {
  if (p.xp === undefined || !Number.isFinite(p.xp)) p.xp = migrateXp(p.runs ?? 0);
  const rank = rankFor(p.xp).rank;
  p.rank = rank;
  p.unlocks = unlockIdsFor(rank);
  if (p.streak && p.streak.n !== p.streak.best) { const n = daysWorked(p.streak); p.streak = { day: p.streak.day, n, best: n }; }
  return p;
}

// ───────────── Gates enforced SERVER-SIDE ─────────────
export const TIER_MIN_RANK = [0, 6, 12, 20] as const;
/**
 * Highest difficulty tier this profile may start. Tier 1: rank 6 OR one extraction. Tier k >= 2: rank gate TIER_MIN_RANK[k] AND having
 * extracted at tier k-1 (profile.maxTier >= k-1). `rank` is derived from xp by the caller.
 */
export function maxAllowedTier(p: Pick<ProfileData, "extractions" | "maxTier">, rank: number): number {
  let t = 0;
  for (let k = 1; k <= MAX_TIER; k++) {
    const ok = k === 1 ? rank >= TIER_MIN_RANK[1] || p.extractions > 0 : rank >= TIER_MIN_RANK[k]! && (p.maxTier ?? 0) >= k - 1;
    if (!ok) break;
    t = k;
  }
  return t;
}
export const clampTier = (p: Pick<ProfileData, "extractions" | "maxTier">, rank: number, wanted: number): number =>
  Math.max(0, Math.min(maxAllowedTier(p, rank), Math.floor(Number.isFinite(wanted) ? wanted : 0)));

/** Rank-gated traits (the career-gated ones live in shared/achievements TRAIT_UNLOCKS). */
export const RANK_TRAITS: Readonly<Record<string, number>> = { scavenger: 5, ironlung: 15 };

/** Is `id` (an unlock id) available at this rank? Unknown ids are not. */
export const hasUnlock = (rank: number, id: string): boolean => (UNLOCK_BY_ID.get(id)?.rank ?? Infinity) <= rank;

export interface Loadout { perks: string[]; startItem: string | null }
/** Number of perk slots at a rank (slots unlock at 12 / 20 / 30). The perk catalogue itself is deferred, so every perk id is rejected for now. */
export const perkSlotsFor = (rank: number): number => (rank >= 30 ? 3 : rank >= 20 ? 2 : rank >= 12 ? 1 : 0);
/** Clamp a requested loadout to what the rank unlocks. Pure. */
export function clampLoadout(rank: number, perks: readonly string[], startItem: string | null): Loadout {
  const si = START_ITEMS.find((s) => s.id === startItem && s.rank <= rank);
  const slots = Math.min(MAX_LOADOUT_PERKS, perkSlotsFor(rank));
  return { perks: [...new Set(perks)].filter((id) => PERK_IDS.has(id)).slice(0, slots), startItem: si ? si.id : null };
}
/** Perk ids that exist (catalogue deferred: empty). */
export const PERK_IDS: ReadonlySet<string> = new Set<string>();

// ───────────── Days worked ─────────────
/** Days on which a daily was completed. Only goes up. Old consecutive-day streaks carry over as their best. */
export const daysWorked = (s: StreakState | undefined | null): number => (s ? Math.max(s.n, s.best) : 0);
/**
 * Count a completed daily (extracted or floor >= 3): the first of each new UTC day adds one. A missed day costs nothing.
 * The state keeps its old `streak` shape on saves and the wire (`n` and `best` are both the count). Pure.
 */
export function updateStreak(prev: StreakState | undefined, dailyDay: string, completed: boolean): StreakState | undefined {
  if (!completed) return prev;
  if (!prev) return { day: dailyDay, n: 1, best: 1 };
  const d = dayDiff(prev.day, dailyDay);
  if (!Number.isFinite(d) || d <= 0) return prev; // same day (or an old daily): already counted
  const n = daysWorked(prev) + 1;
  return { day: dailyDay, n, best: n };
}
