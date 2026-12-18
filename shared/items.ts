export type ItemCategory = "melee" | "ranged" | "utility" | "grounding" | "healing" | "loot";
export interface ItemDef {
  id: string; name: string; category: ItemCategory;
  damage?: number; chargedDamage?: number; crit?: number; noise: number; // metres
  lucidityCost?: number; // instant spike on firing
  range?: number; value?: number; lucidityDrain?: number; // loot: carried drain /s
  maxStack?: number;
}
export const ITEMS: Record<string, ItemDef> = {
  pickaxe:        { id: "pickaxe", name: "Pickaxe", category: "melee", damage: 28, chargedDamage: 45, noise: 6, range: 2.4 },
  shovel:         { id: "shovel", name: "Shovel", category: "melee", damage: 20, noise: 5, range: 2.6 },
  flare_gun:      { id: "flare_gun", name: "Flare Gun", category: "ranged", damage: 15, noise: 16, range: 30 },
  rivet_gun:      { id: "rivet_gun", name: "Rivet Gun", category: "ranged", damage: 38, noise: 24, lucidityCost: 2.5, range: 14 },
  rusty_revolver: { id: "rusty_revolver", name: "Rusty Revolver", category: "ranged", damage: 65, crit: 110, noise: 38, lucidityCost: 3.5, range: 40 },
  road_flare:     { id: "road_flare", name: "Road Flare", category: "utility", noise: 4, maxStack: 4 },
  rx_pills:       { id: "rx_pills", name: "Rx Pills", category: "grounding", noise: 0, maxStack: 4 },
  pocket_watch:   { id: "pocket_watch", name: "Pocket Watch", category: "grounding", noise: 0 },
  med_kit:        { id: "med_kit", name: "Med Kit", category: "healing", noise: 3, maxStack: 3 },
  // loot
  scrap_copper:   { id: "scrap_copper", name: "Scrap Copper", category: "loot", noise: 0, value: 25 },
  quartz_cluster: { id: "quartz_cluster", name: "Quartz Cluster", category: "loot", noise: 0, value: 60 },
  survey_compass: { id: "survey_compass", name: "Vintage Survey Compass", category: "loot", noise: 0, value: 140 },
  mine_log:       { id: "mine_log", name: "Redacted Mine Log", category: "loot", noise: 0, value: 220 },
  obsidian_eye:   { id: "obsidian_eye", name: "Obsidian Eye Relic", category: "loot", noise: 0, value: 450, lucidityDrain: 0.3 },
};
export const LOOT_IDS = ["scrap_copper", "quartz_cluster", "survey_compass", "mine_log", "obsidian_eye"] as const;
/** Spawn weights by loot id (higher = more common). */
export const LOOT_WEIGHTS: Record<string, number> = { scrap_copper: 50, quartz_cluster: 28, survey_compass: 13, mine_log: 7, obsidian_eye: 2 };

export interface UpgradeDef { id: string; name: string; desc: string; costs: number[] }
export const UPGRADES: UpgradeDef[] = [
  { id: "headlamp", name: "Headlamp Battery/Range", desc: "Longer, brighter headlamp cone.", costs: [150, 350, 700, 1200] },
  { id: "backpack", name: "Backpack Capacity", desc: "6 -> 8 -> 10 slots.", costs: [300, 800] },
  { id: "grounding_kit", name: "Starting Grounding Kit", desc: "Spawn with pills, then an extra flare.", costs: [200, 450] },
  { id: "boots", name: "Reinforced Boots", desc: "Quieter sprint.", costs: [250, 600] },
  { id: "cosmetics", name: "Cosmetic Unlocks", desc: "Helmets, coats, charms.", costs: [100] },
];
export const BASE_PACK = 6;
export const HOTBAR_SLOTS = 4;
