/** How each held item answers the trigger. Timing mirrors the server; everything else is look, sound and camera only. */
import { ITEMS } from "@stratum/shared";

export type FireStyle = "gun" | "bow" | "throw" | "zap";
export type CycleStyle = "break" | "crank" | "rack";
export type SwingStyle = "chop" | "slam" | "sweep" | "snap";
export interface Feel {
  /** ms between uses, the same number the server enforces (before a workbench mod). */
  cd: number;
  fire?: FireStyle;
  /** viewmodel kick strength */ recoil?: number;
  /** camera trauma 0..1 */ shake?: number;
  /** camera pitch kick, radians (visual only: the aim does not move) */ punch?: number;
  /** muzzle light on the screen, 0..1 */ flash?: number;
  /** reload work seen between shots: starts after `at` ms, lasts `ms` */ cycle?: { style: CycleStyle; at: number; ms: number };
  swing?: { style: SwingStyle; dur: number };
}

export const FEEL: Record<string, Feel> = {
  pickaxe: { cd: 600, swing: { style: "chop", dur: 0.42 } },
  shovel: { cd: 450, swing: { style: "sweep", dur: 0.4 } },
  sledgehammer: { cd: 1200, swing: { style: "slam", dur: 0.78 } },
  pipe_wrench: { cd: 420, swing: { style: "snap", dur: 0.3 } },
  flare_gun: { cd: 800, fire: "gun", recoil: 0.9, shake: 0.2, punch: 0.018, flash: 0.22, cycle: { style: "break", at: 260, ms: 480 } },
  rivet_gun: { cd: 550, fire: "gun", recoil: 0.85, shake: 0.2, punch: 0.015, flash: 0.14, cycle: { style: "rack", at: 180, ms: 300 } },
  rivet_gun_plus: { cd: 550, fire: "gun", recoil: 1.05, shake: 0.27, punch: 0.022, flash: 0.18, cycle: { style: "rack", at: 180, ms: 300 } },
  rusty_revolver: { cd: 900, fire: "gun", recoil: 1.35, shake: 0.36, punch: 0.038, flash: 0.3 },
  blast_charge: { cd: 1500, fire: "gun", recoil: 1.9, shake: 0.55, punch: 0.075, flash: 0.42, cycle: { style: "break", at: 420, ms: 900 } },
  nail_gun: { cd: 350, fire: "gun", recoil: 0.45, shake: 0.09, punch: 0.006, flash: 0.06 },
  rebar_crossbow: { cd: 2000, fire: "bow", recoil: 0.8, shake: 0.12, punch: 0.012, cycle: { style: "crank", at: 320, ms: 1500 } },
  dynamite: { cd: 900, fire: "throw" },
  arc_prod: { cd: 1500, fire: "zap", shake: 0.12 },
  road_flare: { cd: 800 }, smoke_flare: { cd: 800 }, noise_maker: { cd: 700 }, chalk_ward: { cd: 1200 }, battery: { cd: 900 },
  rx_pills: { cd: 1000 }, med_kit: { cd: 400 }, pocket_watch: { cd: 300 },
};

/** Client gate between uses: the server's time (with the fitted mod) plus a little slack for network jitter, so no use is shown and then dropped. */
export function useCooldownMs(itemId: string, modMul = 1): number {
  const cd = FEEL[itemId]?.cd;
  return cd === undefined ? 300 : Math.round(cd * modMul) + 25;
}

/** The server jams the nail gun on the fourth nail fired without easing off (server/systems/newWeapons.ts NAIL). */
export const NAIL_JAM = { after: 4, rapidMs: 650, jamMs: 2000 };
export class NailHeat {
  private heat = 0; private last = -1e9;
  /** Count a shot; true when it was the one that jams the gun. */
  shot(nowMs: number): boolean {
    this.heat = nowMs - this.last <= NAIL_JAM.rapidMs ? this.heat + 1 : 1;
    this.last = nowMs;
    if (this.heat < NAIL_JAM.after) return false;
    this.heat = 0;
    return true;
  }
}

/** 0.35 (a graze) .. 1.7 (a shotgun at arm's length): how heavy a landed blow should feel. */
export const hitWeight = (damage: number): number => Math.max(0.35, Math.min(1.7, damage / 55));

/** Items that repeat while attack is held: melee, and the nail gun while it has nails. Everything else takes one press per use. */
export function repeatsWhileHeld(itemId: string, count: number): boolean {
  return ITEMS[itemId]?.category === "melee" || (itemId === "nail_gun" && count > 0);
}
