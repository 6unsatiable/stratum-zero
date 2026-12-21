export type ItemCategory = "melee" | "ranged" | "utility" | "grounding" | "healing" | "loot" | "quest";
export interface ItemDef {
  id: string; name: string; category: ItemCategory;
  damage?: number; chargedDamage?: number; crit?: number; noise: number; // metres
  lucidityCost?: number; // instant spike on firing
  range?: number; value?: number; lucidityDrain?: number; // loot: carried drain /s
  /** Hotbar tools: stack cap. Loot: how many share ONE pack slot (ores, gems, minerals; relics and cursed idols never stack). */
  maxStack?: number;
  /** Passive carry effect while in the hotbar (gas mask). */
  passive?: boolean;
  desc?: string;
}
export const ITEMS: Record<string, ItemDef> = {
  pickaxe:        { id: "pickaxe", name: "Pickaxe", category: "melee", damage: 28, chargedDamage: 45, noise: 11, range: 2.4 },
  shovel:         { id: "shovel", name: "Shovel", category: "melee", damage: 20, noise: 9, range: 2.6 },
  flare_gun:      { id: "flare_gun", name: "Flare Gun", category: "ranged", damage: 15, noise: 16, range: 30 },
  rivet_gun:      { id: "rivet_gun", name: "Rivet Gun", category: "ranged", damage: 38, noise: 24, lucidityCost: 2.5, range: 14 },
  rusty_revolver: { id: "rusty_revolver", name: "Rusty Revolver", category: "ranged", damage: 65, crit: 110, noise: 38, lucidityCost: 3.5, range: 40 },
  road_flare:     { id: "road_flare", name: "Road Flare", category: "utility", noise: 4, maxStack: 4 },
  rx_pills:       { id: "rx_pills", name: "Rx Pills", category: "grounding", noise: 0, maxStack: 4 },
  pocket_watch:   { id: "pocket_watch", name: "Pocket Watch", category: "grounding", noise: 0 },
  med_kit:        { id: "med_kit", name: "Med Kit", category: "healing", noise: 3, maxStack: 3 },
  sledgehammer:   { id: "sledgehammer", name: "Sledgehammer", category: "melee", damage: 42, chargedDamage: 72, noise: 15, range: 2.3, desc: "Slow and loud. Staggers, wrecks barricades, cracks walls, clears rubble." },
  blast_charge:   { id: "blast_charge", name: "Shotgun", category: "ranged", damage: 105, noise: 42, lucidityCost: 3, range: 8, desc: "Sawn-off shotgun. Devastating up close, deafening everywhere. Also blows rubble and cracks walls." },
  noise_maker:    { id: "noise_maker", name: "Noise-Maker", category: "utility", noise: 6, maxStack: 4, desc: "Throw it. It clatters for 8s and drags every ear in the mine toward it." },
  chalk_ward:     { id: "chalk_ward", name: "Chalk Ward", category: "grounding", noise: 1, maxStack: 3, desc: "Salt-and-chalk circle. Nothing private can form inside it for 45s, and it steadies the mind." },
  smoke_flare:    { id: "smoke_flare", name: "Smoke Flare", category: "utility", noise: 5, maxStack: 3, desc: "Thick red smoke for 12s. Monsters inside lose track of you." },
  battery:        { id: "battery", name: "Spare Battery", category: "utility", noise: 0, maxStack: 3, desc: "Overcharges the headlamp for 90s: wider beam, and the dark cannot get at you." },
  gas_mask:       { id: "gas_mask", name: "Gas Mask", category: "utility", noise: 0, maxStack: 90, passive: true, desc: "Carry it in the hotbar. Filters toxic pockets. The count is filter seconds." },
  key_rust:       { id: "key_rust", name: "Rust Key", category: "quest", noise: 0, desc: "Opens rust-red locked doors." },
  key_brass:      { id: "key_brass", name: "Brass Key", category: "quest", noise: 0, desc: "Opens brass locked doors." },
  fuse:           { id: "fuse", name: "Breaker Fuse", category: "quest", noise: 0, desc: "Restores power to the freight elevator at the breaker panel." },
  // loot
  scrap_copper:   { id: "scrap_copper", name: "Scrap Copper", category: "loot", noise: 0, value: 25, maxStack: 10 },
  quartz_cluster: { id: "quartz_cluster", name: "Quartz Cluster", category: "loot", noise: 0, value: 60, maxStack: 8 },
  survey_compass: { id: "survey_compass", name: "Vintage Survey Compass", category: "loot", noise: 0, value: 140 },
  mine_log:       { id: "mine_log", name: "Redacted Mine Log", category: "loot", noise: 0, value: 220 },
  obsidian_eye:   { id: "obsidian_eye", name: "Obsidian Eye Relic", category: "loot", noise: 0, value: 450, lucidityDrain: 0.3 },
  ore_chunk:      { id: "ore_chunk", name: "Rich Ore Chunk", category: "loot", noise: 0, value: 85, maxStack: 6 },
  gem_geode:      { id: "gem_geode", name: "Gem Geode", category: "loot", noise: 0, value: 260, maxStack: 5 },
  shrine_idol:    { id: "shrine_idol", name: "Chalk Idol", category: "loot", noise: 0, value: 520, lucidityDrain: 0.5 },
  // depth batch (append-only; crafted / trader-only, never in the weighted loot tables)
  rivet_gun_plus: { id: "rivet_gun_plus", name: "Overbored Rivet Gun", category: "ranged", damage: 48, noise: 30, lucidityCost: 2.5, range: 14, desc: "Bored out at the bench. Hits harder, shouts louder." },
  // B1 weapons (append-only; bench / trader-only, never in the weighted loot tables)
  nail_gun:       { id: "nail_gun", name: "Nail Gun", category: "ranged", damage: 14, noise: 20, lucidityCost: 1.5, range: 10, desc: "Rapid nail burst. Jams if spammed." },
  rebar_crossbow: { id: "rebar_crossbow", name: "Rebar Crossbow", category: "ranged", damage: 70, noise: 3, lucidityCost: 0, range: 28, desc: "Silent, slow reload. Bolts can be picked back up." },
  dynamite:       { id: "dynamite", name: "Dynamite Stick", category: "ranged", damage: 120, noise: 45, lucidityCost: 2, range: 12, desc: "Thrown. 2.5 s fuse. Hurts you too. Cracks walls." },
  pipe_wrench:    { id: "pipe_wrench", name: "Pipe Wrench", category: "melee", damage: 24, noise: 8, lucidityCost: 0, range: 2.2, desc: "Fast and handy. Unscrews valves." },
  arc_prod:       { id: "arc_prod", name: "Arc Prod", category: "melee", damage: 18, noise: 14, lucidityCost: 1, range: 2.0, desc: "Shocks everything in reach and lights the room." },
  // B1 weapons (append-only; bench / trader-only, never in the weighted loot tables)
  nail_gun:       { id: "nail_gun", name: "Nail Gun", category: "ranged", damage: 14, noise: 20, lucidityCost: 1.5, range: 10, desc: "Rapid nail burst. Jams if spammed." },
  rebar_crossbow: { id: "rebar_crossbow", name: "Rebar Crossbow", category: "ranged", damage: 70, noise: 3, lucidityCost: 0, range: 28, desc: "Silent, slow reload. Bolts can be picked back up." },
  dynamite:       { id: "dynamite", name: "Dynamite Stick", category: "ranged", damage: 120, noise: 45, lucidityCost: 2, range: 12, desc: "Thrown. 2.5 s fuse. Hurts you too. Cracks walls." },
  pipe_wrench:    { id: "pipe_wrench", name: "Pipe Wrench", category: "melee", damage: 24, noise: 8, lucidityCost: 0, range: 2.2, desc: "Fast and handy. Unscrews valves." },
  arc_prod:       { id: "arc_prod", name: "Arc Prod", category: "melee", damage: 18, noise: 14, lucidityCost: 1, range: 2.0, desc: "Shocks everything in reach and lights the room." },
};
/** Loot that only comes from veins, secrets and shrines (not in the general weighted table). */
export const SPECIAL_LOOT_IDS = ["ore_chunk", "gem_geode", "shrine_idol"] as const;
export const LOCK_COLORS = ["rust", "brass"] as const;
export type LockColor = (typeof LOCK_COLORS)[number];
export const keyItemFor = (c: LockColor): string => `key_${c}`;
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
  { id: "lucidity_res", name: "Lucidity Resilience", desc: "Everything drains your mind 8% slower per level.", costs: [200, 450, 800, 1300] },
  { id: "stamina", name: "Lung Capacity", desc: "Sprint burns 12% less stamina per level and recovers faster.", costs: [180, 420, 800] },
  { id: "harness", name: "Carry Harness", desc: "+1 backpack slot per level, on top of Backpack Capacity.", costs: [350, 900, 1700] },
  { id: "med_eff", name: "Field Medicine", desc: "Med kits heal +8 per level and channel faster; pills restore +4 more.", costs: [220, 520, 950] },
  { id: "kit_slots", name: "Starting Kit", desc: "Spawn with more: Med Kit, then Gas Mask + Noise-Maker, then Chalk Ward + Battery.", costs: [250, 600, 1100] },
  { id: "ore_scanner", name: "Ore Scanner", desc: "Rich ore veins glint through the rock from farther away.", costs: [300, 700, 1300] },
  { id: "ping_range", name: "Ping Range", desc: "Squad pings carry farther (40m, +15m per level).", costs: [150, 350, 650] },
];
export const UPGRADE_MAX = (id: string): number => UPGRADES.find((u) => u.id === id)?.costs.length ?? 0;
export const BASE_PACK = 6;
export const HOTBAR_SLOTS = 4;
