import { ITEMS } from "./items";

/**
 * Weapon mods (C-2).
 *
 * Pure data + pure functions: no randomness, no I/O, no protocol types.
 * A weapon carries at most one mod (MAX_MODS_PER_WEAPON). Every melee / ranged
 * weapon in shared/items.ts accepts at least three of the six mods.
 */

export type ModId =
  | "steady_grip"
  | "muffled"
  | "heavy_load"
  | "quick_hands"
  | "lucky_edge"
  | "long_barrel";

/** Canonical mod order (stable for UI lists and tests). */
export const MOD_IDS: readonly ModId[] = [
  "steady_grip",
  "muffled",
  "heavy_load",
  "quick_hands",
  "lucky_edge",
  "long_barrel",
];

export interface ModDef {
  id: ModId;
  name: string;
  desc: string;
  /** scrap cost at tier 1; higher tiers scale by TIER_COST_MULT */
  cost: number;
  /** stat multipliers, 1 = unaffected */
  dmg: number;
  noise: number;
  range: number;
  cooldown: number;
  spread: number;
  /** additive crit chance bonus (0.05 = +5 percentage points) */
  crit: number;
}

/** Neutral values: a mod that does not touch a stat leaves it at 1 (crit at 0). */
const NEUTRAL = { dmg: 1, noise: 1, range: 1, cooldown: 1, spread: 1, crit: 0 } as const;

export const MODS: Record<ModId, ModDef> = {
  steady_grip: { id: "steady_grip", name: "Steady Grip", desc: "Tighter spread.", cost: 60, ...NEUTRAL, spread: 0.7 },
  muffled: { id: "muffled", name: "Muffled", desc: "Quieter report.", cost: 70, ...NEUTRAL, noise: 0.7 },
  heavy_load: { id: "heavy_load", name: "Heavy Load", desc: "Harder hits, louder shots.", cost: 90, ...NEUTRAL, dmg: 1.1, noise: 1.1 },
  quick_hands: { id: "quick_hands", name: "Quick Hands", desc: "Faster follow-up.", cost: 80, ...NEUTRAL, cooldown: 0.85 },
  lucky_edge: { id: "lucky_edge", name: "Lucky Edge", desc: "Better crit chance.", cost: 110, ...NEUTRAL, crit: 0.05 },
  long_barrel: { id: "long_barrel", name: "Long Barrel", desc: "More reach.", cost: 100, ...NEUTRAL, range: 1.15 },
};

/** Highest mod tier (tier 1 = base cost). */
export const MOD_TIER_MAX = 3;
/** Each tier above 1 multiplies the scrap cost by this. */
export const TIER_COST_MULT = 1.8;
/** A weapon carries at most one mod at a time. */
export const MAX_MODS_PER_WEAPON = 1;

/** Own-property lookup: unknown ids and prototype keys ("toString") both yield undefined. */
function modDef(modId: string): ModDef | undefined {
  return Object.prototype.hasOwnProperty.call(MODS, modId) ? MODS[modId as ModId] : undefined;
}

/** Scrap cost of installing `modId` at `tier` (1..MOD_TIER_MAX, clamped). Unknown mods cost 0. */
export function scrapCost(modId: string, tier: number): number {
  const def = modDef(modId);
  if (!def) return 0;
  const t = Math.min(MOD_TIER_MAX, Math.max(1, Math.floor(tier) || 1));
  return Math.round(def.cost * Math.pow(TIER_COST_MULT, t - 1));
}

/** Mods every weapon accepts (noise / damage / cadence / crit are universal stats). */
const UNIVERSAL_MODS: readonly ModId[] = ["muffled", "heavy_load", "quick_hands", "lucky_edge"];
/** Mods that only make sense on a ranged weapon (spread, barrel length). */
const RANGED_ONLY_MODS: readonly ModId[] = ["steady_grip", "long_barrel"];

/** True for every melee / ranged weapon id in shared/items.ts. */
export function isWeapon(itemId: string): boolean {
  const def = ITEMS[itemId];
  return !!def && (def.category === "melee" || def.category === "ranged");
}

/** Mods this item accepts, in MOD_IDS order. Empty for non-weapons and unknown ids. */
export function acceptedMods(itemId: string): ModId[] {
  const def = ITEMS[itemId];
  if (!def) return [];
  const ranged = def.category === "ranged";
  if (!ranged && def.category !== "melee") return [];
  return MOD_IDS.filter((m) => UNIVERSAL_MODS.includes(m) || (ranged && RANGED_ONLY_MODS.includes(m)));
}

export interface ModMult {
  dmg: number;
  noise: number;
  range: number;
  cooldown: number;
  spread: number;
}

const UNIT_MULT: ModMult = { dmg: 1, noise: 1, range: 1, cooldown: 1, spread: 1 };

/**
 * Stat multipliers for `modId` on `itemId`. Every field is 1 when the mod does
 * not touch that stat, when the item is not a weapon, when the mod is unknown,
 * or when the weapon does not accept the mod.
 */
export function modMult(itemId: string, modId: string): ModMult {
  const def = modDef(modId);
  if (!def) return { ...UNIT_MULT };
  if (!acceptedMods(itemId).includes(def.id)) return { ...UNIT_MULT };
  return { dmg: def.dmg, noise: def.noise, range: def.range, cooldown: def.cooldown, spread: def.spread };
}

/** Additive crit chance bonus (0 when the mod does not touch crit or is not accepted). */
export function modCritBonus(itemId: string, modId: string): number {
  const def = modDef(modId);
  if (!def) return 0;
  if (!acceptedMods(itemId).includes(def.id)) return 0;
  return def.crit;
}

/** One mod per weapon: `installed` is the list already on the weapon. */
export function canInstall(itemId: string, modId: string, installed: readonly string[] = []): boolean {
  if (installed.length >= MAX_MODS_PER_WEAPON) return false;
  if (installed.includes(modId)) return false;
  return acceptedMods(itemId).includes(modId as ModId);
}
