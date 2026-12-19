/**
 * Account progression (P5): xp / rank / unlocks / streak / loadout, folded into the account at the end of every run.
 *  - `progressionFields(meta)` is spread into the `profile` message (rank, xp, xpInto, xpNeed, unlocks, quests, streak, loadout).
 *  - `settleProgression` is the pure fold (profile + run stats -> profile + rewards); `applyProgression` stashes the rewards per player.
 *  - `runRewardsFor(p)` hands GameRoom the rewards of the run that just settled (once; accounts only).
 *  - `setLoadout` clamps to the account's rank and persists.
 * Guests never gain xp or persist anything. Quests / perks / prestige are deferred (see docs handoff).
 */
import {
  achievementDef, achievementReward, dailyId, mutatorScoreMult, profileXp, rankFor, unlockIdsFor, unlocksBetween,
  clampLoadout, clampTier, migrateProfile, liveStreak, traitUnlocked, updateStreak, weeklyId, RANK_TRAITS, xpForRun,
  type AchievementDef, type ProfileData, type RunRewards, type RunStats, type ServerMsg,
} from "@stratum/shared";
import type { Player } from "../rooms/state";
import { accounts } from "./service";
import type { AccountMeta } from "./store";

type ProgressionFields = Pick<Extract<ServerMsg, { t: "profile" }>, "rank" | "xp" | "xpInto" | "xpNeed" | "unlocks" | "quests" | "streak" | "loadout" | "mutatorTokens">;

export { migrateProfile };
export function progressionFields(meta: AccountMeta, isAccount: boolean): ProgressionFields {
  if (!isAccount) return {};
  const pr = migrateProfile(meta.profile);
  const r = rankFor(profileXp(pr));
  return {
    rank: r.rank, xp: pr.xp, xpInto: r.into, xpNeed: r.need, unlocks: pr.unlocks ?? [], quests: pr.quests, streak: pr.streak,
    loadout: meta.loadout ? { perks: [...meta.loadout.perks], startItem: meta.loadout.startItem } : { perks: [], startItem: null },
  };
}

/** Rank of an account profile (derived from xp, never trusted from the stored field). */
export const rankOfProfile = (p: ProfileData): number => rankFor(profileXp(migrateProfile(p))).rank;

/** Server-side tier gate: rank 6 or one extraction for Dread I; rank 12 / 20 plus an extraction one tier below for II / III. Guests: Standard only. */
export function allowedTierFor(p: ProfileData, wanted: number): number {
  return clampTier(p, rankOfProfile(p), wanted);
}
/** Server-side trait gate: career traits via TRAIT_UNLOCKS, rank traits via RANK_TRAITS. Unknown traits are refused. */
export function traitAllowed(p: ProfileData, trait: string): boolean {
  if (trait in RANK_TRAITS) return rankOfProfile(p) >= RANK_TRAITS[trait]!;
  return traitUnlocked(p, trait as never);
}

export interface Settled { profile: ProfileData; rewards: RunRewards }
/**
 * Pure fold of one run into an (already applyRunResult'ed) profile: xp, rank, unlocks, streak, mutator wins, weekly best.
 * `newAchievements` are the defs this run just unlocked (they pay xp and cash). `earned` is the run's cash payout (already mutator-scored).
 */
export function settleProgression(profile: ProfileData, stats: RunStats, newAchievements: readonly AchievementDef[], earned: number, now: Date = new Date()): Settled {
  const p: ProfileData = {
    ...profile, ...(profile.mutatorWins ? { mutatorWins: { ...profile.mutatorWins } } : {}), ...(profile.weeklyBest ? { weeklyBest: { ...profile.weeklyBest } } : {}),
  };
  migrateProfile(p);
  const rankFrom = rankFor(p.xp!).rank;
  const xpFrom = rankFor(p.xp!).into;

  let achXp = 0, achCash = 0;
  for (const a of newAchievements) { const r = achievementReward(a); achXp += r.xp; achCash += r.cash; }

  // streak: first completed daily of a new UTC day (extracted, or reached floor 3)
  const today = dailyId(now);
  if (stats.mode === "daily" && stats.dailyId) p.streak = updateStreak(p.streak, stats.dailyId, stats.extracted || stats.floorReached >= 3);
  const streakDays = liveStreak(p.streak, today);

  const mutators = stats.mutators ?? [];
  const mult = mutators.length ? mutatorScoreMult(mutators) : 1;
  const xp = xpForRun(stats, mult, achXp, streakDays);
  p.xp = Math.min(1e9, p.xp! + xp.total);

  if (stats.extracted) for (const id of mutators) { p.mutatorWins ??= {}; p.mutatorWins[id] = (p.mutatorWins[id] ?? 0) + 1; }
  if (stats.weekly && stats.extracted) { const w = weeklyId(now); p.weeklyBest ??= {}; p.weeklyBest[w] = Math.max(p.weeklyBest[w] ?? 0, Math.round(earned)); }

  const r = rankFor(p.xp);
  const unlocks = unlocksBetween(rankFrom, r.rank);
  p.rank = r.rank;
  p.unlocks = unlockIdsFor(r.rank);
  const rewards: RunRewards = {
    cash: achCash, xp: xp.total, rankFrom, rankTo: r.rank, unlocks,
    breakdown: { floor: xp.floor, loot: xp.loot, kills: xp.kills, contracts: xp.contracts, achievements: xp.achievements, mutator: xp.mutator, streak: xp.streak || undefined },
    xpFrom, xpTo: r.into, xpNeed: r.need, mult: mult > 1 ? mult : undefined,
  };
  return { profile: p, rewards };
}

const lastRewards = new Map<string, RunRewards>();
/** Called by AccountService.settle after applyRunResult: folds progression into the player's account and stashes the rewards. Returns bonus cash. */
export function applyProgression(p: Player, stats: RunStats, newAchievementIds: readonly string[], earned: number): number {
  const defs = newAchievementIds.map((id) => achievementDef(id)).filter((d): d is AchievementDef => !!d);
  const res = settleProgression(p.meta.profile, stats, defs, earned);
  p.meta.profile = res.profile;
  lastRewards.set(p.id, res.rewards);
  if (lastRewards.size > 64) lastRewards.delete(lastRewards.keys().next().value!);
  return res.rewards.cash;
}
/** Rewards of the run that just settled for this player (one read). Undefined for guests. */
export function runRewardsFor(p: Player): RunRewards | undefined {
  const r = lastRewards.get(p.id);
  lastRewards.delete(p.id);
  return r;
}

/** Clamp to the account's rank and persist. Hub phase only (GameRoom checks); guests ignored. */
export function setLoadout(p: Player, perks: string[], startItem: string | null): void {
  if (!p.accountId) return;
  p.meta.loadout = clampLoadout(rankOfProfile(p.meta.profile), perks, startItem);
  accounts().store.touch();
}
/** The start item an account's loadout grants this run (null for none / guests). Read where the run inventory is built. */
export const startItemFor = (meta: AccountMeta): string | null => clampLoadout(rankOfProfile(meta.profile), meta.loadout?.perks ?? [], meta.loadout?.startItem ?? null).startItem;
