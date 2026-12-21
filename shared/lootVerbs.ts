/**
 * B29: loot you carry does something, so the biggest number is not always the right pick.
 *  heavy   sprinting costs more stamina
 *  loud    sprinting with it is heard further, and dropping it clatters (a lure)
 *  fragile a hit cracks it and knocks value off
 *  cursed  it gnaws at lucidity (the drain itself is ITEMS[id].lucidityDrain)
 */
export type LootVerb = "heavy" | "loud" | "fragile" | "cursed";

export const LOOT_VERBS: Readonly<Record<string, readonly LootVerb[]>> = {
  scrap_copper: ["loud"],
  ore_chunk: ["heavy"],
  quartz_cluster: ["fragile"],
  survey_compass: ["fragile"],
  gem_geode: ["fragile"],
  obsidian_eye: ["cursed"],
  shrine_idol: ["heavy", "cursed"],
};

export const HEAVY_SPRINT_COST = 1.35;
export const LOUD_SPRINT_NOISE = 1.3;
export const CLATTER_RADIUS = 22;
export const FRAGILE_MIN_DAMAGE = 10;
export const FRAGILE_CHIP = 0.12;

const VERB_TEXT: Record<LootVerb, string> = {
  heavy: "Heavy: sprinting tires you faster.",
  loud: "Loud: heard further when you run. Drop it to lure.",
  fragile: "Fragile: cracks and loses value when you are hit.",
  cursed: "Cursed: it wears at your mind.",
};

export const lootVerbs = (itemId: string): readonly LootVerb[] => LOOT_VERBS[itemId] ?? [];
export const hasVerb = (itemId: string, v: LootVerb): boolean => lootVerbs(itemId).includes(v);
export const carriesVerb = (pack: ReadonlyArray<{ itemId: string; count: number }>, v: LootVerb): boolean =>
  pack.some((s) => s.count > 0 && hasVerb(s.itemId, v));
export const lootVerbText = (itemId: string): string => lootVerbs(itemId).map((v) => VERB_TEXT[v]).join(" ");
