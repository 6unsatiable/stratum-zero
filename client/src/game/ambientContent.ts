import type { Biome } from "@stratum/shared";
import type { ThemeId } from "../audio/music";

/**
 * Data tables for new floor content:
 *  1) AMBIENT_EVENTS: biome/theme-keyed atmospheric micro-events (pure data; respects Scares pref & split-reality rules).
 *  2) PROP_PROPOSALS: extra static/batched prop specs per biome & room variant (0 extra draw calls when merged in meshBuilder).
 *  3) ROOM_VARIANT_PROPOSALS: candidate new room variants for coordination before editing shared/features.ts.
 */

export type AmbientSoundCue =
  | "drip" | "creak" | "thud" | "zap" | "whisper" | "knock" | "chain" | "draft" | "plop" | "ballast" | "bell" | "scratch";

export interface AmbientEventDef {
  id: string;
  biomes: readonly Biome[];
  /** Empty means any floor theme in the listed biomes. */
  themes: readonly ThemeId[];
  minFloor: number;
  /** Maximum player lucidity for this cue to trigger (100 = always eligible). */
  maxLucidity: number;
  /** Relative selection weight within matching events. */
  weight: number;
  cooldownSec: number;
  /** Accessible caption text shown when captions are enabled. */
  caption: string;
  sound: AmbientSoundCue;
  /** Optional subtle client cosmetic cue (no gameplay/collision change). */
  visual?: "dust_sift" | "lamp_dip" | "chalk_dust" | "water_ripple" | "spark_pop";
  /** True when safe under Scares=Off (purely environmental, never a jump/hallucination cue). */
  scareSafe: boolean;
}

export const AMBIENT_EVENTS: readonly AmbientEventDef[] = [
  {
    id: "timber_strut_settle",
    biomes: ["timber_shafts"],
    themes: [],
    minFloor: 1,
    maxLucidity: 100,
    weight: 4,
    cooldownSec: 28,
    caption: "timber beam groans overhead",
    sound: "creak",
    visual: "dust_sift",
    scareSafe: true,
  },
  {
    id: "coal_seam_trickle",
    biomes: ["timber_shafts", "seepage"],
    themes: [],
    minFloor: 1,
    maxLucidity: 100,
    weight: 3,
    cooldownSec: 34,
    caption: "loose gravel trickles in the dark",
    sound: "thud",
    visual: "dust_sift",
    scareSafe: true,
  },
  {
    id: "shaft_updraft",
    biomes: ["timber_shafts"],
    themes: ["rust_gallery", "bone_cellar"],
    minFloor: 1,
    maxLucidity: 100,
    weight: 3,
    cooldownSec: 38,
    caption: "cold draft whistles down the drift",
    sound: "draft",
    scareSafe: true,
  },
  {
    id: "seepage_cavern_plop",
    biomes: ["seepage"],
    themes: [],
    minFloor: 3,
    maxLucidity: 100,
    weight: 5,
    cooldownSec: 20,
    caption: "deep drop echoes in standing water",
    sound: "plop",
    visual: "water_ripple",
    scareSafe: true,
  },
  {
    id: "pipe_hammer",
    biomes: ["seepage", "sub_basalt"],
    themes: ["flooded_shaft", "rust_gallery"],
    minFloor: 3,
    maxLucidity: 100,
    weight: 3,
    cooldownSec: 42,
    caption: "distant pipe shudders under pressure",
    sound: "knock",
    scareSafe: true,
  },
  {
    id: "basalt_ballast_stutter",
    biomes: ["sub_basalt"],
    themes: [],
    minFloor: 5,
    maxLucidity: 100,
    weight: 4,
    cooldownSec: 26,
    caption: "fluorescent ballast buzzes and dies",
    sound: "ballast",
    visual: "lamp_dip",
    scareSafe: true,
  },
  {
    id: "conduit_arc",
    biomes: ["sub_basalt"],
    themes: ["static_hall", "rust_gallery"],
    minFloor: 5,
    maxLucidity: 100,
    weight: 3,
    cooldownSec: 35,
    caption: "sharp electrical snap from a wall conduit",
    sound: "zap",
    visual: "spark_pop",
    scareSafe: true,
  },
  {
    id: "scribble_slate_scrape",
    biomes: ["scribble_core"],
    themes: [],
    minFloor: 7,
    maxLucidity: 85,
    weight: 4,
    cooldownSec: 24,
    caption: "dry chalk scrapes across stone nearby",
    sound: "scratch",
    visual: "chalk_dust",
    scareSafe: false,
  },
  {
    id: "distant_shift_bell",
    biomes: ["timber_shafts", "sub_basalt", "scribble_core"],
    themes: ["foremans_rest"],
    minFloor: 4,
    maxLucidity: 100,
    weight: 2,
    cooldownSec: 55,
    caption: "far-off iron shift bell tolls once",
    sound: "bell",
    scareSafe: true,
  },
  {
    id: "chain_settle_below",
    biomes: ["seepage", "sub_basalt", "scribble_core"],
    themes: ["rust_gallery", "foremans_rest"],
    minFloor: 4,
    maxLucidity: 75,
    weight: 2,
    cooldownSec: 48,
    caption: "heavy links drag on a lower drift",
    sound: "chain",
    scareSafe: false,
  },
  {
    id: "crimson_sub_thump",
    biomes: ["seepage", "sub_basalt", "scribble_core"],
    themes: ["crimson_vein"],
    minFloor: 3,
    maxLucidity: 90,
    weight: 3,
    cooldownSec: 30,
    caption: "slow rhythmic thump vibrates through the floor",
    sound: "thud",
    scareSafe: true,
  },
  {
    id: "low_lucidity_rollcall",
    biomes: ["timber_shafts", "seepage", "sub_basalt", "scribble_core"],
    themes: [],
    minFloor: 2,
    maxLucidity: 50,
    weight: 3,
    cooldownSec: 40,
    caption: "someone whispers a name behind the wall",
    sound: "whisper",
    visual: "chalk_dust",
    scareSafe: false,
  },
];

/** Filter ambient events eligible for the current floor, biome, theme, lucidity, and scare preference. */
export function eligibleAmbientEvents(opts: {
  biome: Biome;
  theme?: ThemeId | "";
  floor: number;
  lucidity: number;
  scareOff?: boolean;
}): AmbientEventDef[] {
  return AMBIENT_EVENTS.filter((e) => {
    if (opts.floor < e.minFloor) return false;
    if (opts.lucidity > e.maxLucidity) return false;
    if (opts.scareOff && !e.scareSafe) return false;
    if (!e.biomes.includes(opts.biome)) return false;
    if (e.themes.length > 0 && (!opts.theme || !e.themes.includes(opts.theme))) return false;
    return true;
  });
}

export interface PropProposal {
  id: string;
  placement: Biome | "machine_shop" | "pump_room" | "shrine" | "collapsed_hall" | "alcove";
  title: string;
  silhouette: string;
  materials: readonly string[];
  /** Visuals must match logic: walkable props stay flush/wall-mounted/overhead so they never falsely look solid. */
  collisionRule: "wall_mounted" | "overhead" | "corner_decor" | "flush_floor";
  notes: string;
}

/**
 * Extra prop ideas batched into existing meshBuilder / FeatureVisuals material buckets (0 extra draw calls).
 * Every prop obeys the readability rule: nothing walkable looks like an impassable block.
 */
export const PROP_PROPOSALS: readonly PropProposal[] = [
  {
    id: "derailed_minecart",
    placement: "timber_shafts",
    title: "Tilted Ore Cart",
    silhouette: "Low rusted iron hopper tipped beside rail dead-ends with spilled coal chunks",
    materials: ["rust", "dark", "coal"],
    collisionRule: "corner_decor",
    notes: "Place strictly in alcove or loot-room corners (never in 1-cell corridor choke points).",
  },
  {
    id: "hanging_canary_cage",
    placement: "timber_shafts",
    title: "Empty Canary Cage",
    silhouette: "Small bent wire-frame lantern cage dangling from corridor timber crossbeams",
    materials: ["rust", "dark"],
    collisionRule: "overhead",
    notes: "Hangs at y=2.5..3.2 near timber frames; adds unmistakable mining silhouette overhead.",
  },
  {
    id: "drain_grate",
    placement: "seepage",
    title: "Sump Drain Grate",
    silhouette: "Flush iron floor grating set over black pit recess in dry seepage junctions",
    materials: ["rust", "pit"],
    collisionRule: "flush_floor",
    notes: "0.02m flush plate so players walk smoothly over it; visually explains drainage.",
  },
  {
    id: "pressure_manifold",
    placement: "pump_room",
    title: "Wall Pressure Gauges",
    silhouette: "Cluster of 3 dial gauges + vertical riser pipes bolted to pump-room walls",
    materials: ["rust", "dark", "lampWarm"],
    collisionRule: "wall_mounted",
    notes: "Mounts 0.12m proud of wall face; breaks up flat concrete/rock room perimeters.",
  },
  {
    id: "cable_spool",
    placement: "sub_basalt",
    title: "High-Voltage Cable Reel",
    silhouette: "Wooden flange drum wound with dark copper cable tucked in basalt alcoves",
    materials: ["timber", "copper", "dark"],
    collisionRule: "corner_decor",
    notes: "Adds cylindrical silhouette variety among rectangular concrete bunkers and crates.",
  },
  {
    id: "bulkhead_frame",
    placement: "sub_basalt",
    title: "Riveted Bulkhead Arch",
    silhouette: "Heavy chamfered steel doorway arch framing transitions into loot rooms",
    materials: ["dark", "hazard"],
    collisionRule: "wall_mounted",
    notes: "Hugs corridor edges (0.2m inset) and ceiling; visually telegraphs room entrances.",
  },
  {
    id: "chalk_lectern",
    placement: "shrine",
    title: "Tally Slate Pedestal",
    silhouette: "Low tilted coal slab covered in chalk marks at the edge of the shrine circle",
    materials: ["coal", "chalk"],
    collisionRule: "corner_decor",
    notes: "Gives chalk shrines a focal landmark besides candles.",
  },
  {
    id: "hanging_tally_slates",
    placement: "scribble_core",
    title: "Suspended Tally Slates",
    silhouette: "Cluster of thin graphite tablets dangling on wire from ceiling beams at varying heights",
    materials: ["coal", "chalk", "dark"],
    collisionRule: "overhead",
    notes: "Hangs above eye height (y=2.4..3.5) so navigation stays unobstructed.",
  },
];

export interface RoomVariantProposal {
  id: string;
  displayName: string;
  biomes: readonly Biome[];
  minFloor: number;
  hook: string;
  props: readonly string[];
}

/** Candidate room variants for shared/features.ts (awaiting coordination via docs/WORK_CLAIMS.md). */
export const ROOM_VARIANT_PROPOSALS: readonly RoomVariantProposal[] = [
  {
    id: "assay_office",
    displayName: "Assay Office",
    biomes: ["timber_shafts", "sub_basalt"],
    minFloor: 2,
    hook: "Higher chance of Mine Logs and ore chunks; timber sample shelves + balance bench.",
    props: ["sample_rack", "assay_bench", "pinned_survey_map"],
  },
  {
    id: "locker_bay",
    displayName: "Locker Bay",
    biomes: ["sub_basalt", "seepage"],
    minFloor: 3,
    hook: "Row of industrial miner lockers (synergises with Occupant dens — extra decoy lockers).",
    props: ["locker_bank", "bench_slat", "tin_helmets"],
  },
];
