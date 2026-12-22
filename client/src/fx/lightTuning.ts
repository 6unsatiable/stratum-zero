// Headlamp + ambient tuning table (one place to tweak the "light is a resource" feel). Pure, no THREE.
export interface LightTuning {
  /** ambient base intensity for the biome (was ~5-6.4) */
  ambBase: number;
  /** multiplier on the lamp's brightness from battery */
  intensityMul: number;
  /** multiplier on the cone half-angle */
  angleMul: number;
  /** hard cap on lamp range in metres (Infinity above 30% battery) */
  maxRange: number;
  /** 0..1 chance weight of dropout flicker (0 = steady) */
  flicker: number;
}
export const AMBIENT_BASE: Record<string, number> = { timber_shafts: 2.6, seepage: 2.2, sub_basalt: 1.9, scribble_core: 2.4 }; // the lamp is the only real light
export const LOW_BATTERY = 0.3;
export const LAMP_INTENSITY = 455;
export const LAMP_DECAY = 1.75;
export const LAMP_PENUMBRA = 0.9;
/** Cone half-angle (rad): narrow enough that the edges of the view stay black. */
export const LAMP_ANGLE = 0.56;
/** Ceiling and wall fixtures (lanterns, tubes) light only their own patch. */
export const FIXTURE_GAIN = 1.2;

/** Final-image darkness grade. Phones are read in daylight on dimmer screens, so they crush less. */
export function darkGrade(brightness: number, mobile: boolean, inRun: boolean): { black: number; curve: number; expo: number } {
  if (!inRun) return { black: 0, curve: 0, expo: 1 };
  const b = cl(brightness), k = Math.max(0, 1 - (b - 0.5) * 2); // 1 at the default, 0 at full brightness
  return { black: (mobile ? 0.012 : 0.028) * k, curve: (mobile ? 0.16 : 0.34) * Math.min(1, k), expo: 1 + (b - 0.5) * 0.9 };
}
export const HARD_RANGE_MIN = 3.5;
export const HARD_RANGE_AT_LOW = 6;

const cl = (v: number) => Math.max(0, Math.min(1, v));
export function getLightTuning(biome: string | undefined, battery: number, floor = 1): LightTuning {
  const b = cl(battery);
  const low = b < LOW_BATTERY ? b / LOW_BATTERY : 1; // 0..1 inside the danger zone
  // Part 2B depth grading: deeper floors feel slightly darker, colder, and tighter without changing light counts.
  const dk = cl((Math.max(1, floor) - 1) / 11);
  const depthAmbMul = 1 - dk * 0.22;
  const depthAngleMul = 1 - dk * 0.08;
  return {
    ambBase: +((AMBIENT_BASE[biome ?? ""] ?? 4.5) * depthAmbMul).toFixed(3),
    intensityMul: b >= 0.5 ? 1 : 0.55 + 0.45 * (b / 0.5) ** 0.8,
    angleMul: (b >= 0.5 ? 1 : 0.7 + 0.3 * (b / 0.5)) * depthAngleMul,
    // hard falloff: 3.5 m when dead, easing up to 6 m at 30%, then free
    maxRange: b >= LOW_BATTERY ? Infinity : HARD_RANGE_MIN + (HARD_RANGE_AT_LOW - HARD_RANGE_MIN) * low * low,
    flicker: b >= 0.5 ? 0 : cl(1 - b / 0.5),
  };
}
/** Effective lamp reach (m) for an upgrade-derived base range. */
export const effectiveRange = (baseRange: number, biome: string | undefined, battery: number, floor = 1) => Math.min(baseRange, getLightTuning(biome, battery, floor).maxRange);
