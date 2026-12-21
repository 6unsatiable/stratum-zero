import type { AudioEngine, XYZ } from "../engine/audio";
import { crushCurve, satCurve } from "./dsp";
import type { RosterKind } from "./rosterVoices";

/**
 * Horror layer for the original eleven monsters. Each one is laid UNDER the existing voice (which stays untouched, so the warning a player has
 * learned still reads), and gives Matron Static, Alpha Spiral and the Occupant a voice at all. Idle stays quiet; the tell and the strike bite.
 */
const rr = (a: number, b: number) => a + Math.random() * (b - a);
let crush: Float32Array<ArrayBuffer> | null = null, dist: Float32Array<ArrayBuffer> | null = null;
const crushC = () => (crush ??= crushCurve(5));
const distC = () => (dist ??= satCurve(6));
function shaper(a: AudioEngine, dest: AudioNode, curve: Float32Array<ArrayBuffer>) { const w = a.ctx!.createWaveShaper(); w.curve = curve; w.connect(dest); return w; }
function filt(a: AudioEngine, dest: AudioNode, f: number, q: number, type: BiquadFilterType = "bandpass") { const b = a.ctx!.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b; }
/** wet, ragged breath: a few gulps of filtered noise */
function rasp(a: AudioEngine, t: number, n: number, f: number, gap: number, gain: number, dest: AudioNode) { for (let i = 0; i < n; i++) a.burst(t + i * gap + rr(0, gap * 0.3), gap * 0.9, dest, { f0: f * rr(0.8, 1.2), f1: f * rr(0.4, 1.8), q: 4, gain, attack: gap * 0.3 }); }
/** joints / teeth: dry cracks */
function cracks(a: AudioEngine, t: number, n: number, f: number, gap: number, gain: number, dest: AudioNode) { for (let i = 0; i < n; i++) { const st = t + i * gap * rr(0.6, 1.4); a.burst(st, 0.018, dest, { f0: f * rr(0.7, 1.5), q: 9, gain, attack: 0.001 }); a.tone(f * 0.12, "sine", st, 0.03, gain * 0.5, dest, f * 0.07); } }
/** a torn throat: two sawtooths a hair apart, climbing, through distortion */
function shriek(a: AudioEngine, t: number, f: number, dur: number, gain: number, dest: AudioNode) { const d = shaper(a, filt(a, dest, f * 2.2, 2), distC()); a.tone(f, "sawtooth", t, dur, gain, d, f * 1.9, 0.02); a.tone(f * 1.06, "sawtooth", t, dur, gain, d, f * 1.7, 0.02); }

export function dreadLayer(a: AudioEngine, id: string, kind: RosterKind, pos?: XYZ) {
  if (!a.ready()) return;
  const t = a.ctx!.currentTime, atk = kind === "attack", alert = kind === "alert", idle = kind === "idle";
  const o = a.out({ pos, rev: 0.9, gain: atk ? 0.9 : alert ? 0.75 : 0.45 });
  switch (id) {
    case "static_husk": // someone still choking inside the static
      rasp(a, t, idle ? 2 : 5, 900, 0.16, 0.35, o); if (atk) shriek(a, t, 520, 0.6, 0.25, o); break;
    case "matron_static": { // a lullaby a semitone wrong, sung through a dead radio
      const r = shaper(a, o, crushC()), n = idle ? 2 : 4;
      for (let i = 0; i < n; i++) { const f = [392, 370, 311, 294][i]! * (atk ? 1.5 : 1), st = t + i * (atk ? 0.14 : 0.45); a.tone(f, "triangle", st, 0.6, 0.3, r, f * 0.94, 0.08); a.tone(f * 1.03, "sine", st, 0.6, 0.2, o, f * 0.96, 0.08); }
      a.burst(t, 1.2, o, { f0: 2000, f1: 800, q: 0.6, gain: 0.15, attack: 0.2 }); a.tone(48, "square", t, 1.2, 0.12, o, 40);
      if (!idle) shriek(a, t + (atk ? 0.1 : 0.9), 330, atk ? 0.9 : 0.7, 0.28, o); break; }
    case "mimic": // joints putting themselves back together wrong
      cracks(a, t, idle ? 4 : 11, 2200, idle ? 0.19 : 0.07, 0.35, o); if (atk) shriek(a, t, 700, 0.5, 0.25, o); break;
    case "grinning_man": // teeth chattering behind the hum
      cracks(a, t + 0.4, idle ? 6 : 18, 3400, 0.055, 0.22, o); if (alert) rasp(a, t + 1.6, 2, 1600, 0.2, 0.3, o); if (atk) shriek(a, t + 0.1, 880, 0.45, 0.2, o); break;
    case "spiral_hound": case "alpha_spiral": { // jaws snapping; the alpha is bigger, lower, and howls
      const big = id === "alpha_spiral", f = big ? 0.62 : 1;
      if (idle) rasp(a, t, 4, 700 * f, 0.11, 0.3, o); else cracks(a, t, atk ? 3 : 5, 1300 * f, 0.13, 0.7, o);
      if (atk) shriek(a, t, 420 * f, 0.4, 0.28, o);
      if (big) { const g = filt(a, o, 420, 2, "lowpass"); a.tone(rr(60, 68), "sawtooth", t, 1.3, 0.55, shaper(a, g, distC()), 48, 0.15); if (!idle) shriek(a, t + 0.15, 210, 1.3, 0.25, o); }
      break; }
    case "shadow_tall": // a height unfolding: deep drop and slow creaking
      a.tone(34, "sine", t, 1.8, 0.7, o, 26, 0.4); cracks(a, t + 0.3, idle ? 2 : 6, 600, 0.22, 0.45, o); if (atk) shriek(a, t, 150, 0.9, 0.3, o); break;
    case "eye_cluster": // wet blinking, and the thin whine of being looked at
      rasp(a, t, idle ? 3 : 7, 1900, 0.07, 0.25, o); a.tone(rr(6100, 6400), "sine", t, idle ? 0.9 : 1.4, 0.035, o, 6600, 0.4); break;
    case "whisperer": // fingernails on slate, then a breath by the ear
      if (!idle) a.tone(rr(1900, 2300), "sawtooth", t, 0.7, 0.1, filt(a, o, 3200, 12), 3100, 0.05);
      rasp(a, t + 0.2, 2, 1100, 0.45, 0.22, o); break;
    case "foreman": // slow breathing through a clogged respirator
      a.burst(t, 0.9, o, { f0: 420, f1: 760, q: 3, gain: 0.45, attack: 0.5, brown: false }); a.burst(t + 1.0, 1.1, o, { f0: 600, f1: 240, q: 3, gain: 0.55, attack: 0.1 });
      if (!idle) a.tone(41, "sawtooth", t, 1.6, 0.35, filt(a, o, 160, 2, "lowpass"), 33, 0.2); break;
    case "occupant": // weight on an old floor, a held breath; when it moves, all the breath at once
      cracks(a, t, idle ? 2 : 5, 320, 0.34, 0.55, o);
      if (atk) { a.burst(t, 0.45, o, { f0: 500, f1: 3600, q: 2, gain: 0.8, attack: 0.3 }); shriek(a, t + 0.4, 260, 0.8, 0.35, o); }
      else rasp(a, t + 0.5, alert ? 3 : 1, 750, 0.4, 0.25, o);
      break;
  }
}
