// Pure data/acoustics tables for tool/item/action SFX coverage and depth acoustics.
// No Web Audio / DOM imports so Node tests can verify every item & action directly.

export type ItemMat = "metal" | "stone" | "wood" | "glass" | "cloth" | "paper" | "ore";

export interface ItemSfxProfile {
  mat: ItemMat;
  identity: string;
  baseHz: number;
  variants: 3;
  layers: 3; // transient + body + tail
}

export const ITEM_SFX_PROFILES: Record<string, ItemSfxProfile> = {
  pickaxe:        { mat: "metal", identity: "steel ring + rock crack", baseHz: 1850, variants: 3, layers: 3 },
  shovel:         { mat: "metal", identity: "hollow scoop + grit scrape", baseHz: 620, variants: 3, layers: 3 },
  flare_gun:      { mat: "metal", identity: "pop-thump + whistle + hiss", baseHz: 260, variants: 3, layers: 3 },
  rivet_gun:      { mat: "metal", identity: "pneumatic snap + tube ring", baseHz: 2400, variants: 3, layers: 3 },
  rivet_gun_plus: { mat: "metal", identity: "overbored pneumatic punch + long ring", baseHz: 2100, variants: 3, layers: 3 },
  rusty_revolver: { mat: "metal", identity: "heavy bang + brass shell ring", baseHz: 140, variants: 3, layers: 3 },
  road_flare:     { mat: "paper", identity: "strike scrape + ignition whoosh + crackle", baseHz: 3200, variants: 3, layers: 3 },
  rx_pills:       { mat: "glass", identity: "pill-bottle rattle + swallow", baseHz: 2900, variants: 3, layers: 3 },
  pocket_watch:   { mat: "metal", identity: "brass lid snap + steady tick", baseHz: 3400, variants: 3, layers: 3 },
  med_kit:        { mat: "cloth", identity: "latch click + gauze tear + hiss", baseHz: 1100, variants: 3, layers: 3 },
  sledgehammer:   { mat: "metal", identity: "heavy iron thud + deep sub ring", baseHz: 95, variants: 3, layers: 3 },
  blast_charge:   { mat: "metal", identity: "fuse spark + seismic blast + debris", baseHz: 75, variants: 3, layers: 3 },
  nail_gun:       { mat: "metal", identity: "quad pneumatic chatter", baseHz: 2800, variants: 3, layers: 3 },
  rebar_crossbow: { mat: "wood", identity: "string thrum + rebar clack", baseHz: 310, variants: 3, layers: 3 },
  dynamite:       { mat: "paper", identity: "fuse hiss + deep concussion", baseHz: 60, variants: 3, layers: 3 },
  pipe_wrench:    { mat: "metal", identity: "ratchet click + iron clonk", baseHz: 430, variants: 3, layers: 3 },
  arc_prod:       { mat: "metal", identity: "capacitor whine + arc crackle", baseHz: 4100, variants: 3, layers: 3 },
  noise_maker:    { mat: "metal", identity: "pin pull + wind-up tin clatter", baseHz: 2700, variants: 3, layers: 3 },
  chalk_ward:     { mat: "stone", identity: "salt pour + chalk circle scrape", baseHz: 3900, variants: 3, layers: 3 },
  smoke_flare:    { mat: "metal", identity: "tab pop + dense low hiss", baseHz: 1400, variants: 3, layers: 3 },
  battery:        { mat: "metal", identity: "cell clunk + contact hum chirp", baseHz: 880, variants: 3, layers: 3 },
  gas_mask:       { mat: "cloth", identity: "rubber seal pull + breather valve", baseHz: 520, variants: 3, layers: 3 },
  key_rust:       { mat: "metal", identity: "dry iron jingle", baseHz: 3100, variants: 3, layers: 3 },
  key_brass:      { mat: "metal", identity: "warm brass chime jingle", baseHz: 3600, variants: 3, layers: 3 },
  fuse:           { mat: "glass", identity: "ceramic clack + glass filament ping", baseHz: 2500, variants: 3, layers: 3 },
  scrap_copper:   { mat: "metal", identity: "soft copper clink", baseHz: 2200, variants: 3, layers: 3 },
  quartz_cluster: { mat: "ore",   identity: "crystalline chime clink", baseHz: 4100, variants: 3, layers: 3 },
  survey_compass: { mat: "metal", identity: "hinged brass tick + needle tap", baseHz: 3300, variants: 3, layers: 3 },
  mine_log:       { mat: "paper", identity: "canvas cover thud + page rustle", baseHz: 1500, variants: 3, layers: 3 },
  obsidian_eye:   { mat: "stone", identity: "glassy stone hum + low tap", baseHz: 440, variants: 3, layers: 3 },
  ore_chunk:      { mat: "ore",   identity: "heavy mineral clack + grit", baseHz: 1650, variants: 3, layers: 3 },
  gem_geode:      { mat: "ore",   identity: "hollow rock knock + sparkle ping", baseHz: 3750, variants: 3, layers: 3 },
  shrine_idol:    { mat: "stone", identity: "chalkstone weight + harmonic whisper", baseHz: 392, variants: 3, layers: 3 },
};

export const ACTION_SFX_IDS = [
  "equip", "holster", "use", "primary", "miss",
  "hit_flesh", "hit_stone", "hit_wood", "hit_metal", "hit_dust",
  "empty_click", "reload",
  "pickup_ore", "pickup_metal", "pickup_cloth", "pickup_glass", "pickup_paper",
  "drop_metal", "drop_stone", "drop_wood", "drop_cloth",
  "throw", "place", "craft", "refill", "buy", "sell", "altar_offer",
  "lamp_on", "lamp_off", "lamp_flicker", "battery_swap",
  "flare_strike", "flare_burn", "med_channel", "pills",
  "gas_mask_on", "gas_mask_tick",
  "inv_move", "inv_stack", "inv_split", "inv_sort", "inv_drop",
  "door_open", "door_lock", "key_turn", "fuse_insert", "panel_power",
  "elevator_bank", "elevator_push", "elevator_extract",
  "ui_open", "ui_close",
] as const;
export type ActionSfxId = (typeof ACTION_SFX_IDS)[number];

/** Depth readout in metres (Floor 1 = 60 m, Floor 7 = 420 m, Floor 12 = 720 m). Pure. */
export const depthMetersForFloor = (floor: number): number => Math.max(1, Math.round(floor)) * 60;

/** Subtle sub-bass pressure bed gain that deepens with floor (0.04 at F1 -> 0.16 at F12+). Pure. */
export const depthPressureGain = (floor: number): number => {
  const k = Math.max(0, Math.min(1, (floor - 1) / 11));
  return +(0.04 + k * 0.12).toFixed(3);
};

export type RoomSpaceKind = "tunnel" | "room" | "cavern";
/** Reverb tail & pre-delay profile by room space size. Pure. */
export function roomReverbProfile(kind: RoomSpaceKind): { send: number; preDelayMs: number } {
  if (kind === "cavern") return { send: 0.78, preDelayMs: 42 };
  if (kind === "tunnel") return { send: 0.28, preDelayMs: 8 };
  return { send: 0.48, preDelayMs: 18 };
}

/** Levels of the tight and the long reverb for a space. Pure. */
export function roomReverbMix(kind: RoomSpaceKind): { short: number; long: number } {
  if (kind === "cavern") return { short: 0.35, long: 1.15 };
  if (kind === "tunnel") return { short: 1.1, long: 0.2 };
  return { short: 0.6, long: 0.6 };
}

/** Wall occlusion low-pass cutoff (Hz): open air vs 1 wall vs 2+ walls of rock. Pure. */
export function wallOcclusionCutoff(occludedWalls: number): number {
  if (occludedWalls >= 2) return 850;
  if (occludedWalls === 1) return 2200;
  return 18000;
}

export type DistantMineKind = "creak" | "drip" | "rockfall" | "machinery" | "footstep";
/** Deterministic per-floor distant mine sound schedule (identical across party clients). Pure. */
export function distantMineSchedule(floorSeed: number, floor: number, count = 6, spanSec = 360): Array<{ tSec: number; kind: DistantMineKind; distM: number }> {
  let s = (floorSeed ^ Math.imul(Math.max(1, floor), 0x27d4eb2d)) >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const kinds: readonly DistantMineKind[] = ["creak", "drip", "rockfall", "machinery", "footstep"];
  const step = Math.max(25, spanSec / Math.max(1, count));
  const out: Array<{ tSec: number; kind: DistantMineKind; distM: number }> = [];
  for (let i = 0; i < count; i++) {
    out.push({
      tSec: Math.round(18 + i * step + rnd() * (step * 0.45)),
      kind: kinds[Math.floor(rnd() * kinds.length)]!,
      distM: Math.round(16 + rnd() * 28),
    });
  }
  return out;
}

export type FootSurface = "dust" | "timber" | "water" | "concrete" | "metal";
/** What the boot lands on. Fixed per patch of floor (never re-rolled per step), water wherever it has flooded. Pure. */
export function surfaceAt(biome: string, x: number, z: number, flooded = false): FootSurface {
  if (flooded) return "water";
  const h = (Math.imul(Math.floor(x / 9) + 101, 73856093) ^ Math.imul(Math.floor(z / 9) + 211, 19349663)) >>> 0;
  const r = ((Math.imul(h, 0x27d4eb2d) >>> 0) / 4294967296);
  switch (biome) {
    case "timber_shafts": return r < 0.65 ? "timber" : "dust";
    case "seepage": return r < 0.55 ? "water" : "concrete";
    case "sub_basalt": return r < 0.4 ? "metal" : "concrete";
    default: return r < 0.7 ? "dust" : "concrete";
  }
}
