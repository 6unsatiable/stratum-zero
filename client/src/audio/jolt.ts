import type { AudioEngine, XYZ } from "../engine/audio";
import { clamp, mulberry32, satCurve, type Rng } from "./dsp";

/**
 * Occupant jolt audio (all procedural). Three pieces:
 *   playTell(a, pos)        the den scratching + a held breath, positional, repeated by the caller on each `den_tell` fx
 *   playHush(a)             ~0.6 s of ducked music/ambience at the END of the tell (the held breath before the jump)
 *   playSting(a, variant, o) the jolt itself: 90 ms inharmonic burst + descending detuned shriek + body thump, then 3 s muffle + 90 bpm heartbeat
 * Safety: the sting peak is capped (JOLT_CEIL) well under the Foreman roar; soft (scarePref 1 / fx value < 0.75) is 9 dB lower with no shriek top
 * and no sub thump; reducedFlicker/reducedShake drop the hard transient and the thump (the physical "punch") and shave 3 dB more.
 * scarePref 2 (off) never reaches here: the server sends no jolt fx, and `playSting` also refuses when `off` is set.
 */
export interface JoltOpts { soft?: boolean; value?: number; reducedFlicker?: boolean; reducedShake?: boolean; off?: boolean; seed?: number }
/** Peak output gain of the sting before the shared limiter (the Foreman roar sums to >2x this). Verified by scripts/audio-test.mjs (<= -6 dB vs roar). */
export const JOLT_CEIL = 0.25;
export const JOLT_SOFT_DB = -9;
const dB = (x: number) => Math.pow(10, x / 20);
let dist: Float32Array<ArrayBuffer> | null = null;
const distC = () => (dist ??= satCurve(3));
let seedCtr = 0x51ed;

/** Resolved gain/shape for a jolt, pure so tests can assert the caps without audio. */
export function joltProfile(o: JoltOpts = {}) {
  const value = clamp(o.value ?? 1), soft = !!o.soft || value < 0.75, calm = !!o.reducedFlicker || !!o.reducedShake;
  let gain = JOLT_CEIL * (soft ? dB(JOLT_SOFT_DB) : 1) * (calm ? dB(-3) : 1) * (soft ? 1 : 0.5 + 0.5 * value);
  gain = Math.min(gain, JOLT_CEIL);
  return { soft, gain, shriek: !soft, shriekTop: soft ? 0 : 1200, thump: !soft && !o.reducedShake, hardAttack: !calm && !soft, off: !!o.off };
}

function lp(a: AudioEngine, dest: AudioNode, f: number, q = 0.7): BiquadFilterNode { const b = a.ctx!.createBiquadFilter(); b.type = "lowpass"; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b; }

/** Den scratching: 3 filtered-noise ticks (spacing grows tighter by `urgency` 0..1) + a breath at 40 % gain. Positional (HRTF) when pos is given. */
export function playTell(a: AudioEngine, pos?: XYZ, urgency = 0, rng: Rng = mulberry32(seedCtr++)) {
  if (!a.ready()) return;
  const t = a.ctx!.currentTime, o = a.out({ pos, rev: 0.4, gain: 0.5 });
  let at = t + 0.02;
  for (let i = 0; i < 3; i++) {
    const f = 1700 + rng() * 1500;
    a.burst(at, 0.035 + rng() * 0.02, o, { f0: f, f1: f * 0.7, q: 5, gain: 0.5 - i * 0.07, attack: 0.002 });
    a.burst(at + 0.004, 0.05, o, { type: "lowpass", f0: 700, gain: 0.18, attack: 0.002 }); // wood body under the scratch
    at += (0.16 - 0.07 * urgency) * (0.7 + rng() * 0.6);
  }
  const b = a.out({ pos, rev: 0.5, gain: 0.4 }); // the held breath: soft, low, rises then stops
  a.burst(t + 0.25, 0.7, b, { type: "bandpass", f0: 520, f1: 900, q: 0.8, gain: 0.55, attack: 0.25 });
}

/** The held breath before the jump: music/ambience fall away for about 0.6 s (call at tell end). */
export function playHush(a: AudioEngine) { if (a.ctx) a.duck(0.9, 0.2 + 0.4); }

/** variant 0 locker, 1 vent, 2 doorway, 3 dead end. Returns the profile used (for tests / captions). */
export function playSting(a: AudioEngine, variant: number, o: JoltOpts = {}) {
  const p = joltProfile(o);
  if (p.off || !a.ready()) return p;
  const c = a.ctx!, t = c.currentTime + 0.01, rng = mulberry32(o.seed ?? seedCtr++), v = ((variant | 0) % 4 + 4) % 4;
  a.duck(0.9, 3.2); // music hush that outlasts the sting (music.duck), then it eases back with the heartbeat
  const out = c.createGain(); out.gain.value = p.gain; const tone = lp(a, out, p.soft ? 1500 : 3000, 0.6); out.connect(a.bus);
  const ws = c.createWaveShaper(); ws.curve = distC(); ws.connect(tone);
  // 1. variant-specific physical cue (door slam / grate clang / nothing / floor-drop)
  if (v === 0) { a.burst(t, 0.09, ws, { type: "bandpass", f0: 260, f1: 140, q: 1.2, gain: 0.9, attack: 0.001 }); a.tone(110, "square", t, 0.12, 0.2, tone, 60); }
  else if (v === 1) [1, 2.76, 5.4].forEach((r, i) => a.tone(410 * r, "sine", t, 0.5 / (1 + i * 0.7), 0.3 / (1 + i), tone));
  else if (v === 3) a.tone(48, "sine", t, 0.5, 0.5, tone, 28, 0.01);
  // 2. 90 ms inharmonic noise burst (the "flash" of sound); softened attack when flicker/shake are reduced
  const att = p.hardAttack ? 0.001 : 0.012;
  for (const f of [830, 1370, 2210]) a.burst(t, 0.09, ws, { f0: f * (0.95 + rng() * 0.1), q: 3, gain: p.soft ? 0.25 : 0.45, attack: att });
  // 3. descending detuned shriek 1200 -> 200 Hz over 450 ms (soft: lower, no top)
  if (p.shriek) { a.tone(p.shriekTop, "sawtooth", t + 0.02, 0.45, 0.32, ws, 200, 0.02); a.tone(p.shriekTop * 1.037, "triangle", t + 0.02, 0.45, 0.3, ws, 208, 0.02); a.tone(p.shriekTop * 0.51, "sawtooth", t + 0.05, 0.4, 0.14, ws, 98, 0.03); }
  else { a.tone(640, "triangle", t + 0.03, 0.5, 0.26, tone, 180, 0.04); a.tone(658, "sine", t + 0.03, 0.5, 0.2, tone, 190, 0.04); }
  // 4. body thump (felt, not heard): skipped when shake is reduced
  if (p.thump) { a.tone(64, "sine", t, 0.4, 0.7, out, 30, 0.004); a.burst(t, 0.18, out, { type: "lowpass", f0: 400, f1: 80, gain: 0.5, brown: true, attack: 0.002 }); }
  // 5. aftermath: 3 s muffled world + 90 bpm heartbeat that settles
  a.joltMuffle(900, 3);
  const hb = c.createGain(); hb.gain.value = p.gain * 1.1; // heartbeat shares the capped ceiling hb.connect(a.bus);
  const lh = lp(a, hb, 150, 0.7);
  for (let i = 0; i < 4; i++) { const bt = t + 0.5 + i * (60 / 90) * 1; const g = 1 - i * 0.18; a.tone(60, "sine", bt, 0.14, 0.9 * g, lh, 42, 0.01); a.tone(50, "sine", bt + 0.17, 0.16, 0.65 * g, lh, 36, 0.01); }
  return p;
}
