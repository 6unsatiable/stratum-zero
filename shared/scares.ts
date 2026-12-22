// Private scares (refinement plan A4/A6): timings and the pure picker for the room that changes behind you. No Math.random here.
import { Cell, isWalkable, type Level } from "./levelGen";
import { mulberry32 } from "./rng";

export const SCARES = {
  beckon: { everyMs: 110_000, lifeMs: 35_000, lucidityBelow: 70, leaveRangeM: 6, mateDispelM: 3 },
  hands: { everyMs: 75_000, lucidityBelow: 60, tellMs: 1200, escapeM: 1.5, slowK: 0.3, slowMs: 2000 },
  stalker: { everyMs: 55_000, lastsMs: 14_000, lagMs: 1400 },
  room: { everyMs: 90_000, lastsMs: 40_000, lucidityBelow: 70, fromFloor: 3 },
} as const;

/** Soft scares are never harsher than Full: they come half as often and the hands do not slow. */
export const softFactor = (scarePref: number): number => (scarePref === 1 ? 2 : 1);

/**
 * A straight corridor cell 2..5 cells away that the viewer has their back to: the place to show a blocked passage.
 * `facing` is the viewer's unit view direction on the XZ plane. Deterministic for a given seed.
 */
export function pickChangedCell(level: Pick<Level, "w" | "h" | "cells">, cx: number, cy: number, facing: [number, number], seed: number, visible: (x: number, y: number) => boolean = () => true): [number, number] | null {
  const open = (x: number, y: number) => isWalkable(level, x, y);
  const out: Array<[number, number]> = [];
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const d = Math.hypot(dx, dy), x = cx + dx, y = cy + dy;
    if (d < 2 || d > 3 || // 8-12 m: rubble further off is lost in the fog
       !open(x, y) || level.cells[y * level.w + x] === Cell.Wall) continue;
    if ((dx * facing[0] + dy * facing[1]) / d > -0.7 || !visible(x, y)) continue; // behind, and in plain view once they turn round
    const ns = open(x, y - 1) && open(x, y + 1) && !open(x - 1, y) && !open(x + 1, y);
    const ew = open(x - 1, y) && open(x + 1, y) && !open(x, y - 1) && !open(x, y + 1);
    if (ns || ew) out.push([x, y]);
  }
  const near = out.filter(([x, y]) => Math.hypot(x - cx, y - cy) === 2), pool = near.length ? near : out;
  return pool.length ? pool[Math.floor(mulberry32(seed >>> 0)() * pool.length)]! : null;
}
