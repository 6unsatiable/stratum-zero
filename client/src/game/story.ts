/** Which lamp tags this browser holds (shared/story.ts). Kept like the survey log. */
import { tagForFloor, type LampTag } from "@stratum/shared";

const KEY = "sz_lamp_tags";
export function tagsHeld(): number[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? [...new Set(v.filter((n): n is number => typeof n === "number" && !!tagForFloor(n)))] : []; } catch { return []; }
}
/** The tag for getting past `floor`, if it is a new one. */
export function takeTag(floor: number): LampTag | undefined {
  const tag = tagForFloor(floor), have = tagsHeld();
  if (!tag || have.includes(floor)) return undefined;
  try { localStorage.setItem(KEY, JSON.stringify([...have, floor])); } catch { /* private mode: it is still shown once */ }
  return tag;
}
