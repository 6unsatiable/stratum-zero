// Per-biome 5-stop colour ramp (dark -> light) applied in the dither blit as a hue remap that preserves luminance.
export type Ramp = readonly [string, string, string, string, string];
export const BIOME_RAMPS: Record<string, Ramp> = {
  timber_shafts: ["#0a0604", "#2e1c0e", "#6b4422", "#b0793a", "#f0cf8c"], // amber / ochre
  seepage: ["#020a0b", "#0a2a2e", "#1c5e5a", "#4aa08c", "#b8f0d8"],      // wet teal-green
  sub_basalt: ["#06070b", "#1a2030", "#3a4a6a", "#7488ae", "#d0d8f0"],   // cold blue-grey
  scribble_core: ["#050505", "#1c1c1c", "#4a4a4a", "#9a9a9a", "#f0efe8"], // graphite mono
};
export const PALETTE_MIX = 0.5;
export const rampFor = (biome: string | undefined): Ramp => BIOME_RAMPS[biome ?? ""] ?? BIOME_RAMPS.timber_shafts!;
