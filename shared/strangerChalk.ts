/**
 * Strangers' chalk: what other miners learned on a floor turns up on your walls, under their names. The mine rewrites
 * one in four, and it cannot spell: a lying mark is signed backwards.
 */
import { CELL_SIZE } from "./constants";
import { Cell, isWalkable, type Level } from "./levelGen";
import { mulberry32 } from "./rng";
import type { ChalkKind } from "./protocol";

export interface StrangerEntry { floor: number; name: string; kind: "died" | "out"; /** what got them, as the bestiary names it */ what?: string }
export interface Scrawl { kind: ChalkKind; x: number; z: number; face: number; note: string }

export const STRANGER_PER_FLOOR = 3;
export const STRANGER_LIE_RATE = 0.25;

/** A wall face beside a walkable cell, as near to (cx, cy) as one can be found (rings out to 4 cells). */
function wallNear(level: Level, cx: number, cy: number, taken: Set<string>): { x: number; z: number; face: number } | null {
  for (let r = 0; r <= 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = cx + dx, y = cy + dy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !isWalkable(level, x, y) || taken.has(`${x},${y}`)) continue;
    const solid = (a: number, b: number) => level.cells[b * level.w + a] === Cell.Wall;
    const faces: Array<[boolean, number, number, number]> = [
      [y > 0 && solid(x, y - 1), x + 0.5, y, 0], [y < level.h - 1 && solid(x, y + 1), x + 0.5, y + 1, 1],
      [x > 0 && solid(x - 1, y), x, y + 0.5, 2], [x < level.w - 1 && solid(x + 1, y), x + 1, y + 0.5, 3],
    ];
    const f = faces.find(([ok]) => ok);
    if (!f) continue;
    taken.add(`${x},${y}`);
    return { x: f[1] * CELL_SIZE, z: f[2] * CELL_SIZE, face: f[3] };
  }
  return null;
}

/**
 * Turn old entries into marks for this level. A true death mark sits near a monster, a true way-out mark near the lift;
 * a lie swaps the two.
 */
export function scrawl(level: Level, seed: number, entries: readonly StrangerEntry[], monsters: ReadonlyArray<readonly [number, number]>): Scrawl[] {
  const rng = mulberry32((seed ^ 0x51ab) >>> 0);
  const taken = new Set<string>();
  const out: Scrawl[] = [];
  for (const e of entries.slice(0, STRANGER_PER_FLOOR)) {
    const lie = rng() < STRANGER_LIE_RATE;
    const byMonster = (e.kind === "died") !== lie && monsters.length > 0;
    const m = byMonster ? monsters[Math.floor(rng() * monsters.length)]! : null;
    const [cx, cy] = m ? [Math.floor(m[0] / CELL_SIZE), Math.floor(m[1] / CELL_SIZE)] : [level.exit.x, level.exit.y];
    const at = wallNear(level, cx, cy, taken);
    if (!at) continue;
    const said = e.kind === "died" ? `${e.what ?? "Something"} got me here.` : "I got out this way.";
    out.push({ ...at, kind: e.kind === "died" ? "danger" : "safe", note: `${lie ? [...e.name].reverse().join("") : e.name}: ${said}` });
  }
  return out;
}
