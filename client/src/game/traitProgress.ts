import { TRAIT_UNLOCKS, emptyProfile, traitUnlocked, type ProfileData, type Trait } from "@stratum/shared";
import { meta } from "./meta";

/** Trait unlock progression (shared/achievements.ts) evaluated against the local career stats the hub already tracks. */
export function localProfile(): ProfileData {
  const s = meta.data.stats;
  return { ...emptyProfile(), runs: s.runs, extractions: s.extracts, bestFloor: s.deepest, totalEarned: s.totalEarned };
}
export const traitLocked = (t: Trait): boolean => !traitUnlocked(localProfile(), t);
export const traitHint = (t: Trait): string => TRAIT_UNLOCKS.find((u) => u.trait === t)?.hint ?? "";
