/**
 * P0 STUB. Owned by P5 (progression + accounts). Pure passthrough until P5 lands: old accounts load unchanged, no xp is awarded.
 *  - `progressionFields(meta)` is spread into the `profile` message (rank, xp, xpInto, xpNeed, unlocks, quests, streak, loadout).
 *    P5 computes xpInto/xpNeed with shared/progression `rankFor` and runs the one-time migration (xp = runs * 250).
 *  - `runRewardsFor(p)` returns what `accounts().settle` just granted this player (P5 stashes it keyed by player id); GameRoom
 *    attaches it to `run_end.rewards`. Undefined for guests / until P5.
 *  - `setLoadout` (reserved `set_loadout` message) clamps to the account's unlocks and persists; hub phase only (GameRoom checks).
 */
import type { RunRewards, ServerMsg } from "@stratum/shared";
import type { Player } from "../rooms/state";
import type { AccountMeta } from "./store";

type ProgressionFields = Pick<Extract<ServerMsg, { t: "profile" }>, "rank" | "xp" | "xpInto" | "xpNeed" | "unlocks" | "quests" | "streak" | "loadout" | "mutatorTokens">;

export function progressionFields(meta: AccountMeta, isAccount: boolean): ProgressionFields {
  if (!isAccount) return {};
  const pr = meta.profile;
  return { rank: pr.rank ?? 0, xp: pr.xp ?? 0, unlocks: pr.unlocks ?? [], quests: pr.quests, streak: pr.streak };
}
export function runRewardsFor(_p: Player): RunRewards | undefined { return undefined; }
export function setLoadout(_p: Player, _perks: string[], _startItem: string | null): void { /* P5 */ }
