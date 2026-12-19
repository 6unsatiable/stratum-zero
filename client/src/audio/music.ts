import type { Biome } from "@stratum/shared";
import { clamp, lerp, makeImpulse, makeNoise, mulberry32, smooth, tapeCurve, type Rng } from "./dsp";

/**
 * Generative adaptive score (v2 "breathing" rewrite). 100% procedural Web Audio; works on AudioContext and OfflineAudioContext.
 *
 *   const music = new MusicEngine(ctx, destinationNode, { seed });
 *   music.setState({ biome: "seepage", lucidity: 55, collapse: 0.2, threat: 0.4, inElevator: false, down: false, chase: false });
 *   music.sting("wipe" | "extract");
 *   // realtime: music.update(dt) per frame;  offline: music.snap(); music.pump(durationSeconds);
 *
 * Design: NO constant drones or loops. Every sound is a scheduled, soft-attack note/swell. Each "scene" (menu, hub, 4 biomes, elevator, chase)
 * and each intensity layer (tension, madness, collapse, downed pulse) has its own bus whose gain follows a slowly smoothed weight (3-4 s
 * crossfades). Exploration scenes alternate ACTIVE windows (sparse swells / fragments / textures) with SILENT windows of 20-60 s.
 * Phrases are drawn from seeded weighted choices (transposition, inversion, dropped notes, rhythm cells, timbre, register) so no two
 * cycles match; `seed` should differ per session. collapse = collapse INTENSITY 0..1, threat = 0..1 nearby enemy pressure.
 */
export type MusicBiome = Biome | "hub" | "menu";
export type StingKind = "wipe" | "extract";
export type ThemeId = "flooded_shaft" | "rust_gallery" | "bone_cellar" | "crimson_vein" | "static_hall" | "foremans_rest";
export const THEME_IDS: readonly ThemeId[] = ["flooded_shaft", "rust_gallery", "bone_cellar", "crimson_vein", "static_hall", "foremans_rest"];
/** The first block is the original contract. Everything after it is optional (P13): old callers keep compiling, missing = false / "". */
export interface MusicState {
  biome: MusicBiome; lucidity: number; collapse: number; threat: number; inElevator: boolean; down: boolean; chase: boolean;
  /** floor theme id (floor_init.theme); selects the palette + extra textures of the biome scenes. */
  theme?: ThemeId | "";
  /** 1..12 (+endless): floors 7+ blend in the `deep` layer and darken the tone. */
  floor?: number;
  /** standing in water / flooded theme: muffled tone, wetter reverb. */
  flooded?: boolean;
  /** blackout active or breaker not restored: the `dark` scene. */
  powerless?: boolean;
  /** a boss / mini-boss is awake nearby: the `boss` scene. */
  boss?: boolean;
  /** boss below 50 % hp: faster, adds the high bowed minor second. */
  boss2?: boolean;
  /** the Foreman is within earshot (not necessarily hunting): a quiet dread floor under everything else. */
  foreman?: boolean;
  /** spawn room / extraction lobby / trader open: the `safe` scene. */
  safe?: boolean;
  /** next floor's biome/theme: the elevator lullaby takes its tonic from it, foreshadowing the new palette. */
  nextBiome?: MusicBiome;
  nextTheme?: ThemeId | "";
}
export interface MusicOpts { seed?: number; maxVoices?: number }
export interface PhraseLog { t: number; scene: string; kind: string; sig: string }

const SCENES = ["menu", "hub", "timber_shafts", "seepage", "sub_basalt", "scribble_core", "elev", "chase", "tension", "madness", "collapse", "pulse", "sting", "safe", "boss", "dark", "deep"] as const;
type SceneId = (typeof SCENES)[number];
const BIOME_SCENES: SceneId[] = ["menu", "hub", "timber_shafts", "seepage", "sub_basalt", "scribble_core"];
/** gain: bus level; send: echo send; act/sil: active/silent window length ranges in seconds (0 = continuous). */
const SC: Record<SceneId, { gain: number; send: number; act: [number, number]; sil: [number, number] }> = {
  menu: { gain: 1.0, send: 0.55, act: [70, 120], sil: [14, 28] },
  hub: { gain: 1.0, send: 0.4, act: [45, 85], sil: [16, 34] },
  timber_shafts: { gain: 0.8, send: 0.28, act: [18, 42], sil: [22, 60] },
  seepage: { gain: 0.8, send: 0.5, act: [18, 42], sil: [20, 58] },
  sub_basalt: { gain: 0.8, send: 0.22, act: [16, 38], sil: [24, 60] },
  scribble_core: { gain: 0.75, send: 0.3, act: [16, 36], sil: [20, 55] },
  elev: { gain: 0.9, send: 0.4, act: [50, 90], sil: [6, 14] },
  chase: { gain: 0.62, send: 0.15, act: [0, 0], sil: [0, 0] },
  tension: { gain: 0.75, send: 0.2, act: [0, 0], sil: [0, 0] },
  madness: { gain: 0.8, send: 0.35, act: [0, 0], sil: [0, 0] },
  collapse: { gain: 0.55, send: 0.1, act: [0, 0], sil: [0, 0] },
  pulse: { gain: 0.9, send: 0, act: [0, 0], sil: [0, 0] },
  sting: { gain: 1.0, send: 0.45, act: [0, 0], sil: [0, 0] },
  safe: { gain: 0.9, send: 0.5, act: [60, 100], sil: [10, 20] },
  boss: { gain: 0.7, send: 0.12, act: [0, 0], sil: [0, 0] },
  dark: { gain: 0.7, send: 0.3, act: [0, 0], sil: [0, 0] },
  deep: { gain: 0.7, send: 0.35, act: [24, 46], sil: [18, 44] },
};
// scales in semitones
const MINOR = [0, 2, 3, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10], PHRYG = [0, 1, 3, 5, 7, 8, 10], LOCRIAN = [0, 1, 3, 5, 6, 8, 10], CLUSTER = [0, 1, 2, 6, 7, 8, 11], LYDIAN = [0, 2, 4, 6, 7, 9, 11];
interface Flavour { root: number; scale: number[]; deg: [number, number][]; fragTimbre: "felt" | "breath" | "bell" | "box" | "harm" | "wire" }
const FLAV: Partial<Record<SceneId, Flavour>> = {
  timber_shafts: { root: 40, scale: PHRYG, deg: [[0, 30], [4, 24], [3, 14], [1, 8], [5, 10], [7, 14]], fragTimbre: "breath" },
  seepage: { root: 38, scale: DORIAN, deg: [[0, 26], [2, 18], [4, 22], [6, 10], [3, 14], [7, 10]], fragTimbre: "bell" },
  sub_basalt: { root: 43, scale: LOCRIAN, deg: [[0, 34], [4, 12], [3, 18], [1, 8], [7, 20], [5, 8]], fragTimbre: "felt" },
  scribble_core: { root: 49, scale: CLUSTER, deg: [[0, 22], [1, 14], [4, 18], [3, 14], [5, 16], [2, 16]], fragTimbre: "wire" },
};

// ───────────── area palettes + pure layer logic (exported for tests; no audio nodes here) ─────────────
export interface Palette extends Flavour { theme: ThemeId | ""; tone: number; send: number; windowScale: [number, number]; flood: boolean }
const EXPLORE: SceneId[] = ["timber_shafts", "seepage", "sub_basalt", "scribble_core"];
const BASE_TONE: Partial<Record<SceneId, number>> = { timber_shafts: 2300, seepage: 2000, sub_basalt: 1800, scribble_core: 2600 };
/** Theme overrides. dRoot is relative to the biome root, abs replaces it. windowScale = [act x, sil x]. */
const THEME_PAL: Record<ThemeId, { dRoot?: number; abs?: number; scale: number[]; fragTimbre: Flavour["fragTimbre"]; tone: number; send: number; windowScale: [number, number] }> = {
  flooded_shaft: { dRoot: -2, scale: DORIAN, fragTimbre: "bell", tone: 1400, send: 0.65, windowScale: [1.2, 0.8] },
  rust_gallery: { dRoot: 3, scale: PHRYG, fragTimbre: "wire", tone: 2400, send: 0.3, windowScale: [1, 0.9] },
  bone_cellar: { dRoot: -5, scale: MINOR, fragTimbre: "harm", tone: 1900, send: 0.4, windowScale: [0.9, 1.1] },
  crimson_vein: { dRoot: 1, scale: LOCRIAN, fragTimbre: "felt", tone: 2000, send: 0.25, windowScale: [1.1, 0.8] },
  static_hall: { dRoot: 6, scale: CLUSTER, fragTimbre: "bell", tone: 3200, send: 0.25, windowScale: [0.7, 0.6] },
  foremans_rest: { abs: 36, scale: [0, 1, 3, 5, 7, 8, 10], fragTimbre: "wire", tone: 1700, send: 0.2, windowScale: [1.4, 0.5] },
};
const DEFAULT_PAL: Palette = { theme: "", root: 50, scale: DORIAN, deg: [[0, 30], [2, 20], [4, 20], [3, 12]], fragTimbre: "felt", tone: 2300, send: 0.4, windowScale: [1, 1], flood: false };
/** Resolve the palette for a biome + theme (+ floor). Hub/menu and unknown biomes get the neutral default. Pure. */
export function paletteFor(biome: MusicBiome, theme: ThemeId | "" | undefined, _floor = 1): Palette {
  const base = FLAV[biome as SceneId];
  if (!base) return { ...DEFAULT_PAL };
  const tone = BASE_TONE[biome as SceneId] ?? 2300, send = SC[biome as SceneId].send;
  const th = theme && THEME_PAL[theme];
  if (!th) return { ...base, theme: "", tone, send, windowScale: [1, 1], flood: false };
  return { root: th.abs ?? base.root + (th.dRoot ?? 0), scale: th.scale, deg: base.deg, fragTimbre: th.fragTimbre, theme: theme as ThemeId, tone: th.tone, send: th.send, windowScale: th.windowScale, flood: theme === "flooded_shaft" };
}
/** Smoothed 0..1 inputs of the foreground-priority maths. */
export interface LayerIn { el: number; dn: number; ch: number; sf: number; pw: number; bs: number; gate: number }
/** Priority: down > chase(Foreman) > boss > elevator > safe > powerless > biome. Done with multipliers, never hard switches. Pure. */
export function layerWeights(i: LayerIn) {
  const { el, dn, ch, sf, pw, bs, gate } = i;
  return {
    biomeMul: (1 - 0.6 * sf) * (1 - 0.5 * bs) * (1 - 0.3 * pw),
    safe: sf * (1 - ch) * (1 - bs) * (1 - el) * (1 - dn) * gate,
    dark: pw * (1 - 0.8 * el) * (1 - 0.5 * ch) * (1 - dn) * gate,
    boss: bs * (1 - 0.5 * ch) * (1 - 0.8 * dn) * gate,
    tensionMul: 1 - 0.4 * bs,
  };
}
/** weight of the deep-floor layer: 0 until floor 6, 0.5 at 12+. */
export const deepWeight = (floor: number) => smooth(6, 12, floor) * 0.5;
/** Tone low-pass target (Hz) before the elevator/chase/down modifiers. Later floors get darker, never below 1400 from depth alone. Pure. */
export function toneBase(pal: Palette, floor: number, i: { fl: number; pw: number; bs: number; sf: number }) {
  const drop = 150 * Math.max(0, Math.floor(floor) - 7);
  let t = Math.min(pal.tone, Math.max(1400, pal.tone - drop));
  t = lerp(t, Math.min(t, 1300), i.fl); t = lerp(t, Math.min(t, 1500), i.pw); t = lerp(t, t + 300, i.bs); t = lerp(t, Math.min(t, 2000), i.sf);
  return t;
}
/** Debounced boolean: goes on after onMs, off after offMs of continuously disagreeing input (spec: boss/chase 0/5000, safe/dark 500/4000). */
export class FlagHold {
  value = false; private t = 0;
  constructor(readonly onMs: number, readonly offMs: number) {}
  update(raw: boolean, dtMs: number): boolean {
    if (raw === this.value) { this.t = 0; return this.value; }
    this.t += dtMs; if (this.t >= (raw ? this.onMs : this.offMs)) { this.value = raw; this.t = 0; }
    return this.value;
  }
  set(v: boolean) { this.value = v; this.t = 0; }
}
const HOOK = { degs: [4, 2, 3, 0, -1, 0], beats: [2, 2, 1.5, 3.5, 1.5, 5.5] }; // menu hook in A natural minor scale-steps

type Ev = { scene: SceneId; name: string; next: number; min: number; max: number; first: [number, number]; thr: number; cond?: () => boolean; fire: (t: number) => number | void };
type EvReg = (scene: SceneId, name: string, min: number, max: number, fire: (t: number) => number | void, o?: { first?: [number, number]; thr?: number; cond?: () => boolean }) => void;
type Tl = { segs: [number, number, boolean][]; entered: boolean };
const mf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class MusicEngine {
  readonly input: GainNode;
  nodeCount = 0; peakVoices = 0; voicesStarted = 0;
  /** every scheduled phrase (scene, kind, pitch signature) — used by tests to verify non-repetition. Capped. */
  readonly log: PhraseLog[] = [];
  private c: BaseAudioContext; private r: Rng; private maxVoices: number; private ends: number[] = [];
  private tgt: MusicState = { biome: "menu", lucidity: 100, collapse: 0, threat: 0, inElevator: false, down: false, chase: false, theme: "", floor: 1, flooded: false, powerless: false, boss: false, boss2: false, foreman: false, safe: false, nextBiome: "menu", nextTheme: "" };
  private s = { bw: BIOME_SCENES.map((b) => (b === "menu" ? 1 : 0)) as number[], luc: 100, col: 0, threat: 0, elev: 0, down: 0, chase: 0, gate: 1, sf: 0, pw: 0, bs: 0, fl: 0, fm: 0, b2: 0 };
  /** debounced effective flags (what the layers actually follow) */
  private hold = { safe: new FlagHold(500, 4000), dark: new FlagHold(500, 4000), boss: new FlagHold(0, 5000), chase: new FlagHold(0, 2000) };
  private pal: Palette = paletteFor("menu", ""); private slowIn = 0; private prevInElev = false; private darkSince = 0; private bsBar = 0; private bsCell = -1;
  private w = Object.fromEntries(SCENES.map((k) => [k, 0])) as Record<SceneId, number>;
  private applyT = 0; private evs: Ev[] = []; private tl = Object.fromEntries(SCENES.map((k) => [k, { segs: [], entered: false }])) as unknown as Record<SceneId, Tl>;
  private noise: { white: AudioBuffer; pink: AudioBuffer; brown: AudioBuffer };
  private pre: GainNode; private tone: BiquadFilterNode; private outG: GainNode; private echoIn: GainNode; private revIn: GainNode;
  private bus = {} as Record<SceneId, { bus: GainNode; send: GainNode }>;
  private disposables: AudioScheduledSourceNode[] = [];
  private trans: number; private lastKind: Record<string, string> = {}; private stingUntil = 0;
  private swellDeg: Record<string, number> = {}; private chBar = 0; private chBeat = 0.65; private chCell = -1; private heart = 0; private elevNote = 0;

  constructor(ctx: BaseAudioContext, out: AudioNode, opts: MusicOpts = {}) {
    this.c = ctx; this.r = mulberry32(opts.seed ?? 1337); this.maxVoices = opts.maxVoices ?? 26;
    this.trans = Math.floor(this.r() * 5) - 2; // per-session key shift (semitones)
    this.noise = { white: makeNoise(ctx, "white", 2, 11), pink: makeNoise(ctx, "pink", 3, 12), brown: makeNoise(ctx, "brown", 4, 13) };
    this.input = this.mk(ctx.createGain()); this.input.gain.value = 1;
    this.pre = this.mk(ctx.createGain());
    // master music chain: gentle tape wobble → soft saturation → LOW-PASS tone (kills harshness) → out; parallel dark reverb + dark tape echo
    const wow = this.mk(ctx.createDelay(0.1)); wow.delayTime.value = 0.03;
    const w1 = this.lfo(0.31, 0.0014), w2 = this.lfo(5.1, 0.00012); w1.connect(wow.delayTime); w2.connect(wow.delayTime);
    const sat = this.mk(ctx.createWaveShaper()); sat.curve = tapeCurve(1.1); sat.oversample = "2x";
    this.tone = this.mk(ctx.createBiquadFilter()); this.tone.type = "lowpass"; this.tone.frequency.value = 2300; this.tone.Q.value = 0.4;
    const tone2 = this.mk(ctx.createBiquadFilter()); tone2.type = "lowpass"; tone2.frequency.value = 3600; tone2.Q.value = 0.5; // second pole: steeper fall-off above ~3 kHz
    this.outG = this.mk(ctx.createGain()); this.outG.gain.value = 0.55;
    this.input.connect(this.pre); this.pre.connect(wow); wow.connect(sat); sat.connect(this.tone); this.tone.connect(tone2); tone2.connect(this.outG); this.outG.connect(out);
    const conv = this.mk(ctx.createConvolver()); conv.buffer = makeImpulse(ctx, 3.6, 2.2, 77, 0.85);
    this.revIn = this.mk(ctx.createGain()); this.revIn.gain.value = 0.7; const rret = this.mk(ctx.createGain()); rret.gain.value = 0.75;
    const rlp = this.mk(ctx.createBiquadFilter()); rlp.type = "lowpass"; rlp.frequency.value = 1800;
    wow.connect(this.revIn); this.revIn.connect(conv); conv.connect(rlp); rlp.connect(rret); rret.connect(this.tone);
    this.echoIn = this.mk(ctx.createGain()); this.echoIn.gain.value = 1;
    const ed = this.mk(ctx.createDelay(2)); ed.delayTime.value = 0.62; const efb = this.mk(ctx.createGain()); efb.gain.value = 0.42;
    const elp = this.mk(ctx.createBiquadFilter()); elp.type = "lowpass"; elp.frequency.value = 1100;
    this.echoIn.connect(ed); ed.connect(elp); elp.connect(efb); efb.connect(ed); elp.connect(this.revIn); elp.connect(this.pre);
    for (const id of SCENES) {
      const bus = this.mk(ctx.createGain()), send = this.mk(ctx.createGain()); bus.gain.value = 0; send.gain.value = SC[id].send;
      bus.connect(this.pre); bus.connect(this.revIn); send.connect(this.echoIn); this.bus[id] = { bus, send };
    }
    this.buildEvents();
    this.snap();
  }

  // ───────────── primitives ─────────────
  private mk<T extends AudioNode>(n: T): T { this.nodeCount++; if ((n as unknown as AudioScheduledSourceNode).stop) this.disposables.push(n as unknown as AudioScheduledSourceNode); return n; }
  private lfo(rate: number, depth: number): GainNode { const o = this.mk(this.c.createOscillator()); o.frequency.value = rate; const g = this.mk(this.c.createGain()); g.gain.value = depth; o.connect(g); o.start(); return g; }
  private rr(a: number, b: number) { return a + this.r() * (b - a); }
  private pick<T>(list: [T, number][], not?: T): T {
    const l = not === undefined ? list : list.filter((x) => x[0] !== not); let tot = 0; for (const x of l) tot += x[1];
    let v = this.r() * tot; for (const x of l) { v -= x[1]; if (v <= 0) return x[0]; } return l[l.length - 1]![0];
  }
  private reserve(t: number, dur: number): boolean {
    const e = this.ends; let n = 0;
    for (let i = e.length - 1; i >= 0; i--) { if (e[i]! <= t) e.splice(i, 1); else n++; }
    if (n >= this.maxVoices) return false;
    e.push(t + dur); if (n + 1 > this.peakVoices) this.peakVoices = n + 1; this.voicesStarted++; return true;
  }
  private conn(g: AudioNode, sc: SceneId, pan = 0) {
    const B = this.bus[sc]; let n: AudioNode = g;
    if (pan && this.c.createStereoPanner) { const p = this.c.createStereoPanner(); p.pan.value = pan; g.connect(p); n = p; }
    n.connect(B.bus); n.connect(B.send);
  }
  /** attack (linear) → hold → exponential release. */
  private env(g: GainNode, t: number, a: number, hold: number, rel: number, peak: number) {
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); if (hold > 0) g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  }
  /** generic additive voice: parts [type, freqRatio, gain, detuneCents]. */
  private voice(sc: SceneId, t: number, f: number, parts: [OscillatorType, number, number, number?][], a: number, hold: number, rel: number, vol: number, lp = 0, pan = 0, glide = 0) {
    const tot = a + hold + rel; if (f < 20 || f > 4000 || !this.reserve(t, tot + 0.1)) return;
    const c = this.c, g = c.createGain(); this.env(g, t, a, hold, rel, vol); let head: AudioNode = g;
    if (lp > 0) { const l = c.createBiquadFilter(); l.type = "lowpass"; l.frequency.value = lp; l.Q.value = 0.5; l.connect(g); head = l; }
    for (const [type, ratio, gain, det] of parts) {
      const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f * ratio, t); if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * ratio * glide), t + tot);
      if (det) o.detune.value = det; const pg = c.createGain(); pg.gain.value = gain; o.connect(pg); pg.connect(head); o.start(t); o.stop(t + tot + 0.05);
    }
    this.conn(g, sc, pan);
  }
  private felt(sc: SceneId, t: number, f: number, dur: number, vol: number, pan = 0, bright = 0.2) { this.voice(sc, t, f, [["sine", 1, 1], ["triangle", 2, bright], ["sine", 3.01, bright * 0.25]], 0.01, 0, dur, vol, 0, pan); }
  private box(sc: SceneId, t: number, f: number, dur: number, vol: number, pan = 0) { this.voice(sc, t, f, [["sine", 1, 1], ["sine", 4.0, 0.12], ["sine", 6.9, 0.04]], 0.006, 0, dur * 0.8, vol, 2600, pan); } // music-box ping
  private bellS(sc: SceneId, t: number, f: number, dur: number, vol: number, pan = 0) { this.voice(sc, t, f, [["sine", 1, 1], ["sine", 2.41, 0.28], ["sine", 3.97, 0.1]], 0.004, 0, dur, vol, 3000, pan); }
  private bow(sc: SceneId, t: number, f: number, hold: number, vol: number, att = 2.5, rel = 3.5, pan = 0) { this.voice(sc, t, f, [["sawtooth", 1, 0.5, -7], ["sawtooth", 1, 0.5, 7], ["sine", 0.5, 0.5]], att, hold, rel, vol, Math.min(f * 3.2, 1000), pan); }
  private sub(sc: SceneId, t: number, f: number, hold: number, vol: number, att = 2, rel = 3) { this.voice(sc, t, f, [["sine", 1, 1], ["sine", 2, 0.12]], att, hold, rel, vol, 400); }
  private thud(sc: SceneId, t: number, f: number, vol: number, len = 0.3) { this.voice(sc, t, f, [["sine", 1, 1]], 0.004, 0, len, vol, 0, 0, 0.42); }
  private breath(sc: SceneId, t: number, f: number, dur: number, vol: number, pan = 0) { this.voice(sc, t, f, [["sine", 1, 1], ["sine", 2, 0.1]], dur * 0.35, 0, dur * 0.65, vol, 1400, pan); this.nz(sc, t, "pink", dur * 0.35, 0, dur * 0.65, vol * 0.7, "bandpass", f, f, 14, pan); }
  /** warm pump-organ / harmonium reed swell (soft attack, dark lowpass, slight detune beat). */
  private harm(sc: SceneId, t: number, f: number, dur: number, vol: number, pan = 0) { this.voice(sc, t, f, [["triangle", 1, 0.85, -5], ["triangle", 1, 0.75, 5], ["sine", 0.5, 0.45]], Math.min(1.2, dur * 0.38), dur * 0.12, dur * 0.55, vol * 0.85, 1150, pan); }
  /** damped plucked subterranean cable / wire ping (subtle inharmonic overtone + slight downward sag). */
  private wire(sc: SceneId, t: number, f: number, dur: number, vol: number, pan = 0) { this.voice(sc, t, f, [["sine", 1, 1], ["triangle", 2.01, 0.24], ["sine", 3.48, 0.08]], 0.005, 0, dur * 0.9, vol * 0.9, 1900, pan, 0.975); }
  private nz(sc: SceneId, t: number, kind: "white" | "pink" | "brown", a: number, hold: number, rel: number, vol: number, ft: BiquadFilterType, f0: number, f1: number, q: number, pan = 0) {
    const tot = a + hold + rel; if (!this.reserve(t, tot + 0.1)) return;
    const c = this.c, s = c.createBufferSource(), buf = this.noise[kind]; s.buffer = buf; const fl = c.createBiquadFilter(); fl.type = ft; fl.frequency.setValueAtTime(f0, t); fl.Q.value = q;
    if (f1 !== f0) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + tot);
    const g = c.createGain(); this.env(g, t, a, hold, rel, vol); s.connect(fl); fl.connect(g); this.conn(g, sc, pan);
    s.start(t, this.r() * Math.max(0, buf.duration - tot - 0.1), tot + 0.05);
  }
  /** vowel-ish "workers" voice: saw → two formant filters, very soft, long attack. */
  private choir(sc: SceneId, t: number, f: number, dur: number, vol: number, pan = 0) {
    if (!this.reserve(t, dur + 0.1)) return; const c = this.c, g = c.createGain(); this.env(g, t, dur * 0.4, 0, dur * 0.6, vol);
    const f1 = c.createBiquadFilter(), f2 = c.createBiquadFilter(); f1.type = f2.type = "bandpass"; f1.frequency.value = this.rr(380, 520); f2.frequency.value = this.rr(760, 980); f1.Q.value = 6; f2.Q.value = 7;
    const mix = c.createGain(); mix.gain.value = 1; f1.connect(mix); f2.connect(mix); mix.connect(g);
    for (const d of [-9, 6]) { const o = c.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = d + this.rr(-4, 4); const og = c.createGain(); og.gain.value = 0.5; o.connect(og); og.connect(f1); og.connect(f2); o.start(t); o.stop(t + dur + 0.05); }
    this.conn(g, sc, pan);
  }
  private semi(scale: number[], i: number) { const n = scale.length, o = Math.floor(i / n); return scale[((i % n) + n) % n]! + 12 * o; }
  private warp() { return this.lucDis() * this.rr(-0.5, 0.5) * lerp(0.035, 0.06, smooth(20, 10, this.s.luc)); } // low lucidity: pitch wobble up to ~±1.7%, ±3% below 15
  private note(sc: SceneId, kind: Flavour["fragTimbre"], t: number, midi: number, dur: number, vol: number, pan = 0) {
    const f = mf(midi) * (1 + this.warp());
    if (kind === "box") this.box(sc, t, f, dur, vol, pan); else if (kind === "felt") this.felt(sc, t, f, dur, vol, pan); else if (kind === "bell") this.bellS(sc, t, f, dur, vol, pan); else if (kind === "harm") this.harm(sc, t, f, dur, vol, pan); else if (kind === "wire") this.wire(sc, t, f, dur, vol, pan); else this.breath(sc, t, f, dur, vol, pan);
  }
  private record(t: number, scene: string, kind: string, midis: number[]) { this.log.push({ t, scene, kind, sig: midis.map((m) => Math.round(m)).join(",") }); if (this.log.length > 400) this.log.shift(); }

  // ───────────── active / silent windows ─────────────
  private seg(sc: SceneId, t: number) {
    const L = this.tl[sc], cfg = SC[sc]; if (!cfg.act[1]) return true;
    const ws = sc === this.tgt.biome && EXPLORE.includes(sc) ? this.pal.windowScale : ([1, 1] as [number, number]);
    const segs = L.segs; if (!segs.length) segs.push([t, t + this.rr(cfg.act[0], cfg.act[1]) * ws[0] * 0.5, true]);
    while (segs[segs.length - 1]![1] <= t + 1) { const l = segs[segs.length - 1]!, on = !l[2], r = on ? cfg.act : cfg.sil; segs.push([l[1], l[1] + this.rr(r[0], r[1]) * (on ? ws[0] : ws[1]), on]); }
    if (segs.length > 6) segs.splice(0, segs.length - 6);
    for (let i = segs.length - 1; i >= 0; i--) if (t >= segs[i]![0]) return segs[i]!;
    return segs[0]!;
  }
  private isActive(sc: SceneId, t: number) { const s = this.seg(sc, t); return s === true || s[2]; }
  private nextActive(sc: SceneId, t: number) { let s = this.seg(sc, t); if (s === true || s[2]) return t; const e = s[1]; s = this.seg(sc, e + 0.01); return Math.max(t, e); }

  // ───────────── composition ─────────────
  private buildEvents() {
    const E = (scene: SceneId, name: string, min: number, max: number, fire: (t: number) => number | void, o: { first?: [number, number]; thr?: number; cond?: () => boolean } = {}) =>
      this.evs.push({ scene, name, next: 0, min, max, first: o.first ?? [min * 0.1, min * 0.5], thr: o.thr ?? 0.25, cond: o.cond, fire });
    // ── MENU: slow haunting hook theme ──
    E("menu", "phrase", 6, 15, (t) => this.menuPhrase(t), { first: [1.5, 3] });
    E("menu", "workers", 40, 95, (t) => { const m = 45 + this.trans + this.pick<number>([[0, 3], [3, 2], [7, 3], [12, 1]]); this.choir("menu", t, mf(m + 12), this.rr(7, 11), 0.03, this.rr(-0.6, 0.6)); this.choir("menu", t + this.rr(1, 3), mf(m + 19 + (this.r() < 0.4 ? -2 : 0)), this.rr(6, 10), 0.022, this.rr(-0.6, 0.6)); this.record(t, "menu", "workers", [m]); }, { first: [25, 50] });
    E("menu", "minebell", 50, 120, (t) => { const m = 45 + this.trans + this.pick<number>([[7, 3], [0, 2], [10, 1], [3, 1]]); this.bellS("menu", t, mf(m + 12), this.rr(6, 9), 0.1, this.rr(-0.4, 0.4)); this.bellS("menu", t, mf(m + 12) * 0.5, 7, 0.06); this.record(t, "menu", "minebell", [m]); }, { first: [18, 40] });
    E("menu", "taps", 55, 130, (t) => { const n = 2 + Math.floor(this.r() * 3); let x = t; for (let i = 0; i < n; i++) { this.nz("menu", x, "white", 0.002, 0, 0.09, 0.03, "bandpass", this.rr(900, 1500), 700, 8, this.rr(-0.8, 0.8)); x += this.rr(0.5, 1.6); } this.record(t, "menu", "taps", [n]); }, { first: [30, 60] });
    // ── HUB: warm sparse wandering, "lamplit room" ──
    E("hub", "wander", 8, 22, (t) => this.hubPhrase(t), { first: [1.5, 4] });
    E("hub", "hubpad", 22, 46, (t) => { const r = 50 + this.trans, d = this.pick<number>([[0, 40], [3, 25], [5, 20], [-2, 15]]), dd = this.rr(10, 15); const sc = DORIAN; for (const k of [0, 2, 4]) this.bow("hub", t + k * 0.25, mf(r + this.semi(sc, d + k)), dd * 0.4, 0.05, 4, 6, this.rr(-0.4, 0.4)); this.record(t, "hub", "pad", [r + d]); return dd * 0.5; }, { first: [0.5, 3] });
    E("hub", "lamp", 25, 60, (t) => { const m = 62 + this.trans + this.pick<number>([[0, 3], [3, 2], [7, 3], [10, 1]]); this.box("hub", t, mf(m + 12), 3, 0.05, this.rr(-0.6, 0.6)); this.record(t, "hub", "lamp", [m]); }, { first: [10, 25] });
    E("hub", "hearth", 18, 42, (t) => { const d = this.rr(4.5, 7.5); this.nz("hub", t, "brown", d * 0.35, 0, d * 0.65, 0.045, "lowpass", 240, 160, 0.7, this.rr(-0.4, 0.4)); const m = 50 + this.trans + this.pick<number>([[0, 3], [7, 2], [9, 1]]); this.harm("hub", t + 0.4, mf(m), d * 0.9, 0.045, this.rr(-0.3, 0.3)); this.record(t, "hub", "hearth", [m]); }, { first: [6, 18] });
    // ── EXPLORATION beds: sparse swells + fragments + textures ──
    for (const id of ["timber_shafts", "seepage", "sub_basalt", "scribble_core"] as SceneId[]) {
      E(id, "swell", 12, 30, (t) => this.swell(id, this.fl(id), t), { first: [2, 7] });
      E(id, "frag", 18, 50, (t) => this.fragment(id, this.fl(id), t), { first: [8, 20] });
      this.texture(id, E);
      this.themeTextures(id, E);
    }
    this.buildAreaScenes(E);
    // ── ELEVATOR: calm-but-uneasy lullaby ──
    E("elev", "arp", 3.5, 8, (t) => this.elevArp(t), { first: [0.4, 1.5] });
    E("elev", "elevpad", 14, 26, (t) => { const r = 48 + this.trans, d = this.pick<number>([[0, 40], [4, 20], [-3, 20], [2, 20]]); for (const k of [0, 4]) this.bow("elev", t, mf(r + this.semi(LYDIAN, d + k)), 3, 0.045, 3.5, 5, this.rr(-0.3, 0.3)); this.bow("elev", t, mf(r - 12 + this.semi(LYDIAN, d)), 3, 0.06, 3.5, 5, 0); /* sub root so the lullaby stays bass-led on every seed */ }, { first: [0.5, 3] });
    E("elev", "ting", 20, 42, (t) => { this.bellS("elev", t, mf(84 + this.trans - this.pick<number>([[0, 2], [5, 2], [7, 2]])), 2.5, 0.05, this.rr(-0.5, 0.5)); }, { first: [6, 14] });
    // ── CHASE: Foreman — heavy irregular percussion, low bowed ostinato, risers ──
    E("chase", "bar", 0, 0, (t) => this.chaseBar(t), { first: [0.05, 0.1], thr: 0.15 });
    // ── INTENSITY LAYERS ──
    E("tension", "throb", 1.3, 2.4, (t) => { const k = 1.35 - this.s.threat; this.thud("tension", t, 54, 0.32 * (0.6 + 0.4 * this.s.threat), 0.4); return (this.rr(0.2, 0.9) * k) * (this.r() < 0.25 ? 2 : 0); }, { thr: 0.3, first: [0.2, 1] });
    E("tension", "dyad", 8, 16, (t) => { const f = mf(60 + this.trans + this.pick<number>([[0, 3], [-2, 2], [3, 2], [7, 2]])); this.bow("tension", t, f, 1.6, 0.05, 2.6, 2.8); this.bow("tension", t, f * Math.pow(2, 1 / 12), 1.6, 0.04, 2.8, 2.6); this.bow("tension", t + 5.6, f * 1.5, 1.4, 0.045, 2.5, 4); this.record(t, "tension", "dyad", [f]); return 5; }, { thr: 0.3, first: [0.5, 3] });
    E("madness", "revswell", 10, 22, (t) => { const d = this.rr(3, 5), f = mf(57 + this.trans + this.pick<number>([[0, 3], [1, 2], [6, 1], [7, 2]])); this.nz("madness", t, "pink", d, 0, 0.08, 0.1 * this.lucDis(), "bandpass", f, f * 2.6, 3, this.rr(-0.7, 0.7)); }, { thr: 0.2, first: [1, 5] });
    E("madness", "whisper", 12, 28, (t) => { const n = 2 + Math.floor(this.r() * 3), p = this.rr(-0.7, 0.7), q = 0.35 + 0.65 * this.lucDeep(); for (let i = 0; i < n; i++) { const st = t + i * this.rr(0.2, 0.4), f1 = this.rr(420, 800); this.nz("madness", st, "pink", 0.06, 0, 0.2, 0.07 * q, "bandpass", f1, f1 * this.rr(0.8, 1.2), 7, p); this.nz("madness", st, "pink", 0.06, 0, 0.18, 0.04 * q, "bandpass", f1 * 2.6, f1 * 2.4, 8, p); } this.record(t, "madness", "whisper", [n]); }, { thr: 0.2, first: [3, 8], cond: () => this.lucDeep() > 0.05 });
    E("madness", "wrong", 14, 32, (t) => { const m = 66 + this.trans + this.pick<number>([[0, 3], [3, 2], [7, 2], [10, 1]]); const det = this.rr(0.94, 0.985); this.felt("madness", t, mf(m), 3, 0.05, this.rr(-0.5, 0.5)); this.felt("madness", t + 0.35, mf(m) * det, 3.4, 0.035, this.rr(-0.5, 0.5)); this.record(t, "madness", "wrong", [m]); }, { thr: 0.2, first: [2, 9] });
    E("collapse", "rumble", 2.5, 5, (t) => { const d = this.rr(2.5, 4.5); this.nz("collapse", t, "brown", d * 0.35, d * 0.2, d * 0.45, 0.5 * (0.4 + 0.6 * this.s.col), "lowpass", 105, 70, 0.7); }, { thr: 0.12, first: [0.2, 1.2] });
    E("collapse", "pulse", 0.3, 0.6, (t) => { this.thud("collapse", t, 60, 0.5 * this.s.col, 0.25); return lerp(1.2, 0.45, this.s.col); }, { thr: 0.12, cond: () => this.s.col > 0.35, first: [0.1, 0.6] });
    E("pulse", "heart", 0.9, 1.1, (t) => { this.thud("pulse", t, 58, 0.55, 0.22); this.thud("pulse", t + 0.2, 50, 0.38, 0.24); }, { thr: 0.2, first: [0.05, 0.2] });
    this.enter.menu = () => { this.lastKind.menu = ""; };
    this.enter.chase = () => { this.chBar = 0; this.chBeat = 60 / this.rr(84, 98); this.chCell = -1; };
  }
  private enter: Partial<Record<SceneId, () => void>> = {};
  /** flavour of an exploration scene: the current theme palette applies to the scene of the current biome only (the fading-out one keeps its own). */
  private fl(id: SceneId): Flavour { return id === this.tgt.biome ? this.pal : FLAV[id]!; }
  private lucDis() { return smooth(70, 30, this.s.luc); }
  private lucDeep() { return smooth(30, 0, this.s.luc); }

  private menuPhrase(t: number): number {
    const r0 = 45 + this.trans + 12, sc = MINOR, bpm = this.rr(40, 50), beat = 60 / bpm;
    const kind = this.pick<string>([["hook", 28], ["low", 14], ["inv", 14], ["frag", 16], ["ans", 18], ["bells", 10]], this.lastKind.menu); this.lastKind.menu = kind;
    let degs = HOOK.degs.slice(), beats = HOOK.beats.slice();
    if (kind === "low") { const sh = -this.pick<number>([[2, 3], [3, 2], [4, 3]]); degs = degs.map((d) => d + sh); }
    else if (kind === "inv") { const p = degs[0]!; degs = degs.map((d) => 2 * p - d - 2); }
    else if (kind === "frag") { const n = this.r() < 0.5 ? 3 : 4, s = this.r() < 0.6 ? 0 : degs.length - n; degs = degs.slice(s, s + n); beats = beats.slice(s, s + n); beats[beats.length - 1]! += 2; }
    else if (kind === "ans") { const n = 4 + Math.floor(this.r() * 4); let d = this.pick<number>([[0, 3], [2, 2], [4, 3]]); degs = []; beats = []; const cells = [[1, 1, 2], [2, 1, 1], [1.5, 0.5, 2], [3, 1], [1, 2, 1]]; const cell = cells[Math.floor(this.r() * cells.length)]!;
      for (let i = 0; i < n; i++) { degs.push(d); beats.push(cell[i % cell.length]! * this.rr(0.9, 1.3)); d += this.pick<number>([[-1, 30], [1, 22], [-2, 14], [2, 10], [0, 5], [3, 4], [-3, 5]]); d = clamp(d, -3, 7); }
      degs[degs.length - 1] = this.pick<number>([[0, 5], [4, 3], [-1, 2]]); beats[beats.length - 1] = 5; }
    else if (kind === "bells") { degs = [this.pick<number>([[4, 3], [7, 2], [2, 2]]), this.pick<number>([[0, 3], [3, 2], [4, 2]])]; beats = [3, 6]; }
    const oct = kind === "bells" ? 12 : this.pick<number>([[0, 6], [12, 1]]), drop = this.rr(0, 0.22), timbre = this.pick<"box" | "felt" | "bell">([["box", 55], ["felt", 30], ["bell", 15]]);
    const out: number[] = []; let x = t; const vol = this.rr(0.26, 0.34);
    for (let i = 0; i < degs.length; i++) {
      const dur = beats[i]! * beat * this.rr(0.92, 1.12);
      if (!(i > 0 && i < degs.length - 1 && this.r() < drop)) { const m = r0 + this.semi(sc, degs[i]!) + oct + (this.r() < 0.03 ? 1 : 0); this.note("menu", timbre, x, m, dur * 1.8 + 1.5, vol * (i === 0 ? 1 : this.rr(0.75, 1)), this.rr(-0.15, 0.15)); out.push(m); }
      x += dur;
    }
    const total = x - t;
    // pad chord under the phrase
    const cd = this.pick<number>([[0, 35], [5, 20], [3, 15], [4, 12], [2, 18]]), root = 45 + this.trans - 12 + 12;
    if (this.r() < 0.8) for (const k of [0, 2, 4]) this.bow("menu", t + k * 0.15, mf(root + this.semi(sc, cd + k)), total * 0.5, 0.04, 3.8, 5, this.rr(-0.35, 0.35));
    if (this.r() < 0.5) this.sub("menu", t, mf(root + this.semi(sc, cd) - 12), total * 0.4, 0.07, 2.5, 4);
    this.record(t, "menu", kind, out);
    return total + 2;
  }

  private hubPhrase(t: number): number {
    const r0 = 62 + this.trans, sc = DORIAN, n = 2 + Math.floor(this.r() * 4), beat = this.rr(1.4, 2.3), kind = this.pick<Flavour["fragTimbre"]>([["box", 28], ["felt", 38], ["harm", 20], ["bell", 14]]);
    let d = this.pick<number>([[0, 4], [2, 3], [4, 3], [-1, 1]]), x = t; const out: number[] = [];
    for (let i = 0; i < n; i++) { const m = r0 + this.semi(sc, d); this.note("hub", kind, x, m, 4.2, this.rr(0.1, 0.16), this.rr(-0.4, 0.4)); out.push(m); x += beat * this.pick<number>([[1, 5], [1.5, 3], [2, 2], [0.5, 1]]); d += this.pick<number>([[-1, 28], [1, 22], [-2, 14], [2, 12], [0, 4], [-3, 6], [3, 6]]); d = clamp(d, -3, 7); }
    this.record(t, "hub", "wander" + n, out); return x - t;
  }

  /** deep slow chord swell on a random-walking scale degree: never the same pitch, 8-16 s long, soft attack. */
  private swell(id: SceneId, fl: Flavour, t: number): number {
    let d = (this.swellDeg[id] ?? 0) + this.pick<number>([[0, 1], [1, 3], [-1, 3], [2, 3], [-2, 3], [3, 2], [-3, 2]]); d = ((d % 7) + 7) % 7; this.swellDeg[id] = d;
    const root = fl.root + this.trans + this.pick<number>([[0, 4], [12, 3], [-12, 1]]) + this.semi(fl.scale, d), hold = this.rr(2, 5.5), a = this.rr(3.2, 6.2), rel = this.rr(4.5, 8);
    const dyad = this.pick<number>([[7, 36], [12, 24], [3, 18], [5, 10], [4, 6], [1, 6]]), vol = this.rr(0.11, 0.17);
    if (id === "sub_basalt") { this.sub(id, t, mf(root - 12), hold + 2, vol * 0.9, a, rel); this.sub(id, t + 0.3, mf(root) * 0.998, hold, vol * 0.5, a, rel); }
    else if (this.r() < 0.32) { this.harm(id, t, mf(root), a + hold + rel, vol * 0.8, this.rr(-0.4, 0.4)); this.sub(id, t + 0.4, mf(root - 12), hold + 2, vol * 0.9, a, rel); }
    else { this.bow(id, t, mf(root), hold, vol, a, rel, this.rr(-0.3, 0.3)); this.bow(id, t + this.rr(0.5, 2), mf(root + dyad), hold, vol * 0.6, a, rel, this.rr(-0.5, 0.5)); this.sub(id, t, mf(root - 12), hold + 2, vol * 0.95, a, rel); /* sub root: the swell is the biome's low end (a window with one swell and noise textures flaked the bass floor) */ }
    if (id === "scribble_core" && this.r() < 0.5) this.bow(id, t + 1, mf(root + 1), 0.5, vol * 0.4, a * 0.6, rel * 0.6, this.rr(-0.6, 0.6));
    this.record(t, id, "swell", [root, root + dyad]); return a + hold;
  }
  /** 1-4 note melodic fragment with varied contour (walk, lament, sigh, echo) and secondary timbre accents. */
  private fragment(id: SceneId, fl: Flavour, t: number): number {
    const shape = this.pick<"walk" | "lament" | "sigh" | "echo">([["walk", 45], ["lament", 22], ["sigh", 18], ["echo", 15]], this.lastKind[id] as never);
    this.lastKind[id] = shape;
    const altTimbre: Record<Flavour["fragTimbre"], Flavour["fragTimbre"]> = { breath: "harm", bell: "wire", felt: "harm", box: "felt", harm: "breath", wire: "bell" };
    const timbre = this.r() < 0.65 ? fl.fragTimbre : altTimbre[fl.fragTimbre];
    const n = shape === "echo" ? 2 : shape === "sigh" ? 2 : this.pick<number>([[1, 3], [2, 4], [3, 4], [4, 2]]);
    const beat = this.rr(1.6, 3.2); let d = this.pick(fl.deg), x = t; const out: number[] = [];
    const base = fl.root + this.trans + 24 + this.pick<number>([[0, 6], [12, 2], [-12, 1]]), scale = this.lucDeep() > 0.5 ? CLUSTER : fl.scale;
    const pan = this.rr(-0.6, 0.6);
    for (let i = 0; i < n; i++) {
      if (shape === "walk" && i > 0 && this.r() < 0.18) { x += beat; continue; }
      const m = base + this.semi(scale, d);
      const vol = shape === "echo" && i === 1 ? this.rr(0.09, 0.13) : this.rr(0.16, 0.24);
      this.note(id, timbre, x, m, 5, vol, shape === "echo" && i === 1 ? -pan : pan);
      out.push(m);
      x += beat * (shape === "sigh" ? 0.75 : this.rr(0.8, 1.4));
      if (shape === "lament") d -= this.pick<number>([[1, 6], [2, 3]]);
      else if (shape === "sigh") d -= 1;
      else if (shape === "echo") { /* repeat same pitch an octave or unison softly across stereo */ }
      else d += this.pick<number>([[-1, 26], [1, 20], [-2, 14], [2, 10], [3, 6], [-3, 8], [0, 3]]);
    }
    // a soft sub-root under every fragment: a sparse window of bells alone has no low end at all (the audio test's bass floor flaked on those seeds)
    this.sub(id, t, mf(fl.root + this.trans - 12), Math.max(4, x - t + 2), 0.15, 1.2, 4);
    this.record(t, id, "frag_" + shape + n, out); return x - t;
  }
  private texture(id: SceneId, E: EvReg) {
    const p = () => this.rr(-0.8, 0.8), pm = () => 48 + this.trans + this.semi(this.fl(id).scale, Math.floor(this.r() * 8));
    if (id === "timber_shafts") {
      E(id, "knock", 14, 40, (t) => { const n = 1 + Math.floor(this.r() * 3), f = mf(pm() + 12); let x = t; for (let i = 0; i < n; i++) { this.voice(id, x, f, [["sine", 1, 1], ["sine", 2.2, 0.2]], 0.002, 0, 0.14, 0.12, 1500, p(), 0.7); x += this.rr(0.4, 1.4); } this.record(t, id, "knock", [n]); });
      E(id, "creak", 18, 46, (t) => { const f = mf(pm()), d = this.rr(1.5, 3); this.voice(id, t, f, [["sawtooth", 1, 0.6], ["sine", 1, 0.5]], d * 0.45, 0, d * 0.55, 0.05, 520, p(), this.rr(0.8, 1.25)); this.record(t, id, "creak", [f]); });
      E(id, "draft", 28, 66, (t) => { const hi = this.r() < 0.5, d = this.rr(3.5, 7.5), pn = p(), f0 = hi ? this.rr(320, 560) : this.rr(105, 190), f1 = hi ? f0 * this.rr(0.75, 1.35) : f0 * this.rr(1.2, 1.7); this.nz(id, t, hi ? "pink" : "brown", d * 0.4, 0, d * 0.6, hi ? 0.04 : 0.065, "bandpass", f0, f1, hi ? 5 : 1.5, pn); this.record(t, id, "draft", [Math.round(f0)]); }, { first: [9, 26] });
    } else if (id === "seepage") {
      E(id, "drips", 7, 20, (t) => { const n = 2 + Math.floor(this.r() * 5); let x = t; const out: number[] = []; for (let i = 0; i < n; i++) { const m = pm() + 24 + (this.r() < 0.5 ? 12 : 0); this.voice(id, x, mf(m), [["sine", 1, 1]], 0.003, 0, 0.35, 0.09, 2400, p(), 0.62); out.push(m); x += this.rr(1.2, 5.5); } this.record(t, id, "drips", out); return x - t; });
      E(id, "water", 25, 55, (t) => { const d = this.rr(5, 9); this.nz(id, t, "pink", d * 0.4, 0, d * 0.6, 0.07, "bandpass", this.rr(300, 500), this.rr(450, 800), 1.2, p()); });
      E(id, "plop", 16, 42, (t) => { const m = pm() + 12, f = mf(m); this.voice(id, t, f, [["sine", 1, 1]], 0.004, 0, 0.22, 0.09, 1800, p(), 1.48); this.record(t, id, "plop", [m]); });
    } else if (id === "sub_basalt") {
      E(id, "thunk", 20, 55, (t) => { const m = 31 + this.trans + this.pick<number>([[0, 3], [5, 2], [7, 2]]); this.thud(id, t, mf(m), 0.4, 0.5); this.nz(id, t, "pink", 0.002, 0, 0.12, 0.08, "lowpass", 900, 400, 0.7); this.record(t, id, "thunk", [m]); });
      E(id, "hum", 30, 70, (t) => { const f = this.pick<number>([[50, 3], [55, 2], [49, 1]]), d = this.rr(7, 12); this.voice(id, t, f, [["sine", 1, 1], ["sine", 2, 0.25], ["sine", 3, 0.1]], d * 0.45, 0, d * 0.55, 0.06, 700); this.record(t, id, "hum", [f]); }, { first: [6, 20] });
      E(id, "ventsigh", 24, 56, (t) => { const d = this.rr(5, 8.5), f = this.rr(110, 190); this.nz(id, t, "brown", d * 0.45, 0, d * 0.55, 0.09, "bandpass", f, f * 0.72, 1.8, p()); this.record(t, id, "ventsigh", [Math.round(f)]); });
    } else {
      E(id, "pencil", 9, 28, (t) => { const n = 2 + Math.floor(this.r() * 4); let x = t; for (let i = 0; i < n; i++) { const f = this.rr(800, 1700); this.nz(id, x, "pink", 0.02, 0, this.rr(0.12, 0.4), 0.03, "bandpass", f, f * this.rr(0.6, 1.5), 3, p()); x += this.rr(0.1, 0.5); } this.record(t, id, "pencil", [n]); });
      E(id, "whisp", 25, 60, (t) => { const m = pm() + 12; this.choir(id, t, mf(m), this.rr(5, 9), 0.022, p()); this.record(t, id, "whisp", [m]); });
      E(id, "ghostpair", 22, 52, (t) => { const m = pm() + 12, d = this.rr(4, 7), pn = p(); this.harm(id, t, mf(m), d, 0.045, pn); this.harm(id, t + 0.7, mf(m) * this.rr(1.045, 1.075), d * 0.85, 0.035, -pn); this.record(t, id, "ghostpair", [m]); });
    }
  }
  /** calm-but-uneasy: warm 2-4 note lullaby arpeggio in lydian across varied voicings; ~1 in 4 contains one 'wrong' (flat) note, played softer. */
  private elevArp(t: number, sc: SceneId = "elev"): number {
    const r0 = 60 + this.trans + (sc === "elev" ? this.elevShift() : 0), n = this.pick<number>([[3, 5], [4, 3], [2, 2]]), beat = this.rr(1.3, 2.2);
    const tmpls = [[0, 4, 2, 7, 9, 5], [0, 2, 4, 6, 4, 2], [4, 7, 9, 6, 4, 0], [0, 4, 7, 11, 7, 4]];
    const tmpl = tmpls[Math.floor(this.r() * tmpls.length)]!;
    let x = t; const out: number[] = [];
    const wrong = sc === "elev" && this.r() < 0.28 ? Math.floor(this.r() * n) : -1;
    const kind: Flavour["fragTimbre"] = sc === "safe" && this.r() < 0.35 ? "harm" : "felt";
    for (let i = 0; i < n; i++) { let m = r0 + this.semi(LYDIAN, tmpl[(this.elevNote + i) % tmpl.length]!); if (i === wrong) m -= 1; this.note(sc, kind, x, m, 3.2, i === wrong ? 0.1 : 0.15, this.rr(-0.3, 0.3)); out.push(m); x += beat * this.rr(0.85, 1.2); }
    this.elevNote += this.pick<number>([[1, 3], [2, 2], [3, 1]]); this.record(t, sc, wrong >= 0 ? "arp-wrong" : "arp", out); return x - t;
  }
  /** One bar of the Foreman chase. Rhythm cells chosen by weighted draw (never the same twice in a row), a break bar every 6-10 bars. */
  private chaseBar(t: number): number {
    const b = this.chBeat, e = b / 2, bar = this.chBar++, f = this.w.chase, thr = this.s.threat, root = 40 + this.trans;
    const cells: [number[], number][] = [[[0, 3, 6], 5], [[0, 4], 4], [[0, 2, 3, 6], 3], [[0, 5, 6], 3], [[0, 3, 4, 7], 2], [[0, 6], 3], [[0, 3, 5], 3]];
    const isBreak = bar % this.pick<number>([[6, 2], [8, 3], [10, 2]]) === 5 && bar > 2;
    if (!isBreak) {
      let ci = this.chCell; for (let k = 0; k < 4 && ci === this.chCell; k++) { const pc = this.pick<number[]>(cells); ci = cells.findIndex((c) => c[0] === pc); } this.chCell = ci;
      for (const p of cells[ci]![0]) { this.voice("chase", t + p * e, 105, [["sine", 1, 1], ["sine", 0.5, 0.35]], 0.004, 0, 0.34, 0.75 * f, 220, 0, 0.42); }
      if (this.r() < 0.7) { const p = this.pick<number>([[2, 2], [5, 3], [7, 2], [3, 1]]), m = this.pick<number>([[64, 2], [67, 2], [60, 2], [71, 1]]) + this.trans; this.bellS("chase", t + p * e, mf(m - 12) * (1 + this.warp()), 1.1, 0.13 * f, this.rr(-0.4, 0.4)); }
      if (bar % 2 === 0) { const m = root + this.semi(PHRYG, this.pick<number>([[0, 40], [1, 12], [3, 14], [4, 10], [7, 10]])); this.voice("chase", t, mf(m), [["sawtooth", 1, 0.6, -6], ["sawtooth", 1, 0.6, 6]], 0.12, b * 2.2, 0.7, 0.09 * f, 380); this.record(t, "chase", "bar" + ci, [m]); }
      if (bar % 4 === 3 && thr > 0.3) this.nz("chase", t, "pink", b * 3, 0, 0.3, 0.07 * f, "bandpass", 250, 1300, 1.5, this.rr(-0.5, 0.5));
    } else { this.nz("chase", t, "pink", b * 3.2, 0, 0.2, 0.1 * f, "bandpass", 200, 1500, 1.8); this.thud("chase", t + b * 3.5, 70, 0.8 * f, 0.7); this.record(t, "chase", "break", []); }
    return b * 4;
  }

  /** semitone shift (-6..5) of the elevator lullaby tonic toward the NEXT floor's palette root. */
  private elevShift(): number {
    const nb = this.tgt.nextBiome; if (!nb || !FLAV[nb as SceneId]) return 0;
    const d = (((paletteFor(nb, this.tgt.nextTheme).root - 38) % 12) + 12) % 12; return d >= 6 ? d - 12 : d;
  }
  /** Theme-specific extra textures. Registered once per exploration scene; `cond` keeps them silent unless that theme is the current one. */
  private themeTextures(id: SceneId, E: EvReg) {
    const p = () => this.rr(-0.8, 0.8), on = (th: ThemeId) => () => this.pal.theme === th;
    const pm = () => this.pal.root + this.trans + this.semi(this.pal.scale, Math.floor(this.r() * 8));
    const F = { first: [4, 12] as [number, number] };
    // flooded_shaft: dense pitched drips on a 0.5 s grid + slow lapping water + muted submerged thump
    E(id, "drip2", 16, 34, (t) => { const n = 4 + Math.floor(this.r() * 6); let x = t; const out: number[] = []; for (let i = 0; i < n; i++) { if (this.r() < 0.3) { x += 0.5; continue; } const m = pm() + 24 + (this.r() < 0.4 ? 12 : 0); this.voice(id, x, mf(m), [["sine", 1, 1]], 0.003, 0, 0.4, 0.08, 2200, p(), 0.6); out.push(m); x += 0.5 * (this.r() < 0.25 ? 2 : 1); } this.record(t, id, "drip2", out); return x - t; }, { ...F, cond: on("flooded_shaft") });
    E(id, "lap", 18, 40, (t) => { const d = this.rr(6, 10); this.nz(id, t, "pink", d * 0.45, 0, d * 0.55, 0.075, "bandpass", this.rr(260, 420), this.rr(500, 800), 1, p()); this.record(t, id, "lap", [d]); }, { ...F, cond: on("flooded_shaft") });
    E(id, "submerge", 24, 52, (t) => { const m = this.pal.root + this.trans; this.sub(id, t, mf(m - 12), 2.2, 0.12, 2.5, 4); this.nz(id, t, "brown", 2.2, 0, 3.8, 0.06, "lowpass", 160, 90, 0.9, p()); this.record(t, id, "submerge", [m]); }, { ...F, cond: on("flooded_shaft") });
    // rust_gallery: ringing metal + distant grinding + swaying chain
    E(id, "clank", 18, 40, (t) => { const f = mf(pm() + 12); this.voice(id, t, f, [["sine", 1, 1], ["sine", 2.76, 0.4], ["sine", 5.4, 0.18]], 0.002, 0, 3.2, 0.09, 3200, p()); this.record(t, id, "clank", [f]); }, { ...F, cond: on("rust_gallery") });
    E(id, "grind", 22, 48, (t) => { const d = this.rr(4, 7), f = mf(pm() - 12); this.voice(id, t, f, [["sawtooth", 1, 0.7], ["sawtooth", 1.01, 0.5]], d * 0.4, 0, d * 0.6, 0.045, 300, p(), this.rr(0.8, 1.15)); this.record(t, id, "grind", [f]); }, { ...F, cond: on("rust_gallery") });
    E(id, "chainsway", 20, 46, (t) => { const n = 2 + Math.floor(this.r() * 3), pn = p(); let x = t; for (let i = 0; i < n; i++) { const f = mf(pm() + 12) * this.rr(0.95, 1.1); this.wire(id, x, f, 1.4, 0.055, pn); x += this.rr(0.35, 0.85); } this.record(t, id, "chainsway", [n]); }, { ...F, cond: on("rust_gallery") });
    // bone_cellar: tiny rattles + very low choir + hollow bone-flute sigh
    E(id, "rattle", 16, 38, (t) => { const n = 3 + Math.floor(this.r() * 4); let x = t; const pn = p(); for (let i = 0; i < n; i++) { this.nz(id, x, "white", 0.001, 0, 0.04, 0.04, "bandpass", this.rr(2200, 4200), 3000, 6, pn); x += this.rr(0.05, 0.22); } this.record(t, id, "rattle", [n]); }, { ...F, cond: on("bone_cellar") });
    E(id, "choirLow", 30, 65, (t) => { const m = pm() - 12; this.choir(id, t, mf(m), this.rr(7, 11), 0.018, p()); this.record(t, id, "choirLow", [m]); }, { first: [8, 20], cond: on("bone_cellar") });
    E(id, "boneflute", 22, 48, (t) => { const m = pm() + 12, pn = p(); this.breath(id, t, mf(m), 3.6, 0.09, pn); this.breath(id, t + 1.8, mf(m - 3), 4.2, 0.075, pn * 0.6); this.record(t, id, "boneflute", [m, m - 3]); }, { ...F, cond: on("bone_cellar") });
    // crimson_vein: heartbeat bed + wet low squelches + warm sub pulse sigh
    E(id, "heartbeat", 0, 0, (t) => { const bpm = 52 + 12 * (0.5 + 0.5 * Math.sin(t * 0.05)); this.thud(id, t, 54, 0.12, 0.22); this.thud(id, t + 0.22, 48, 0.08, 0.2); return 60 / bpm; }, { thr: 0.4, first: [0.5, 2], cond: on("crimson_vein") });
    E(id, "squelch", 14, 34, (t) => { this.nz(id, t, "brown", 0.05, 0, this.rr(0.3, 0.7), 0.1, "bandpass", this.rr(140, 220), this.rr(70, 110), 3, p()); this.record(t, id, "squelch", [0]); }, { ...F, cond: on("crimson_vein") });
    E(id, "veinsigh", 20, 44, (t) => { const m = this.pal.root + this.trans; this.sub(id, t, mf(m - 12), 2.5, 0.14, 2.5, 4); this.harm(id, t + 0.6, mf(m + 6), 4.5, 0.045, p()); this.record(t, id, "veinsigh", [m, m + 6]); }, { ...F, cond: on("crimson_vein") });
    // static_hall: crackle bursts + detuned radio pair + distant numbers-station interval
    E(id, "crackle", 6, 20, (t) => { const n = 1 + Math.floor(this.r() * 4); let x = t; const pn = p(); for (let i = 0; i < n; i++) { this.nz(id, x, "white", 0.002, 0, this.rr(0.02, 0.08), 0.05, "highpass", 3000, 3000, 0.7, pn); x += this.rr(0.04, 0.3); } this.record(t, id, "crackle", [n]); }, { first: [2, 7], cond: on("static_hall") });
    E(id, "radio", 24, 55, (t) => { const f = mf(pm() + 12), pn = p(); this.voice(id, t, f, [["sine", 1, 1], ["sine", 1.06, 0.8]], 1.4, 0, 3.4, 0.03, 2400, pn); this.record(t, id, "radio", [f]); }, { ...F, cond: on("static_hall") });
    E(id, "numtone", 22, 50, (t) => { const m0 = pm() + 12, m1 = m0 + this.pick<number>([[5, 3], [6, 2], [-5, 3]]), pn = p(); this.voice(id, t, mf(m0), [["sine", 1, 1], ["triangle", 2, 0.12]], 0.04, 0.35, 0.6, 0.05, 1600, pn); this.voice(id, t + 0.8, mf(m1), [["sine", 1, 1], ["triangle", 2, 0.12]], 0.04, 0.4, 0.9, 0.045, 1600, pn); this.record(t, id, "numtone", [m0, m1]); }, { ...F, cond: on("static_hall") });
    // foremans_rest: anvil strike + bowed fifth swell + distant shift-change iron bell
    E(id, "anvil", 20, 35, (t) => { this.thud(id, t, 38, 0.3, 0.5); this.voice(id, t, 190, [["sine", 1, 1], ["sine", 2.76, 0.35], ["sine", 5.4, 0.15]], 0.002, 0, 4.5, 0.07, 2600, p()); this.record(t, id, "anvil", [38]); }, { first: [6, 14], cond: on("foremans_rest") });
    E(id, "fifth", 26, 50, (t) => { const m = this.pal.root + this.trans; this.bow(id, t, mf(m), 3, 0.09, 5, 6); this.bow(id, t + 0.6, mf(m + 7), 3, 0.06, 5, 6); this.record(t, id, "fifth", [m]); }, { first: [8, 18], cond: on("foremans_rest") });
    E(id, "shiftbell", 24, 48, (t) => { const m = this.pal.root + this.trans + 12, pn = p(); this.bellS(id, t, mf(m), 5, 0.095, pn); this.bellS(id, t + 2.1, mf(m), 5.5, 0.07, pn); this.record(t, id, "shiftbell", [m]); }, { first: [10, 22], cond: on("foremans_rest") });
  }
  /** safe / dark / boss / deep scene content. */
  private buildAreaScenes(E: EvReg) {
    // SAFE: warm lydian lullaby, one soft music-box note now and then, no dissonance
    E("safe", "lullaby", 5, 10, (t) => this.elevArp(t, "safe"), { first: [0.5, 3], thr: 0.1 });
    E("safe", "safepad", 16, 28, (t) => { const r = 48 + this.trans, d = this.pick<number>([[0, 40], [4, 20], [-3, 20], [2, 20]]); for (const k of [0, 4]) this.bow("safe", t, mf(r + this.semi(LYDIAN, d + k)), 3.5, 0.04, 3.5, 5, this.rr(-0.3, 0.3)); this.record(t, "safe", "pad", [r + d]); }, { first: [0.5, 3], thr: 0.1 });
    E("safe", "musicbox", 10, 18, (t) => { const m = 72 + this.trans + this.pick<number>([[0, 3], [4, 2], [7, 3], [11, 1]]); this.box("safe", t, mf(m), 3.5, 0.06, this.rr(-0.5, 0.5)); this.record(t, "safe", "box", [m]); }, { first: [1.5, 5], thr: 0.1 });
    // DARK (powerless): sub swell, dead air, an occasional failing generator + transformer sigh
    E("dark", "subswell", 14, 24, (t) => { const m = 28 + this.trans + this.pick<number>([[0, 3], [2, 2], [-2, 1]]); this.sub("dark", t, mf(m), 3, 0.2, 4, 6); this.sub("dark", t + 0.4, mf(m + 7), 2.5, 0.08, 4, 5); this.record(t, "dark", "subswell", [m]); }, { first: [0.5, 3], thr: 0.1 });
    E("dark", "deadair", 8, 16, (t) => { const d = this.rr(5, 8); this.nz("dark", t, "brown", d * 0.4, 0, d * 0.6, 0.08, "lowpass", 90, 70, 0.7); this.record(t, "dark", "deadair", [d]); }, { first: [0.2, 2], thr: 0.1 });
    E("dark", "cough", 18, 45, (t) => { const m = 40 + this.trans + this.pick<number>([[0, 2], [3, 2], [7, 1]]); this.voice("dark", t, mf(m), [["sine", 1, 1], ["sine", 2.01, 0.2]], 0.01, 0, 2.2, 0.16, 500, 0, 0.6); this.bellS("dark", t + 0.1, mf(m + 24) * (1 + this.warp()), 3.5, 0.03, this.rr(-0.5, 0.5)); this.record(t, "dark", "cough", [m]); }, { first: [6, 18], thr: 0.1 });
    // DEEP (floors 7+): slow low swell + a stone groan + sunken abyss chime; drone-free
    E("deep", "deepswell", 16, 30, (t) => { const m = 28 + Math.floor(this.r() * 7) + this.trans; this.sub("deep", t, mf(m), 2.5, 0.16, 5, 7); this.record(t, "deep", "swell", [m]); }, { first: [2, 8], thr: 0.1 });
    E("deep", "groan", 24, 55, (t) => { const d = this.rr(4, 8), f = mf(33 + this.trans + Math.floor(this.r() * 5)); this.voice("deep", t, f, [["sawtooth", 1, 0.5], ["sine", 1, 0.5]], d * 0.5, 0, d * 0.5, 0.04, 260, this.rr(-0.5, 0.5), this.rr(0.85, 0.97)); this.record(t, "deep", "groan", [f]); }, { first: [8, 20], thr: 0.1 });
    E("deep", "abyssbell", 28, 60, (t) => { const m = 40 + this.trans + this.pick<number>([[0, 3], [1, 2], [6, 2]]); this.bellS("deep", t, mf(m), 6.5, 0.075, this.rr(-0.5, 0.5)); this.record(t, "deep", "abyssbell", [m]); }, { first: [12, 26], thr: 0.1 });
    // BOSS: continuous half-time heavy bar
    E("boss", "bar", 0, 0, (t) => this.bossBar(t), { first: [0.05, 0.1], thr: 0.1 });
    this.enter.boss = () => { this.bsBar = 0; this.bsCell = -1; };
  }
  /** One bar of boss music: 60-70 bpm (x1.2 in phase 2), tolling bell every 4th bar, bowed cluster on bar 3, cells from a boss-only list. Max ~8 voices per bar. */
  private bossBar(t: number): number {
    const bar = this.bsBar++, ph2 = this.s.b2 > 0.5, b = 60 / (this.rr(60, 70) * (ph2 ? 1.2 : 1)), f = this.w.boss, root = 36 + this.trans;
    const cells = [[0, 6], [0, 3], [0, 4, 7], [0, 5], [0, 3, 6]]; let ci = this.bsCell; for (let k = 0; k < 5 && ci === this.bsCell; k++) ci = Math.floor(this.r() * cells.length); this.bsCell = ci;
    const e = b / 2;
    for (const p of cells[ci]!) this.voice("boss", t + p * e, 96, [["sine", 1, 1], ["sine", 0.5, 0.4]], 0.004, 0, 0.45, 0.65 * f, 220, 0, 0.4);
    if (bar % 4 === 0) { this.bellS("boss", t, mf(root + 12) * 0.9, 4, 0.28 * f, 0); this.sub("boss", t, mf(root), b * 2, 0.16 * f, 0.05, 2.5); }
    else if (bar % 4 === 2) { const m = root + 12; for (const k of [0, 1, 6]) this.bow("boss", t, mf(m + k), b * 1.5, 0.045 * f, b * 1.6, b * 1.4, this.rr(-0.4, 0.4)); }
    else if (this.r() < 0.5) this.sub("boss", t + b, mf(root + this.pick<number>([[0, 3], [1, 2], [-2, 1]])), b * 1.2, 0.1 * f, 0.1, 1.5);
    if (ph2 && bar % 2 === 1) {
      this.bow("boss", t, mf(root + 48), b * 1.6, 0.05 * f, 0.4, 1.2, this.rr(-0.3, 0.3));
      this.bow("boss", t, mf(root + 49), b * 1.6, 0.04 * f, 0.4, 1.2, this.rr(-0.3, 0.3));
      if (bar % 4 === 3) this.wire("boss", t + b * 2, mf(root + 24), 1.8, 0.11 * f, this.rr(-0.4, 0.4));
    }
    this.record(t, "boss", "bar" + ci + (ph2 ? "b" : ""), [root]); return b * 4;
  }
  /** one-shot rising fifth when the power returns. Rides the sting bus (always audible, does not duck the other scenes). */
  private relief(t: number) {
    const r = 55 + this.trans; this.felt("sting", t, mf(r + 7), 4, 0.16, -0.2, 0.15); this.felt("sting", t + 0.9, mf(r + 12 + 7), 5, 0.14, 0.2, 0.15); this.record(t, "sting", "relief", [r + 7, r + 19]);
  }

  // ───────────── stings ─────────────
  /** Run-end stinger. wipe = somber descending minor; extract = hopeful-ish rising lydian. Quiets other scenes ~10 s. */
  sting(kind: StingKind, at = this.c.currentTime + 0.05) {
    const t = at, r = 45 + this.trans; this.stingUntil = t + 11;
    if (kind === "wipe") {
      const seq = [[12 + 7, 0], [12 + 3, 2.2], [12 + 0, 4.6], [-5, 7.6]];
      for (const [d, o] of seq) this.felt("sting", t + o!, mf(r + 12 + d!), 5.5, 0.2, this.rr(-0.2, 0.2), 0.12);
      for (const k of [0, 3, 7]) this.bow("sting", t + 0.2, mf(r + k), 4, 0.075, 2.5, 6);
      this.sub("sting", t + 4.4, mf(r - 12), 2.5, 0.28, 1.5, 4.5); this.record(t, "sting", "wipe", seq.map((s) => r + 12 + s[0]!));
    } else {
      const seq = [[0, 0], [4, 1.6], [7, 3.2], [11, 5], [14, 6.8]], c0 = 60 + this.trans;
      for (const [d, o] of seq) this.box("sting", t + o!, mf(c0 + d!), 5, 0.17, this.rr(-0.25, 0.25));
      for (const k of [0, 7, 11]) this.bow("sting", t + 0.2, mf(c0 - 12 + k), 4.5, 0.06, 2.8, 5);
      this.bellS("sting", t + 6.8, mf(c0 + 26), 4, 0.05); this.record(t, "sting", "extract", seq.map((s) => c0 + s[0]!));
    }
  }

  // ───────────── public API ─────────────
  setState(p: Partial<MusicState>) {
    const t = this.tgt;
    if (p.biome !== undefined) t.biome = p.biome;
    if (p.lucidity !== undefined) t.lucidity = clamp(p.lucidity, 0, 100);
    if (p.collapse !== undefined) t.collapse = clamp(p.collapse);
    if (p.threat !== undefined) t.threat = clamp(p.threat);
    if (p.inElevator !== undefined) t.inElevator = p.inElevator;
    if (p.down !== undefined) t.down = p.down;
    if (p.chase !== undefined) t.chase = p.chase;
    if (p.floor !== undefined) t.floor = clamp(Math.floor(p.floor) || 1, 1, 99);
    if (p.flooded !== undefined) t.flooded = p.flooded;
    if (p.powerless !== undefined) t.powerless = p.powerless;
    if (p.boss !== undefined) t.boss = p.boss;
    if (p.boss2 !== undefined) t.boss2 = p.boss2;
    if (p.foreman !== undefined) t.foreman = p.foreman;
    if (p.safe !== undefined) t.safe = p.safe;
    if (p.nextBiome !== undefined) t.nextBiome = p.nextBiome;
    if (p.nextTheme !== undefined) t.nextTheme = THEME_IDS.includes(p.nextTheme as ThemeId) ? p.nextTheme : "";
    if (p.theme !== undefined) t.theme = THEME_IDS.includes(p.theme as ThemeId) ? p.theme : "";
    if (p.biome !== undefined || p.theme !== undefined || p.floor !== undefined) this.resolvePal();
  }
  /** re-resolve the palette; on a biome/theme change re-arm the exploration events so new textures start after their `first` delay. */
  private resolvePal() {
    const t = this.tgt, np = paletteFor(t.biome, t.theme, t.floor), changed = np.theme !== this.pal.theme || np.root !== this.pal.root || np.scale !== this.pal.scale;
    this.pal = np;
    if (changed) for (const e of this.evs) if (EXPLORE.includes(e.scene)) e.next = 0;
  }
  /** raw (un-debounced) layer flags; boss/safe/dark/powerless only exist inside a run (not menu/hub). */
  private rawFlags() { const t = this.tgt, run = t.biome !== "menu" && t.biome !== "hub"; return { safe: run && !!t.safe, dark: run && !!t.powerless, boss: run && !!t.boss, chase: !!t.chase }; }
  /** Realtime tick: smooth state (slow crossfades), push params ~10x/s, schedule events 0.6 s ahead. */
  update(dt: number) {
    const t = this.tgt, s = this.s, k = (tau: number) => 1 - Math.exp(-dt / tau);
    BIOME_SCENES.forEach((b, i) => { s.bw[i] = lerp(s.bw[i]!, b === t.biome ? 1 : 0, k(this.slowIn > 0 ? 5 : 3.2)); }); // 5 s crossfade into a new floor right after the elevator doors open
    s.luc = lerp(s.luc, t.lucidity, k(1)); s.col = lerp(s.col, t.collapse, k(1.5)); s.threat = lerp(s.threat, t.threat, k(t.threat > s.threat ? 1.2 : 4));
    s.elev = lerp(s.elev, t.inElevator ? 1 : 0, k(2.8)); s.down = lerp(s.down, t.down ? 1 : 0, k(0.8)); s.chase = lerp(s.chase, this.hold.chase.value ? 1 : 0, k(this.hold.chase.value ? 1.6 : 4));
    s.gate = lerp(s.gate, this.c.currentTime < this.stingUntil ? 0.12 : 1, k(1.2));
    // debounce + smooth the area flags (boss/chase on at once, off after 4-5 s; safe/dark on after 0.5 s, off after 4 s)
    const raw = this.rawFlags(), ms = dt * 1000, h = this.hold, wasDark = h.dark.value;
    h.safe.update(raw.safe, ms); h.dark.update(raw.dark, ms); h.boss.update(raw.boss, ms); h.chase.update(raw.chase, ms);
    this.darkSince = h.dark.value ? this.darkSince + dt : 0;
    if (wasDark && !h.dark.value && this.c.currentTime > 6) this.relief(this.c.currentTime + 0.3);
    s.sf = lerp(s.sf, h.safe.value ? 1 : 0, k(2.5)); s.pw = lerp(s.pw, h.dark.value ? 1 : 0, k(2)); s.bs = lerp(s.bs, h.boss.value ? 1 : 0, k(h.boss.value ? 1 : 5));
    s.fl = lerp(s.fl, t.flooded || this.pal.flood ? 1 : 0, k(0.6)); s.fm = lerp(s.fm, t.foreman ? 1 : 0, k(2)); s.b2 = lerp(s.b2, t.boss2 ? 1 : 0, k(1));
    if (this.prevInElev && !t.inElevator) this.slowIn = 10; this.prevInElev = t.inElevator; this.slowIn = Math.max(0, this.slowIn - dt);
    this.applyT -= dt;
    if (this.applyT <= 0) { this.applyT = 0.1; this.apply(0.5); }
    this.pump(this.c.currentTime + 0.6);
  }
  /** Jump straight to the target state (offline render / first frame). */
  snap() {
    const t = this.tgt, s = this.s;
    s.bw = BIOME_SCENES.map((b) => (b === t.biome ? 1 : 0)); s.luc = t.lucidity; s.col = t.collapse; s.threat = t.threat; s.elev = t.inElevator ? 1 : 0; s.down = t.down ? 1 : 0; s.chase = t.chase ? 1 : 0; s.gate = this.c.currentTime < this.stingUntil ? 0.12 : 1;
    this.resolvePal(); const raw = this.rawFlags();
    this.hold.safe.set(raw.safe); this.hold.dark.set(raw.dark); this.hold.boss.set(raw.boss); this.hold.chase.set(raw.chase);
    s.sf = raw.safe ? 1 : 0; s.pw = raw.dark ? 1 : 0; s.bs = raw.boss ? 1 : 0; s.fl = t.flooded || this.pal.flood ? 1 : 0; s.fm = t.foreman ? 1 : 0; s.b2 = t.boss2 ? 1 : 0; this.prevInElev = t.inElevator; this.slowIn = 0;
    this.apply(0.005);
  }
  /** Schedule every due event up to absolute context time `until`. */
  pump(until: number) {
    const now = this.c.currentTime;
    for (const id of SCENES) {
      const L = this.tl[id], w = this.w[id];
      if (w > 0.25 && !L.entered) { L.entered = true; L.segs = []; this.enter[id]?.(); for (const e of this.evs) if (e.scene === id) e.next = 0; }
      else if (w < 0.05 && L.entered) { L.entered = false; for (const e of this.evs) if (e.scene === id) e.next = 0; }
    }
    for (const e of this.evs) {
      if (this.w[e.scene] <= e.thr) { e.next = 0; continue; }
      if (e.next === 0) e.next = now + this.rr(e.first[0], e.first[1]);
      let guard = 0;
      while (e.next < until && guard++ < 48) {
        const t = Math.max(e.next, now);
        if (!this.isActive(e.scene, t)) { e.next = this.nextActive(e.scene, t) + this.rr(e.first[0], e.first[1]) + 0.01; continue; }
        if (e.cond && !e.cond()) { e.next = t + 1; continue; }
        const dur = e.fire(t) || 0; e.next = t + dur + this.rr(e.min, e.max); if (e.next <= now) e.next = now + 0.01;
      }
    }
  }

  private apply(tc: number) {
    const s = this.s, el = s.elev, ch = s.chase, w = this.w, now = this.c.currentTime, dis = this.lucDis(), deep = this.lucDeep(), dn = s.down, fl = this.tgt.floor ?? 1;
    const L = layerWeights({ el, dn, ch, sf: s.sf, pw: s.pw, bs: s.bs, gate: s.gate });
    s.bw.forEach((v, i) => { const id = BIOME_SCENES[i]!, explore = i >= 2; w[id] = v * (1 - 0.95 * el) * (explore ? 1 - 0.9 * ch : 1 - 0.7 * ch) * s.gate * (explore ? L.biomeMul : 1); });
    w.elev = el * (1 - 0.9 * ch) * s.gate; w.chase = ch * s.gate;
    w.safe = L.safe; w.dark = L.dark; w.boss = L.boss;
    w.deep = (this.tgt.biome === "menu" || this.tgt.biome === "hub" ? 0 : deepWeight(fl)) * (1 - el) * (1 - ch) * (1 - dn) * (1 - 0.7 * s.sf) * (1 - 0.5 * s.bs) * s.gate;
    const thrIn = Math.max(s.threat, 0.3 * s.fm), thrG = smooth(0.12, 0.7, thrIn) * (1 - 0.7 * el) * (1 - 0.5 * ch) * L.tensionMul; w.tension = thrG * s.gate;
    w.madness = Math.max(dis * 0.9, deep) * (1 - 0.8 * el) * s.gate; w.collapse = smooth(0.05, 1, s.col) * s.gate * (1 - 0.6 * el); w.pulse = s.down; w.sting = 1;
    for (const id of SCENES) { this.bus[id].bus.gain.setTargetAtTime(Math.min(1, w[id]) * SC[id].gain, now, tc); }
    const tb = toneBase(this.pal, fl, { fl: s.fl, pw: s.pw, bs: s.bs, sf: s.sf });
    this.tone.frequency.setTargetAtTime(lerp(lerp(lerp(tb, Math.min(tb, 1700), el), Math.max(tb, 3000), ch), 320, s.down), now, 0.6);
    for (const id of EXPLORE) { const own = id === this.tgt.biome ? this.pal.send : SC[id].send; this.bus[id].send.gain.setTargetAtTime(own * (1 + 0.4 * s.fl), now, 1.2); }
    this.outG.gain.setTargetAtTime(0.55 * (1 - 0.2 * s.down), now, 0.4);
    this.revIn.gain.setTargetAtTime(0.65 + 0.2 * el + 0.2 * s.down + 0.25 * s.fl + 0.15 * s.pw, now, 0.6);
  }
  dispose() { for (const n of this.disposables) { try { n.stop(); } catch { /* */ } } this.disposables = []; }
}
