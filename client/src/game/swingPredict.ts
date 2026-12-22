/**
 * Your blow is felt when the tool visibly arrives, even when the server's answer is still on the road. Only the thud and chips are
 * guessed (never damage, numbers, the hit mark or hitstop, which wait for the server), so a swing the server turns down just
 * passes as a graze. On a good connection the answer arrives first and nothing is guessed.
 */
import { ITEMS, type Vec3 } from "@stratum/shared";
import { FEEL } from "./weaponFeel";

/** share of the swing animation at which the tool lands (characterMesh: wind-up + strike) */
const LANDS_AT = 0.47;
/** server/systems/combat.ts melee arcs (half angle, degrees) */
const ARC: Record<string, number> = { pickaxe: 65, sledgehammer: 85, shovel: 65, pipe_wrench: 65 };

export const contactMs = (item: string): number | null => (ARC[item] && FEEL[item]?.swing ? Math.round(FEEL[item]!.swing!.dur * 1000 * LANDS_AT) : null);

/** The nearest monster this client would expect the swing to reach: in range, in the arc, not behind rock. */
export function swingTarget(item: string, x: number, z: number, yaw: number, foes: ReadonlyArray<{ x: number; z: number }>, clear: (x: number, z: number) => boolean): Vec3 | null {
  const range = ITEMS[item]?.range ?? 2.4, limit = Math.cos(((ARC[item] ?? 65) * Math.PI) / 180);
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  let best: Vec3 | null = null, bd = Infinity;
  for (const f of foes) {
    const dx = f.x - x, dz = f.z - z, d = Math.hypot(dx, dz);
    if (d > range || d >= bd || (d > 0.8 && (dx * fx + dz * fz) / d < limit) || !clear(f.x, f.z)) continue;
    bd = d; best = [f.x, 1.2, f.z];
  }
  return best;
}

/** Remembers guessed blows so the server's confirmation does not thud a second time. */
export class GuessedHits {
  private list: Array<{ x: number; z: number; at: number }> = [];
  add(pos: Vec3, now: number) { this.list.push({ x: pos[0], z: pos[2], at: now }); }
  /** True once if the server's hit at `pos` was already sounded. */
  take(pos: Vec3, now: number): boolean {
    this.list = this.list.filter((g) => now - g.at < 1500);
    const i = this.list.findIndex((g) => Math.hypot(g.x - pos[0], g.z - pos[2]) < 2);
    if (i < 0) return false;
    this.list.splice(i, 1);
    return true;
  }
}
