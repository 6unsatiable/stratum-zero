import type { EnemyId } from "@stratum/shared";
import type { AudioEngine, XYZ } from "../engine/audio";
import { crushCurve, satCurve } from "./dsp";

/** Gritty procedural SFX built on AudioEngine's primitives (tone/burst/out). All positional voices use HRTF panners via a.out({pos}). */
export type Surface = "dust" | "timber" | "water" | "concrete" | "metal";
export type EnemyVoiceKind = "idle" | "alert" | "attack";
export type ImpactMaterial = "flesh" | "stone" | "wood" | "metal" | "dust";

interface ImpactSpec {
  subHz: [number, number]; subDur: number; subGain: number;
  crackF0: number; crackF1: number; crackQ: number; crackGain: number;
  resType: "ring" | "knock" | "squelch"; resHz: number; resEndHz: number; resDur: number; resGain: number;
  debrisCount: number; debrisF0: [number, number]; debrisGain: number;
}
const IMPACT_TABLE: Record<ImpactMaterial, ImpactSpec> = {
  flesh: { subHz: [105, 42], subDur: 0.14, subGain: 0.72, crackF0: 1500, crackF1: 420, crackQ: 1.4, crackGain: 0.42, resType: "squelch", resHz: 260, resEndHz: 110, resDur: 0.08, resGain: 0.22, debrisCount: 2, debrisF0: [600, 1400], debrisGain: 0.12 },
  stone: { subHz: [130, 48], subDur: 0.16, subGain: 0.7, crackF0: 2600, crackF1: 800, crackQ: 2.0, crackGain: 0.48, resType: "ring", resHz: 1950, resEndHz: 1950, resDur: 0.36, resGain: 0.2, debrisCount: 4, debrisF0: [900, 2900], debrisGain: 0.12 },
  wood:  { subHz: [115, 52], subDur: 0.15, subGain: 0.68, crackF0: 1200, crackF1: 320, crackQ: 1.6, crackGain: 0.52, resType: "knock", resHz: 240, resEndHz: 95, resDur: 0.11, resGain: 0.28, debrisCount: 3, debrisF0: [700, 2100], debrisGain: 0.16 },
  metal: { subHz: [155, 65], subDur: 0.15, subGain: 0.62, crackF0: 3400, crackF1: 1100, crackQ: 2.8, crackGain: 0.46, resType: "ring", resHz: 2250, resEndHz: 2250, resDur: 0.55, resGain: 0.26, debrisCount: 2, debrisF0: [1800, 4200], debrisGain: 0.1 },
  dust:  { subHz: [88, 36], subDur: 0.13, subGain: 0.55, crackF0: 1800, crackF1: 500, crackQ: 0.9, crackGain: 0.38, resType: "squelch", resHz: 190, resEndHz: 85, resDur: 0.09, resGain: 0.14, debrisCount: 5, debrisF0: [1400, 3800], debrisGain: 0.14 },
};
const WEAPON_IMPACT_MOD: Record<string, { pitch: number; gain: number; ringGain: number }> = {
  pickaxe: { pitch: 1.05, gain: 1.0, ringGain: 1.25 },
  shovel: { pitch: 0.95, gain: 0.95, ringGain: 0.9 },
  sledgehammer: { pitch: 0.72, gain: 1.25, ringGain: 1.4 },
  rivet_gun: { pitch: 1.2, gain: 0.85, ringGain: 1.3 },
  rusty_revolver: { pitch: 1.15, gain: 0.9, ringGain: 0.8 },
};

/** B30: 4-layer impact synthesis (body thump + transient crack + material resonance + debris) with +/-8% pitch variance. */
export function impact(a: AudioEngine, mat: ImpactMaterial = "stone", pos?: XYZ, weaponId?: string): number {
  const c = a.ctx;
  if (!c) return 1;
  const spec = IMPACT_TABLE[mat] ?? IMPACT_TABLE.stone;
  const wmod = (weaponId && WEAPON_IMPACT_MOD[weaponId]) || { pitch: 1, gain: 1, ringGain: 1 };
  const pitchVar = 0.92 + Math.random() * 0.16; // +/-8%
  const p = pitchVar * wmod.pitch;
  const t = c.currentTime;
  const o = a.out({ pos, rev: mat === "metal" ? 0.65 : 0.4, gain: wmod.gain });
  // 1) body thump
  a.tone(spec.subHz[0] * p, "sine", t, spec.subDur, spec.subGain, o, spec.subHz[1] * p);
  // 2) transient crack
  a.burst(t, 0.065, o, { f0: spec.crackF0 * p, f1: spec.crackF1 * p, q: spec.crackQ, gain: spec.crackGain, attack: 0.001 });
  // 3) material resonance
  if (spec.resType === "ring") ring(a, t, spec.resHz * p, spec.resDur, spec.resGain * wmod.ringGain, o);
  else if (spec.resType === "knock") a.tone(spec.resHz * p, "square", t, spec.resDur, spec.resGain, o, spec.resEndHz * p);
  else a.tone(spec.resHz * p, "triangle", t, spec.resDur, spec.resGain, o, spec.resEndHz * p);
  // 4) debris scatter
  for (let i = 0; i < spec.debrisCount; i++) {
    a.burst(t + 0.03 + i * rr(0.02, 0.055), 0.038, o, { f0: rr(spec.debrisF0[0], spec.debrisF0[1]) * p, q: 2.8, gain: spec.debrisGain });
  }
  return pitchVar;
}

const rr = (a: number, b: number) => a + Math.random() * (b - a);
let crush: Float32Array<ArrayBuffer> | null = null, dist: Float32Array<ArrayBuffer> | null = null;
const crushC = () => (crush ??= crushCurve(5));
const distC = () => (dist ??= satCurve(7));

function shaper(a: AudioEngine, dest: AudioNode, curve: Float32Array<ArrayBuffer>): WaveShaperNode {
  const w = a.ctx!.createWaveShaper(); w.curve = curve; w.connect(dest); return w;
}
function bp(a: AudioEngine, dest: AudioNode, f: number, q: number, type: BiquadFilterType = "bandpass"): BiquadFilterNode {
  const b = a.ctx!.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b;
}
/** metallic inharmonic ring */
function ring(a: AudioEngine, t: number, f: number, dur: number, gain: number, dest: AudioNode) {
  [1, 2.76, 5.4].forEach((r, i) => a.tone(f * r, "sine", t, dur / (1 + i * 0.8), gain / (1 + i), dest));
}

export function surfaceFor(biome: string): Surface {
  const r = Math.random();
  switch (biome) {
    case "timber_shafts": return r < 0.6 ? "timber" : "dust";
    case "seepage": return r < 0.6 ? "water" : "concrete";
    case "sub_basalt": return r < 0.5 ? "metal" : "concrete";
    default: return r < 0.7 ? "dust" : "concrete";
  }
}

export function footstep(a: AudioEngine, surface: Surface, crouch: boolean, sprint: boolean, quiet: number) {
  if (!a.ready()) return;
  const t = a.ctx!.currentTime, vol = (crouch ? 0.3 : sprint ? 1 : 0.62) * quiet, v = rr(0.88, 1.12);
  const o = a.out({ rev: surface === "concrete" || surface === "metal" ? 0.55 : surface === "water" ? 0.6 : 0.22, gain: vol });
  const body = (f: number, g: number) => a.tone(f * v, "sine", t, 0.11, g, o, f * 0.6);
  switch (surface) {
    case "dust": a.burst(t, 0.13, o, { type: "lowpass", f0: 900 * v, f1: 250, q: 0.5, gain: 0.5, brown: true }); body(62, 0.35); for (let i = 0; i < 4; i++) a.burst(t + 0.02 + i * rr(0.01, 0.03), 0.02, o, { type: "highpass", f0: rr(4000, 7000), gain: 0.07 }); break;
    case "timber": body(78, 0.45); a.burst(t, 0.1, o, { f0: 420 * v, q: 5, gain: 0.45 }); a.burst(t, 0.05, o, { f0: 1100, f1: 500, q: 2, gain: 0.25 }); if (Math.random() < 0.14) a.tone(rr(110, 190), "sawtooth", t + 0.03, 0.35, 0.05, bp(a, o, rr(500, 900), 8), rr(70, 130), 0.1); break;
    case "water":
      a.burst(t, 0.22, o, { f0: 700, f1: 3200, q: 0.9, gain: 0.55, attack: 0.02 }); body(70, 0.28);
      for (let i = 0; i < 3; i++) { const f = rr(300, 700); a.tone(f, "sine", t + 0.04 + i * rr(0.03, 0.07), 0.07, 0.1, o, f * 2.2); }
      a.burst(t + 0.12, 0.25, a.out({ rev: 0.5, gain: vol * 0.5 }), { type: "highpass", f0: 3000, gain: 0.18, attack: 0.02 }); break;
    case "concrete": a.burst(t, 0.05, o, { type: "highpass", f0: 1700 * v, gain: 0.55, attack: 0.001 }); body(95, 0.4); a.burst(t + 0.005, 0.1, o, { f0: 600, q: 2, gain: 0.15 }); break;
    case "metal": a.burst(t, 0.07, o, { f0: 2300 * v, q: 5, gain: 0.4, attack: 0.001 }); body(100, 0.3); ring(a, t, 310 * v, 0.35, 0.12, o); break;
  }
  if (sprint) a.burst(t + 0.065, 0.04, o, { f0: 1600 * v, q: 1.5, gain: 0.18 }); // toe slap
}

export function ui(a: AudioEngine, kind: "click" | "hover" | "back" | "error") {
  if (!a.ready()) return;
  const t = a.ctx!.currentTime, o = a.out({ gain: kind === "hover" ? 0.18 : 0.5 }), cr = shaper(a, o, crushC());
  const f = kind === "click" ? 880 : kind === "hover" ? 1320 : kind === "back" ? 520 : 150;
  a.tone(f, "square", t, kind === "error" ? 0.2 : 0.05, 0.28, cr, kind === "back" ? 330 : kind === "click" ? 640 : f);
  if (kind === "click" || kind === "back") a.tone(f * 0.5, "triangle", t + 0.03, 0.07, 0.16, cr);
  a.burst(t, 0.03, o, { f0: 3400, q: 2, gain: kind === "hover" ? 0.05 : 0.2, attack: 0.001 }); // ink scratch
}

export function pickup(a: AudioEngine, o: GainNode) {
  const t = a.ctx!.currentTime;
  a.burst(t, 0.09, o, { f0: 1700, f1: 900, q: 1.2, gain: 0.3, attack: 0.02 }); // cloth rustle
  ring(a, t + 0.03, 1250, 0.25, 0.14, o); ring(a, t + 0.1, 1650, 0.3, 0.1, o); a.tone(90, "sine", t, 0.1, 0.3, o, 55);
}

export function shriek(a: AudioEngine, o: GainNode) {
  const c = a.ctx!, t = c.currentTime, ws = shaper(a, o, distC()), cr = shaper(a, ws, crushC());
  a.burst(t, 0.9, cr, { type: "highpass", f0: 1400, q: 0.5, gain: 0.5 });
  a.tone(2800, "sawtooth", t, 0.85, 0.14, cr, 5200); a.tone(1900, "square", t, 0.85, 0.08, cr, 700); a.tone(55, "square", t, 0.5, 0.2, ws, 40);
  const gate = c.createGain(); gate.gain.value = 0.5; const lf = c.createOscillator(); lf.type = "square"; lf.frequency.value = 23; const lg = c.createGain(); lg.gain.value = 0.5; lf.connect(lg); lg.connect(gate.gain); lf.start(t); lf.stop(t + 0.9); // digital stutter
  a.burst(t, 0.9, gate, { type: "bandpass", f0: 3000, f1: 800, q: 0.6, gain: 0.3 }); gate.connect(o);
}

export function hurt(a: AudioEngine, amount: number) {
  const t = a.ctx!.currentTime, o = a.out({ gain: Math.min(1, 0.45 + amount / 50) });
  a.tone(90, "sine", t, 0.25, 0.8, o, 35); a.burst(t, 0.12, o, { f0: 700, f1: 200, q: 0.7, gain: 0.5 });
  const f1 = bp(a, o, 600, 4), f2 = bp(a, o, 1100, 5); a.tone(130 + amount, "sawtooth", t + 0.02, 0.3, 0.3, f1, 70); a.tone(130 + amount, "sawtooth", t + 0.02, 0.3, 0.15, f2, 80);
  a.burst(t + 0.3, 0.5, o, { f0: 900, f1: 500, q: 0.8, gain: 0.25, attack: 0.15 }); // ragged exhale
}
export function breath(a: AudioEngine, intensity: number) {
  const t = a.ctx!.currentTime, o = a.out({ gain: 0.25 + intensity * 0.3 });
  a.burst(t, 0.45, o, { f0: 700, f1: 1500, q: 0.9, gain: 0.55, attack: 0.18 }); a.burst(t + 0.5, 0.55, o, { f0: 1100, f1: 450, q: 0.9, gain: 0.5, attack: 0.1 });
}

export function weapon(a: AudioEngine, id: string, kind: string, pos?: XYZ): boolean {
  const c = a.ctx!, t = c.currentTime, o = a.out({ pos, rev: 0.4 });
  switch (id) {
    case "pickaxe": case "shovel": case "sledgehammer": {
      const heavy = id === "sledgehammer";
      if (kind === "swing" || kind === "charge") a.burst(t, kind === "charge" || heavy ? 0.34 : 0.22, o, { f0: heavy ? 170 : 250, f1: heavy ? 1100 : 1800, q: 0.9, gain: kind === "charge" ? 0.38 : 0.27, attack: 0.08 });
      else if (kind === "hit") {
        impact(a, id === "shovel" ? "dust" : "stone", pos, id);
      } else return false;
      return true; }
    case "rusty_revolver":
      if (kind !== "fire") return false;
      a.duck(0.7, 0.35);
      a.burst(t, 0.03, o, { type: "highpass", f0: 1800, gain: 1, attack: 0.0005 });
      a.burst(t, 0.45, o, { type: "lowpass", f0: 5000, f1: 220, q: 0.5, gain: 1, attack: 0.001 });
      a.tone(140, "sine", t, 0.5, 1, o, 28); ring(a, t, 2300, 0.4, 0.05, o);
      a.burst(t + 0.02, 1.4, a.out({ pos, rev: 1.8, gain: 0.5 }), { type: "lowpass", f0: 1200, f1: 150, q: 0.4, gain: 0.55, attack: 0.01 });
      a.burst(t + 0.17, 0.3, a.out({ pos, rev: 1, gain: 0.3 }), { type: "lowpass", f0: 2400, f1: 300, gain: 0.4 }); // slapback off the walls
      return true;
    case "rivet_gun":
      if (kind !== "fire") return false;
      a.burst(t, 0.12, o, { type: "lowpass", f0: 6000, f1: 800, gain: 0.7, attack: 0.001 }); // pneumatic burst
      a.burst(t + 0.02, 0.04, o, { type: "highpass", f0: 2200, gain: 0.7, attack: 0.001 });
      a.tone(170, "square", t, 0.1, 0.4, o, 70); ring(a, t + 0.01, 2600, 0.3, 0.14, o); a.tone(70, "sine", t, 0.2, 0.7, o, 35);
      a.burst(t + 0.1, 0.9, a.out({ pos, rev: 1.1, gain: 0.35 }), { f0: 900, f1: 300, q: 0.5, gain: 0.3 });
      return true;
    case "flare_gun": {
      if (kind !== "fire") return false;
      a.duck(0.5, 0.4);
      a.burst(t, 0.16, o, { type: "lowpass", f0: 3500, f1: 400, gain: 0.8, attack: 0.002 }); a.tone(220, "sine", t, 0.25, 0.6, o, 55);
      a.tone(800, "sine", t + 0.04, 0.55, 0.07, o, 2600); // whistle
      a.burst(t + 0.1, 1.6, a.out({ pos, rev: 0.8, gain: 0.45 }), { type: "highpass", f0: 4500, gain: 0.25, attack: 0.06 }); // hiss tail
      return true; }
    case "road_flare":
      if (kind !== "use" && kind !== "fire") return false;
      for (let i = 0; i < 5; i++) a.burst(t + i * 0.04, 0.05, o, { f0: rr(2500, 5000), q: 3, gain: 0.28 }); // strike scrape
      a.burst(t + 0.2, 0.35, o, { type: "lowpass", f0: 400, f1: 4500, gain: 0.5, attack: 0.1 }); // ignition whoosh
      a.burst(t + 0.25, 3.2, o, { type: "highpass", f0: 5200, gain: 0.2, attack: 0.15 }); // hiss
      for (let i = 0; i < 12; i++) a.burst(t + 0.4 + rr(0, 2.8), 0.02, o, { type: "highpass", f0: rr(4000, 9000), gain: 0.14, attack: 0.001 }); // crackle
      return true;
  }
  return false;
}

// ───────────────────────── enemies ─────────────────────────
export function enemyVoice(a: AudioEngine, kindE: EnemyId | string, kind: EnemyVoiceKind, pos?: XYZ) {
  if (!a.ready()) return;
  const c = a.ctx!, t = c.currentTime, atk = kind === "attack", alert = kind === "alert" || atk;
  const o = a.out({ pos, rev: 0.7, gain: atk ? 1 : alert ? 0.8 : 0.55 });
  switch (kindE) {
    case "shadow_tall": { // low groan through a sliding formant
      const d = alert ? 2.2 : 1.8, f = bp(a, o, 180, 3, "lowpass"), fm = c.createOscillator(); fm.frequency.value = 0.9; const fg = c.createGain(); fg.gain.value = 70; fm.connect(fg); fg.connect(f.frequency); fm.start(t); fm.stop(t + d + 0.1);
      a.tone(rr(48, 58), "sawtooth", t, d, 0.7, f, 38, 0.5); a.tone(rr(76, 90), "sawtooth", t, d, 0.35, f, 55, 0.6); a.burst(t, d, o, { type: "lowpass", f0: 300, f1: 120, gain: 0.25, attack: 0.5, brown: true });
      break; }
    case "eye_cluster": { // wire scrape + wet blinks
      const d = rr(0.7, 1.1), f = bp(a, o, 2100, 14), lf = c.createOscillator(); lf.frequency.value = rr(7, 13); const lg = c.createGain(); lg.gain.value = 600; lf.connect(lg); lg.connect(f.frequency); lf.start(t); lf.stop(t + d + 0.1);
      a.tone(rr(900, 1300), "sawtooth", t, d, 0.35, f, rr(1500, 2400), 0.05); a.burst(t, d, o, { f0: 3800, q: 6, gain: 0.15, attack: 0.1 });
      for (let i = 0; i < 4; i++) { const st = t + rr(0, d); a.burst(st, 0.04, o, { f0: rr(500, 900), q: 6, gain: 0.35 }); a.tone(rr(180, 260), "sine", st, 0.05, 0.2, o, 90); }
      break; }
    case "static_husk": { // gated, crushed static
      const cr = shaper(a, o, crushC()), d = alert ? 1.2 : 0.8, gate = c.createGain(); gate.gain.value = 0.4; const lf = c.createOscillator(); lf.type = "square"; lf.frequency.value = rr(14, 30); const lg = c.createGain(); lg.gain.value = 0.4; lf.connect(lg); lg.connect(gate.gain); lf.start(t); lf.stop(t + d + 0.1); gate.connect(cr);
      a.burst(t, d, gate, { f0: 2400, f1: 1200, q: 0.5, gain: 0.6, attack: 0.05 }); a.tone(rr(52, 62), "square", t, d, 0.2, o, 45);
      break; }
    case "mimic": { // reverse-reverb speech: swell into a hard cut, with pre-echo
      const syl = alert ? 5 : 3, r = a.out({ pos, rev: 2.2, gain: 0.8 }); let st = t;
      for (let i = 0; i < syl; i++) {
        const d = rr(0.22, 0.4), p = rr(105, 160), f1 = bp(a, r, rr(500, 800), 6), f2 = bp(a, r, rr(1500, 2300), 8), pre = c.createGain(); pre.gain.value = 1; pre.connect(f1); pre.connect(f2);
        const os = c.createOscillator(); os.type = "sawtooth"; os.frequency.setValueAtTime(p, st); os.frequency.linearRampToValueAtTime(p * rr(0.8, 1.3), st + d);
        const g = c.createGain(); g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(0.7, st + d * 0.9); g.gain.linearRampToValueAtTime(0, st + d); os.connect(g); g.connect(pre); os.start(st); os.stop(st + d + 0.05); st += d + rr(0.04, 0.16);
      }
      break; }
    case "whisperer": { // chalk scratching + hissed syllables
      const n = alert ? 10 : 6;
      for (let i = 0; i < n; i++) { const st = t + i * rr(0.1, 0.22), f = rr(3500, 6500); a.burst(st, rr(0.05, 0.16), o, { f0: f, f1: f * rr(0.7, 1.4), q: 8, gain: rr(0.2, 0.5), attack: 0.01 }); if (i % 3 === 0) a.tone(rr(2800, 3600), "sine", st, 0.1, 0.03, o, rr(3000, 4000)); } // chalk squeak
      a.playHallucination("whisper", [0, 0, 0], 1, 900); break; }
    case "grinning_man": { // two-tone hum with vibrato, chuckle on attack
      const d = alert ? 3 : 2.4, f = bp(a, o, 520, 2.5, "lowpass"), vb = c.createOscillator(); vb.frequency.value = 5.2; const vg = c.createGain(); vg.gain.value = 4; vb.connect(vg); vb.start(t); vb.stop(t + d + 0.1);
      const h1 = a.tone(165, "sine", t, d, 0.4, f, 164, 0.35), h2 = a.tone(233, "sine", t + 0.3, d - 0.3, 0.3, f, 233, 0.5); if (h1) vg.connect(h1.frequency); if (h2) vg.connect(h2.frequency); // tritone-ish drone
      a.tone(330, "triangle", t + d * 0.4, d * 0.5, 0.08, f);
      if (atk) for (let i = 0; i < 6; i++) { const st = t + i * 0.13; a.tone(rr(170, 200), "square", st, 0.07, 0.3, bp(a, o, rr(700, 1000), 5), 140); }
      break; }
    case "spiral_hound": { // claw skitter (accelerating) + growl
      const n = alert ? 22 : 12; let st = t, gap = 0.12;
      for (let i = 0; i < n; i++) { a.burst(st, 0.025, o, { type: "highpass", f0: rr(3000, 6500), gain: rr(0.2, 0.45), attack: 0.001 }); if (i % 2 === 0) a.tone(rr(130, 190), "sine", st, 0.04, 0.12, o, 80); st += gap * rr(0.7, 1.2); gap = Math.max(0.045, gap * 0.93); }
      if (alert) { const f = bp(a, o, 320, 3); const am = c.createGain(); am.gain.value = 0.6; const lf = c.createOscillator(); lf.frequency.value = 28; const lg = c.createGain(); lg.gain.value = 0.4; lf.connect(lg); lg.connect(am.gain); lf.start(t); lf.stop(t + 1.2); am.connect(f); a.tone(rr(66, 80), "sawtooth", t, 1.1, 0.5, am, 55, 0.1); }
      break; }
    case "foreman": { // chain drag
      const n = 11; let st = t; const dr = bp(a, o, 600, 0.8, "lowpass");
      a.burst(t, n * 0.17, dr, { type: "bandpass", f0: 300, f1: 900, q: 0.9, gain: 0.35, attack: 0.3 }); // scrape of the drag
      for (let i = 0; i < n; i++) { a.burst(st, 0.05, o, { f0: rr(1800, 4200), q: 5, gain: rr(0.15, 0.35), attack: 0.001 }); ring(a, st, rr(500, 900), 0.2, 0.08, o); a.tone(rr(70, 90), "sine", st, 0.1, 0.12, o, 50); st += rr(0.09, 0.26); }
      if (atk) roar(a, o);
      break; }
  }
}

/** Foreman roar: distorted growl + metal screech + sub impact. Also ducks the music. */
export function roar(a: AudioEngine, o: AudioNode) {
  const c = a.ctx!, t = c.currentTime; a.duck(0.75, 1.2);
  const ws = shaper(a, o, distC()), lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 550; lp.Q.value = 3; lp.connect(ws);
  const lf = c.createOscillator(); lf.frequency.value = 9; const lg = c.createGain(); lg.gain.value = 350; lf.connect(lg); lg.connect(lp.frequency); lf.start(t); lf.stop(t + 2.7);
  a.tone(58, "sawtooth", t, 2.4, 0.8, lp, 36, 0.25); a.tone(87, "sawtooth", t, 2.4, 0.5, lp, 50, 0.25); a.tone(44, "sine", t, 1.2, 0.9, o, 24);
  a.burst(t, 2.4, ws, { type: "bandpass", f0: 800, f1: 300, q: 0.7, gain: 0.35, attack: 0.2 });
  a.tone(1400, "sawtooth", t + 0.15, 1.2, 0.07, shaper(a, o, crushC()), 700, 0.3); // screech
  ring(a, t, 190, 1.8, 0.2, o); // pipe struck by the scream
}

// ───────── sfx matrix additions (B3) ─────────
export function equip(a: AudioEngine, id: string) {
  const t = a.ctx!.currentTime, o = a.out({ gain: 0.5 }), metal = /pick|shovel|rivet|flare|revolver/.test(id);
  a.burst(t, 0.06, o, { f0: metal ? 3200 : 900, q: 3, gain: 0.35 }); a.tone(metal ? 520 : 180, metal ? "triangle" : "sine", t + 0.03, 0.09, 0.2, o, metal ? 380 : 120);
  a.burst(t + 0.09, 0.05, o, { f0: 1400, q: 2, gain: 0.2 }); // strap/holster rustle
}
export function drop(a: AudioEngine) { const t = a.ctx!.currentTime, o = a.out({ gain: 0.55, rev: 0.3 }); a.tone(110, "sine", t, 0.12, 0.6, o, 50); a.burst(t, 0.08, o, { f0: 700, f1: 250, q: 0.8, gain: 0.4 }); a.burst(t + 0.14, 0.04, o, { f0: 1600, q: 3, gain: 0.15 }); }
export function gasp(a: AudioEngine) { const t = a.ctx!.currentTime, o = a.out({ gain: 0.6 }); a.burst(t, 0.35, o, { f0: 600, f1: 1800, q: 0.9, gain: 0.6, attack: 0.05 }); a.burst(t + 0.05, 0.3, o, { type: "highpass", f0: 3500, gain: 0.12, attack: 0.05 }); }
export function land(a: AudioEngine, hard: number) { const t = a.ctx!.currentTime, o = a.out({ gain: 0.35 + hard * 0.5, rev: 0.25 }); a.tone(80, "sine", t, 0.16, 0.8, o, 38); a.burst(t, 0.1, o, { f0: 600, f1: 200, q: 0.7, gain: 0.5 }); }
export function unlockChime(a: AudioEngine) { const t = a.ctx!.currentTime, o = a.out({ rev: 0.5, gain: 0.45 }); [392, 523, 659, 784].forEach((f, i) => a.tone(f, "triangle", t + i * 0.09, 0.7, 0.2, o)); a.tone(1568, "sine", t + 0.36, 0.9, 0.06, o); }
export function toastTick(a: AudioEngine) { const t = a.ctx!.currentTime, o = a.out({ gain: 0.6 }); a.tone(1200, "square", t, 0.04, 0.4, o, 900); }
export function pickupChime(a: AudioEngine, value: number) {
  const t = a.ctx!.currentTime, o = a.out({ rev: 0.35, gain: 0.4 }), k = Math.min(1, value / 400), base = 600 + k * 500, n = 1 + Math.round(k * 2);
  for (let i = 0; i <= n; i++) a.tone(base * (1 + i * 0.25), "triangle", t + i * 0.06, 0.25 + k * 0.4, 0.16, o);
  a.burst(t, 0.04, o, { f0: 5000, q: 6, gain: 0.08 + k * 0.1 });
}
export function clasp(a: AudioEngine) { const t = a.ctx!.currentTime, o = a.out({ gain: 0.45 }); a.burst(t, 0.12, o, { f0: 500, f1: 300, q: 0.8, gain: 0.5, attack: 0.03 }); a.tone(120, "sine", t, 0.15, 0.5, o, 90); a.tone(392, "sine", t + 0.15, 0.6, 0.1, o); }
export function lastRound(a: AudioEngine) { const t = a.ctx!.currentTime, o = a.out({ gain: 0.5 }); a.burst(t, 0.03, o, { f0: 4500, q: 5, gain: 0.5 }); a.tone(1800, "square", t, 0.04, 0.12, o, 900); a.tone(250, "sine", t + 0.05, 0.25, 0.2, o, 200); }

// ───────── SOUL A5: audio identity (S18), tuning fork (S07), settling organism (S12) ─────────
/** Pure Wren 4-note motif detune (cents) by lucidity band: calm = 0, uneasy = 12, strained = 32. */
export function motifDetuneCents(lucidity: number): number {
  if (lucidity >= 70) return 0;
  if (lucidity >= 40) return 12;
  return 32;
}
const WREN_MOTIF_HZ: readonly number[] = [293.66, 329.63, 261.63, 293.66]; // D4 - E4 - C4 - D4
/** Pure Wren 4-note motif frequencies detuned subtly by lucidity band. */
export function motifNotesHz(lucidity: number): number[] {
  const c = motifDetuneCents(lucidity);
  const dirs = [0, 1, -1, 0.5];
  return WREN_MOTIF_HZ.map((f, i) => +(f * Math.pow(2, (c * (dirs[i] ?? 0)) / 1200)).toFixed(2));
}
/** S18: Hummed 4-note motif (breathy sine + soft filtered noise), played in menu, hub, lift, extract. */
export function humMotif(a: AudioEngine, lucidity = 100, gain = 0.08) {
  if (!a.ctx) return;
  const t = a.ctx.currentTime, o = a.out({ gain, rev: 0.45 });
  const notes = motifNotesHz(lucidity);
  notes.forEach((hz, i) => {
    const st = t + i * 0.56;
    a.tone(hz, "sine", st, 0.52, 0.55, o);
    a.tone(hz * 0.5, "triangle", st, 0.52, 0.12, o);
    a.burst(st, 0.42, o, { type: "bandpass", f0: hz * 2.2, q: 3.5, gain: 0.09, attack: 0.09 });
  });
}
/** S07: Clean metallic tuning-fork tone for Reality Check (owner local only). */
export function tuningFork(a: AudioEngine) {
  if (!a.ctx) return;
  const t = a.ctx.currentTime, o = a.out({ gain: 0.24, rev: 0.25 });
  a.tone(440, "sine", t, 1.4, 0.65, o);
  a.tone(1210, "sine", t, 0.55, 0.12, o);
  a.burst(t, 0.015, o, { type: "highpass", f0: 2800, gain: 0.16, attack: 0.001 });
}
/** S12: 6 s rock/timber Settling groan shared across a floor. */
export function settlingGroan(a: AudioEngine) {
  if (!a.ctx) return;
  const t = a.ctx.currentTime, o = a.out({ gain: 0.28, rev: 0.6 });
  a.tone(42, "sine", t, 6.0, 0.55, o, 33);
  a.burst(t, 5.8, o, { type: "lowpass", f0: 190, f1: 75, q: 0.9, gain: 0.48, attack: 1.4 });
  a.burst(t + 1.8, 0.4, o, { type: "bandpass", f0: 280, f1: 140, q: 3.0, gain: 0.22, attack: 0.05 });
  a.burst(t + 3.9, 0.35, o, { type: "bandpass", f0: 340, f1: 180, q: 3.2, gain: 0.18, attack: 0.04 });
}
/** S18: Subtle per-biome gear tick at low volume. */
export function gearTick(a: AudioEngine, biome: string) {
  if (!a.ctx) return;
  const t = a.ctx.currentTime, o = a.out({ gain: 0.06, rev: 0.2 });
  if (biome === "seepage") a.tone(1180, "sine", t, 0.09, 0.45, o, 680);
  else if (biome === "sub_basalt") a.burst(t, 0.03, o, { type: "bandpass", f0: 1600, q: 4, gain: 0.4 });
  else if (biome === "scribble_core") a.burst(t, 0.05, o, { type: "bandpass", f0: 3600, q: 3, gain: 0.35 });
  else a.burst(t, 0.04, o, { type: "bandpass", f0: 620, q: 2.5, gain: 0.45 });
}
/** S12: Deterministic seeded schedule of shared floor organism/Settling events (identical for every client in a party). */
export function organismSchedule(floorSeed: number, count = 4, floorDurSec = 420): Array<{ tSec: number; kind: "settling" | "creak" | "drip" }> {
  let s = (floorSeed ^ 0x5011a512) >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const kinds: ReadonlyArray<"settling" | "creak" | "drip"> = ["settling", "creak", "drip"];
  const out: Array<{ tSec: number; kind: "settling" | "creak" | "drip" }> = [];
  const step = Math.max(30, floorDurSec / Math.max(1, count));
  for (let i = 0; i < count; i++) {
    const tSec = Math.round(25 + i * step + rnd() * (step * 0.45));
    const kind = i === 0 ? "settling" : kinds[Math.floor(rnd() * kinds.length)]!;
    out.push({ tSec, kind });
  }
  return out;
}
