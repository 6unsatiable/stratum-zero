// Per-biome 5-stop colour ramp (dark -> light) applied in the dither blit as a hue remap that preserves luminance.
export type Ramp = readonly [string, string, string, string, string];
export const BIOME_RAMPS: Record<string, Ramp> = {
  timber_shafts: ["#0a0604", "#2e1c0e", "#6b4422", "#b0793a", "#f0cf8c"], // amber / ochre
  seepage: ["#020a0b", "#0a2a2e", "#1c5e5a", "#4aa08c", "#b8f0d8"],      // wet teal-green
  sub_basalt: ["#06070b", "#1a2030", "#3a4a6a", "#7488ae", "#d0d8f0"],   // cold blue-grey
  scribble_core: ["#050505", "#1c1c1c", "#4a4a4a", "#9a9a9a", "#f0efe8"], // graphite mono
};
export const DEEP_BIOME_RAMPS: Record<number, Ramp> = {
  7: ["#050506", "#1d1d20", "#4d4d52", "#9e9ea4", "#f0efe8"],  // Chalk Abyss: bone-graphite
  8: ["#070408", "#231528", "#52345e", "#966ea6", "#e8d8f0"],  // Ink Seep: bruised plum-charcoal
  9: ["#090404", "#291210", "#632c24", "#ab5a48", "#f0cfc0"],  // Oxide Core: dried rust-iron
  10: ["#040706", "#142620", "#34594c", "#6ea38e", "#d2f0e0"], // Static Mire: phosphor-ash
  11: ["#050402", "#1f190c", "#4d3e1c", "#947a3a", "#f0dc98"], // Null Vein: pitch-amber void
  12: ["#020202", "#161616", "#404040", "#a8a8a8", "#faf9f5"], // White Margin: stark paper-and-ink
};
export const PALETTE_MIX = 0.5;
export const rampFor = (biome: string | undefined, floor = 1): Ramp => {
  if (biome === "scribble_core" && floor >= 7) {
    const f = Math.min(12, Math.max(7, Math.floor(floor)));
    return DEEP_BIOME_RAMPS[f] ?? BIOME_RAMPS.scribble_core!;
  }
  return BIOME_RAMPS[biome ?? ""] ?? BIOME_RAMPS.timber_shafts!;
};

/** SOUL A6: per-biome dither kernel/scale and warm-lamp / cool-world grade (Tone Bible #14: warmth = safety). */
export interface DitherConfig {
  kernel: 0 | 1 | 2 | 3; // 0 Bayer, 1 interleaved wet, 2 coarse grid, 3 chalk hatch
  scale: number;
  warmCool: number;      // 0..1 strength of cool shadow / warm highlight split
}
export const BIOME_DITHER: Record<string, DitherConfig> = {
  timber_shafts: { kernel: 0, scale: 1.0, warmCool: 0.18 },
  seepage:       { kernel: 1, scale: 1.0, warmCool: 0.34 },
  sub_basalt:    { kernel: 2, scale: 1.25, warmCool: 0.42 },
  scribble_core: { kernel: 3, scale: 1.0, warmCool: 0.38 },
};
export const ditherConfigFor = (biome: string | undefined): DitherConfig =>
  BIOME_DITHER[biome ?? ""] ?? BIOME_DITHER.timber_shafts!;
