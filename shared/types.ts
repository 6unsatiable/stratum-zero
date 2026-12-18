export type EnemyId =
  | "shadow_tall" | "eye_cluster" | "static_husk" | "mimic"
  | "whisperer" | "grinning_man" | "spiral_hound" | "foreman";

export type Vec3 = [number, number, number];

export interface CharacterConfig {
  bodyBuild: 0 | 1 | 2;
  headStyle: 0 | 1 | 2 | 3;
  hairStyle: 0 | 1 | 2 | 3 | 4;
  skinTone: string;
  helmet: 0 | 1 | 2 | 3;
  lampTint: "#fff2cc" | "#d8f0ff" | "#ffd6a5";
  outerwear: 0 | 1 | 2 | 3;
  coatColor: string;
  gloveStyle: 0 | 1 | 2;
  charm: 0 | 1 | 2 | 3;
  trait: "hypervigilant" | "skeptic" | "hauler" | "quiet_step";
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
