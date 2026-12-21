import type { EnemyId } from "./types";

/** Coarse damage family a weapon belongs to. */
export type WeaponClass = "blunt" | "pierce" | "fire" | "blast" | "shock";

/** 1.5 = fast (weak point), 1 = normal, 0.5 = slow (resisted). Internal: not re-exported from shared/index. */
type Affinity = 0.5 | 1 | 1.5;

const FAST: Affinity = 1.5;
const NORMAL: Affinity = 1;
const SLOW: Affinity = 0.5;

/** itemId -> weapon class. Only ids that actually exist in shared/items.ts. */
const WEAPON_CLASS: Record<string, WeaponClass> = {
  shovel: "blunt",
  sledgehammer: "blunt",
  pipe_wrench: "blunt",
  pickaxe: "pierce",
  rivet_gun: "pierce",
  rivet_gun_plus: "pierce",
  rusty_revolver: "pierce",
  nail_gun: "pierce",
  rebar_crossbow: "pierce",
  flare_gun: "fire",
  road_flare: "fire",
  blast_charge: "blast",
  dynamite: "blast",
  arc_prod: "shock",
};

/** Returns the weapon class for an item id, or null for anything that is not a weapon. */
export function weaponClassOf(itemId: string): WeaponClass | null {
  return WEAPON_CLASS[itemId] ?? null;
}

/**
 * enemyId -> per-class multiplier. Enemies not listed here are neutral (1) against every class.
 * Pure data: nothing reads this yet (wiring lands in step 2).
 */
export const WEAPON_AFFINITY: Partial<Record<EnemyId, Record<WeaponClass, Affinity>>> = {
  spiral_hound: { blunt: NORMAL, pierce: NORMAL, fire: NORMAL, blast: FAST, shock: NORMAL },
  shadow_tall: { blunt: SLOW, pierce: SLOW, fire: FAST, blast: NORMAL, shock: FAST },
  mimic: { blunt: SLOW, pierce: NORMAL, fire: FAST, blast: NORMAL, shock: SLOW },
  static_husk: { blunt: FAST, pierce: SLOW, fire: NORMAL, blast: NORMAL, shock: FAST },
  grinning_man: { blunt: SLOW, pierce: FAST, fire: NORMAL, blast: NORMAL, shock: NORMAL },
  /** Wave 2: sheet-metal plates shatter under blunt, shrug off piercing. */
  tessellate: { blunt: FAST, pierce: SLOW, fire: NORMAL, blast: NORMAL, shock: FAST },
  /** Wave 2: paper and ink burn fast, soak blunt blows. */
  scrivener: { blunt: SLOW, pierce: NORMAL, fire: FAST, blast: NORMAL, shock: NORMAL },
  tick_heap: { blunt: SLOW, pierce: SLOW, fire: FAST, blast: FAST, shock: FAST },
  weight: { blunt: SLOW, pierce: FAST, fire: NORMAL, blast: NORMAL, shock: SLOW },
  shadowcaster: { blunt: NORMAL, pierce: FAST, fire: SLOW, blast: NORMAL, shock: FAST },
  surveyor: { blunt: NORMAL, pierce: SLOW, fire: NORMAL, blast: FAST, shock: NORMAL },
  // wave 1 (plan v3). Hollow Miner has no affinity on purpose, so damage numbers cannot expose it.
  lamp_eater: { blunt: NORMAL, pierce: FAST, fire: SLOW, blast: NORMAL, shock: SLOW },
};

/** Damage multiplier for `itemId` against `enemyId`. Unknown weapon or unknown enemy => 1. */
export function affinityMult(itemId: string, enemyId: string): number {
  const cls = weaponClassOf(itemId);
  if (!cls) return 1;
  const row = (WEAPON_AFFINITY as Record<string, Record<WeaponClass, Affinity> | undefined>)[enemyId];
  if (!row) return 1;
  return row[cls] ?? 1;
}
