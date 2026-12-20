/**
 * C4: Trader / Bench / Altar depth helpers.
 *  - Weapon durability curve (never breaks permanently mid-swing; degrades gently to 0.7x "Dull")
 *  - Trader discount from Surface Hub Depot wing level (Lv 1..3)
 *  - Bench repair cost calculation
 */

export const MAX_DURABILITY = 100;
export const DULL_THRESHOLD = 25;
export const DULL_DMG_MULT = 0.7;
export const WEAR_PER_SWING = 2.5;
export const WEAR_PER_ORE_HIT = 4;

export type DurabilityBand = "sharp" | "worn" | "dull";

/** Clamp durability to 0..100 and classify its band. */
export function durabilityBand(durability: number): DurabilityBand {
  const d = Math.max(0, Math.min(MAX_DURABILITY, durability));
  if (d <= DULL_THRESHOLD) return "dull";
  if (d <= 60) return "worn";
  return "sharp";
}

/** Damage multiplier for a weapon at `durability` (never drops below 0.7x so solo players are never soft-locked). */
export function durabilityDmgMult(durability: number): number {
  return durabilityBand(durability) === "dull" ? DULL_DMG_MULT : 1;
}

/** Subtract wear safely (clamped >= 0). */
export function applyWeaponWear(durability: number, wear: number): number {
  if (!Number.isFinite(wear) || wear <= 0) return Math.max(0, Math.min(MAX_DURABILITY, durability));
  return Math.max(0, Math.round((durability - wear) * 10) / 10);
}

/** Trader price multiplier from Hub Depot wing level (Lv 1 = 1.0, Lv 2 = 0.9, Lv 3 = 0.82). */
export function traderDiscountMult(depotLevel: number): number {
  if (depotLevel >= 3) return 0.82;
  if (depotLevel >= 2) return 0.9;
  return 1;
}

/** Compute final integer trader price (minimum $5). */
export function traderPriceFor(basePrice: number, depotLevel: number): number {
  if (!Number.isFinite(basePrice) || basePrice <= 0) return 0;
  return Math.max(5, Math.round(basePrice * traderDiscountMult(depotLevel)));
}

/** Bench repair cost to restore a weapon to MAX_DURABILITY (0 if already sharp). */
export function benchRepairCost(durability: number, depotLevel = 1): number {
  const missing = Math.max(0, MAX_DURABILITY - Math.max(0, Math.min(MAX_DURABILITY, durability)));
  if (missing < 1) return 0;
  const raw = Math.ceil(missing * 0.45);
  return Math.max(5, Math.round(raw * traderDiscountMult(depotLevel)));
}
