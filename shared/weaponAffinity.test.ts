import { WEAPON_AFFINITY, affinityMult, weaponClassOf, type WeaponClass } from "./weaponAffinity";

function fail(msg: string): never {
  throw new Error(`weaponAffinity.test: ${msg}`);
}

function eq(actual: unknown, expected: unknown, msg: string): void {
  if (actual !== expected) fail(`${msg} (expected ${String(expected)}, got ${String(actual)})`);
}

const CLASSES: WeaponClass[] = ["blunt", "pierce", "fire", "blast", "shock"];
const ALLOWED: number[] = [0.5, 1, 1.5];

// 1. every table value is 0.5 / 1 / 1.5, and every row covers all five classes
for (const enemyId of Object.keys(WEAPON_AFFINITY)) {
  const row = (WEAPON_AFFINITY as Record<string, Record<WeaponClass, number> | undefined>)[enemyId];
  if (!row) fail(`missing row for ${enemyId}`);
  for (const cls of CLASSES) {
    const v = row[cls];
    if (!ALLOWED.includes(v)) fail(`${enemyId}.${cls} = ${String(v)} is not 0.5/1/1.5`);
  }
}

// 2. every listed weapon resolves to its class
const EXPECTED_CLASS: Record<string, WeaponClass> = {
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
for (const itemId of Object.keys(EXPECTED_CLASS)) {
  eq(weaponClassOf(itemId), EXPECTED_CLASS[itemId], `${itemId} class`);
}

// 3. unknown ids give 1 (and null class)
eq(weaponClassOf("not_an_item"), null, "unknown item class");
eq(weaponClassOf("med_kit"), null, "non-weapon item class");
eq(affinityMult("not_an_item", "spiral_hound"), 1, "unknown weapon vs known enemy");
eq(affinityMult("shovel", "not_an_enemy"), 1, "known weapon vs unknown enemy");
eq(affinityMult("not_an_item", "not_an_enemy"), 1, "unknown weapon vs unknown enemy");
eq(affinityMult("shovel", "eye_cluster"), 1, "known weapon vs unlisted enemy");

// 4. spot-check the table through the public API
eq(affinityMult("sledgehammer", "spiral_hound"), 1, "spiral_hound blunt");
eq(affinityMult("blast_charge", "spiral_hound"), 1.5, "spiral_hound blast");
eq(affinityMult("shovel", "shadow_tall"), 0.5, "shadow_tall blunt");
eq(affinityMult("flare_gun", "shadow_tall"), 1.5, "shadow_tall fire");
eq(affinityMult("pickaxe", "mimic"), 1, "mimic pierce");
eq(affinityMult("road_flare", "mimic"), 1.5, "mimic fire");
eq(affinityMult("sledgehammer", "static_husk"), 1.5, "static_husk blunt");
eq(affinityMult("pickaxe", "static_husk"), 0.5, "static_husk pierce");
eq(affinityMult("rusty_revolver", "grinning_man"), 1.5, "grinning_man pierce");
eq(affinityMult("shovel", "grinning_man"), 0.5, "grinning_man blunt");

// 5. B2 weapon ids resolve to their classes
eq(weaponClassOf("nail_gun"), "pierce", "nail_gun class");
eq(weaponClassOf("rebar_crossbow"), "pierce", "rebar_crossbow class");
eq(weaponClassOf("dynamite"), "blast", "dynamite class");
eq(weaponClassOf("pipe_wrench"), "blunt", "pipe_wrench class");
eq(weaponClassOf("arc_prod"), "shock", "arc_prod class");

// 6. shock column spot-checks
eq(affinityMult("arc_prod", "spiral_hound"), 1, "spiral_hound shock");
eq(affinityMult("arc_prod", "shadow_tall"), 1.5, "shadow_tall shock");
eq(affinityMult("arc_prod", "mimic"), 0.5, "mimic shock");
eq(affinityMult("arc_prod", "static_husk"), 1.5, "static_husk shock");
eq(affinityMult("arc_prod", "grinning_man"), 1, "grinning_man shock");

// 7. B2 weapon ids through the public API
eq(affinityMult("nail_gun", "grinning_man"), 1.5, "nail_gun vs grinning_man");
eq(affinityMult("rebar_crossbow", "static_husk"), 0.5, "rebar_crossbow vs static_husk");
eq(affinityMult("dynamite", "spiral_hound"), 1.5, "dynamite vs spiral_hound");
eq(affinityMult("pipe_wrench", "static_husk"), 1.5, "pipe_wrench vs static_husk");

console.log("weaponAffinity: ok");
