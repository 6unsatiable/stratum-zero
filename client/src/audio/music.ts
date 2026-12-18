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
export interface MusicState { biome: MusicBiome; lucidity: number; collapse: number; threat: number; inElevator: boolean; down: boolean; chase: boolean }
export interface MusicOpts { seed?: number; maxVoices?: number }
export interface PhraseLog { t: number; scene: string; kind: string; sig: string }

const SCENES = ["menu", "hub", "timber_shafts", "seepage", "sub_basalt", "scribble_core", "elev", "chase", "tension", "madness", "collapse", "pulse", "sting"] as const;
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
};
// scales in semitones
const MINOR = [0, 2, 3, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10], PHRYG = [0, 1, 3, 5, 7, 8, 10], LOCRIAN = [0, 1, 3, 5, 6, 8, 10], CLUSTER = [0, 1, 2, 6, 7, 8, 11], LYDIAN = [0, 2, 4, 6, 7, 9, 11];
interface Flavour { root: number; scale: number[]; deg: [number, number][]; fragTimbre: "felt" | "breath" | "bell" }
const FLAV: Partial<Record<SceneId, Flavour>> = {
  timber_shafts: { root: 40, scale: PHRYG, deg: [[0, 30], [4, 24], [3, 14], [1, 8], [5, 10], [7, 14]], fragTimbre: "breath" },
  seepage: { root: 38, scale: DORIAN, deg: [[0, 26], [2, 18], [4, 22], [6, 10], [3, 14], [7, 10]], fragTimbre: "bell" },
  sub_basalt: { root: 43, scale: LOCRIAN, deg: [[0, 34], [4, 12], [3, 18], [1, 8], [7, 20], [5, 8]], fragTimbre: "felt" },
  scribble_core: { root: 49, scale: CLUSTER, deg: [[0, 22], [1, 14], [4, 18], [3, 14], [5, 16], [2, 16]], fragTimbre: "bell" },
};
const HOOK = { degs: [4, 2, 3, 0, -1, 0], beats: [2, 2, 1.5, 3.5, 1.5, 5.5] }; // menu hook in A natural minor scale-steps

type Ev = { scene: SceneId; name: string; next: number; min: number; max: number; first: [number, number]; thr: number; cond?: () => boolean; fire: (t: number) => number | void };
type Tl = { segs: [number, number, boolean][]; entered: boolean };
const mf = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class MusicEngine {
  readonly input: GainNode;
  nodeCount = 0; peakVoices = 0; voicesStarted = 0;
  /** every scheduled phrase (scene, kind, pitch signature) — used by tests to verify non-repetition. Capped. */
  readonly log: PhraseLog[] = [];
  private c: BaseAudioContext; private r: Rng; private maxVoices: number; private ends: number[] = [];
  private tgt: MusicState = { biome: "menu", lucidity: 100, collapse: 0, threat: 0, inElevator: false, down: false, chase: false };
  private s = { bw: BIOME_SCENES.map((b) => (b === "menu" ? 1 : 0)) as number[], luc: 100, col: 0, threat: 0, elev: 0, down: 0, chase: 0, gate: 1 };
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
  private warp() { return this.lucDis() * this.rr(-0.5, 0.5) * 0.035; } // low lucidity: pitch ratio wobble up to ~±1.7%
  private note(sc: SceneId, kind: "box" | "felt" | "bell" | "breath", t: number, midi: number, dur: number, vol: number, pan = 0) {
    const f = mf(midi) * (1 + this.warp());
    if (kind === "box") this.box(sc, t, f, dur, vol, pan); else if (kind === "felt") this.felt(sc, t, f, dur, vol, pan); else if (kind === "bell") this.bellS(sc, t, f, dur, vol, pan); else this.breath(sc, t, f, dur, vol, pan);
  }
  private record(t: number, scene: string, kind: string, midis: number[]) { this.log.push({ t, scene, kind, sig: midis.map((m) => Math.round(m)).join(",") }); if (this.log.length > 400) this.log.shift(); }

  // ───────────── active / silent windows ─────────────
  private seg(sc: SceneId, t: number) {
    const L = this.tl[sc], cfg = SC[sc]; if (!cfg.act[1]) return true;
    const segs = L.segs; if (!segs.length) segs.push([t, t + this.rr(cfg.act[0], cfg.act[1]) * 0.5, true]);
    while (segs[segs.length - 1]![1] <= t + 1) { const l = segs[segs.length - 1]!, on = !l[2], r = on ? cfg.act : cfg.sil; segs.push([l[1], l[1] + this.rr(r[0], r[1]), on]); }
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
    // ── EXPLORATION beds: sparse swells + fragments + textures ──
    for (const id of ["timber_shafts", "seepage", "sub_basalt", "scribble_core"] as SceneId[]) {
      const fl = FLAV[id]!;
      E(id, "swell", 12, 30, (t) => this.swell(id, fl, t), { first: [2, 7] });
      E(id, "frag", 18, 50, (t) => this.fragment(id, fl, t), { first: [8, 20] });
      this.texture(id, fl, E);
    }
    // ── ELEVATOR: calm-but-uneasy lullaby ──
    E("elev", "arp", 3.5, 8, (t) => this.elevArp(t), { first: [0.4, 1.5] });
    E("elev", "elevpad", 14, 26, (t) => { const r = 48 + this.trans, d = this.pick<number>([[0, 40], [4, 20], [-3, 20], [2, 20]]); for (const k of [0, 4]) this.bow("elev", t, mf(r + this.semi(LYDIAN, d + k)), 3, 0.045, 3.5, 5, this.rr(-0.3, 0.3)); }, { first: [0.5, 3] });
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
    const r0 = 62 + this.trans, sc = DORIAN, n = 2 + Math.floor(this.r() * 4), beat = this.rr(1.4, 2.3), kind = this.pick<"box" | "felt" | "bell">([["box", 35], ["felt", 45], ["bell", 20]]);
    let d = this.pick<number>([[0, 4], [2, 3], [4, 3], [-1, 1]]), x = t; const out: number[] = [];
    for (let i = 0; i < n; i++) { const m = r0 + this.semi(sc, d); this.note("hub", kind, x, m, 4.2, this.rr(0.1, 0.16), this.rr(-0.4, 0.4)); out.push(m); x += beat * this.pick<number>([[1, 5], [1.5, 3], [2, 2], [0.5, 1]]); d += this.pick<number>([[-1, 28], [1, 22], [-2, 14], [2, 12], [0, 4], [-3, 6], [3, 6]]); d = clamp(d, -3, 7); }
    this.record(t, "hub", "wander" + n, out); return x - t;
  }

  /** deep slow chord swell on a random-walking scale degree: never the same pitch, 8-16 s long, soft attack. */
  private swell(id: SceneId, fl: Flavour, t: number): number {
    let d = (this.swellDeg[id] ?? 0) + this.pick<number>([[0, 2], [1, 3], [-1, 3], [2, 2], [-2, 2], [3, 1], [-3, 1]]); d = ((d % 7) + 7) % 7; this.swellDeg[id] = d;
    const root = fl.root + this.trans + this.pick<number>([[0, 5], [12, 2]]) + this.semi(fl.scale, d), hold = this.rr(2, 5), a = this.rr(3.5, 6), rel = this.rr(5, 8);
    const dyad = this.pick<number>([[7, 40], [12, 25], [3, 15], [4, 8], [1, 6]]), vol = this.rr(0.12, 0.17);
    if (id === "sub_basalt") { this.sub(id, t, mf(root - 12), hold + 2, vol * 0.9, a, rel); this.sub(id, t + 0.3, mf(root) * 0.998, hold, vol * 0.5, a, rel); }
    else { this.bow(id, t, mf(root), hold, vol, a, rel, this.rr(-0.3, 0.3)); this.bow(id, t + this.rr(0.5, 2), mf(root + dyad), hold, vol * 0.6, a, rel, this.rr(-0.5, 0.5)); }
    if (id === "scribble_core" && this.r() < 0.5) this.bow(id, t + 1, mf(root + 1), 0.5, vol * 0.4, a * 0.6, rel * 0.6, this.rr(-0.6, 0.6));
    this.record(t, id, "swell", [root, root + dyad]); return a + hold;
  }
  /** 2-4 note fragment (or a single lone note): the "melody" of exploration. */
  private fragment(id: SceneId, fl: Flavour, t: number): number {
    const n = this.pick<number>([[1, 3], [2, 4], [3, 4], [4, 2]]), beat = this.rr(1.6, 3.2); let d = this.pick(fl.deg), x = t; const out: number[] = [];
    const base = fl.root + this.trans + 24 + this.pick<number>([[0, 6], [12, 2], [-12, 1]]);
    for (let i = 0; i < n; i++) { if (i > 0 && this.r() < 0.18) { x += beat; continue; } const m = base + this.semi(fl.scale, d); this.note(id, fl.fragTimbre, x, m, 5, this.rr(0.18, 0.26), this.rr(-0.6, 0.6)); out.push(m); x += beat * this.rr(0.8, 1.4); d += this.pick<number>([[-1, 26], [1, 20], [-2, 14], [2, 10], [3, 6], [-3, 8], [0, 3]]); }
    this.record(t, id, "frag" + n, out); return x - t;
  }
  private texture(id: SceneId, fl: Flavour, E: (scene: SceneId, name: string, min: number, max: number, fire: (t: number) => number | void, o?: { first?: [number, number]; thr?: number; cond?: () => boolean }) => void) {
    const p = () => this.rr(-0.8, 0.8), pm = () => 48 + this.trans + this.semi(fl.scale, Math.floor(this.r() * 8));
    if (id === "timber_shafts") {
      E(id, "knock", 14, 40, (t) => { const n = 1 + Math.floor(this.r() * 3), f = mf(pm() + 12); let x = t; for (let i = 0; i < n; i++) { this.voice(id, x, f, [["sine", 1, 1], ["sine", 2.2, 0.2]], 0.002, 0, 0.14, 0.12, 1500, p(), 0.7); x += this.rr(0.4, 1.4); } this.record(t, id, "knock", [n]); });
      E(id, "creak", 18, 46, (t) => { const f = mf(pm()), d = this.rr(1.5, 3); this.voice(id, t, f, [["sawtooth", 1, 0.6], ["sine", 1, 0.5]], d * 0.45, 0, d * 0.55, 0.05, 520, p(), this.rr(0.8, 1.25)); this.record(t, id, "creak", [f]); });
    } else if (id === "seepage") {
      E(id, "drips", 7, 20, (t) => { const n = 2 + Math.floor(this.r() * 5); let x = t; const out: number[] = []; for (let i = 0; i < n; i++) { const m = pm() + 24 + (this.r() < 0.5 ? 12 : 0); this.voice(id, x, mf(m), [["sine", 1, 1]], 0.003, 0, 0.35, 0.09, 2400, p(), 0.62); out.push(m); x += this.rr(1.2, 5.5); } this.record(t, id, "drips", out); return x - t; });
      E(id, "water", 25, 55, (t) => { const d = this.rr(5, 9); this.nz(id, t, "pink", d * 0.4, 0, d * 0.6, 0.07, "bandpass", this.rr(300, 500), this.rr(450, 800), 1.2, p()); });
    } else if (id === "sub_basalt") {
      E(id, "thunk", 20, 55, (t) => { const m = 31 + this.trans + this.pick<number>([[0, 3], [5, 2], [7, 2]]); this.thud(id, t, mf(m), 0.4, 0.5); this.nz(id, t, "pink", 0.002, 0, 0.12, 0.08, "lowpass", 900, 400, 0.7); this.record(t, id, "thunk", [m]); });
      E(id, "hum", 30, 70, (t) => { const f = this.pick<number>([[50, 3], [55, 2], [49, 1]]), d = this.rr(7, 12); this.voice(id, t, f, [["sine", 1, 1], ["sine", 2, 0.25], ["sine", 3, 0.1]], d * 0.45, 0, d * 0.55, 0.06, 700); this.record(t, id, "hum", [f]); }, { first: [6, 20] });
    } else {
      E(id, "pencil", 9, 28, (t) => { const n = 2 + Math.floor(this.r() * 4); let x = t; for (let i = 0; i < n; i++) { const f = this.rr(800, 1700); this.nz(id, x, "pink", 0.02, 0, this.rr(0.12, 0.4), 0.03, "bandpass", f, f * this.rr(0.6, 1.5), 3, p()); x += this.rr(0.1, 0.5); } this.record(t, id, "pencil", [n]); });
      E(id, "whisp", 25, 60, (t) => { const m = pm() + 12; this.choir(id, t, mf(m), this.rr(5, 9), 0.022, p()); this.record(t, id, "whisp", [m]); });
    }
  }
  /** calm-but-uneasy: warm 3-note lullaby arpeggio in lydian; ~1 in 4 contains one 'wrong' (flat) note, played softer. */
  private elevArp(t: number): number {
    const r0 = 60 + this.trans, n = this.pick<number>([[3, 5], [4, 3], [2, 2]]), beat = this.rr(1.3, 2.2), tmpl = [0, 4, 2, 7, 9, 5]; let x = t; const out: number[] = [];
    const wrong = this.r() < 0.28 ? Math.floor(this.r() * n) : -1;
    for (let i = 0; i < n; i++) { let m = r0 + this.semi(LYDIAN, tmpl[(this.elevNote + i) % tmpl.length]!); if (i === wrong) m -= 1; this.note("elev", "felt", x, m, 3.2, i === wrong ? 0.1 : 0.16, this.rr(-0.3, 0.3)); out.push(m); x += beat * this.rr(0.85, 1.2); }
    this.elevNote += this.pick<number>([[1, 3], [2, 2], [3, 1]]); this.record(t, "elev", wrong >= 0 ? "arp-wrong" : "arp", out); return x - t;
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
  }
  /** Realtime tick: smooth state (slow crossfades), push params ~10x/s, schedule events 0.6 s ahead. */
  update(dt: number) {
    const t = this.tgt, s = this.s, k = (tau: number) => 1 - Math.exp(-dt / tau);
    BIOME_SCENES.forEach((b, i) => { s.bw[i] = lerp(s.bw[i]!, b === t.biome ? 1 : 0, k(3.2)); });
    s.luc = lerp(s.luc, t.lucidity, k(1)); s.col = lerp(s.col, t.collapse, k(1.5)); s.threat = lerp(s.threat, t.threat, k(t.threat > s.threat ? 1.2 : 4));
    s.elev = lerp(s.elev, t.inElevator ? 1 : 0, k(2.8)); s.down = lerp(s.down, t.down ? 1 : 0, k(0.8)); s.chase = lerp(s.chase, t.chase ? 1 : 0, k(t.chase ? 1.6 : 4));
    s.gate = lerp(s.gate, this.c.currentTime < this.stingUntil ? 0.12 : 1, k(1.2));
    this.applyT -= dt;
    if (this.applyT <= 0) { this.applyT = 0.1; this.apply(0.5); }
    this.pump(this.c.currentTime + 0.6);
  }
  /** Jump straight to the target state (offline render / first frame). */
  snap() {
    const t = this.tgt, s = this.s;
    s.bw = BIOME_SCENES.map((b) => (b === t.biome ? 1 : 0)); s.luc = t.lucidity; s.col = t.collapse; s.threat = t.threat; s.elev = t.inElevator ? 1 : 0; s.down = t.down ? 1 : 0; s.chase = t.chase ? 1 : 0; s.gate = this.c.currentTime < this.stingUntil ? 0.12 : 1;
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
    const s = this.s, el = s.elev, ch = s.chase, w = this.w, now = this.c.currentTime, dis = this.lucDis(), deep = this.lucDeep();
    s.bw.forEach((v, i) => { const id = BIOME_SCENES[i]!, explore = i >= 2; w[id] = v * (1 - 0.95 * el) * (explore ? 1 - 0.9 * ch : 1 - 0.7 * ch) * s.gate; });
    w.elev = el * (1 - 0.9 * ch) * s.gate; w.chase = ch * s.gate;
    const thrG = smooth(0.12, 0.7, s.threat) * (1 - 0.7 * el) * (1 - 0.5 * ch); w.tension = thrG * s.gate;
    w.madness = Math.max(dis * 0.9, deep) * (1 - 0.8 * el) * s.gate; w.collapse = smooth(0.05, 1, s.col) * s.gate * (1 - 0.6 * el); w.pulse = s.down; w.sting = 1;
    for (const id of SCENES) { this.bus[id].bus.gain.setTargetAtTime(Math.min(1, w[id]) * SC[id].gain, now, tc); }
    this.tone.frequency.setTargetAtTime(lerp(lerp(lerp(2300, 1700, el), 3000, ch), 320, s.down), now, 0.6);
    this.outG.gain.setTargetAtTime(0.55 * (1 - 0.2 * s.down), now, 0.4);
    this.revIn.gain.setTargetAtTime(0.65 + 0.2 * el + 0.2 * s.down, now, 0.6);
  }
  dispose() { for (const n of this.disposables) { try { n.stop(); } catch { /* */ } } this.disposables = []; }
}
