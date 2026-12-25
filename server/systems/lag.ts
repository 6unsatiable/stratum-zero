/**
 * Fairness on a slow connection. A player sees monsters a little in the past and their own dodge reaches the server late, so:
 *  - a swing or shot also counts against where the monster was on their screen (seenSpot), and
 *  - a monster's blow lands only if they are still in reach once that dodge could have arrived (strike).
 * The server still decides everything; both allowances are small and capped, and neither reaches through walls.
 */
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";
import type { Enemy } from "./enemyAI";

/** most a hit is rewound: 300 ms */
export const MAX_REWIND_TICKS = 6;
/** view lag that is normal (the 100 ms picture delay plus a short trip) and earns no extra dodge time */
const BASE_LAG_TICKS = 3;
/** most extra dodge time: 200 ms */
export const MAX_GRACE_TICKS = 4;

const trails = new WeakMap<Enemy, Array<{ tick: number; x: number; z: number }>>();
const strikes = new WeakMap<GameRoom, Array<{ at: number; floor: number; e: Enemy; t: Player; x: number; z: number; reach: number; land: () => void }>>();

/** Once a tick, after monsters have moved: the same positions this tick's snapshots carry. */
export function recordTrails(room: GameRoom): void {
  for (const e of room.enemies.getHittable()) {
    let t = trails.get(e);
    if (!t) trails.set(e, (t = []));
    t.push({ tick: room.tick, x: e.x, z: e.z });
    if (t.length > MAX_REWIND_TICKS + 1) t.shift();
  }
}

/** Where `p` was still seeing `e`, or null when that adds nothing (no lag, no history, or it has teleported since). */
export function seenSpot(room: GameRoom, p: Player, e: Enemy): [number, number] | null {
  const lag = Math.min(MAX_REWIND_TICKS, Math.round(p.viewLag || 0));
  if (lag < 1) return null;
  const want = room.tick - lag;
  const was = trails.get(e)?.find((s) => s.tick >= want);
  return was && Math.hypot(was.x - e.x, was.z - e.z) <= 2.5 ? [was.x, was.z] : null;
}

/** A blow that connects on the server now. `land` applies it, at once on a good connection. */
export function strike(room: GameRoom, e: Enemy, t: Player, reach: number, land: () => void, from: { x: number; z: number } = e): void {
  const grace = Math.min(MAX_GRACE_TICKS, Math.round(t.viewLag) - BASE_LAG_TICKS);
  if (!(grace > 0)) return land();
  const list = strikes.get(room) ?? [];
  list.push({ at: room.tick + grace, floor: room.floor, e, t, x: from.x, z: from.z, reach, land });
  strikes.set(room, list);
}

export function settleStrikes(room: GameRoom): void {
  const list = strikes.get(room);
  if (!list?.length) return;
  if (room.phase !== "run") { strikes.delete(room); return; }
  if (room.draft || room.shaftDraft) return;
  strikes.set(room, list.filter((s) => s.at > room.tick));
  for (const s of list) {
    if (s.at > room.tick || s.floor !== room.floor || s.e.removed || (s.e.killable && s.e.hp <= 0) || s.t.state !== "alive") continue;
    if (Math.hypot(s.t.x - s.x, s.t.z - s.z) <= s.reach && room.lineClear(s.x, s.z, s.t.x, s.t.z, false)) s.land();
  }
}
