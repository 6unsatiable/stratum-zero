import { ITEMS } from "./items";
import {
  MODS,
  MOD_IDS,
  MOD_TIER_MAX,
  MAX_MODS_PER_WEAPON,
  acceptedMods,
  canInstall,
  modCritBonus,
  modMult,
  scrapCost,
  type ModMult,
} from "./weaponMods";

function fail(msg: string): never {
  throw new Error(`weaponMods.test: ${msg}`);
}

function eq(actual: unknown, expected: unknown, msg: string): void {
  if (actual !== expected) fail(`${msg} (expected ${String(expected)}, got ${String(actual)})`);
}

function ok(cond: boolean, msg: string): void {
  if (!cond) fail(msg);
}

const UNIT: ModMult = { dmg: 1, noise: 1, range: 1, cooldown: 1, spread: 1 };

function eqMult(actual: ModMult, expected: ModMult, msg: string): void {
  eq(actual.dmg, expected.dmg, `${msg}.dmg`);
  eq(actual.noise, expected.noise, `${msg}.noise`);
  eq(actual.range, expected.range, `${msg}.range`);
  eq(actual.cooldown, expected.cooldown, `${msg}.cooldown`);
  eq(actual.spread, expected.spread, `${msg}.spread`);
}

// 1. MODS covers exactly MOD_IDS and every multiplier is sane
eq(Object.keys(MODS).length, MOD_IDS.length, "MODS key count");
for (const id of MOD_IDS) {
  const m = MODS[id];
  if (!m) fail(`missing mod ${id}`);
  eq(m.id, id, `${id} id field`);
  ok(m.name.length > 0, `${id} name`);
  ok(m.desc.length > 0, `${id} desc`);
  ok(m.cost > 0, `${id} cost`);
  ok(m.dmg > 0 && m.dmg <= 1.25, `${id} dmg ${m.dmg} must be in (0, 1.25]`);
  ok(m.noise > 0, `${id} noise ${m.noise}`);
  ok(m.range > 0, `${id} range ${m.range}`);
  ok(m.cooldown > 0, `${id} cooldown ${m.cooldown}`);
  ok(m.spread > 0, `${id} spread ${m.spread}`);
  ok(m.crit >= 0, `${id} crit ${m.crit}`);
}

// 2. every melee / ranged weapon in shared/items.ts accepts at least 3 mods
const WEAPON_IDS: string[] = [];
for (const id of Object.keys(ITEMS)) {
  const def = ITEMS[id];
  if (!def) continue;
  if (def.category === "melee" || def.category === "ranged") WEAPON_IDS.push(id);
}
ok(WEAPON_IDS.length >= 8, `expected at least 8 melee/ranged weapons, found ${WEAPON_IDS.length}`);

for (const id of WEAPON_IDS) {
  const mods = acceptedMods(id);
  ok(mods.length >= 3, `${id} accepts ${mods.length} mods, need >= 3`);
  eq(new Set(mods).size, mods.length, `${id} duplicate accepted mods`);
  for (const m of mods) ok(!!MODS[m], `${id} accepts unknown mod ${m}`);
}

// 3. every mod is accepted by at least one weapon
for (const m of MOD_IDS) {
  ok(WEAPON_IDS.some((w) => acceptedMods(w).includes(m)), `mod ${m} is accepted by no weapon`);
}

// 4. non-weapons and unknown ids accept nothing
for (const id of Object.keys(ITEMS)) {
  const def = ITEMS[id];
  if (!def) continue;
  if (def.category === "melee" || def.category === "ranged") continue;
  eq(acceptedMods(id).length, 0, `${id} (${def.category}) should accept no mods`);
}
eq(acceptedMods("not_an_item").length, 0, "unknown item accepts no mods");

// 5. modMult is the identity when unaffected
eqMult(modMult("not_an_item", "muffled"), UNIT, "unknown item");
eqMult(modMult("rivet_gun", "not_a_mod"), UNIT, "unknown mod");
eqMult(modMult("med_kit", "muffled"), UNIT, "non-weapon item");
eqMult(modMult("pickaxe", "steady_grip"), UNIT, "melee rejects steady_grip");
eqMult(modMult("pickaxe", "long_barrel"), UNIT, "melee rejects long_barrel");

// 6. spot-check the six mods through the public API
eq(modMult("rivet_gun", "steady_grip").spread, 0.7, "steady_grip spread");
eq(modMult("rivet_gun", "muffled").noise, 0.7, "muffled noise");
eq(modMult("rivet_gun", "heavy_load").dmg, 1.1, "heavy_load dmg");
eq(modMult("rivet_gun", "heavy_load").noise, 1.1, "heavy_load noise");
eq(modMult("rivet_gun", "quick_hands").cooldown, 0.85, "quick_hands cooldown");
eq(modMult("rivet_gun", "long_barrel").range, 1.15, "long_barrel range");
eq(modMult("pickaxe", "heavy_load").dmg, 1.1, "melee heavy_load dmg");
eq(modMult("pickaxe", "muffled").noise, 0.7, "melee muffled noise");
eq(modMult("pickaxe", "quick_hands").cooldown, 0.85, "melee quick_hands cooldown");
eqMult(modMult("rivet_gun", "heavy_load"), modMult("rivet_gun", "heavy_load"), "deterministic");

// 7. no mod makes dmg exceed 1.25x, and no multiplier is ever non-positive
for (const w of WEAPON_IDS) {
  for (const m of MOD_IDS) {
    const mult = modMult(w, m);
    ok(mult.dmg <= 1.25, `${w}+${m} dmg ${mult.dmg} exceeds 1.25x`);
    ok(mult.dmg > 0, `${w}+${m} dmg ${mult.dmg} must be > 0`);
    ok(mult.noise > 0, `${w}+${m} noise ${mult.noise} must be > 0`);
    ok(mult.range > 0, `${w}+${m} range ${mult.range} must be > 0`);
    ok(mult.cooldown > 0, `${w}+${m} cooldown ${mult.cooldown} must be > 0`);
    ok(mult.spread > 0, `${w}+${m} spread ${mult.spread} must be > 0`);
  }
}

// 8. crit is additive, not a multiplier
eq(modCritBonus("rivet_gun", "lucky_edge"), 0.05, "lucky_edge crit");
eq(modCritBonus("pickaxe", "lucky_edge"), 0.05, "melee lucky_edge crit");
eq(modCritBonus("rivet_gun", "muffled"), 0, "muffled crit");
eq(modCritBonus("not_an_item", "lucky_edge"), 0, "unknown item crit");
eq(modCritBonus("rivet_gun", "not_a_mod"), 0, "unknown mod crit");

// 9. scrapCost: integer, strictly rising with tier, clamped, 0 for unknown mods
for (const id of MOD_IDS) {
  const base = MODS[id]?.cost ?? 0;
  eq(scrapCost(id, 1), base, `${id} tier 1 cost`);
  eq(scrapCost(id, 0), base, `${id} tier 0 clamps to tier 1`);
  eq(scrapCost(id, 99), scrapCost(id, MOD_TIER_MAX), `${id} tier clamps to max`);
  let prev = 0;
  for (let t = 1; t <= MOD_TIER_MAX; t++) {
    const c = scrapCost(id, t);
    ok(Number.isInteger(c), `${id} tier ${t} cost ${c} is not an integer`);
    ok(c > prev, `${id} tier ${t} cost ${c} must exceed tier ${t - 1} (${prev})`);
    prev = c;
  }
}
eq(scrapCost("not_a_mod", 1), 0, "unknown mod cost");

// 10. one mod per weapon
eq(MAX_MODS_PER_WEAPON, 1, "one mod per weapon");
ok(canInstall("rivet_gun", "muffled", []), "can install on an empty weapon");
ok(!canInstall("rivet_gun", "muffled", ["heavy_load"]), "cannot install a second mod");
ok(!canInstall("rivet_gun", "muffled", ["muffled"]), "cannot reinstall the same mod");
ok(!canInstall("pickaxe", "steady_grip", []), "melee cannot take steady_grip");
ok(!canInstall("med_kit", "muffled", []), "non-weapon cannot take a mod");
ok(!canInstall("rivet_gun", "not_a_mod", []), "unknown mod cannot be installed");

console.log("weaponMods: ok");
