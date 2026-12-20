// SOUL B6: Environmental landmarks & vignettes per biome/theme.
// Placement is deterministic from floor seed (server/systems/floorState.ts).
// Solid landmarks MUST carry a matching collider footprint; flat decals/marks are non-solid.

export interface VignetteDef {
  id: string;
  name: string;
  biome: "timber_shafts" | "seepage" | "sub_basalt" | "scribble_core";
  theme?: "flooded_shaft" | "rust_gallery" | "bone_cellar" | "crimson_vein" | "static_hall" | "foremans_rest";
  /** True => solid prop with matching collider; false => visually flat floor/wall dressing. */
  solid: boolean;
  /** Footprint in metres (width x depth) for solid collider alignment. */
  footprint: [number, number];
  audioBed: "creak" | "drip" | "hum" | "static" | "wind" | "none";
  inspectText: string;
}

export const VIGNETTES: readonly VignetteDef[] = [
  { id: "lunch_bench", name: "Shift B Lunch Bench", biome: "timber_shafts", solid: true, footprint: [1.6, 0.7], audioBed: "creak", inspectText: "Two tin mugs, dry since Tuesday. Seat is still level." },
  { id: "tally_post", name: "Chalk Tally Post", biome: "timber_shafts", solid: true, footprint: [0.5, 0.5], audioBed: "creak", inspectText: "Twelve neat marks going down. Twelve coming back up." },
  { id: "rail_switch", name: "Rusted Haul Switch", biome: "timber_shafts", theme: "rust_gallery", solid: true, footprint: [1.2, 0.8], audioBed: "creak", inspectText: "Lever locked toward the exit shaft. Smart crew." },
  { id: "canary_hook", name: "Empty Brass Hook", biome: "timber_shafts", solid: false, footprint: [0.3, 0.3], audioBed: "none", inspectText: "The cage was unlatched from the outside. Careful." },
  { id: "sump_gauge", name: "Sump Pressure Gauge", biome: "seepage", theme: "flooded_shaft", solid: true, footprint: [0.8, 0.6], audioBed: "drip", inspectText: "Needle sits steady in the green. Good." },
  { id: "pump_bell", name: "Submerged Pump Bell", biome: "seepage", theme: "flooded_shaft", solid: true, footprint: [1.1, 1.1], audioBed: "drip", inspectText: "Rings flat underwater. Counts slow beats like a watch." },
  { id: "salt_line", name: "White Salt Line", biome: "seepage", solid: false, footprint: [1.8, 0.2], audioBed: "drip", inspectText: "Water stood knee-deep here last month. Boots stay dry today." },
  { id: "boot_rack", name: "Drying Boot Rack", biome: "seepage", theme: "bone_cellar", solid: true, footprint: [1.4, 0.6], audioBed: "drip", inspectText: "Three pairs, left toes pointing toward the lift." },
  { id: "core_drill", name: "Stalled Core Drill", biome: "sub_basalt", solid: true, footprint: [1.5, 1.2], audioBed: "hum", inspectText: "Still warm near the housing. Cut off mid-turn." },
  { id: "survey_tripod", name: "Brass Survey Tripod", biome: "sub_basalt", theme: "crimson_vein", solid: true, footprint: [0.9, 0.9], audioBed: "hum", inspectText: "Plumb bob hangs dead true. Gravity agrees with us." },
  { id: "seam_chalk", name: "Red Seam Survey", biome: "sub_basalt", theme: "crimson_vein", solid: false, footprint: [1.4, 0.4], audioBed: "hum", inspectText: "Iron vein mapped clean in neat block caps." },
  { id: "breaker_desk", name: "Foreman's Log Desk", biome: "sub_basalt", theme: "foremans_rest", solid: true, footprint: [1.6, 0.8], audioBed: "hum", inspectText: "Ledger stops at 04:12. Pen laid straight beside it." },
  { id: "tuning_post", name: "Wall Tuning Spike", biome: "scribble_core", theme: "static_hall", solid: true, footprint: [0.4, 0.4], audioBed: "static", inspectText: "Tap it once. Clean A440 rings straight back." },
  { id: "chalk_circle", name: "Worn Grounding Ring", biome: "scribble_core", solid: false, footprint: [1.6, 1.6], audioBed: "static", inspectText: "Five neat marks drawn around the edge. Steady ground." },
  { id: "coat_hook", name: "Lone Lamp Hook", biome: "scribble_core", theme: "foremans_rest", solid: false, footprint: [0.4, 0.3], audioBed: "wind", inspectText: "One brass hook, polished bright from daily use." },
  { id: "paper_stack", name: "Bound Shift Logs", biome: "scribble_core", solid: true, footprint: [0.7, 0.5], audioBed: "wind", inspectText: "Pages tied with twine. Somebody cared about getting it right." },
];

/** Pick one vignette matching biome (and optional theme) deterministically from a seed. Pure. */
export function pickVignette(
  biome: VignetteDef["biome"],
  seed: number,
  theme?: string,
): VignetteDef {
  const exact = theme ? VIGNETTES.filter((v) => v.biome === biome && v.theme === theme) : [];
  const pool = exact.length ? exact : VIGNETTES.filter((v) => v.biome === biome);
  const src = pool.length ? pool : VIGNETTES;
  return src[(Math.abs(Math.floor(seed)) >>> 0) % src.length]!;
}
