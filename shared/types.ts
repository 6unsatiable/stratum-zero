export type EnemyId =
  | "shadow_tall" | "eye_cluster" | "static_husk" | "mimic"
  | "whisperer" | "grinning_man" | "spiral_hound" | "foreman";

export type Vec3 = [number, number, number];

/**
 * Avatar loadout. The first block is the original (v1) shape and is always present; everything after it is OPTIONAL and
 * ADDITIVE (short keys, omitted when default) so old saves keep working and the per-player JSON stays small (<400 bytes).
 * Catalogs, defaults, unlock tiers and the one true sanitizer live in `cosmetics.ts`.
 */
export interface CharacterConfig {
  bodyBuild: 0 | 1 | 2;
  headStyle: 0 | 1 | 2 | 3;
  /** 0 bald,1 buzz,2 shaggy,3 ponytail,4 beanie-tuck,5 mohawk,6 afro,7 slick,8 long,9 dreads */
  hairStyle: number;
  skinTone: string;
  /** hat / helmet / hood (see HELMET catalog) */
  helmet: number;
  lampTint: "#fff2cc" | "#d8f0ff" | "#ffd6a5" | "#c8ffd0" | "#ffb0b0";
  /** jacket layer (see OUTERWEAR catalog; 8 = none) */
  outerwear: number;
  coatColor: string;
  gloveStyle: number;
  charm: number;
  trait: "hypervigilant" | "skeptic" | "hauler" | "quiet_step";
  // ── additive (all optional; undefined = 0 / default) ──
  /** eyes 0-5 */ ey?: number;
  /** scar 0-5 */ sc?: number;
  /** tattoo 0-5 */ tt?: number;
  /** beard 0-5 */ bd?: number;
  /** mask 0-5 */ mk?: number;
  /** under-layer top 0-7 */ tp?: number;
  /** pants 0-5 */ pn?: number;
  /** boots 0-5 */ bt?: number;
  /** back item 0-7 */ bk?: number;
  /** neck item 0-7 */ nk?: number;
  /** shoulder item 0-5 */ sh?: number;
  /** patch / badge 0-7 */ pa?: number;
  /** lamp style 0-3 */ lp?: number;
  /** height step 0-4 (2 = default) */ ht?: number;
  /** width step 0-4 (2 = default) */ wd?: number;
  /** hair colour */ hc?: string;
  /** top colour */ tc?: string;
  /** pants colour */ pc?: string;
  /** accent colour (scarf, patch, hat band, straps) */ ac?: string;
}

export interface InventorySlot {
  itemId: string;
  count: number;
  /** loot only: cash value at pickup time (floor loot multiplier baked in). Falls back to the item's base value. */
  value?: number;
}

export interface EntityState {
  id: string;
  archetype: EnemyId;
  pos: Vec3;
  yaw: number;
}
