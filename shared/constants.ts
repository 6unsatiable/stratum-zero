export const TICK_RATE = 20;
export const TICK_MS = 1000 / TICK_RATE;
export const CELL_SIZE = 4.0;
export const CEILING_HEIGHT = 3.6;
export const KEEPALIVE_MS = 25_000;
export const RECONNECT_GRACE_MS = 30_000;
export const INTERP_DELAY_MS = 100;
export const REALITY_CHECK_RANGE = 12;
export const REALITY_VERIFY_WINDOW_MS = 4000;
export const REALITY_VERIFY_LUCIDITY = 50;
export const MAX_LUCIDITY = 100;
export const collapseMsForFloor = (f: number) => Math.max(7, 9 - (f - 1) * 0.25) * 60_000;
export const pushMultiplier = (floor: number) => 1 + 0.2 * Math.floor(floor / 2);

export const BIOMES = ["timber_shafts", "seepage", "sub_basalt", "scribble_core"] as const;
export type Biome = (typeof BIOMES)[number];

export function biomeForFloor(floor: number): Biome {
  if (floor <= 2) return "timber_shafts";
  if (floor <= 4) return "seepage";
  if (floor <= 6) return "sub_basalt";
  return "scribble_core";
}

/** Even floors have the powered freight elevator checkpoint. */
export function hasFreightElevator(floor: number): boolean {
  return floor % 2 === 0;
}

export const ENEMY_STATS = {
  shadow_tall: { hp: 60, dmg: 20, speed: 1.8 },
  eye_cluster: { hp: 0, dmg: 0, speed: 0 },
  static_husk: { hp: 90, dmg: 22, speed: 2.6 },
  mimic: { hp: 75, dmg: 28, speed: 4.0 },
  whisperer: { hp: 0, dmg: 0, speed: 0 },
  grinning_man: { hp: 110, dmg: 30, speed: 3.4 },
  spiral_hound: { hp: 45, dmg: 14, speed: 5.4 },
  foreman: { hp: Infinity, dmg: 45, speed: 3.1 },
} as const;
