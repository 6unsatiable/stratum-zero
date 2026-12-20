/**
 * SOUL_PLAN S13: Biome landmarks (1 per biome) and 12 small environmental scene vignettes.
 * Pure, deterministic from (runSeed, floor) via shared/rng.ts (never Math.random).
 * Identical for every player on the floor; strictly non-solid (never alters levelGen or collision).
 * All copy follows the Tone Bible (grounded, uncanny, zero banned words).
 */
import { mulberry32 } from "./rng";
export type VignetteBiome = "timber_shafts" | "seepage" | "sub_basalt" | "scribble_core";

export interface BiomeLandmark {
  id: string;
  biome: VignetteBiome;
  title: string;
  line: string;
  accentHex: string;
}

export interface SceneVignette {
  id: string;
  title: string;
  line: string;
  accentHex: string;
  /** Optional subtle audio cue id (gated by Scares pref on client). */
  audioCue?: "creak" | "hum" | "drip" | "tick";
  /** True if the audio/motion detail softens on Scares Soft and mutes on Off. */
  scareSensitive?: boolean;
}

export const BIOME_LANDMARKS: readonly BiomeLandmark[] = [
  {
    id: "bell_frame",
    biome: "timber_shafts",
    title: "The Bell Frame",
    line: "An oak shift bell hung three times taller than the haul road. The rope still swings once a minute.",
    accentHex: "#d8a85c",
  },
  {
    id: "submerged_hoist",
    biome: "seepage",
    title: "The Submerged Hoist",
    line: "A brass winch half-sunk in black seepage. Clean oil rings the cable where nothing should be moving.",
    accentHex: "#6ec0c8",
  },
  {
    id: "choir_pillar",
    biome: "sub_basalt",
    title: "The Choir Pillar",
    line: "A fluted basalt column drilled with neat pipe holes. Drafts hum one steady fifth across the room.",
    accentHex: "#a8b4d4",
  },
  {
    id: "chalk_sundial",
    biome: "scribble_core",
    title: "The Chalk Sundial",
    line: "Concentric chalk arcs drawn across the slab around a nail with no shadow to cast.",
    accentHex: "#e8dfc8",
  },
];

export const SCENE_VIGNETTES: readonly SceneVignette[] = [
  { id: "five_bowls", title: "Five Bowls", line: "Five tin bowls on a crate. Only one still steams.", accentHex: "#d8b488" },
  { id: "tuesday_calendar", title: "Tuesday", line: "A wall calendar with Tuesday circled twelve times in red pencil.", accentHex: "#c96858" },
  { id: "locker_shut", title: "Locker 09", line: "Rusted locker chalked DO NOT OPEN. Warm along the hinges.", accentHex: "#b8825a", audioCue: "creak", scareSensitive: true },
  { id: "offhook_payphone", title: "Off-Hook Phone", line: "A rotary receiver dangling low. It hums your surname once, then static.", accentHex: "#9cc4a8", audioCue: "hum", scareSensitive: true },
  { id: "boots_in_line", title: "Three Pairs", line: "Three pairs of muddy boots lined heel-to-toe, facing the timber wall.", accentHex: "#9a8870" },
  { id: "lunch_thermos", title: "Lunch Tin", line: "An open tin with a folded napkin and a thermos cap set upside down.", accentHex: "#c8b47c" },
  { id: "stopped_watch", title: "Backward Watch", line: "A brass pocket watch hung on a nail, ticking calmly the wrong way.", accentHex: "#d8b860", audioCue: "tick" },
  { id: "lantern_circle", title: "Four Lanterns", line: "Four unlit lanterns placed at the compass points around an empty chair.", accentHex: "#c49a52" },
  { id: "chalk_tally", title: "Chalk Tally", line: "Thirty neat tally marks on the post. Someone scratched out number twenty-nine.", accentHex: "#e8e2d0" },
  { id: "folded_map", title: "Extra Floor", line: "A waterproof map with a fifth floor carefully pencilled between four and five.", accentHex: "#a8c4b0" },
  { id: "dry_bucket", title: "Seventh Second", line: "An iron bucket under a slow drip that pauses every seventh second.", accentHex: "#78a8b8", audioCue: "drip" },
  { id: "shift_bell", title: "Muffled Bell", line: "A cracked shift bell wrapped tight in burlap twine so it cannot ring.", accentHex: "#b89c68" },
];

export interface FloorVignettePlan {
  landmark: BiomeLandmark;
  vignettes: SceneVignette[];
}

/** Deterministically pick the biome's landmark and 2–3 distinct scene vignettes for (runSeed, floor, biome). */
export function pickVignettesForFloor(runSeed: number, floor: number, biome: VignetteBiome): FloorVignettePlan {
  const landmark = BIOME_LANDMARKS.find((l) => l.biome === biome) ?? BIOME_LANDMARKS[0]!;
  const rng = mulberry32((runSeed ^ Math.imul(Math.max(1, Math.round(floor)), 0x85ebca6b)) >>> 0);
  const count = 2 + (rng() > 0.45 ? 1 : 0);
  const pool = [...SCENE_VIGNETTES];
  const vignettes: SceneVignette[] = [];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = Math.floor(rng() * pool.length);
    vignettes.push(pool.splice(idx, 1)[0]!);
  }
  return { landmark, vignettes };
}
