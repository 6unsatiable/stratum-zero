/**
 * C-5 side objectives: one optional job per floor from floor 2, paid in salvage plus that floor's survey page.
 * Pure and deterministic in (runSeed, floor).
 */
import { floorSeed, mulberry32, rngPick } from "./rng";
import { pageForFloor } from "./surveyLog";

export type ObjectiveKind = "lost_tool" | "glyph_trio" | "rescue_note";

export interface SideObjective {
  id: string;
  kind: ObjectiveKind;
  text: string;
  /** how many things must be found */
  target: number;
  reward: { scrap: number; page?: string };
}

const KINDS: Readonly<Record<ObjectiveKind, { text: string; target: number; scrap: number }>> = {
  lost_tool: { text: "Recover the survey compass someone left behind", target: 1, scrap: 40 },
  glyph_trio: { text: "Trace the three chalk glyphs", target: 3, scrap: 60 },
  rescue_note: { text: "Find the rescue note", target: 1, scrap: 40 },
};
export const OBJECTIVE_KINDS = Object.keys(KINDS) as ObjectiveKind[];

/** The floor's side objective; null on floor 1 unless a squad is playing (a second errand is a reason to split up). Salvage grows 10% of base per floor, capped at floor 12. */
export function pickObjective(runSeed: number, floor: number, squad = false): SideObjective | null {
  if (!Number.isFinite(floor) || floor < (squad ? 1 : 2)) return null;
  const rng = mulberry32((floorSeed(runSeed, floor) ^ 0x6a09e667) >>> 0);
  const kind = rngPick(rng, OBJECTIVE_KINDS);
  const k = KINDS[kind];
  const scrap = Math.round(k.scrap * (1 + 0.1 * (Math.max(2, Math.min(floor, 12)) - 2)));
  return { id: `${kind}_${floor}`, kind, text: k.text, target: k.target, reward: { scrap, page: pageForFloor(floor)?.id } };
}
