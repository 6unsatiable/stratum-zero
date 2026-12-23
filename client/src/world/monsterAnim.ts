import type { EnemyId } from "@stratum/shared";

/**
 * Monster pose layer (P7). Pure, deterministic curves (`poseFor`, `mutationLook`, `canonAnim`) that EntityRenderer multiplies onto the
 * existing billboards, plus a few lazy 2D-canvas pose-frame builders (DOM only touched inside those functions, so the pure part runs under tsx).
 *
 * Server anim vocabulary (enemies spec 5.1): idle walk stalk peek tell strike stagger howl emerge ceiling drop retreat jolt spider flee ...
 * Legacy names are aliased. Unknown names fall back to walk / idle so a newer server can never break an older client.
 *
 * Wire facts used here: `mu` = bitmask (bit = mutation idx), `el` = 1 elite / 2 apex, `tl` = ms of tell remaining (0..2000).
 */

export type AnimKind =
  | "idle" | "walk" | "stalk" | "peek" | "tell" | "strike" | "stagger" | "howl" | "emerge" | "ceiling" | "drop" | "retreat" | "jolt" | "knocked" | "banish"
  | "flee" | "rush" | "stare" | "grin" | "sniff" | "lurk"
  // wave 2 (Tessellate / Scrivener model clips; sprites treat them as idle/walk)
  | "folded" | "unfold" | "mirror_L" | "mirror_R" | "write_wall" | "flinch_light"
  // wave 1 and 3 special clips
  | "snuff" | "recoil_light" | "walk_with" | "seethe" | "leap" | "latched" | "ceiling_sag" | "pin" | "roll_off" | "crawl" | "project" | "lens_break" | "align" | "plumb_swing";

/** Pose canvas families. `base` = normal frames. `death` is only shown on ghost sprites. */
export type FrameSet = "base" | "tell" | "strike" | "stagger" | "death";

export interface Pose {
  /** multipliers on the existing width / height */
  sx: number; sy: number;
  /** radians added to roll */
  rz: number;
  /** metres along the camera-right axis / vertical offset */
  ox: number; oy: number;
  /** metres toward the camera */
  toCam: number;
  /** 0..1 red wash (colour multiply) and 0..1 white flash (emissive) */
  tint: number; flash: number;
  /** additive offset on the sprite shader's highlight glow */
  glow: number;
  frameSet: FrameSet;
  /** multiplier on the frame stepping rate; 0 freezes the animation (hollow while watched) */
  fpsK: number;
  /** 0..1 stipple-fade opacity (1 = solid) */
  alpha: number;
  /** multiplier on the per-step random jitter (0 = dead still) */
  jit: number;
  /** multiplier on eye glint opacity (emerge keeps eyes dark until 70%) */
  glintK: number;
  /** mirror vertically (ceiling crawl); the sprite then hangs from its anchor */
  flipY: boolean;
  /** 0..1 drop progress (client eases the sprite from the ceiling to the floor); -1 when not dropping */
  fall: number;
  /** when >= 0 show exactly this source frame (hit-stops, hollow freeze) */
  hold: number;
  /** death-ghost frame index 0..3 (only with frameSet "death") */
  deathFrame: number;
}

export interface PoseCtx {
  /** seconds, free-running (walk bob / breathing phase) */
  time?: number;
  /** local camera gaze is within 30 degrees of this monster (hollow freezes) */
  watched?: boolean;
  /** lateral sign for peek (-1 left / +1 right of the camera view) */
  side?: 1 | -1;
}

// ───────────────────────── mutations ─────────────────────────
/** Mutation idx = bit index (shared evolution table, enemies spec 3.3). Reserved ids stay reserved so the wire never changes. */
export const MUT = { slag: 1, howler: 2, lampwise: 3, flanker: 4, sniffer: 5, ashen: 6, patient: 7, ceilingborn: 8, hollow: 9, gaunt: 10, fluent: 11 } as const;
export const mutHas = (mu: number | undefined, idx: number) => !!mu && idx >= 0 && idx <= 30 && ((mu >>> idx) & 1) === 1;

export interface MutationLook {
  /** colour multiply (1,1,1 = none) */
  tint: [number, number, number];
  /** added to the glow uniform */
  glow: number;
  /** haze colour and strength multiplier */
  haze: [number, number, number]; hazeK: number;
  /** silhouette tweaks */
  sx: number; sy: number; size: number;
  /** extra decor sprites: ember seam (slag) / floor mark (elite 1, apex 2) */
  ember: boolean;
  /** graphite smoke trail (ashen) */
  ash: boolean;
  /** eye glints never blink (lampwise) / are dimmed (hollow) / scaled and recoloured (elite, apex) */
  noBlink: boolean; eyeDim: number; eyeScale: number; eyeColor: number | null;
  /** multiplier on step jitter (patient: silent, no sway) */
  jit: number;
}
const WHITE: [number, number, number] = [1, 1, 1];
const HAZE0: [number, number, number] = [0.66, 0.69, 0.75];

/** Cheap and allocation-light: result objects are cached by (mu, el). */
const lookCache = new Map<number, MutationLook>();
export function mutationLook(mu: number | undefined, el: number | undefined): MutationLook {
  const m = mu ?? 0, e = el === 2 ? 2 : el === 1 ? 1 : 0;
  const key = m * 4 + e;
  const hit = lookCache.get(key); if (hit) return hit;
  const L: MutationLook = { tint: [1, 1, 1], glow: 0, haze: HAZE0, hazeK: 1, sx: 1, sy: 1, size: 1, ember: false, ash: false, noBlink: false, eyeDim: 1, eyeScale: 1, eyeColor: null, jit: 1 };
  const mul = (t: [number, number, number]) => { L.tint = [L.tint[0] * t[0], L.tint[1] * t[1], L.tint[2] * t[2]]; };
  if (mutHas(m, MUT.slag)) { mul([1, 0.75, 0.6]); L.glow += 0.4; L.haze = [1, 0.55, 0.3]; L.hazeK = 1.5; L.ember = true; }
  if (mutHas(m, MUT.howler)) { L.sy *= 1.05; L.glow += 0.1; }
  if (mutHas(m, MUT.lampwise)) { L.noBlink = true; L.eyeScale *= 1.15; }
  if (mutHas(m, MUT.flanker)) { mul([0.88, 0.94, 1]); L.haze = [0.55, 0.75, 0.95]; }
  if (mutHas(m, MUT.sniffer)) { L.sx *= 1.04; }
  if (mutHas(m, MUT.ashen)) { mul([0.55, 0.55, 0.57]); L.ash = true; L.haze = [0.4, 0.4, 0.43]; L.sx *= 0.96; }
  if (mutHas(m, MUT.patient)) { L.jit *= 0.3; L.haze = [0.5, 0.58, 0.55]; }
  if (mutHas(m, MUT.hollow)) { mul([0.86, 0.9, 0.96]); L.eyeDim = 0.25; L.glow += 0.15; }
  if (mutHas(m, MUT.gaunt)) { L.sx *= 0.8; L.sy *= 1.08; }
  if (mutHas(m, MUT.fluent)) { mul([0.93, 1, 0.93]); L.glow += 0.1; L.jit *= 0.6; }
  if (e === 1) { L.size = 1.15; L.glow += 0.3; L.eyeScale *= 1.25; L.eyeColor = 0xff3a2a; L.haze = [0.9, 0.5, 0.4]; L.hazeK *= 1.3; }
  if (e === 2) { L.size = 1.4; L.glow += 0.6; L.eyeScale *= 1.5; L.eyeColor = 0xff2010; L.haze = [1, 0.3, 0.25]; L.hazeK *= 1.8; }
  lookCache.set(key, L);
  return L;
}

// ───────────────────────── anim vocabulary ─────────────────────────
const ALIAS: Record<string, AnimKind> = {
  idle: "idle", walk: "walk", mimic_walk: "walk", spider: "walk", skitter: "walk", broken: "walk",
  stalk: "stalk", lurk: "lurk", peek: "peek",
  tell: "tell", attack_tell: "tell", inhale: "tell", unmask: "tell", snuff: "strike", recoil_light: "stagger", walk_with: "walk",
  strike: "strike", attack: "strike", lunge: "strike",
  stagger: "stagger", recoil: "stagger", knocked: "knocked", banish: "banish",
  howl: "howl", roar: "howl",
  emerge: "emerge", ceiling: "ceiling", drop: "drop", retreat: "retreat", jolt: "jolt",
  twitch: "idle", flee: "flee", rush: "rush", stare: "stare", grin: "grin", sniff: "sniff",
  folded: "folded", unfold: "unfold", mirror_step_L: "mirror_L", mirror_step_R: "mirror_R",
  write_wall: "write_wall", write_floor: "tell", flinch_light: "flinch_light",
  aim: "tell",
  seethe: "seethe", leap: "leap", latched: "latched", ceiling_sag: "ceiling_sag", pin: "pin", roll_off: "roll_off", crawl: "crawl", project: "project", lens_break: "lens_break", align: "align", plumb_swing: "plumb_swing",
};
export function canonAnim(anim: string | undefined, staggered?: boolean): AnimKind {
  if (!anim) return staggered ? "stagger" : "walk";
  return ALIAS[anim] ?? "walk";
}
/** Default phase lengths (ms) used when the snapshot carries no `tl`. */
export function defaultDurMs(k: AnimKind, arch?: EnemyId): number {
  switch (k) {
    case "tell": return arch === "spiral_hound" ? 260 : arch === "foreman" ? 700 : 520;
    case "strike": return arch === "surveyor" ? 600 : 200; // the rod thrust is a whole clip
    case "stagger": return 450;
    case "howl": return 1200;
    case "emerge": return 900;
    case "drop": return 350;
    case "unfold": return 900;
    case "snuff": return 400;
    case "recoil_light": case "flinch_light": return 600;
    case "leap": return 500;
    case "roll_off": return 900;
    case "lens_break": return 700;
    case "align": return 1000;
    case "retreat": return 1400;
    case "banish": return 500;
    case "knocked": return 4000;
    case "jolt": return 350;
    case "peek": return 1800;
    default: return 1000;
  }
}
/** Does this anim make the monster read as "attacking" (alert glints, strike windows)? */
export const isThreatAnim = (k: AnimKind) => k === "tell" || k === "strike" || k === "howl" || k === "jolt";

// ───────────────────────── curves ─────────────────────────
const cl = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const easeOut = (k: number) => 1 - (1 - k) * (1 - k);
const easeIn = (k: number) => k * k;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function blank(): Pose {
  return { sx: 1, sy: 1, rz: 0, ox: 0, oy: 0, toCam: 0, tint: 0, flash: 0, glow: 0, frameSet: "base", fpsK: 1, alpha: 1, jit: 1, glintK: 1, flipY: false, fall: -1, hold: -1, deathFrame: 0 };
}

interface TellShape { sy: number; sx: number; rz: number; oy: number }
/** Wind-up silhouettes per archetype: husk rears, hound coils, grinner splits wide, mimic flattens, shadow stretches. */
const TELL: Partial<Record<EnemyId, TellShape>> = {
  static_husk: { sy: 0.82, sx: 1.14, rz: -0.07, oy: 0 },
  spiral_hound: { sy: 0.66, sx: 1.22, rz: 0.04, oy: -0.04 },
  grinning_man: { sy: 0.9, sx: 1.2, rz: 0.05, oy: 0 },
  mimic: { sy: 0.7, sx: 1.28, rz: 0, oy: -0.03 },
  shadow_tall: { sy: 1.1, sx: 0.86, rz: 0, oy: 0 },
  foreman: { sy: 0.92, sx: 1.1, rz: -0.04, oy: 0 },
  occupant: { sy: 1, sx: 1, rz: 0, oy: 0 },
};
const TELL_DEFAULT: TellShape = { sy: 0.82, sx: 1.14, rz: -0.07, oy: 0 };
const HUMANOID = new Set<EnemyId>(["static_husk", "grinning_man", "foreman", "shadow_tall"]);

/**
 * Pose for `anim` at `tMs` into a phase of `durMs`. All fields are dimension-free multipliers / small offsets so the existing jitter, shiver
 * and distance scaling keep working on top. Deterministic: same inputs, same pose (micro-shake is sine based, never random).
 */
export function poseFor(anim: string | undefined, tMs: number, durMs: number, arch: EnemyId, mu = 0, el = 0, ctx: PoseCtx = {}, staggered = false): Pose {
  const kind = canonAnim(anim, staggered);
  const p = blank();
  const t = Math.max(0, tMs), d = Math.max(1, durMs), time = ctx.time ?? 0, ts = t / 1000;
  const k = cl(t / d);
  switch (kind) {
    case "idle": case "walk": {
      if (HUMANOID.has(arch) && arch !== "shadow_tall") { p.oy = Math.abs(Math.sin(time * 5.2)) * 0.028; p.rz = Math.sin(time * 2.6) * 0.022; }
      else if (arch === "spiral_hound") { p.oy = Math.abs(Math.sin(time * 9)) * 0.018; p.sx = 1 + Math.sin(time * 9) * 0.02; }
      else if (arch === "mimic") { p.sy = 1 + Math.sin(time * 7) * 0.025; }
      if (kind === "idle") { p.sy *= 1 + Math.sin(time * 1.7) * 0.012; p.oy = 0; p.rz *= 0.3; }
      break; }
    case "stalk": {
      p.sy = 0.86; p.sx = 1.06; p.oy = -0.04; p.fpsK = 0.7; p.glow = 0.4; p.jit = 0.8;
      if (arch === "spiral_hound") { p.sy = 0.72; p.sx = 1.12; p.oy = -0.03; p.rz = 0.03; }
      else if (arch === "mimic") { p.sy = 0.8; p.sx = 1.12; }
      else if (arch === "grinning_man") { p.sy = 0.9; p.rz = 0.045; p.glow = 0.6; }
      p.oy += Math.sin(time * 2.2) * 0.012;
      break; }
    case "lurk": { p.sy = 0.94; p.fpsK = 0.6; p.jit = 0.6; p.glow = 0.25; p.rz = Math.sin(time * 0.9) * 0.02; break; }
    case "stare": { p.sy = 1 + Math.sin(time * 1.1) * 0.012; p.glow = 0.7; p.jit = 0.25; p.fpsK = 0.45; p.glintK = 1; break; }
    case "grin": { p.glow = 0.5; p.sx = 1 + Math.sin(time * 3) * 0.03; p.sy = 1.02; p.fpsK = 0.9; break; }
    case "sniff": {
      p.oy = -0.03; p.sy = 0.88; p.rz = 0.06; p.fpsK = 0.8; p.jit = 1.1;
      if (mutHas(mu, MUT.sniffer)) { p.sy = 0.8; p.rz = 0.1; p.oy = -0.05; p.fpsK = 0.65; }
      p.rz += Math.sin(time * 6) * 0.025;
      break; }
    case "flee": { p.fpsK = 1.6; p.rz = 0.05; p.sy = 0.96; p.jit = 1.2; break; }
    case "rush": { p.fpsK = 1.6; p.rz = -0.08; p.sy = 0.95; p.sx = 1.05; p.glow = 0.5; p.jit = 1.3; p.toCam = 0.05; break; }
    case "tell": {
      const s = TELL[arch] ?? TELL_DEFAULT, e = easeIn(k);
      p.sy = lerp(1, s.sy, e); p.sx = lerp(1, s.sx, e); p.rz = s.rz * e; p.oy = s.oy * e;
      p.tint = 0.5 * e; p.glow = 0.8 * e; p.frameSet = "tell"; p.fpsK = 1 + e * 0.6;
      const shake = 0.015 * e * Math.sin(ts * Math.PI * 2 * 40); p.rz += shake; p.ox = shake * 0.8; p.jit = 1 + e;
      break; }
    case "strike": {
      if (t < 80) { const e = easeOut(t / 80); p.sy = lerp(1, 1.28, e); p.sx = lerp(1, 0.88, e); p.toCam = 0.45 * e; p.frameSet = "strike"; p.flash = 0.18 * (1 - e); }
      else { const e = easeOut(cl((t - 80) / 120)); p.sy = lerp(1.28, 1.04, e); p.sx = lerp(0.88, 1, e); p.toCam = lerp(0.45, 0.22, e); p.frameSet = t < 140 ? "strike" : "base"; }
      p.glow = 0.9; p.tint = 0.25; p.jit = 1.6; p.fpsK = 1.4;
      break; }
    case "stagger": {
      const decay = Math.max(0, 1 - t / d);
      p.rz = Math.sin(ts * 38) * 0.2 * decay; p.sy = 0.9; p.sx = 1.04; p.flash = Math.max(0, 1 - t / 90);
      p.fpsK = 1.6; p.frameSet = "stagger"; p.jit = 2; p.ox = Math.sin(ts * 53) * 0.03 * decay;
      break; }
    case "knocked": {
      // slammed to the floor, then lies heaving until the server has him roar back up
      const e = easeIn(cl(t / 250));
      p.sy = lerp(1, 0.42, e) + Math.sin(time * 3) * 0.02 * e; p.sx = lerp(1, 1.25, e); p.rz = 0.22 * e; p.frameSet = "stagger";
      p.flash = Math.max(0, 0.8 - t / 250); p.jit = t < 400 ? 2.5 : 0.6; p.fpsK = 0.3; p.glow = 0; p.glintK = 0.3;
      break; }
    case "banish": {
      const e = easeIn(k);
      p.sy = lerp(1, 2.2, e); p.sx = lerp(1, 0.08, e); p.alpha = 1 - e * e; p.flash = Math.max(0, 1 - t / 160); p.jit = 3; p.fpsK = 0; p.hold = 2;
      break; }
    case "howl": {
      const e = easeOut(cl(t / 350));
      p.sy = 1 + 0.15 * e; p.sx = 1 - 0.04 * e; p.rz = -0.2 * e; p.oy = 0.05 * e; p.glow = 1.2 * e; p.jit = 2;
      p.ox = 0.012 * Math.sin(ts * 120) * e; p.fpsK = 1.2;
      break; }
    case "emerge": {
      const e = easeOut(k);
      p.sy = lerp(0.05, 1, e); p.sx = lerp(0.85, 1, e); p.oy = -1.4 * (1 - e); p.glintK = cl((k - 0.7) / 0.3); p.fpsK = 1.2; p.jit = lerp(2, 1, k);
      p.glow = (1 - e) * 0.3;
      break; }
    case "peek": {
      const side = ctx.side ?? 1;
      p.ox = 0.45 * side * easeOut(cl(t / 220)); p.sx = 0.6; p.rz = 0.1 * side; p.alpha = 0.6; p.fpsK = 0.5; p.jit = 0.5; p.glow = 0.7;
      break; }
    case "ceiling": {
      p.flipY = true; p.fpsK = 1.4; p.oy = Math.sin(time * 4) * 0.05; p.jit = 1.2; p.glow = 0.4;
      break; }
    case "drop": {
      const e = easeIn(k);
      p.fall = e; p.sy = 1.3; p.flipY = k < 0.6; p.fpsK = 1.5; p.glow = 0.9; p.tint = 0.3; p.jit = 1.5;
      break; }
    case "retreat": {
      const fade = cl(t / 600), e = easeIn(fade);
      p.alpha = 1 - e; p.sy = lerp(1, 0.6, e); p.oy = -0.5 * e; p.fpsK = 0.8; p.jit = 0.6;
      if (arch === "occupant") { p.hold = t < 300 ? 2 : t < 600 ? 1 : 0; }
      break; }
    case "jolt": {
      // hit-stop on the lunge frame for 80 ms, then the long reach. Scale is tripled toward the camera for the 1.6x jump scare.
      const e = easeOut(cl(t / 120));
      p.sx = lerp(1, 1.6, e); p.sy = lerp(1, 1.6, e); p.toCam = 0.7 * e; p.hold = t < 200 ? 3 : 4; p.jit = t < 80 ? 0 : 2.2; p.glow = 0.2;
      p.flash = t < 60 ? 0.35 : 0; p.fpsK = 0;
      break; }
  }
  // the Occupant only ever shows the folded pair of frames outside jolt / retreat (it is hidden server-side until it fires)
  if (arch === "occupant" && kind !== "jolt" && kind !== "retreat") p.hold = Math.floor(time * 2) % 2;
  applyMutationPose(p, kind, mu, ctx);
  if (el === 2 && kind !== "retreat") p.glow += 0.2;
  return p;
}

function applyMutationPose(p: Pose, kind: AnimKind, mu: number, ctx: PoseCtx) {
  if (!mu) return;
  const calm = kind === "idle" || kind === "walk" || kind === "stalk" || kind === "lurk" || kind === "stare";
  if (mutHas(mu, MUT.patient)) { p.jit *= 0.3; if (calm) p.fpsK *= 0.75; }
  if (mutHas(mu, MUT.howler) && calm) { p.rz -= 0.03; p.oy += 0.02; }
  if (mutHas(mu, MUT.slag)) { p.fpsK *= 0.92; if (kind === "stagger") p.rz *= 0.45; } // heavy: flinch immunity reads as a small wobble only
  if (mutHas(mu, MUT.ashen)) p.fpsK *= 1.12;
  if (mutHas(mu, MUT.gaunt) && calm) p.rz += 0.02;
  if (mutHas(mu, MUT.hollow) && (calm || kind === "emerge")) {
    if (ctx.watched) { p.fpsK = 0; p.jit = 0; p.hold = 2; p.tint = Math.max(p.tint, 0.08); p.glow += 0.2; p.oy = 0; p.rz = 0; }
    else { p.fpsK *= 1.35; p.sx *= 1.03; }
  }
}

/** Death ghost: 4 pose frames over `durMs` (900 normal / 2000 apex). */
/** How long a hit monster visibly convulses, when it is not in the middle of an attack. Looks only: the server's AI never stops. */
export const FLINCH_SHOW_MS = 260;
const CANNOT_FLINCH = new Set<AnimKind>(["tell", "strike", "knocked", "banish", "emerge", "retreat", "jolt", "ceiling", "drop", "howl"]);
export const showsFlinch = (kind: AnimKind, tSinceHitMs: number): boolean => tSinceHitMs >= 0 && tSinceHitMs < FLINCH_SHOW_MS && !CANNOT_FLINCH.has(kind);

/** Hit reaction on top of any pose: 90 ms white flash (1 -> 0, hard reset) and a knock-back lean. tSinceHit < 0 / NaN = no hit. */
export const HIT_FLASH_MS = 90, HIT_LEAN_MS = 300;
export function hitFlash(tSinceHitMs: number): number { return tSinceHitMs >= 0 && tSinceHitMs < HIT_FLASH_MS ? 1 : 0; }
export function hitLean(tSinceHitMs: number): { rz: number; ox: number; toCam: number } {
  if (!(tSinceHitMs >= 0) || tSinceHitMs >= HIT_LEAN_MS) return { rz: 0, ox: 0, toCam: 0 };
  const k = tSinceHitMs / HIT_LEAN_MS, e = Math.sin(Math.PI * Math.min(1, k * 1.6)) * (1 - k);
  return { rz: 0.26 * e, ox: -0.09 * e, toCam: -0.3 * e };
}

export function deathPose(tMs: number, durMs: number, dir: 1 | -1 = 1): Pose {
  const k = cl(tMs / Math.max(1, durMs)), p = blank();
  p.sy = lerp(1, 0.15, easeIn(k)); p.sx = lerp(1, 1.12, k); p.rz = 0.5 * dir * easeOut(k); p.alpha = 1 - Math.pow(k, 1.6);
  p.frameSet = "death"; p.deathFrame = Math.min(3, Math.floor(k * 4)); p.fpsK = 0; p.jit = 1 + k * 2; p.flash = Math.max(0, 0.6 - k * 3); p.glow = 0.4 * (1 - k);
  p.glintK = 0;
  return p;
}

// ───────────────────────── pose canvases (lazy, DOM) ─────────────────────────
export type PoseCanvasKind = "tell" | "tell2" | "strike" | "stagger" | "death";
/** Which pose canvases an archetype may own: full tier at most 5 (tell x2, strike, stagger, death), low tier at most 2 (tell, stagger). */
export function poseCanvasPlan(lowTier: boolean): PoseCanvasKind[] { return lowTier ? ["tell", "stagger"] : ["tell", "tell2", "strike", "stagger", "death"]; }

/** Build one pose canvas from a base (already enriched) sprite canvas. Never mutates `src`. */
export function buildPoseCanvas(src: HTMLCanvasElement, kind: PoseCanvasKind, seed = 1): HTMLCanvasElement {
  const W = src.width, H = src.height, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  let s = (seed ^ 0x9e3779b9) >>> 0;
  const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  switch (kind) {
    case "tell": case "tell2": {
      const sq = kind === "tell" ? 0.94 : 0.9, dx = kind === "tell" ? 0 : 1.5;
      g.save(); g.translate(W / 2 + dx, H); g.scale(1 + (1 - sq) * 0.6, sq); g.drawImage(src, -W / 2, -H); g.restore();
      g.globalCompositeOperation = "source-atop"; g.fillStyle = "rgba(130,22,12,0.38)"; g.fillRect(0, 0, W, H);
      g.strokeStyle = "rgba(60,4,2,0.55)"; g.lineWidth = 1.6; g.lineCap = "round";
      for (let i = 0; i < 2; i++) { const y0 = H * (0.3 + r() * 0.4); g.beginPath(); g.moveTo(W * (0.15 + r() * 0.2), y0); g.lineTo(W * (0.65 + r() * 0.2), y0 + (r() - 0.3) * H * 0.2); g.stroke(); }
      g.globalCompositeOperation = "source-over";
      break; }
    case "strike": {
      // zoom-blur smear: two translucent enlarged copies behind the sharp frame
      for (const [k, a] of [[1.14, 0.22], [1.07, 0.42]] as Array<[number, number]>) {
        g.globalAlpha = a; g.save(); g.translate(W / 2, H * 0.55); g.scale(k, k); g.drawImage(src, -W / 2, -H * 0.55); g.restore();
      }
      g.globalAlpha = 1; g.drawImage(src, 0, 0);
      g.globalCompositeOperation = "source-atop"; g.fillStyle = "rgba(120,16,8,0.18)"; g.fillRect(0, 0, W, H); g.globalCompositeOperation = "source-over";
      break; }
    case "stagger": {
      g.save(); g.transform(1, 0, -0.12, 1, H * 0.06, 0); g.drawImage(src, 0, 0); g.restore();
      g.globalCompositeOperation = "source-atop"; g.fillStyle = "rgba(255,255,255,0.5)"; g.fillRect(0, 0, W, H); g.globalCompositeOperation = "source-over";
      break; }
    case "death": {
      // band-shifted, eroded: horizontal strips slide apart and some drop out (graphite dissolve)
      for (let y = 0; y < H; y += 6) {
        if (r() < 0.32) continue;
        const sh = Math.round((r() - 0.5) * 16);
        g.drawImage(src, 0, y, W, 6, sh, y, W, 6);
      }
      g.globalCompositeOperation = "source-atop"; g.fillStyle = "rgba(20,20,24,0.4)"; g.fillRect(0, 0, W, H); g.globalCompositeOperation = "source-over";
      break; }
  }
  return c;
}
