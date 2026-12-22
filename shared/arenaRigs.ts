/**
 * Boss-arena traps (floors with a set piece): stand on a winch plate and, a beat later, the load hung beside it comes down.
 * Positions come from the level alone, so server and client agree without sending them.
 */
import { CELL_SIZE } from "./constants";
import { isWalkable, type Level } from "./levelGen";

export const RIG = {
  /** radius of the chalk ring the load lands in (m) */
  radius: 2.6,
  /** how close to the winch counts as standing on its plate (m), and for how long (ms) */
  plateM: 1.1, holdMs: 350,
  /** warning between the winch going and the load landing */
  fallMs: 1200,
  reloadMs: 20_000, enragedReloadMs: 9_000,
  /** share of a boss's / another monster's full health, and flat damage to a miner caught under it */
  bossFrac: 0.28, mobFrac: 0.7, minerDmg: 45, stunMs: 2200,
} as const;

export interface ArenaRig { x: number; z: number; wx: number; wz: number }

/** Up to two rigs: winches in the middle of the arena's open outer ring, west and east, each with its load one cell inward. */
export function arenaRigs(level: Level): ArenaRig[] {
  const a = level.rooms.find((r) => r.kind === "arena");
  if (!a) return [];
  const out: ArenaRig[] = [];
  const mid = a.y + (a.h >> 1);
  for (const [wx, step] of [[a.x, 1], [a.x + a.w - 1, -1]] as const) {
    const drop = [[step, 0], [step, -1], [step, 1], [0, -1], [0, 1]].map(([dx, dy]) => [wx + dx!, mid + dy!] as const).find(([x, y]) => isWalkable(level, x, y));
    if (!drop || !isWalkable(level, wx, mid)) continue;
    const c = (v: number) => (v + 0.5) * CELL_SIZE;
    out.push({ x: c(drop[0]), z: c(drop[1]), wx: c(wx), wz: c(mid) });
  }
  return out;
}
