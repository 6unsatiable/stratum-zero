import type { EnemyId } from "@stratum/shared";
import type { AnimKind } from "./monsterAnim";

/**
 * 3D monster pipeline, pure decisions (no three.js, no DOM): which entities get a mesh, which file, which clip. Unit-tested in monsterModelPlan.test.ts.
 * The mesh layer (monsterModels.ts) and EntityRenderer only call these; the sprite path stays the fallback for everything that is not chosen here.
 */

export type ModelId = EnemyId | "matron_static" | "alpha_spiral";
export const MODEL_IDS: readonly ModelId[] = ["static_husk", "matron_static", "mimic", "grinning_man", "spiral_hound", "alpha_spiral", "shadow_tall", "eye_cluster", "whisperer", "foreman", "occupant", "lamp_eater", "hollow_miner", "tessellate", "scrivener", "tick_heap", "weight", "shadowcaster", "surveyor"];

/** Max skinned meshes alive at once (the brief: nearest ~6; a skinned mesh is 1 draw call, so this is also the draw-call budget for monsters). */
export const MAX_MODELS = 6;
/** Meshes only inside this range; sprites beyond (enter / leave distances differ so a monster on the border does not swap every frame). */
export const MODEL_ENTER_M = 25, MODEL_LEAVE_M = 28;

/** The two apexes have their own meshes (Matron Static = apex husk, Alpha Spiral = apex hound); every other variant is the base mesh plus uniforms. */
export function modelIdFor(arch: EnemyId, el = 0): ModelId {
  if (el === 2 && arch === "static_husk") return "matron_static";
  if (el === 2 && arch === "spiral_hound") return "alpha_spiral";
  return arch;
}
/**
 * These came out of the lamp as flat pale shapes (a mannequin, a grey slab, a toy miner). They take little of it back, so they read as black
 * cut-outs with their eyes, faces and lamps lit.
 */
const BODY_LIGHT: Partial<Record<ModelId, number>> = {
  shadow_tall: 0.14, grinning_man: 0.4, hollow_miner: 0.4, scrivener: 0.4, shadowcaster: 0.45, eye_cluster: 0.3, tick_heap: 0.6, weight: 0.6, spiral_hound: 0.5, alpha_spiral: 0.5,
};
export const bodyLight = (id: ModelId) => BODY_LIGHT[id] ?? 1;
export const isApexModel = (id: ModelId) => id === "matron_static" || id === "alpha_spiral";

export interface ModelGate {
  /** Settings toggle (default on). */
  enabled: boolean;
  /** quality.level === "low" (phones): sprites unless forced with ?models=1. */
  lowTier: boolean;
  /** 0 full, 1 soft, 2 off (see prefs ScareLevel). */
  scare: number;
  reducedFlicker?: boolean;
}
/**
 * May this archetype use a mesh right now? Scares Off keeps every monster on the sprite look; Soft and Reduce-flicker keep the Occupant
 * on its sprite (the jolt is the most intense effect, brief section 5).
 */
export function modelAllowed(g: ModelGate, arch: EnemyId): boolean {
  if (!g.enabled || g.lowTier || g.scare >= 2) return false;
  if (arch === "occupant" && (g.scare >= 1 || g.reducedFlicker)) return false;
  return true;
}

export interface ModelCand { id: string; dist: number; boss?: boolean; had?: boolean }
/**
 * Nearest `max` candidates inside the range get a mesh; the boss always does when it is in range. Candidates that already have a mesh keep it out to
 * MODEL_LEAVE_M (hysteresis). Returns the ids that should be meshes this frame.
 */
export function pickModelEntities(cands: readonly ModelCand[], max = MAX_MODELS): Set<string> {
  const ok = cands.filter((c) => c.dist <= (c.had ? MODEL_LEAVE_M : MODEL_ENTER_M));
  ok.sort((a, b) => (a.boss === b.boss ? 0 : a.boss ? -1 : 1) || a.dist - b.dist);
  return new Set(ok.slice(0, max).map((c) => c.id));
}

export const LOOP_CLIPS: ReadonlySet<string> = new Set(["idle", "walk", "run", "stare", "spider_idle", "ceiling", "folded", "chain", "walk_with", "write_wall", "plumb_swing", "seethe", "latched", "ceiling_sag", "pin", "crawl", "project", "rush"]);
export const isLoopClip = (name: string) => LOOP_CLIPS.has(name);

export interface ClipChoice { clip: string; /** playback rate for looping clips (stalk is a slowed walk) */ rate: number }
/**
 * Server anim kind -> clip name for this model (brief section 4 vocabulary). `has` says which clips the file really contains, so a missing
 * clip degrades to a sensible neighbour instead of T-posing. Returns null only when the file has no usable clip at all.
 */
export function clipFor(kind: AnimKind, id: ModelId, has: (clip: string) => boolean): ClipChoice | null {
  const pick = (rate: number, ...names: string[]): ClipChoice | null => { for (const n of names) if (has(n)) return { clip: n, rate }; return null; };
  const mimic = id === "mimic";
  switch (kind) {
    case "tell": return id === "tick_heap" ? pick(1, "rear", "tell", "idle") : pick(1, "tell", "idle");
    case "strike": return id === "surveyor" ? pick(1, "thrust", "strike", "idle") : pick(1, "strike", "tell", "idle");
    case "stagger": case "knocked": return pick(1, "stagger", "idle");
    case "banish": return pick(1, "stagger", "retreat", "idle");
    case "emerge": return pick(1, "emerge", "idle");
    case "retreat": return pick(1, "retreat", "emerge", "idle");
    case "jolt": return pick(1, "jolt", "strike", "idle");
    case "drop": return pick(1, "drop", "walk", "idle");
    case "ceiling": return pick(1, "ceiling", "spider_idle", "walk", "idle");
    case "howl": return pick(1, "howl", "roar", "tell", "idle");
    case "peek": return pick(1, "peek", "idle");
    case "stare": return pick(1, "stare", "idle");
    case "stalk": return pick(0.65, "walk", "idle");
    case "flee": return pick(1, "run", "walk", "idle");
    case "rush": return pick(1, "rush", "run", "walk", "idle");
    case "snuff": case "recoil_light": case "walk_with": case "seethe": case "leap": case "latched": case "ceiling_sag": case "pin": case "roll_off": case "crawl": case "project": case "lens_break": case "align": case "plumb_swing":
      return pick(1, kind, "idle", "walk");
    case "walk": return mimic ? pick(1, "walk", "spider_idle", "idle") : pick(1, "walk", "idle");
    case "lurk": return id === "occupant" ? pick(1, "folded", "idle") : pick(1, "idle", "walk");
    case "folded": return pick(1, "folded", "idle");
    case "unfold": return pick(1, "unfold", "idle");
    case "mirror_L": return pick(1, "mirror_step_L", "walk", "idle");
    case "mirror_R": return pick(1, "mirror_step_R", "walk", "idle");
    case "write_wall": return pick(1, "write_wall", "walk", "idle");
    case "flinch_light": return pick(1, "flinch_light", "stagger", "idle");
    case "grin": if (has("freeze")) return { clip: "freeze", rate: 1 }; return pick(1, "idle", "walk");
    case "sniff": case "idle": default:
      return mimic ? pick(1, "spider_idle", "idle", "walk") : pick(1, "idle", "walk");
  }
}

/** Whisperer marks: one node visible at a time (the three share one origin). */
export const WHISPER_MARKS = ["mark_tally", "mark_x", "mark_scatter"] as const;
export function whisperMarkAt(timeSec: number, seed = 0, period = 1.6): number {
  return (Math.floor(timeSec / period) + (seed | 0)) % WHISPER_MARKS.length;
}
