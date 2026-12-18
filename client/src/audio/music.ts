import type { Biome } from "@stratum/shared";
import { clamp, crushCurve, lerp, makeImpulse, makeNoise, mtof, mulberry32, satCurve, smooth, tapeCurve, type Rng } from "./dsp";

/**
 * Generative adaptive dark-ambient/industrial score. 100% procedural (Web Audio), works on AudioContext and OfflineAudioContext.
 *
 *   const music = new MusicEngine(ctx, destinationNode, { seed: 1337 });
 *   music.setState({ biome: "seepage", lucidity: 55, collapse: 0.2, threat: 0.4, inElevator: false, down: false, chase: false });
 *   // per frame (realtime): music.update(dt);    // offline: music.snap(); music.pump(durationSeconds);
 *
 * collapse = collapse INTENSITY 0..1 (0 stable, 1 collapsing). threat = 0..1 nearby shared-enemy pressure. biome "hub" = menu/hub theme.
 * Composition randomness comes from a seeded RNG, so a given seed gives the same score; no per-frame node allocation (only scheduled
 * one-shot voices, capped by `maxVoices`).
 */
export type MusicBiome = Biome | "hub";
export interface MusicState { biome: MusicBiome; lucidity: number; collapse: number; threat: number; inElevator: boolean; down: boolean; chase: boolean }
export interface MusicOpts { seed?: number; maxVoices?: number }

const BIOMES: MusicBiome[] = ["timber_shafts", "seepage", "sub_basalt", "scribble_core", "hub"];
const ROOT: Record<MusicBiome, number> = { timber_shafts: 41.2, seepage: 36.71, sub_basalt: 49, scribble_core: 38.89, hub: 43.65 };
const SCALE: Record<MusicBiome, number[]> = {
  timber_shafts: [0, 1, 3, 5, 7, 8, 10], // phrygian
  seepage: [0, 2, 3, 5, 7, 8, 10], // natural minor
  sub_basalt: [0, 1, 3, 5, 6, 8, 10], // locrian / tritone
  scribble_core: [0, 1, 2, 6, 7, 8, 11], // cluster + tritone
  hub: [0, 1, 3, 5, 7, 8, 10],
};
type Ev = { name: string; next: number; min: number; max: number; on: () => boolean; fire: (t: number) => void; period?: () => number };

export class MusicEngine {
  readonly input: GainNode; // connect nothing here; this is the layer sum. Output goes to `out` passed in ctor.
  nodeCount = 0; peakVoices = 0;
  private c: BaseAudioContext; private r: Rng; private maxVoices: number; private ends: number[] = [];
  private tgt: MusicState = { biome: "hub", lucidity: 100, collapse: 0, threat: 0, inElevator: false, down: false, chase: false };
  // smoothed values
  private s = { bw: [0, 0, 0, 0, 1] as number[], luc: 100, col: 0, threat: 0, elev: 0, down: 0, chase: 0 };
  private applyT = 0; private evs: Ev[] = []; private noise: { white: AudioBuffer; pink: AudioBuffer; brown: AudioBuffer };
  private pre: GainNode; private tone: BiquadFilterNode; private outG: GainNode; private echoIn: GainNode; private revIn: GainNode; private crushIn: GainNode;
  private wowDepth!: GainNode; private lfoFast!: OscillatorNode;
  private g: Record<string, GainNode> = {}; private f: Record<string, BiquadFilterNode> = {};
  private droneOscs: OscillatorNode[] = []; private padOscs: OscillatorNode[][] = []; private hum: OscillatorNode[] = [];
  private padG: GainNode[] = []; private detuneLfoG!: GainNode; private tensionOscs: OscillatorNode[] = [];
  private root = ROOT.hub; private chordIdx = 0; private beat = 0; private motif: number[]; private bar = 0; private rumbleLfo!: OscillatorNode;
  private voiceNoiseSrc = 0; private disposables: AudioScheduledSourceNode[] = [];

  constructor(ctx: BaseAudioContext, out: AudioNode, opts: MusicOpts = {}) {
    this.c = ctx; this.r = mulberry32(opts.seed ?? 1337); this.maxVoices = opts.maxVoices ?? 26;
    const sr = ctx.sampleRate;
    this.noise = { white: makeNoise(ctx, "white", 2, 11), pink: makeNoise(ctx, "pink", 3, 12), brown: makeNoise(ctx, "brown", 4, 13) };
    this.motif = Array.from({ length: 5 }, () => Math.floor(this.r() * 5));
    this.input = this.mk(ctx.createGain()); this.input.gain.value = 1;
    this.pre = this.mk(ctx.createGain());
    // ── master music chain: wow/flutter tape delay → saturation → (lo-fi crush parallel) → tone LP → reverb parallel ──
    const wow = this.mk(ctx.createDelay(0.1)); wow.delayTime.value = 0.03;
    const w1 = this.lfo(0.37, 0.0022), w2 = this.lfo(6.3, 0.00025);
    w1.connect(wow.delayTime); w2.connect(wow.delayTime); this.wowDepth = this.lg(w1); this.lfoFast = w2;
    const sat = this.mk(ctx.createWaveShaper()); sat.curve = tapeCurve(2.2); sat.oversample = "2x";
    this.crushIn = this.mk(ctx.createGain()); this.crushIn.gain.value = 0.12;
    const crush = this.mk(ctx.createWaveShaper()); crush.curve = crushCurve(6);
    const crushLp = this.mk(ctx.createBiquadFilter()); crushLp.type = "lowpass"; crushLp.frequency.value = 3200;
    this.tone = this.mk(ctx.createBiquadFilter()); this.tone.type = "lowpass"; this.tone.frequency.value = 4800; this.tone.Q.value = 0.5;
    this.outG = this.mk(ctx.createGain()); this.outG.gain.value = 0.9;
    this.input.connect(this.pre); this.pre.connect(wow); wow.connect(sat); sat.connect(this.tone);
    sat.connect(this.crushIn); this.crushIn.connect(crush); crush.connect(crushLp); crushLp.connect(this.tone);
    this.tone.connect(this.outG); this.outG.connect(out);
    const conv = this.mk(ctx.createConvolver()); conv.buffer = makeImpulse(ctx, 3.2, 2.4, 77, 0.8);
    this.revIn = this.mk(ctx.createGain()); this.revIn.gain.value = 0.55; const rret = this.mk(ctx.createGain()); rret.gain.value = 0.7;
    const rlp = this.mk(ctx.createBiquadFilter()); rlp.type = "lowpass"; rlp.frequency.value = 2400;
    wow.connect(this.revIn); this.revIn.connect(conv); conv.connect(rlp); rlp.connect(rret); rret.connect(this.tone);
    // wet echo (seepage): feedback delay → pre
    this.echoIn = this.mk(ctx.createGain()); this.echoIn.gain.value = 1;
    const ed = this.mk(ctx.createDelay(1.5)); ed.delayTime.value = 0.43; const efb = this.mk(ctx.createGain()); efb.gain.value = 0.5;
    const elp = this.mk(ctx.createBiquadFilter()); elp.type = "lowpass"; elp.frequency.value = 1500;
    this.echoIn.connect(ed); ed.connect(elp); elp.connect(efb); efb.connect(ed); elp.connect(this.revIn); elp.connect(this.pre);

    this.buildBeds();
    this.buildEvents();
    void sr;
    this.snap();
  }

  // ───────────── helpers ─────────────
  private mk<T extends AudioNode>(n: T): T { this.nodeCount++; if ((n as unknown as AudioScheduledSourceNode).stop) this.disposables.push(n as unknown as AudioScheduledSourceNode); return n; }
  private lfo(rate: number, depth: number): OscillatorNode {
    const o = this.mk(this.c.createOscillator()); o.frequency.value = rate; const g = this.mk(this.c.createGain()); g.gain.value = depth; o.connect(g); o.start();
    lfoGain.set(o, g); return o;
  }
  private lg(o: OscillatorNode) { return lfoGain.get(o)!; }
  private osc(type: OscillatorType, f: number, dest: AudioNode, gain = 1, detune = 0): OscillatorNode {
    const o = this.mk(this.c.createOscillator()); o.type = type; o.frequency.value = f; o.detune.value = detune;
    const g = this.mk(this.c.createGain()); g.gain.value = gain; o.connect(g); g.connect(dest); o.start(); return o;
  }
  private src(buf: AudioBuffer, dest: AudioNode, gain = 1, ft: BiquadFilterType = "lowpass", f = 1000, q = 0.7): { s: AudioBufferSourceNode; f: BiquadFilterNode; g: GainNode } {
    const s = this.mk(this.c.createBufferSource()); s.buffer = buf; s.loop = true; s.loopStart = (this.voiceNoiseSrc++ * 0.37) % (buf.duration * 0.5);
    const fl = this.mk(this.c.createBiquadFilter()); fl.type = ft; fl.frequency.value = f; fl.Q.value = q;
    const g = this.mk(this.c.createGain()); g.gain.value = gain; s.connect(fl); fl.connect(g); g.connect(dest); s.start(0, s.loopStart); return { s, f: fl, g };
  }
  private set(p: AudioParam, v: number, tc = 0.3) { p.setTargetAtTime(v, this.c.currentTime, tc); }

  // ───────────── continuous layers ─────────────
  private buildBeds() {
    const c = this.c, G = (name: string, v = 0) => { const g = this.mk(c.createGain()); g.gain.value = v; this.g[name] = g; return g; };
    const F = (name: string, type: BiquadFilterType, f: number, q = 0.7) => { const x = this.mk(c.createBiquadFilter()); x.type = type; x.frequency.value = f; x.Q.value = q; this.f[name] = x; return x; };
    // drone: sub sine + detuned saws through slow LP, saturated
    const dg = G("drone"), dlp = F("drone", "lowpass", 180, 2.5), dws = this.mk(c.createWaveShaper()); dws.curve = satCurve(3);
    dlp.connect(dws); dws.connect(dg); dg.connect(this.pre);
    this.detuneLfoG = this.lg(this.lfo(0.093, 0));
    this.droneOscs = [this.osc("sine", this.root, dlp, 0.9), this.osc("sawtooth", this.root * 2, dlp, 0.35, -9), this.osc("sawtooth", this.root * 2, dlp, 0.35, 11), this.osc("sawtooth", this.root * 3.02, dlp, 0.12, 4)];
    const dl = this.lfo(0.061, 90); dl.connect(dlp.frequency);
    for (const o of this.droneOscs) this.detuneLfoOsc(o);
    // pad: 4 voices, each 2 detuned oscs → LP; voice 3 doubles as the dissonant "minor-second" voice
    const pg = G("pad"), plp = F("pad", "lowpass", 620, 0.9); plp.connect(pg); pg.connect(this.pre); pg.connect(this.revIn);
    for (let v = 0; v < 4; v++) {
      const vg = this.mk(c.createGain()); vg.gain.value = v === 3 ? 0 : 0.5; vg.connect(plp); this.padG.push(vg);
      this.padOscs.push([this.osc("sawtooth", 110, vg, 0.2, -12), this.osc("triangle", 110, vg, 0.4, 8)]);
      for (const o of this.padOscs[v]!) this.detuneLfoOsc(o);
    }
    const pl = this.lfo(0.043, 260); pl.connect(plp.frequency);
    // wind (pink → bandpass wandering) and wet bed / dust hiss
    const w = this.src(this.noise.pink, this.pre, 0, "bandpass", 520, 0.6); this.g.wind = w.g; this.f.wind = w.f; this.lfo(0.071, 280).connect(w.f.frequency);
    const wet = this.src(this.noise.pink, this.pre, 0, "bandpass", 300, 1.5); this.g.wet = wet.g; this.lfo(0.05, 120).connect(wet.f.frequency);
    const dust = this.src(this.noise.white, this.pre, 0, "highpass", 5200, 0.5); this.g.dust = dust.g;
    // tension: dissonant cluster + riser noise
    const tg = G("tension"), tlp = F("tension", "lowpass", 900, 1.2); tlp.connect(tg); tg.connect(this.pre);
    this.tensionOscs = [this.osc("sawtooth", 233.1, tlp, 0.3), this.osc("sawtooth", 246.9, tlp, 0.3, 6), this.osc("square", 116.5, tlp, 0.18, -5)];
    this.lfo(0.19, 380).connect(tlp.frequency); const tn = this.src(this.noise.white, tg, 0.25, "bandpass", 2400, 3); void tn;
    tlp.disconnect(); const tm = this.mk(c.createGain()); tm.gain.value = 0.75; tlp.connect(tm); tm.connect(tg); this.lfo(2.4, 0.25).connect(tm.gain);
    // collapse: brown rumble with tremolo
    const rg = G("rumble"), rtm = this.mk(c.createGain()); rtm.gain.value = 0.6; this.src(this.noise.brown, rtm, 1, "lowpass", 95, 0.8); rtm.connect(rg); rg.connect(this.pre);
    this.rumbleLfo = this.lfo(4, 0.35); this.rumbleLfo.connect(rtm.gain);
    // elevator: calm hum
    const eg = G("elev"), elp = F("elev", "lowpass", 420, 0.6); elp.connect(eg); eg.connect(this.pre); eg.connect(this.revIn);
    this.osc("sine", 110, elp, 0.5); this.osc("triangle", 164.8, elp, 0.25, 3); this.osc("sine", 55, elp, 0.5);
    // sub-basalt: mains hum + fluorescent buzz
    const bg = G("basalt"); bg.connect(this.pre);
    this.hum = [this.osc("sine", 50, bg, 0.5), this.osc("sawtooth", 100, bg, 0.12), this.osc("sine", 150, bg, 0.05)];
    const bz = this.mk(c.createBiquadFilter()); bz.type = "bandpass"; bz.frequency.value = 1900; bz.Q.value = 14; const bzg = G("buzz"); bz.connect(bzg); bzg.connect(this.pre);
    this.osc("sawtooth", 120, bz, 0.5); this.src(this.noise.white, bz, 0.1, "highpass", 2000);
    // scribble: scratchy graphite hiss
    const sg = G("scribble"), sc = this.src(this.noise.white, sg, 0.6, "bandpass", 3800, 2); sg.connect(this.pre); this.lfo(0.7, 1700).connect(sc.f.frequency);
    // whisper bed (formant noise) – gain from deep insanity
    const wh = G("whisper"), wf1 = F("wf1", "bandpass", 700, 7), wf2 = F("wf2", "bandpass", 2100, 9);
    const wn = this.src(this.noise.white, this.mk(c.createGain()), 0, "highpass", 200); wn.g.disconnect(); wn.g.gain.value = 0.35; wn.g.connect(wf1); wn.g.connect(wf2); wf1.connect(wh); wf2.connect(wh); wh.connect(this.pre); wh.connect(this.revIn);
    this.lfo(0.31, 260).connect(wf1.frequency); this.lfo(0.47, 600).connect(wf2.frequency);
    this.lfo(3.1, 0.25).connect(wn.g.gain); // syllabic flutter
  }
  private detuneLfoOsc(o: OscillatorNode) { this.detuneLfoG.connect(o.detune); }

  // ───────────── scheduled events ─────────────
  private reserve(t: number, dur: number): boolean {
    const e = this.ends; let n = 0;
    for (let i = e.length - 1; i >= 0; i--) { if (e[i]! <= t) e.splice(i, 1); else n++; }
    if (n >= this.maxVoices) return false;
    e.push(t + dur); if (n + 1 > this.peakVoices) this.peakVoices = n + 1; return true;
  }
  private env(g: GainNode, t: number, a: number, d: number, peak: number) {
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  private tn(type: OscillatorType, f: number, f2: number | null, t: number, a: number, d: number, peak: number, dest: AudioNode, pan = 0): OscillatorNode | null {
    if (!this.reserve(t, a + d + 0.1)) return null;
    const c = this.c, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t + a + d);
    const g = c.createGain(); this.env(g, t, a, d, peak); o.connect(g);
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(dest); } else g.connect(dest);
    o.start(t); o.stop(t + a + d + 0.1); return o;
  }
  private nb(buf: AudioBuffer, t: number, a: number, d: number, peak: number, dest: AudioNode, ft: BiquadFilterType, f0: number, f1: number, q: number, pan = 0) {
    if (!this.reserve(t, a + d + 0.1)) return;
    const c = this.c, s = c.createBufferSource(); s.buffer = buf; const fl = c.createBiquadFilter(); fl.type = ft; fl.frequency.setValueAtTime(f0, t); fl.Q.value = q;
    if (f1 !== f0) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + a + d);
    const g = c.createGain(); this.env(g, t, a, d, peak); s.connect(fl); fl.connect(g);
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(dest); } else g.connect(dest);
    s.start(t, (this.r() * 0.9) * (buf.duration - a - d - 0.2 > 0 ? 1 : 0), a + d + 0.05);
  }
  private bell(t: number, f: number, dur: number, peak: number, dest: AudioNode, ratios = [1, 2.76, 5.4, 8.9]) {
    ratios.forEach((r, i) => this.tn("sine", f * r, null, t, 0.002, dur / (1 + i * 0.7), peak / (1 + i * 0.9), dest));
  }
  private ev(name: string, min: number, max: number, on: () => boolean, fire: (t: number) => void, period?: () => number) {
    this.evs.push({ name, next: 0, min, max, on, fire, period });
  }
  private rr(a: number, b: number) { return a + this.r() * (b - a); }
  private deg(i: number, oct: number, biome = this.dominant()) { const sc = SCALE[biome]; return ROOT[biome] * Math.pow(2, (sc[i % sc.length]! + 12 * Math.floor(i / sc.length)) / 12) * oct; }
  private dominant(): MusicBiome { let b = 0; for (let i = 1; i < 5; i++) if (this.s.bw[i]! > this.s.bw[b]!) b = i; return BIOMES[b]!; }
  private pan() { return this.rr(-0.8, 0.8); }

  private buildEvents() {
    const bw = (i: number) => this.s.bw[i]!, T = () => this.tgtBiome();
    void T;
    const anyDanger = () => 1 - this.s.elev * 0.8;
    // chord changes (slow evolving pads)
    this.ev("chord", 14, 26, () => true, (t) => this.newChord(t));
    // distant metallic clang + rusted pipe resonance + chain drag
    this.ev("clang", 14, 38, () => anyDanger() > 0.3, (t) => { const f = this.rr(150, 420); this.nb(this.noise.white, t, 0.002, 0.05, 0.25, this.revIn, "bandpass", 2500, 900, 2, this.pan()); this.bell(t, f, this.rr(2.5, 4.5), 0.18, this.revIn); this.bell(t, f, 1.5, 0.05, this.pre, [1, 2.4]); });
    this.ev("pipe", 20, 50, () => anyDanger() > 0.3, (t) => { const f = this.rr(70, 330), p = this.pan(); this.nb(this.noise.pink, t, 0.005, 1.6, 1.2, this.revIn, "bandpass", f, f * 0.97, 45, p); this.nb(this.noise.pink, t, 0.005, 1.0, 0.5, this.pre, "bandpass", f * 2.01, f * 2, 30, p); });
    this.ev("chain", 24, 60, () => anyDanger() > 0.3, (t) => { const n = 5 + Math.floor(this.r() * 6); let x = t; const p = this.pan(); for (let i = 0; i < n; i++) { this.nb(this.noise.white, x, 0.001, 0.05, 0.1 * (1 - i / n), this.revIn, "bandpass", this.rr(2200, 5200), 1500, 6, p); this.tn("triangle", this.rr(900, 2400), null, x, 0.001, 0.06, 0.025, this.revIn, p); x += this.rr(0.12, 0.34) * (1 + i * 0.12); } });
    // biome-specific one-shots
    this.ev("creak", 6, 16, () => bw(0) > 0.25, (t) => { const f = this.rr(70, 150), d = this.rr(0.8, 2); const g = this.mk(this.c.createBiquadFilter()); g.type = "bandpass"; g.Q.value = 9; g.frequency.value = this.rr(450, 1000); g.connect(this.revIn); g.connect(this.pre); this.tn("sawtooth", f, f * this.rr(0.65, 1.5), t, 0.2, d, 0.35 * bw(0), g, this.pan()); });
    this.ev("drip", 1.4, 6, () => bw(1) > 0.25, (t) => { const f = this.rr(700, 1900), p = this.pan(), a = 0.3 * bw(1); this.tn("sine", f, f * 0.45, t, 0.002, 0.09, a, this.echoIn, p); this.tn("sine", f * 2.3, f, t, 0.002, 0.04, a * 0.15, this.echoIn, p); });
    this.ev("breaker", 22, 52, () => bw(2) > 0.25, (t) => { this.tn("sine", 90, 40, t, 0.002, 0.25, 0.7 * bw(2), this.pre); this.nb(this.noise.white, t, 0.001, 0.05, 0.4 * bw(2), this.revIn, "bandpass", 1800, 600, 3); this.g.buzz!.gain.setValueAtTime(0, t); this.g.buzz!.gain.setTargetAtTime(this.buzzTarget, t + 0.4, 0.05); });
    this.ev("flicker", 3, 11, () => bw(2) > 0.25, (t) => { const gp = this.g.buzz!.gain, v = this.buzzTarget; gp.setValueAtTime(v, t); for (let i = 0; i < 5; i++) gp.setValueAtTime(i % 2 ? v : v * this.rr(0.1, 0.5), t + i * this.rr(0.03, 0.08)); gp.setValueAtTime(v, t + 0.45); });
    this.ev("scratch", 1.2, 5, () => bw(3) > 0.25, (t) => { const f = this.rr(2500, 6500); this.nb(this.noise.white, t, 0.01, this.rr(0.05, 0.3), 0.1 * bw(3), this.revIn, "bandpass", f, f * this.rr(0.5, 1.6), 5, this.pan()); this.nb(this.noise.white, t + 0.05, 0.01, 0.1, 0.06 * bw(3), this.pre, "highpass", 5000, 7000, 1, this.pan()); });
    // hub: lone eerie bell motif
    this.ev("hubbell", 8, 20, () => bw(4) > 0.4, (t) => { const k = Math.floor(this.r() * this.motif.length); for (let i = 0; i < 2 + Math.floor(this.r() * 2); i++) this.bell(t + i * this.rr(1.1, 2.2), this.deg(this.motif[(k + i) % 5]!, 8, "hub"), 4, 0.07 * bw(4), this.echoIn, [1, 2.01, 3.5]); });
    // lucidity: dissonant reversed swell + formant whispers
    this.ev("revswell", 5, 12, () => this.lucDis() > 0.2 && anyDanger() > 0.3, (t) => { const d = this.rr(2.5, 4.5), f = this.deg(Math.floor(this.r() * 5), 4); this.nb(this.noise.pink, t, d, 0.06, 0.9 * this.lucDis(), this.revIn, "bandpass", f * 0.5, f * 3, 2, this.pan()); this.tn("sawtooth", f, f * 1.06, t, d, 0.05, 0.05 * this.lucDis(), this.revIn, this.pan()); });
    this.ev("whisperv", 2.5, 7, () => this.lucDeep() > 0.05 && anyDanger() > 0.3, (t) => { const n = 3 + Math.floor(this.r() * 4), p = this.pan(), q = this.lucDeep(); for (let i = 0; i < n; i++) { const st = t + i * this.rr(0.12, 0.26), f1 = this.rr(450, 1000), f2 = this.rr(1600, 2900); this.nb(this.noise.white, st, 0.04, 0.12, 0.55 * q, this.revIn, "bandpass", f1, f1 * this.rr(0.8, 1.3), 6, p); this.nb(this.noise.white, st, 0.04, 0.1, 0.28 * q, this.revIn, "bandpass", f2, f2 * this.rr(0.8, 1.3), 8, p); } });
    // elevator: muffled calm melody
    this.ev("elevmel", 3.5, 7, () => this.s.elev > 0.3, (t) => { const lp = this.mk(this.c.createBiquadFilter()); lp.type = "lowpass"; lp.frequency.value = 650; lp.connect(this.pre); lp.connect(this.revIn); const pent = [0, 3, 5, 7, 10]; const k = this.motif[this.beat++ % 5]!; const f = ROOT.hub * 4 * Math.pow(2, pent[k]! / 12); this.tn("triangle", f, null, t, 0.25, this.rr(2, 3.2), 0.18 * this.s.elev, lp); this.tn("sine", f * 1.5, null, t + 0.4, 0.3, 2, 0.07 * this.s.elev, lp); });
    // collapse pulse: rising tempo
    this.ev("pulse", 0.4, 1, () => this.s.col > 0.2, (t) => { this.tn("sine", 62, 30, t, 0.004, 0.22, 0.8 * this.s.col, this.pre); }, () => lerp(1.25, 0.42, this.s.col));
    // downed: heartbeat (lub-dub)
    this.ev("heart", 0.9, 1.1, () => this.s.down > 0.2, (t) => { this.tn("sine", 58, 38, t, 0.01, 0.15, 0.9 * this.s.down, this.pre); this.tn("sine", 50, 34, t + 0.2, 0.01, 0.17, 0.6 * this.s.down, this.pre); }, () => 0.95);
    // chase: industrial percussion at 16th-note grid, 104 bpm
    this.ev("perc", 0.1, 0.1, () => this.s.chase > 0.15, (t) => this.percStep(t), () => 60 / 104 / 4);
    // hub-less ambient noise burst: gravel/dust trickle
    this.ev("gravel", 18, 45, () => anyDanger() > 0.3 && bw(4) < 0.5, (t) => { for (let i = 0; i < 6; i++) this.nb(this.noise.white, t + i * this.rr(0.05, 0.18), 0.001, 0.04, 0.05, this.revIn, "bandpass", this.rr(500, 2500), 400, 3, this.pan()); });
  }
  private buzzTarget = 0;
  private lucDis() { return smooth(70, 30, this.s.luc) ; }
  private lucDeep() { return smooth(30, 0, this.s.luc); }
  private tgtBiome(): MusicBiome { return this.tgt.biome; }

  private newChord(t: number) {
    const b = this.dominant(), sc = SCALE[b], r = this.r;
    this.chordIdx = (this.chordIdx + (r() < 0.5 ? 0 : r() < 0.5 ? 1 : sc.length - 1)) % sc.length;
    const base = this.chordIdx, q = this.lucDis();
    const tri = b === "sub_basalt" || b === "scribble_core";
    const notes = [this.deg(base, 2, b), this.deg(base + (tri ? 3 : 2), 4, b), this.deg(base + (tri ? 3 : 4) + (r() < 0.3 ? 1 : 0), 4, b), this.deg(base + 1 + 7 * (r() < 0.5 ? 1 : 0), 4, b) * (1 + q * 0.06)];
    this.padOscs.forEach((pair, i) => pair.forEach((o, j) => o.frequency.setTargetAtTime(notes[i]! * (j ? 1.002 : 0.998), t, 3.5)));
    const dr = ROOT[b]; this.root = dr;
    this.droneOscs[0]!.frequency.setTargetAtTime(dr, t, 4); this.droneOscs[1]!.frequency.setTargetAtTime(dr * 2, t, 4); this.droneOscs[2]!.frequency.setTargetAtTime(dr * 2, t, 4);
    this.droneOscs[3]!.frequency.setTargetAtTime(dr * (b === "sub_basalt" || b === "scribble_core" ? 2.828 : 3.02), t, 4);
  }

  private percStep(t: number) {
    const st = this.beat++ % 16, c = this.s.chase, dest = this.pre, bar = Math.floor(this.beat / 16);
    if (st === 0) this.bar = bar;
    const kick = st === 0 || st === 8 || (st === 11 && this.bar % 2 === 0) || (st === 14 && this.bar % 4 === 3);
    if (kick) {
      const o = this.tn("sine", 150, 38, t, 0.002, 0.3, 1.0 * c, dest);
      if (o) { /* distortion comes from the master saturator/crusher */ }
      this.nb(this.noise.white, t, 0.001, 0.02, 0.35 * c, dest, "lowpass", 1800, 600, 0.7);
      this.tn("sawtooth", 55, 38, t, 0.003, 0.22, 0.25 * c, dest);
    }
    if (st === 4 || st === 12) { // anvil / pipe hit
      const f = st === 4 ? 520 : 390; this.nb(this.noise.white, t, 0.001, 0.04, 0.5 * c, this.revIn, "bandpass", 3000, 1000, 1.5);
      this.bell(t, f, 1.3, 0.28 * c, dest, [1, 2.32, 4.17, 6.7]); this.bell(t, f, 2.2, 0.1 * c, this.revIn, [1, 2.32]);
    }
    if (st % 2 === 1 && (st !== 7 || this.bar % 2)) this.nb(this.noise.white, t, 0.001, 0.025, 0.12 * c, dest, "highpass", 7000, 7000, 0.7, st % 4 === 1 ? -0.3 : 0.3); // metal hat
    if (st === 15 && this.bar % 4 === 3) for (let i = 0; i < 3; i++) this.tn("sine", 90 - i * 10, 40, t - i * 0.07, 0.002, 0.14, 0.5 * c, dest); // roll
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
  /** Realtime tick: smooth state, push params ~10x/s, schedule events 0.6s ahead. */
  update(dt: number) {
    const t = this.tgt, s = this.s, k = (tau: number) => 1 - Math.exp(-dt / tau);
    BIOMES.forEach((b, i) => { s.bw[i] = lerp(s.bw[i]!, b === t.biome ? 1 : 0, k(2.2)); });
    s.luc = lerp(s.luc, t.lucidity, k(0.8)); s.col = lerp(s.col, t.collapse, k(1.2)); s.threat = lerp(s.threat, t.threat, k(t.threat > s.threat ? 0.6 : 2.5));
    s.elev = lerp(s.elev, t.inElevator ? 1 : 0, k(1.6)); s.down = lerp(s.down, t.down ? 1 : 0, k(0.5)); s.chase = lerp(s.chase, t.chase ? 1 : 0, k(t.chase ? 0.8 : 3));
    this.applyT -= dt;
    if (this.applyT <= 0) { this.applyT = 0.1; this.apply(0.25); }
    this.pump(this.c.currentTime + 0.6);
  }
  /** Jump straight to the target state (used for offline render / first frame). */
  snap() {
    const t = this.tgt, s = this.s;
    s.bw = BIOMES.map((b) => (b === t.biome ? 1 : 0)); s.luc = t.lucidity; s.col = t.collapse; s.threat = t.threat; s.elev = t.inElevator ? 1 : 0; s.down = t.down ? 1 : 0; s.chase = t.chase ? 1 : 0;
    this.apply(0.005);
    this.newChord(this.c.currentTime);
  }
  /** Schedule every due event up to absolute context time `until`. */
  pump(until: number) {
    const now = this.c.currentTime;
    for (const e of this.evs) {
      if (!e.on()) { if (e.next < now) e.next = now + (e.period ? 0 : this.rr(e.min * 0.3, e.min)); continue; }
      if (e.next === 0) e.next = now + (e.period ? 0.02 : this.rr(e.min * 0.2, e.min));
      let guard = 0;
      while (e.next < until && guard++ < 64) {
        const t = Math.max(e.next, now); e.fire(t); e.next += e.period ? e.period() : this.rr(e.min, e.max);
        if (e.next < now) e.next = now + 0.01;
      }
    }
  }

  private apply(tc: number) {
    const s = this.s, g = this.g, f = this.f, [bt, bs, bb, bc, bh] = s.bw as [number, number, number, number, number];
    const el = s.elev, dz = 1 - el * 0.82, hubQ = 1 - bh * 0.55, dis = this.lucDis(), deep = this.lucDeep(), thr = s.threat, col = s.col, ch = s.chase, dn = s.down;
    const P = (p: AudioParam, v: number, t = tc) => this.set(p, v, t);
    P(g.drone!.gain, 0.3 * hubQ * dz * (1 + 0.5 * col));
    P(f.drone!.frequency, 150 + 140 * thr + 120 * col + 180 * bs, 0.6);
    P(g.pad!.gain, (0.34 * (bh * 0.7 + 1 - bh) + 0.05 * dis) * dz);
    this.padG[3] && P(this.padG[3]!.gain, 0.15 + 0.55 * dis);
    this.detuneLfoG.gain.value = 6 + 55 * bc + 45 * dis + 15 * deep; // warped, pitch-drifting
    P(this.wowDepth.gain, 0.0016 + 0.0028 * bc + 0.003 * dis + 0.002 * deep, 0.5); P(this.lg(this.lfoFast).gain, 0.00018 + 0.0004 * dis, 0.5);
    P(g.wind!.gain, (0.16 * bt + 0.18 * bs + 0.1 * bb + 0.13 * bc + 0.09 * bh) * dz * (1 + 0.8 * col + 0.4 * thr));
    P(f.wind!.frequency, 520 * bt + 360 * bs + 800 * bb + 1100 * bc + 400 * bh + 40, 1);
    P(g.wet!.gain, 0.09 * bs * dz); P(g.dust!.gain, (0.012 * bt + 0.006 * bc) * dz);
    P(g.tension!.gain, (0.02 + 0.2 * thr * thr + 0.05 * dis + 0.08 * ch) * dz * (1 - 0.7 * bh));
    P(f.tension!.frequency, 500 + 1500 * thr, 0.5);
    P(g.rumble!.gain, (0.04 + 0.9 * smooth(0.05, 1, col) + 0.25 * ch) * (1 - bh * 0.4) * (1 - el * 0.5));
    this.set(this.rumbleLfo.frequency, 3.5 + 7 * col, 0.8);
    P(g.elev!.gain, 0.22 * el);
    this.buzzTarget = 0.035 * bb * dz; P(g.buzz!.gain, this.buzzTarget, 0.1);
    P(g.basalt!.gain, 0.28 * bb * dz);
    P(g.scribble!.gain, 0.05 * bc * dz + 0.02 * deep);
    P(g.whisper!.gain, 0.16 * deep * dz);
    // crossfade tonic
    const root = ROOT.timber_shafts * bt + ROOT.seepage * bs + ROOT.sub_basalt * bb + ROOT.scribble_core * bc + ROOT.hub * bh;
    if (Math.abs(root - this.root) > 0.2) { this.root = root; this.droneOscs[0]!.frequency.setTargetAtTime(root, this.c.currentTime, 2.5); }
    // global tone: downed = muffled; elevator = softer; chase = grittier
    P(this.tone.frequency, lerp(lerp(4800, 3000, el), 330, dn) * (1 + 0.5 * ch), 0.4);
    P(this.outG.gain, 0.3 * (1 - 0.25 * dn)); P(this.crushIn.gain, 0.08 + 0.18 * ch + 0.12 * dis + 0.08 * bc);
    P(this.revIn.gain, 0.45 + 0.35 * bs + 0.25 * el + 0.2 * dn);
  }
  dispose() { for (const n of this.disposables) { try { n.stop(); } catch { /* */ } } this.disposables = []; }
  }

const lfoGain = new WeakMap<OscillatorNode, GainNode>();
