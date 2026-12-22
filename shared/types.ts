export type EnemyId =
  | "shadow_tall" | "eye_cluster" | "static_husk" | "mimic"
  | "whisperer" | "grinning_man" | "spiral_hound" | "foreman"
  /** Wave 1 (REFINEMENT_PLAN_v3): eats light; a squad-mate that is not */
  | "lamp_eater" | "hollow_miner"
  /** The Occupant: rare shared-reality jump-scare figure that lives in dens (lockers/vents). Invulnerable, never lethal. */
  | "occupant"
  /** Wave 2 (REFINEMENT_PLAN_v3): mirrors its target; fan of sheet-metal plates. */
  | "tessellate"
  /** Wave 2: never chases; writes ink rings on the floor. */
  | "scrivener"
  /** Wave 3: blind heap of riveted shells that hunts noise and latches on. */
  | "tick_heap"
  /** Wave 3: waits on the ceiling, drops and pins one miner. */
  | "weight"
  /** Wave 3: carries its own light; holds a miner in its beam, then rushes. */
  | "shadowcaster"
  /** Wave 3: walks and strikes only along the grid axes. */
  | "surveyor";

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
  /** snapshot only: a workbench mod shortens (or stretches) the time between uses by this factor */
  cd?: number;
}

export interface EntityState {
  id: string;
  archetype: EnemyId;
  pos: Vec3;
  yaw: number;
}

/** Evolution tier (floor band x mode): 0 clean base forms (floors 1-3) .. 4 endless (13+). Computed by shared/evolution.ts `evoTier`. */
export type EvoTier = 0 | 1 | 2 | 3 | 4;
/** How the squad plays, 0..1 each (server/systems/adaptation.ts). Biases mutation rolls toward counters; ignored in daily mode. */
export interface SquadStyle { lamp: number; hide: number; loud: number; split: number; flare: number }
