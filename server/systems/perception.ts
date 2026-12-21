import type { GameRoom } from "../rooms/GameRoom";
import { lampNoticeMult } from "@stratum/shared";
import type { LightZone, NoiseEvent, Player } from "../rooms/state";

/** Unit forward vector (x,z) of where a player is looking (yaw 0 -> -Z). */
export const lookDir = (p: Pick<Player, "yaw">): [number, number] => [-Math.sin(p.yaw), -Math.cos(p.yaw)];

/** Horizontal angle (radians) between a player's gaze and the direction to a world point. */
export function gazeAngle(p: Pick<Player, "x" | "z" | "yaw">, x: number, z: number): number {
  const dx = x - p.x, dz = z - p.z;
  const l = Math.hypot(dx, dz);
  if (l < 1e-3) return 0;
  const [fx, fz] = lookDir(p);
  return Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / l)));
}

export const DEG = Math.PI / 180;

/** True if the player is looking at the point (cone half-angle `deg`) with a clear line and within `range`. */
export function isLookingAt(room: GameRoom, p: Player, x: number, z: number, deg: number, range: number): boolean {
  const d = Math.hypot(x - p.x, z - p.z);
  if (d > range) return false;
  if (gazeAngle(p, x, z) > deg * DEG) return false;
  return room.lineClear(p.x, p.z, x, z, false);
}

/** First light zone (flare / road flare) covering the point, widened by `extra` metres. */
export function litBy(room: GameRoom, x: number, z: number, extra = 0): LightZone | null {
  for (const zn of room.zones) if (Math.hypot(zn.x - x, zn.z - z) <= zn.radius + extra) return zn;
  return null;
}

/** How far a monster can notice a player: crouching halves it, a dark headlamp trims it. */
export function senseRange(base: number, p: Player): number {
  let r = base;
  if (p.crouch) r *= 0.55;
  if (!p.headlamp) r *= 0.7; else r *= lampNoticeMult(p);
  if (p.inSmoke) r *= 0.3; // smoke flare: monsters lose track
  return r;
}

/** Loudest unheard noise this listener can hear (walls muffle to 60%). */
export function loudestNoise(room: GameRoom, x: number, z: number, sinceTick: number, hearing = 1): NoiseEvent | null {
  let best: NoiseEvent | null = null, bs = 0;
  for (const n of room.noises) {
    if (n.tick <= sinceTick) continue;
    const d = Math.hypot(n.x - x, n.z - z);
    const reach = n.radius * hearing;
    if (d > reach) continue;
    const eff = d <= reach * 0.6 || room.lineClear(x, z, n.x, n.z, false) ? reach : reach * 0.6;
    if (d > eff) continue;
    const score = eff - d + 0.001;
    if (score > bs) { bs = score; best = n; }
  }
  return best;
}

export function nearestOf(players: Player[], x: number, z: number): Player | null {
  let best: Player | null = null, bd = Infinity;
  for (const p of players) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/** Distance from `p` to the closest other living player; Infinity when alone. */
export function isolationOf(p: Player, alive: Player[]): number {
  let m = Infinity;
  for (const o of alive) if (o !== p) m = Math.min(m, Math.hypot(o.x - p.x, o.z - p.z));
  return m;
}
