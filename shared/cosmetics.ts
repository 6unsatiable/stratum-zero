import type { CharacterConfig } from "./types";

/**
 * Single source of truth for the avatar wardrobe: catalogs (names, ids, unlock tiers), palettes, defaults and the sanitizer
 * used by the server (validate.ts / accounts) AND the client (meta.ts). Ids are stable and only ever APPENDED so saves keep working.
 */
export interface CosmeticDef {
  v: number;
  name: string;
  /** 1 = needs the "cosmetics" shop upgrade (or the matching achievement below); 0/undefined = free */
  tier?: 1;
  /** Achievement id (shared/achievements.ts) that unlocks this cosmetic without buying the shop pass. */
  achId?: string;
  /** Short human-readable requirement shown in the Avatar Creator. */
  achLabel?: string;
}
type D = CosmeticDef;
const L = (
  names: string[],
  premium: number[] = [],
  ach: Record<number, [string, string]> = {}
): D[] =>
  names.map((name, v) => {
    const a = ach[v];
    if (a) return { v, name, tier: 1 as const, achId: a[0], achLabel: a[1] };
    return premium.includes(v) ? { v, name, tier: 1 as const } : { v, name };
  });

/** Numeric loadout fields. Key = CharacterConfig key. */
export type CosmeticField =
  | "headStyle" | "hairStyle" | "ey" | "sc" | "tt" | "bd" | "helmet" | "mk" | "tp" | "outerwear" | "pn" | "bt" | "gloveStyle" | "bk" | "nk" | "sh" | "pa" | "lp" | "charm" | "bodyBuild";

export const CATALOG: Record<CosmeticField, D[]> = {
  bodyBuild: L(["Lean", "Standard", "Broad"]),
  headStyle: L(["Square", "Faceted", "Hawk", "Brute"]),
  hairStyle: L(["Bald", "Buzz", "Shaggy", "Ponytail", "Beanie-tuck", "Mohawk", "Afro", "Slick", "Long", "Dreads"]),
  ey: L(["Plain", "Tired", "Narrow", "Round", "Hollow", "Eyepatch"]),
  sc: L(["None", "Cheek", "Brow", "Mouth", "Burn", "Cross"]),
  tt: L(["None", "Tear", "Neck Bars", "Brow Mark", "Cheek Bars", "Barcode"]),
  bd: L(["Clean", "Stubble", "Goatee", "Full", "Mutton", "Stache"]),
  helmet: L(
    ["Vintage Tin", "Hard Hat", "Cloth Cap", "Gas-Mask Hood", "Bare Head", "Beanie", "Hood Up", "Bucket Hat", "Slouch Hat", "Snapback", "Headband", "Welder Helm"],
    [2, 3, 11],
    { 3: ["deep_diver", "Deep Diver (reach floor 6)"], 11: ["lights_on", "Lights On (restore breaker power)"] }
  ),
  mk: L(
    ["None", "Dust Rag", "Respirator", "Skull Mask", "Goggles", "Hockey Mask"],
    [3, 5],
    { 3: ["exterminator", "Exterminator (25 kills in one run)"], 5: ["the_bottom", "The Bottom (extract from floor 12)"] }
  ),
  tp: L(["Tee", "Long Sleeve", "Tank", "Turtleneck", "Henley", "Striped", "Jersey", "Band Tee"]),
  outerwear: L(
    ["Coveralls", "Flannel", "Trench Coat", "Canvas Vest", "Hoodie", "Bomber", "Puffer", "Rain Slicker", "None"],
    [2, 3, 6],
    { 2: ["home_safe", "Home Safe (extract from a run)"] }
  ),
  pn: L(["Work Trousers", "Jeans", "Cargo", "Shorts", "Baggy", "Knee Pads"]),
  bt: L(["Work Boots", "Hi-Tops", "Waders", "Combat", "Sneakers", "Steel Toes"]),
  gloveStyle: L(["Leather", "Rubber", "Canvas", "Fingerless", "Taped", "Bare"]),
  bk: L(
    ["None", "Rucksack", "Satchel", "O2 Tank", "Bedroll", "Radio Pack", "Pick Strap", "Lantern"],
    [3, 5],
    { 5: ["hand_in_hand", "Hand in Hand (clasp hands with a squadmate)"] }
  ),
  nk: L(["None", "Scarf", "Bandana", "Dog Tags", "ID Lanyard", "Chain", "Rope Coil", "Respirator"]),
  sh: L(
    ["None", "Epaulettes", "Leather Pad", "Bandolier", "Crow", "Flare Pouch"],
    [4],
    { 4: ["myth_buster", "Myth Buster (dissolve 5 hallucinations in one run)"] }
  ),
  pa: L(["None", "Union Badge", "Hazard Stripe", "Skull", "Star", "No. 13", "Tally", "Cross"]),
  lp: L(["Box", "Round", "Twin", "Red Strobe"]),
  charm: L(
    ["Coin", "Rabbit Foot", "Brass Cross", "Key", "Skull Bead", "Feather", "Shell", "Bolt"],
    [2, 3],
    { 3: ["secret_keeper", "Secret Keeper (break into a secret room)"] }
  ),
};

export const SKIN_TONES = ["#f1c9a5", "#e0b090", "#c68642", "#b07a52", "#8d5a3b", "#6b4a32", "#4a3222", "#d9b99b"];
export const COAT_COLORS = ["#6b4f2a", "#5a6b4a", "#4a5f6a", "#8a3a2a", "#6a5a3c", "#3b3a4a", "#9a8a5a", "#2e3036", "#b8b2a0", "#c9a227", "#d8d8d0", "#18181a", "#7a2a4a", "#2a4a3a", "#3a3a8a", "#c8581a"];
export const HAIR_COLORS = ["#1d1511", "#3a2618", "#6d4a2a", "#a58a55", "#c9c2b4", "#5a1f18", "#101010", "#d8d8d0", "#8a3a2a", "#3a6a5a", "#4a3a7a", "#c8581a"];
export const PANTS_COLORS = ["#2b2f3a", "#3a4a6a", "#5a4a30", "#4a5238", "#18181a", "#6a6a60", "#8a3a2a", "#2e3a2e", "#9a8a5a", "#d8d8d0"];
export const ACCENT_COLORS = ["#c9a227", "#c0392b", "#d8d8d0", "#3a6ac0", "#2a8a5a", "#c8581a", "#18181a", "#7a2a4a"];
export const LAMP_TINTS: CharacterConfig["lampTint"][] = ["#fff2cc", "#d8f0ff", "#ffd6a5", "#c8ffd0", "#ffb0b0"];

export const DEFAULT_CHARACTER: CharacterConfig = {
  bodyBuild: 1, headStyle: 0, hairStyle: 1, skinTone: "#c68642", helmet: 0, lampTint: "#fff2cc",
  outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic",
};
export const TRAIT_IDS = ["hypervigilant", "skeptic", "hauler", "quiet_step"] as const;

/** Optional numeric keys (all default 0 except ht/wd = 2). */
export const EXTRA_NUM = ["ey", "sc", "tt", "bd", "mk", "tp", "pn", "bt", "bk", "nk", "sh", "pa", "lp"] as const;
export const EXTRA_COL = ["hc", "tc", "pc", "ac"] as const;
export const SLIDER_MAX = 4;
/** Soft ceiling the sanitized JSON of a fully-loaded loadout must stay under (checked by shared/meta.test.ts). */
export const CHARACTER_JSON_BUDGET = 400;

/** Does this item need the "cosmetics" upgrade (or a matching achievement)? */
export function cosmeticTier(field: CosmeticField, value: number): 0 | 1 { return CATALOG[field]?.find((d) => d.v === value)?.tier ?? 0; }
export function cosmeticDef(field: CosmeticField, value: number): CosmeticDef | undefined { return CATALOG[field]?.find((d) => d.v === value); }
export function cosmeticLocked(
  field: CosmeticField,
  value: number,
  upgrades: Record<string, number> | null | undefined,
  achievements?: ReadonlySet<string> | readonly string[] | null
): boolean {
  const def = cosmeticDef(field, value);
  if (!def || def.tier !== 1) return false;
  if ((upgrades?.cosmetics ?? 0) >= 1) return false;
  if (def.achId && achievements) {
    if (Array.isArray(achievements) ? achievements.includes(def.achId) : (achievements as ReadonlySet<string>).has(def.achId)) return false;
  }
  return true;
}

/** Human-readable unlock hint for a locked cosmetic tile. */
export function cosmeticUnlockHint(field: CosmeticField, value: number): string {
  const def = cosmeticDef(field, value);
  if (def?.achLabel) return `Earn ${def.achLabel}, or buy Cosmetic Unlocks ($100) in the shop`;
  return "Locked - buy Cosmetic Unlocks ($100) in the shop";
}

const clampInt = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : d);
const hex = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : d);
const hexOpt = (v: unknown) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : undefined);
const count = (f: CosmeticField) => CATALOG[f].length;

/**
 * Normalise ANY untrusted/legacy loadout into a valid CharacterConfig. Unknown ids clamp, missing optional fields stay omitted
 * (old saves round-trip unchanged), and when `upgrades` is given premium items the player has not unlocked reset to 0 (outerwear: coveralls).
 * Pass `upgrades = null` to skip the unlock check (shape-only validation, e.g. when parsing a teammate's lobby entry).
 */
export function sanitizeCharacterConfig(
  raw: unknown,
  upgrades: Record<string, number> | null = null,
  achievements: ReadonlySet<string> | readonly string[] | null = null
): CharacterConfig {
  const r = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const D = DEFAULT_CHARACTER;
  const c: CharacterConfig = {
    bodyBuild: clampInt(r.bodyBuild, 0, 2, D.bodyBuild) as CharacterConfig["bodyBuild"],
    headStyle: clampInt(r.headStyle, 0, 3, D.headStyle) as CharacterConfig["headStyle"],
    hairStyle: clampInt(r.hairStyle, 0, count("hairStyle") - 1, D.hairStyle),
    skinTone: hex(r.skinTone, D.skinTone),
    helmet: clampInt(r.helmet, 0, count("helmet") - 1, D.helmet),
    lampTint: (LAMP_TINTS as string[]).includes(r.lampTint as string) ? (r.lampTint as CharacterConfig["lampTint"]) : D.lampTint,
    outerwear: clampInt(r.outerwear, 0, count("outerwear") - 1, D.outerwear),
    coatColor: hex(r.coatColor, D.coatColor),
    gloveStyle: clampInt(r.gloveStyle, 0, count("gloveStyle") - 1, D.gloveStyle),
    charm: clampInt(r.charm, 0, count("charm") - 1, D.charm),
    trait: (TRAIT_IDS as readonly string[]).includes(r.trait as string) ? (r.trait as CharacterConfig["trait"]) : D.trait,
  };
  const out = c as unknown as Record<string, number | string>;
  for (const k of EXTRA_NUM) { const v = clampInt(r[k], 0, count(k) - 1, 0); if (v) out[k] = v; }
  for (const k of ["ht", "wd"] as const) { const v = clampInt(r[k], 0, SLIDER_MAX, 2); if (v !== 2) out[k] = v; }
  for (const k of EXTRA_COL) { const v = hexOpt(r[k]); if (v) out[k] = v; }
  if (upgrades) {
    for (const f of ["helmet", "outerwear", "charm"] as const) if (cosmeticLocked(f, c[f], upgrades, achievements)) c[f] = 0;
    for (const k of EXTRA_NUM) if (cosmeticLocked(k, c[k] ?? 0, upgrades, achievements)) delete c[k];
  }
  return c;
}

/** Colour a layer renders with, honouring the legacy look when the optional colour is unset. */
export const hairColorOf = (c: CharacterConfig): string => c.hc ?? ["#1d1511", "#3a2618", "#6d4a2a", "#a58a55", "#c9c2b4", "#5a1f18"][(c.headStyle * 3 + c.hairStyle) % 6]!;
export const topColorOf = (c: CharacterConfig): string => c.tc ?? "#c9c2b0";
export const pantsColorOf = (c: CharacterConfig): string => c.pc ?? "#2b2f3a";
export const accentOf = (c: CharacterConfig): string => c.ac ?? "#c9a227";
