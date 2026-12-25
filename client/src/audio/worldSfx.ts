import type { AudioEngine, XYZ } from "../engine/audio";

/** Sounds of the mine's objects: doors, rock, timber, power, the lift, placed gear and trade. */
export type WorldSoundId =
  | "door_unlock" | "rock_warn" | "rock_fall" | "rock_break" | "timber_snap" | "ore_break"
  | "fuse_seat" | "power_up" | "lift_gate" | "ward_place" | "smoke_pop" | "decoy_set"
  | "buy" | "sell" | "craft" | "offer" | "ping" | "pack_open" | "pack_close" | "pack_move";

const rr = (a: number, b: number) => a + Math.random() * (b - a);

export function worldSound(a: AudioEngine, id: WorldSoundId, pos?: XYZ) {
  if (!a.ready()) return;
  const t = a.ctx!.currentTime, k = rr(0.93, 1.07); // never twice the same
  const out = (gain: number, rev = 0.4) => a.out({ pos, rev, gain });
  const thunk = (o: AudioNode, at: number, f: number, g: number, dur = 0.18) => { a.tone(f * k, "sine", at, dur, g, o, f * 0.45); a.burst(at, dur * 0.6, o, { type: "lowpass", f0: f * 8, f1: f * 2, gain: g * 0.6, brown: true }); };
  const clank = (o: AudioNode, at: number, f: number, g: number, dur = 0.3) => { [1, 2.76, 5.4].forEach((r, i) => a.tone(f * r * k, "sine", at, dur / (1 + i * 0.8), g / (1 + i), o)); a.burst(at, 0.02, o, { type: "highpass", f0: 2400, gain: g * 1.4, attack: 0.001 }); };
  const rubble = (o: AudioNode, at: number, n: number, span: number, g: number) => { for (let i = 0; i < n; i++) a.burst(at + Math.pow(Math.random(), 1.6) * span, rr(0.03, 0.09), o, { f0: rr(350, 2200), q: rr(1.5, 4), gain: g * rr(0.5, 1) }); };
  switch (id) {
    case "door_unlock": { // lock turns, bolt shoots, the slab grinds away
      const o = out(0.3, 0.7);
      clank(o, t, 1400, 0.12, 0.12); clank(o, t + 0.16, 620, 0.22, 0.35); thunk(o, t + 0.17, 110, 0.6);
      a.burst(t + 0.4, 1.4, o, { f0: 240 * k, f1: 130, q: 1.6, gain: 0.55, attack: 0.25, brown: true });
      a.tone(74 * k, "sawtooth", t + 0.4, 1.3, 0.09, o, 52, 0.2); thunk(o, t + 1.75, 70, 0.7, 0.35); rubble(o, t + 1.8, 6, 0.5, 0.12);
      break; }
    case "rock_warn": { // the roof complains before it goes: a safety cue, so it must clear the score
      const o = out(1, 0.7);
      a.burst(t, 1.8, o, { type: "lowpass", f0: 130, f1: 220, gain: 0.7, attack: 0.9, brown: true });
      for (let i = 0; i < 4; i++) a.burst(t + i * 0.42 + rr(0, 0.12), 0.05, o, { f0: rr(900, 1900), q: 9, gain: 0.4 - i * 0.02, attack: 0.001 }); // cracks
      rubble(o, t + 0.3, 14, 1.5, 0.14);
      break; }
    case "rock_fall": {
      a.duck(0.45, 0.7);
      const o = out(0.6, 0.9);
      thunk(o, t, 90, 0.9, 0.55); thunk(o, t + 0.13, 64, 0.7, 0.5);
      a.burst(t, 1.1, o, { type: "lowpass", f0: 1800, f1: 110, gain: 0.7, attack: 0.002 }); rubble(o, t + 0.08, 22, 1.4, 0.3);
      break; }
    case "rock_break": {
      const o = out(1.2, 0.6);
      thunk(o, t, 120, 0.7, 0.25); a.burst(t, 0.09, o, { f0: 1600 * k, f1: 500, q: 1.2, gain: 0.6, attack: 0.001 }); rubble(o, t + 0.05, 14, 0.8, 0.25);
      break; }
    case "timber_snap": {
      const o = out(0.36, 0.6);
      for (let i = 0; i < 3; i++) { const at = t + i * rr(0.03, 0.08); a.burst(at, 0.04, o, { f0: rr(1100, 2400) * k, q: 2, gain: 0.7 - i * 0.15, attack: 0.001 }); a.tone(rr(150, 230), "square", at, 0.07, 0.22, o, 70); }
      a.tone(96 * k, "sawtooth", t + 0.1, 0.7, 0.12, o, 48, 0.08); thunk(o, t + 0.55, 80, 0.7, 0.35); rubble(o, t + 0.6, 8, 0.6, 0.18);
      break; }
    case "ore_break": {
      const o = out(0.95, 0.55);
      thunk(o, t, 140, 0.55); a.burst(t, 0.05, o, { f0: 2400 * k, q: 1.5, gain: 0.55, attack: 0.001 });
      for (let i = 0; i < 6; i++) { const at = t + 0.05 + i * rr(0.02, 0.07); a.tone(rr(2100, 4200), "sine", at, rr(0.12, 0.3), 0.07, o); } // crystals
      rubble(o, t + 0.04, 7, 0.5, 0.18);
      break; }
    case "fuse_seat": {
      const o = out(0.45);
      clank(o, t, 900, 0.14, 0.14); thunk(o, t + 0.07, 130, 0.5);
      for (let i = 0; i < 7; i++) a.burst(t + 0.14 + rr(0, 0.3), 0.014, o, { type: "highpass", f0: rr(2500, 6000), gain: rr(0.15, 0.4), attack: 0.001 }); // arc
      a.tone(100, "sawtooth", t + 0.15, 0.5, 0.07, o, 100, 0.05);
      break; }
    case "power_up": { // breaker slams, the dynamo winds up, somewhere the lights take
      const o = out(0.35, 0.8);
      clank(o, t, 320, 0.3, 0.5); thunk(o, t, 80, 0.8, 0.4);
      a.tone(38, "sawtooth", t + 0.25, 2.2, 0.16, o, 120, 0.9); a.tone(76, "sine", t + 0.25, 2.3, 0.3, o, 240, 1); a.tone(100, "square", t + 1.6, 1.2, 0.04, o, 100, 0.3);
      for (let i = 0; i < 5; i++) thunk(o, t + 1.3 + i * 0.23, 210 - i * 12, 0.18, 0.08); // lamp banks
      break; }
    case "lift_gate": { // chain, scissor gate, latch
      const o = out(0.4, 0.65);
      thunk(o, t, 62, 0.8, 0.45);
      for (let i = 0; i < 11; i++) clank(o, t + 0.18 + i * 0.075 + rr(0, 0.02), rr(520, 900), 0.07, 0.09);
      a.burst(t + 0.18, 0.95, o, { f0: 380 * k, f1: 620, q: 3, gain: 0.3, attack: 0.2 });
      clank(o, t + 1.15, 240, 0.28, 0.6); thunk(o, t + 1.15, 100, 0.6);
      break; }
    case "ward_place": {
      const o = out(0.45);
      a.burst(t, 0.4, o, { f0: 3600 * k, f1: 2200, q: 4, gain: 0.3, attack: 0.05 }); a.tone(196, "sine", t + 0.25, 1.1, 0.22, o, 196, 0.15); a.tone(293.7, "sine", t + 0.3, 1.0, 0.1, o, 293.7, 0.2);
      break; }
    case "smoke_pop": {
      const o = out(0.75);
      thunk(o, t, 200, 0.35, 0.08); a.burst(t, 0.03, o, { type: "highpass", f0: 2000, gain: 0.5, attack: 0.001 }); a.burst(t + 0.04, 1.4, o, { type: "lowpass", f0: 3200 * k, f1: 700, gain: 0.35, attack: 0.1 });
      break; }
    case "decoy_set": {
      const o = out(0.7);
      for (let i = 0; i < 7; i++) a.burst(t + i * 0.05, 0.016, o, { f0: 2800 * k, q: 6, gain: 0.32 }); clank(o, t + 0.4, 1100, 0.12, 0.3);
      break; }
    case "buy": { const o = out(0.6, 0.25); for (let i = 0; i < 4; i++) clank(o, t + i * rr(0.04, 0.07), rr(2100, 3100), 0.07, 0.14); thunk(o, t + 0.3, 150, 0.25, 0.08); break; }
    case "sell": { const o = out(0.6, 0.25); thunk(o, t, 120, 0.35, 0.1); for (let i = 0; i < 6; i++) clank(o, t + 0.08 + i * rr(0.03, 0.06), rr(2400, 3800), 0.06, 0.12); break; }
    case "craft": { const o = out(0.45, 0.35); for (let i = 0; i < 3; i++) clank(o, t + i * 0.19, 700 + i * 60, 0.16 + i * 0.03, 0.2); for (let i = 0; i < 6; i++) a.burst(t + 0.62 + i * 0.03, 0.015, o, { f0: 3200, q: 5, gain: 0.25 }); break; }
    case "offer": { const o = out(0.22, 0.9); a.tone(73.4 * k, "sine", t, 2.2, 0.5, o, 70, 0.2); a.tone(110 * k, "sine", t + 0.2, 2, 0.2, o, 104, 0.5); a.burst(t, 1.6, o, { f0: 900, f1: 300, q: 3, gain: 0.2, attack: 0.7 }); break; }
    case "ping": { const o = out(0.5, 0.5); a.tone(988, "sine", t, 0.18, 0.3, o); a.tone(1319, "sine", t + 0.09, 0.3, 0.22, o); break; }
    case "pack_open": { const o = out(0.7, 0.1); a.burst(t, 0.2, o, { f0: 800 * k, f1: 1900, q: 1, gain: 0.4, attack: 0.06 }); clank(o, t + 0.12, 1700, 0.05, 0.08); break; }
    case "pack_close": { const o = out(0.7, 0.1); a.burst(t, 0.16, o, { f0: 1600 * k, f1: 600, q: 1, gain: 0.35, attack: 0.02 }); thunk(o, t + 0.13, 140, 0.2, 0.07); break; }
    case "pack_move": { const o = out(1.0, 0.1); a.burst(t, 0.07, o, { f0: rr(1100, 1700), q: 2, gain: 0.35, attack: 0.008 }); a.tone(230 * k, "sine", t + 0.02, 0.05, 0.14, o, 150); break; }
  }
}

// ───────── machines and leaks: looping positional emitters ─────────
export type LoopKind = "gas" | "panel_dead" | "panel_live" | "smoke" | "ward" | "lift";
export interface Emitter { kind: LoopKind; pos: XYZ }
/** How far each machine can be heard (m). */
export const LOOP_RANGE: Record<LoopKind, number> = { gas: 16, panel_dead: 14, panel_live: 18, smoke: 12, ward: 9, lift: 22 };

/** The nearest emitter of each kind within range. Pure. */
export function nearestEmitters(list: readonly Emitter[], x: number, z: number): Map<LoopKind, Emitter> {
  const out = new Map<LoopKind, Emitter>(), best = new Map<LoopKind, number>();
  for (const e of list) {
    const p = e.pos as readonly number[], d = Math.hypot(p[0]! - x, p[2]! - z);
    if (d <= LOOP_RANGE[e.kind] && d < (best.get(e.kind) ?? Infinity)) { best.set(e.kind, d); out.set(e.kind, e); }
  }
  return out;
}

interface Voice { panner: PannerNode; gain: GainNode; srcs: AudioScheduledSourceNode[]; x: number; y: number; z: number }
export class LoopBank {
  private live = new Map<LoopKind, Voice>();
  constructor(private a: AudioEngine) {}
  set(want: Map<LoopKind, Emitter>) {
    const c = this.a.ctx; if (!c) return;
    for (const [kind, v] of this.live) if (!want.has(kind)) { this.stop(v); this.live.delete(kind); }
    for (const [kind, e] of want) {
      let v = this.live.get(kind);
      if (!v) { if (!this.a.ready()) continue; v = this.start(kind, e.pos); this.live.set(kind, v); continue; }
      const p = e.pos as readonly number[], x = p[0]!, y = p[1]!, z = p[2]!;
      if (x !== v.x || y !== v.y || z !== v.z) {
        v.x = x; v.y = y; v.z = z;
        v.panner.positionX?.setTargetAtTime(x, c.currentTime, 0.1); v.panner.positionY?.setTargetAtTime(y, c.currentTime, 0.1); v.panner.positionZ?.setTargetAtTime(z, c.currentTime, 0.1);
      }
    }
  }
  clear() { this.set(new Map()); }
  get kinds(): LoopKind[] { return [...this.live.keys()]; }
  private stop(v: Voice) {
    const t = this.a.ctx!.currentTime;
    v.gain.gain.cancelScheduledValues(t); v.gain.gain.setTargetAtTime(0, t, 0.15);
    const cleanup = () => { try { v.gain.disconnect(); v.panner.disconnect(); } catch { /* ignore */ } };
    if (v.srcs[0]) v.srcs[0].addEventListener("ended", cleanup, { once: true });
    else cleanup();
    for (const s of v.srcs) { try { s.stop(t + 0.8); } catch { /* already stopped */ } }
  }
  private start(kind: LoopKind, pos: XYZ): Voice {
    const a = this.a, c = a.ctx!, t = c.currentTime;
    const p = pos as readonly number[], panner = a.makePanner([p[0]!, p[1]!, p[2]!]); panner.connect(a.bus);
    const gain = c.createGain(); gain.gain.setValueAtTime(0, t); gain.connect(panner);
    const srcs: AudioScheduledSourceNode[] = [];
    const osc = (type: OscillatorType, f: number) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.start(t); srcs.push(o); return o; };
    const amp = (v: number, dest: AudioNode) => { const g = c.createGain(); g.gain.value = v; g.connect(dest); return g; };
    const filt = (type: BiquadFilterType, f: number, q: number, dest: AudioNode) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b; };
    const noise = (type: BiquadFilterType, f: number, q: number, dest: AudioNode) => { const s = a.noiseSrc(a.whiteNoise, true); s.connect(filt(type, f, q, dest)); s.start(t); srcs.push(s); };
    /** slow wobble on a param so a loop never sits still */
    const wob = (param: AudioParam, hz: number, depth: number, type: OscillatorType = "sine") => { osc(type, hz).connect(amp(depth, param as unknown as AudioNode)); };
    let level = 0.3;
    if (kind === "gas") { const g = amp(0.7, gain); noise("bandpass", 4200, 0.9, g); wob(g.gain, 0.43, 0.3); level = 0.22; }
    else if (kind === "panel_dead") { const g = amp(0, gain); noise("highpass", 3000, 0.7, g); wob(g.gain, 2.3, 0.35, "square"); wob(g.gain, 3.7, 0.35, "square"); osc("sine", 50).connect(amp(0.25, gain)); level = 0.2; }
    else if (kind === "panel_live") { const lp = filt("lowpass", 520, 1, gain); osc("sawtooth", 100).connect(amp(0.35, lp)); osc("sine", 50).connect(amp(0.6, lp)); level = 0.2; }
    else if (kind === "smoke") { noise("lowpass", 1500, 0.5, gain); level = 0.2; }
    else if (kind === "ward") { const g = amp(0.6, gain); osc("sine", 196).connect(g); osc("sine", 197.4).connect(g); wob(g.gain, 0.2, 0.25); level = 0.05; }
    else { const g = amp(0.7, gain); const lp = filt("lowpass", 240, 2, g); osc("sawtooth", 46).connect(amp(0.7, lp)); osc("sine", 69).connect(amp(0.5, lp)); noise("bandpass", 900, 3, amp(0.12, g)); wob(g.gain, 5.5, 0.2); level = 0.18; }
    gain.gain.setTargetAtTime(level, t, 0.3);
    return { panner, gain, srcs, x: p[0]!, y: p[1]!, z: p[2]! };
  }
}
