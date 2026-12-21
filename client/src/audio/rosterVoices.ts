import type { AudioEngine, XYZ } from "../engine/audio";
import { crushCurve, makeNoise, satCurve } from "./dsp";

/**
 * Voices for the eight roster enemies (Lamp Eater, Hollow Miner, Tessellate, Scrivener, Surveyor, Tick Heap, The Weight, Shadowcaster).
 * Each one is built from a single sound idea that matches its model (docs: REFINEMENT_PLAN_v3 "New enemy roster"). `alert` is the tell, `attack` the strike.
 * Returns true when the id is a roster enemy (the Hollow Miner is deliberately silent while disguised: the silence is its tell).
 */
export type RosterKind = "idle" | "alert" | "attack";
export const ROSTER_VOICE_IDS = ["lamp_eater", "hollow_miner", "tessellate", "scrivener", "surveyor", "tick_heap", "weight", "shadowcaster"] as const;

const rr = (a: number, b: number) => a + Math.random() * (b - a);
let crush: Float32Array<ArrayBuffer> | null = null, dist: Float32Array<ArrayBuffer> | null = null;
const noise = new WeakMap<BaseAudioContext, AudioBuffer>();
const crushC = () => (crush ??= crushCurve(5));
const distC = () => (dist ??= satCurve(6));
function shaper(a: AudioEngine, dest: AudioNode, curve: Float32Array<ArrayBuffer>) { const w = a.ctx!.createWaveShaper(); w.curve = curve; w.connect(dest); return w; }
function filt(a: AudioEngine, dest: AudioNode, f: number, q: number, type: BiquadFilterType = "bandpass") { const b = a.ctx!.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b; }
/** metallic inharmonic ring */
function ring(a: AudioEngine, t: number, f: number, dur: number, gain: number, dest: AudioNode) { [1, 2.76, 5.4, 8.93].forEach((r, i) => a.tone(f * r, "sine", t, dur / (1 + i * 0.7), gain / (1 + i), dest)); }
/** noise that SWELLS then is cut dead: a sound played backwards. */
function reversed(a: AudioEngine, t: number, dur: number, dest: AudioNode, f0: number, f1: number, q: number, gain: number) {
  const c = a.ctx!;
  let buf = noise.get(c); if (!buf) noise.set(c, (buf = makeNoise(c, "white", 3, 1987)));
  const s = a.noiseSrc(buf, false), f = c.createBiquadFilter(); f.type = "bandpass"; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.97); g.gain.setValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random(), dur + 0.05);
}
/** short click: bandpassed noise tick plus a tuned body */
function tick(a: AudioEngine, t: number, f: number, q: number, gain: number, dest: AudioNode, body = 0) { a.burst(t, 0.02, dest, { f0: f, q, gain, attack: 0.001 }); if (body) a.tone(body, "sine", t, 0.03, gain * 0.5, dest, body * 0.6); }

export function rosterVoice(a: AudioEngine, id: string, kind: RosterKind, pos?: XYZ): boolean {
  switch (id) {
    case "lamp_eater": case "hollow_miner": case "tessellate": case "scrivener": case "surveyor": case "tick_heap": case "weight": case "shadowcaster": break;
    default: return false;
  }
  if (id === "hollow_miner" && kind !== "attack") return true; // silence while disguised
  if (!a.ready()) return true;
  const c = a.ctx!, t = c.currentTime, atk = kind === "attack", alert = kind === "alert";
  switch (id) {
    case "lamp_eater": { // a starved crawler: claws dragging, a loose jaw knocking, and a lamp hiss played backwards as it rears
      const o = a.out({ pos, rev: 0.8, gain: atk ? 1.2 : alert ? 1.1 : 0.85 });
      if (kind === "idle") {
        reversed(a, t, 1.4, o, 2400, 5200, 5, 0.45); a.tone(rr(58, 66), "sine", t + 0.2, 1.2, 0.18, o, 50, 0.6);
        for (let i = 0; i < 4; i++) a.burst(t + i * 0.28 + rr(0, 0.08), 0.12, o, { f0: rr(1400, 2600), f1: 700, q: 3, gain: 0.18, attack: 0.03 }); // claw drag
        tick(a, t + 1.25, 520, 9, 0.35, o, 130); // the hanging jaw knocks
      } else if (alert) { // 1.5 s: joints crack as it rears up, then the wet inhale sucks inward
        for (let i = 0; i < 6; i++) tick(a, t + i * 0.11 + rr(0, 0.04), 900 + i * 180, 10, 0.4, o, 110 + i * 22);
        reversed(a, t, 1.5, o, 1800, 7000, 4, 0.75); reversed(a, t + 0.1, 1.4, o, 300, 900, 2, 0.5);
      } else { // snuff: everything is sucked out, dead stop, then the lunge and the jaw claps shut in the dark
        const sw = filt(a, o, 2600, 2); a.burst(t, 0.22, sw, { f0: 6500, f1: 400, q: 1.2, gain: 0.8, attack: 0.005 });
        a.tone(rr(52, 60), "sine", t + 0.24, 0.5, 0.9, o, 30); a.burst(t + 0.25, 0.1, shaper(a, o, crushC()), { f0: 700, q: 1.5, gain: 0.7, attack: 0.002 });
        for (let i = 0; i < 4; i++) tick(a, t + 0.3 + i * 0.07, rr(900, 1700), 6, 0.35, o, 150);
      }
      break; }
    case "hollow_miner": { // unmask: no breath, no voice, just a rigid frame letting go, then one heavy even blow
      const o = a.out({ pos, rev: 0.4, gain: 1 });
      for (let i = 0; i < 9; i++) tick(a, t + i * 0.13, 1800 + i * 90, 10, 0.22, o, 90 + i * 6); // vertebrae locking one by one
      a.tone(150, "sine", t + 0.1, 1.2, 0.3, filt(a, o, 500, 1, "lowpass"), 149, 0.5); // one flat, perfectly steady tone: nothing alive in it
      a.tone(55, "sine", t + 1.2, 0.5, 1, o, 30); a.burst(t + 1.2, 0.18, shaper(a, o, distC()), { f0: 380, f1: 120, q: 0.7, gain: 0.8, attack: 0.002 });
      break; }
    case "tessellate": { // sheet-metal plates: clatter, ring, a pitch that rotates
      const o = a.out({ pos, rev: 1.0, gain: atk ? 1.3 : alert ? 1.0 : 0.6 });
      const base = rr(520, 640);
      if (kind === "idle") { ring(a, t, base, 2.2, 0.16, o); tick(a, t + 0.01, 3600, 8, 0.2, o); }
      else if (alert) { // plates fan open: a clatter that spins faster while the ring slides up
        const n = 16; let st = t;
        for (let i = 0; i < n; i++) { const f = base * (1 + i * 0.05); tick(a, st, rr(2600, 5200), 9, 0.3, o); ring(a, st, f, 0.9, 0.07, o); st += 0.075 * Math.pow(0.93, i) + rr(0, 0.02); }
        const am = c.createGain(), lf = c.createOscillator(); lf.frequency.setValueAtTime(3, t); lf.frequency.linearRampToValueAtTime(14, t + 1.2); const lg = c.createGain(); lg.gain.value = 0.4; am.gain.value = 0.6; lf.connect(lg); lg.connect(am.gain); lf.start(t); lf.stop(t + 1.5); am.connect(o);
        a.tone(base * 2.76, "sine", t, 1.4, 0.2, am, base * 4, 0.3); // the rotating pattern
      } else { // shutter: every plate snaps shut in one crack
        a.burst(t, 0.08, shaper(a, o, crushC()), { type: "highpass", f0: 1800, gain: 0.9, attack: 0.001 });
        ring(a, t, base * 0.8, 1.8, 0.5, o); ring(a, t + 0.012, base * 1.31, 1.5, 0.3, o); a.tone(70, "sine", t, 0.2, 0.6, o, 40);
      }
      break; }
    case "scrivener": { // fast pen scratch on paper; the more it writes the faster it gets
      const o = a.out({ pos, rev: 0.35, gain: atk ? 2.2 : alert ? 2.8 : 1.8 });
      const n = atk ? 26 : alert ? 30 : 9; let st = t, gap = kind === "idle" ? 0.2 : 0.09;
      for (let i = 0; i < n; i++) {
        const f = rr(3800, 8200); a.burst(st, rr(0.03, 0.09), o, { f0: f, f1: f * rr(0.6, 1.5), q: 6, gain: rr(0.15, 0.4), attack: 0.004 });
        if (i % 4 === 0) a.burst(st, 0.1, o, { f0: 1200, q: 1, gain: 0.1, attack: 0.02 }); // paper
        st += gap * rr(0.5, 1.4); if (kind !== "idle") gap = Math.max(0.025, gap * 0.94);
      }
      if (atk) { ring(a, st, 1500, 0.7, 0.35, o); tick(a, st, 2600, 3, 0.8, o, 160); a.tone(66, "sine", st, 0.4, 0.7, o, 38); } // the ring closes: nib stab
      break; }
    case "surveyor": { // tall on iron stilts: perfectly even spike strikes on stone, hard mechanical snaps (the evenness is what is wrong)
      const o = a.out({ pos, rev: 0.9, gain: atk ? 1.2 : alert ? 1.0 : 0.75 });
      const spike = (st: number, lift: number) => { a.burst(st, 0.03, o, { type: "highpass", f0: 2600, gain: 0.55, attack: 0.001 }); ring(a, st, 700 + lift, 0.28, 0.1, o); tick(a, st, 1500, 12, 0.45, o, 190 + lift); };
      if (kind === "idle") for (let i = 0; i < 3; i++) spike(t + i * 0.42, 0);
      else if (alert) { // it stoops: ratchet steps down, a long joint groan, then the chalk line snaps along the axis
        for (let i = 0; i < 8; i++) tick(a, t + i * 0.13, 1900 - i * 130, 12, 0.5, o, 420 - i * 30);
        a.tone(230, "sawtooth", t, 1.05, 0.14, filt(a, o, 700, 6), 90, 0.2);
        const st = t + 1.14; a.burst(st, 0.04, shaper(a, o, crushC()), { type: "highpass", f0: 3500, gain: 0.9, attack: 0.001 }); a.tone(2200, "square", st, 0.05, 0.12, o, 1700);
      } else { // the rod fires and stops dead
        a.burst(t, 0.28, o, { type: "bandpass", f0: 500, f1: 3000, q: 1.5, gain: 0.5, attack: 0.15 }); tick(a, t + 0.28, 900, 2, 0.9, o, 140); spike(t + 0.29, -300);
      }
      break; }
    case "tick_heap": { // hundreds of tiny shells ticking: sparse when it is calm, a frantic drum when it rears
      const o = a.out({ pos, rev: 0.4, gain: atk ? 3.5 : alert ? 4 : 2.8 });
      const dur = kind === "idle" ? 1.6 : alert ? 1.3 : 0.6, n = kind === "idle" ? 14 : alert ? 60 : 36;
      for (let i = 0; i < n; i++) { const u = i / n, st = t + (alert ? dur * Math.pow(u, 1.7) : dur * u) + rr(0, 0.03); tick(a, st, rr(2500, 7000), rr(5, 11), rr(0.1, 0.32) * (alert ? 0.6 + u : 1), o); }
      if (atk) { a.burst(t, 0.3, filt(a, o, 900, 1.5), { f0: 700, f1: 1500, q: 1, gain: 0.5, attack: 0.01 }); a.tone(rr(95, 120), "sine", t, 0.2, 0.5, o, 55); }
      break; }
    case "weight": { // timber creak, sand trickle, a slow breath from far too big a chest
      const o = a.out({ pos, rev: 1.2, gain: atk ? 1.4 : alert ? 1.1 : 0.7 });
      if (kind === "idle") { a.burst(t, 1.6, o, { type: "highpass", f0: 4500, gain: 0.07, attack: 0.5 }); a.tone(rr(40, 46), "sine", t, 2.2, 0.35, o, 34, 0.9); }
      else if (alert) { // >= 2 s sag: creak lowering, dust, slow breath in and out
        const f = filt(a, o, 160, 6), lf = c.createOscillator(); lf.frequency.value = 0.8; const lg = c.createGain(); lg.gain.value = 60; lf.connect(lg); lg.connect(f.frequency); lf.start(t); lf.stop(t + 2.5);
        a.tone(rr(120, 140), "sawtooth", t, 2.4, 0.35, f, 70, 0.8); a.burst(t, 2.4, o, { type: "highpass", f0: 5000, gain: 0.12, attack: 0.8 });
        a.burst(t, 1.1, o, { type: "lowpass", f0: 260, f1: 140, q: 0.7, gain: 0.5, attack: 0.5, brown: true }); a.burst(t + 1.2, 1.2, o, { type: "lowpass", f0: 150, f1: 90, q: 0.7, gain: 0.5, attack: 0.1, brown: true });
        for (let i = 0; i < 3; i++) tick(a, t + 0.6 + i * 0.6, rr(300, 520), 14, 0.25, o, 90); // timber ticks
      } else { // the drop: wind-rush, impact, then all the air leaves it
        a.burst(t, 0.3, o, { type: "highpass", f0: 600, f1: 2500, q: 0.7, gain: 0.4, attack: 0.2 });
        a.tone(44, "sine", t + 0.32, 1.1, 1.2, o, 24); a.burst(t + 0.32, 0.4, shaper(a, o, distC()), { type: "lowpass", f0: 400, f1: 80, q: 0.8, gain: 0.9, attack: 0.002, brown: true });
        a.burst(t + 0.7, 1.8, o, { type: "bandpass", f0: 280, f1: 120, q: 1.5, gain: 0.45, attack: 0.3, brown: true });
      }
      break; }
    case "shadowcaster": { // a ratcheting film projector: sprocket clicks at 24 fps over a mains hum, a reel that never stops
      const o = a.out({ pos, rev: 0.7, gain: atk ? 1.2 : alert ? 1.0 : 0.55 });
      const rate = kind === "idle" ? 12 : alert ? 24 : 40, dur = kind === "idle" ? 1.4 : alert ? 2.0 : 0.7, n = Math.floor(dur * rate);
      for (let i = 0; i < n; i++) { const st = t + (alert ? dur * Math.pow(i / n, 0.8) : i / rate); tick(a, st, 2200 + (i % 2) * 500, 7, 0.28, o, i % 4 === 0 ? 140 : 0); }
      const hum = filt(a, o, 900, 1, "lowpass"); a.tone(50, "sawtooth", t, dur + 0.2, 0.2, hum, alert ? 70 : 50, 0.4); a.tone(100, "square", t, dur + 0.2, 0.05, hum, alert ? 140 : 100, 0.4);
      if (atk) { a.tone(300, "sawtooth", t, 0.6, 0.35, shaper(a, o, distC()), 1500, 0.1); a.burst(t + 0.55, 0.25, o, { f0: 2400, f1: 500, q: 1, gain: 0.8 }); }
      break; }
  }
  return true;
}
