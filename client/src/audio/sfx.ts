import type { EnemyId } from "@stratum/shared";
import type { AudioEngine, XYZ } from "../engine/audio";
import { crushCurve, satCurve } from "./dsp";
import { rosterVoice } from "./rosterVoices";
import { dreadLayer } from "./dreadLayers";
import {
  ITEM_SFX_PROFILES, ACTION_SFX_IDS, depthMetersForFloor, depthPressureGain,
  roomReverbProfile, wallOcclusionCutoff, distantMineSchedule,
  type ItemMat, type ActionSfxId, type RoomSpaceKind, type DistantMineKind,
} from "./sfxCoverage";
export {
  ITEM_SFX_PROFILES, ACTION_SFX_IDS, depthMetersForFloor, depthPressureGain,
  roomReverbProfile, wallOcclusionCutoff, distantMineSchedule,
  type ItemMat, type ActionSfxId, type RoomSpaceKind, type DistantMineKind,
};

/** Own steps, levelled per surface: boards, grit and concrete were well under the hum; water already stood out. */
const STEP_TRIM: Record<Surface, number> = { dust: 2.6, timber: 4, concrete: 2.8, metal: 1.6, water: 1 };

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
  rivet_gun_plus: { pitch: 1.05, gain: 1.0, ringGain: 1.3 },
  blast_charge: { pitch: 0.68, gain: 1.3, ringGain: 0.6 },
  pipe_wrench: { pitch: 1.12, gain: 0.9, ringGain: 1.6 },
  nail_gun: { pitch: 1.5, gain: 0.65, ringGain: 1.1 },
  rebar_crossbow: { pitch: 0.9, gain: 1.05, ringGain: 1.2 },
  arc_prod: { pitch: 1.6, gain: 0.7, ringGain: 1.5 },
};

/** Measured makeup so a landed hit clears the busiest mix (chase score + threat bed) on every material. */
const IMPACT_TRIM: Record<ImpactMaterial, number> = { flesh: 2.5, stone: 1.8, wood: 1.8, metal: 1, dust: 3.8 };

/** B30: 4-layer impact synthesis (body thump + transient crack + material resonance + debris) with +/-8% pitch variance. */
export function impact(a: AudioEngine, mat: ImpactMaterial = "stone", pos?: XYZ, weaponId?: string): number {
  const c = a.ctx;
  if (!c) return 1;
  const spec = IMPACT_TABLE[mat] ?? IMPACT_TABLE.stone;
  const wmod = (weaponId && WEAPON_IMPACT_MOD[weaponId]) || { pitch: 1, gain: 1, ringGain: 1 };
  const pitchVar = 0.92 + Math.random() * 0.16; // +/-8%
  const p = pitchVar * wmod.pitch;
  const t = c.currentTime;
  const o = a.out({ pos, rev: mat === "metal" ? 0.65 : 0.4, gain: wmod.gain * (IMPACT_TRIM[mat] ?? 1.8) });
  // 1) body thump
  a.tone(spec.subHz[0] * p, "sine", t, spec.subDur, spec.subGain, o, spec.subHz[1] * p);
  // 2) transient crack
  a.burst(t, 0.065, o, { f0: spec.crackF0 * p, f1: spec.crackF1 * p, q: spec.crackQ, gain: spec.crackGain, attack: 0.001 });
  // 3) material resonance
  if (spec.resType === "ring") ring(a, t, spec.resHz * p, spec.resDur, spec.resGain * wmod.ringGain, o);
  else if (spec.resType === "knock") a.tone(spec.resHz * p, "square", t, spec.resDur, spec.resGain, o, spec.resEndHz * p);
  else a.tone(spec.resHz * p, "triangle", t, spec.resDur, spec.resGain, o, spec.resEndHz * p);
  if (mat === "flesh") { // wet crunch: something in there gives way
    a.burst(t + 0.006, 0.11, o, { type: "lowpass", f0: 2400 * p, f1: 220, q: 0.8, gain: 0.55, attack: 0.002 });
    for (let i = 0; i < 3; i++) a.burst(t + 0.012 + i * rr(0.012, 0.024), 0.012, o, { type: "highpass", f0: rr(1800, 3600) * p, gain: 0.3, attack: 0.001 });
    a.tone(58 * p, "sine", t + 0.01, 0.2, 0.5, o, 30);
  }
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

let leftFoot = false;
export function footstep(a: AudioEngine, surface: Surface, crouch: boolean, sprint: boolean, quiet: number) {
  if (!a.ready()) return;
  leftFoot = !leftFoot;
  const t = a.ctx!.currentTime, vol = (crouch ? 0.3 : sprint ? 1 : 0.62) * quiet * STEP_TRIM[surface], v = rr(0.88, 1.12) * (leftFoot ? 0.95 : 1.05);
  const o = a.out({ rev: surface === "concrete" || surface === "metal" ? 0.55 : surface === "water" ? 0.6 : 0.22, gain: vol });
  const body = (f: number, g: number) => a.tone(f * v, "sine", t, 0.11, g, o, f * 0.6);
  // heel first, then grit or the pack creaking a moment later; a different pair each time
  if (!crouch && Math.random() < 0.55) a.burst(t + rr(0.05, 0.11), rr(0.02, 0.06), o, { f0: rr(1500, 4200), q: rr(1.5, 4), gain: rr(0.03, 0.09) });
  if (Math.random() < 0.12) a.burst(t + 0.02, 0.09, o, { f0: rr(2600, 3600), q: 9, gain: 0.06 }); // lamp battery and buckles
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
  const t = a.ctx!.currentTime, o = a.out({ gain: kind === "hover" ? 0.25 : 0.85 }), cr = shaper(a, o, crushC());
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
  const t = a.ctx!.currentTime, o = a.out({ gain: 2 * Math.min(1, 0.45 + amount / 50) });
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
  if (kind === "cycle") { // the action worked by hand: a catch, a slide, a catch
    const low = id === "rebar_crossbow" ? 0.7 : id === "blast_charge" ? 0.85 : 1.15;
    a.burst(t, 0.022, o, { f0: 2600 * low, q: 5, gain: 0.45, attack: 0.001 }); a.tone(420 * low, "square", t, 0.03, 0.14, o, 210 * low);
    a.burst(t + 0.03, 0.09, o, { f0: 900 * low, f1: 1700 * low, q: 2, gain: 0.16, attack: 0.02 });
    return true;
  }
  if (kind === "jam") { // a nail wedged: a dead clunk and the motor straining against it
    a.tone(150, "square", t, 0.09, 0.4, o, 70); a.burst(t, 0.05, o, { f0: 1400, q: 3, gain: 0.6, attack: 0.001 });
    a.tone(95, "sawtooth", t + 0.1, 0.5, 0.12, o, 60);
    for (let i = 0; i < 3; i++) a.burst(t + 0.75 + i * 0.3, 0.025, o, { f0: 2200, q: 4, gain: 0.35, attack: 0.001 });
    return true;
  }
  switch (id) {
    case "pickaxe": case "shovel": case "sledgehammer": case "pipe_wrench": {
      const heavy = id === "sledgehammer";
      if (heavy && kind === "charge") { // leather creaks and the head scrapes up, rising until it is ready
        a.tone(55, "sawtooth", t, 0.75, 0.16, o, 150);
        for (let i = 0; i < 5; i++) a.burst(t + i * i * 0.028 + i * 0.05, 0.04, o, { f0: 380 + i * 130, q: 6, gain: 0.18 + i * 0.05, attack: 0.004 });
        a.tone(880, "sine", t + 0.74, 0.14, 0.2, o, 1320); // ready
      }
      // the wrench ratchets as it swings
      if (id === "pipe_wrench" && kind === "swing") for (let i = 0; i < 3; i++) a.burst(t + i * 0.035, 0.015, o, { type: "highpass", f0: 2600, gain: 0.2, attack: 0.001 });
      if (kind === "swing" || kind === "charge") a.burst(t, kind === "charge" || heavy ? 0.34 : 0.22, o, { f0: heavy ? 170 : 250, f1: heavy ? 1100 : 1800, q: 0.9, gain: kind === "charge" ? 0.55 : 0.5, attack: 0.08 });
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
    case "rivet_gun_plus":
      if (kind !== "fire") return false;
      a.duck(0.35, 0.25);
      a.burst(t, 0.14, o, { type: "lowpass", f0: 6400, f1: 680, gain: 0.8, attack: 0.001 });
      a.tone(145, "square", t, 0.12, 0.48, o, 58); ring(a, t + 0.01, 2100, 0.45, 0.18, o); a.tone(58, "sine", t, 0.28, 0.82, o, 28);
      a.burst(t + 0.12, 1.0, a.out({ pos, rev: 1.3, gain: 0.4 }), { f0: 820, f1: 240, q: 0.5, gain: 0.35 });
      return true;
    case "nail_gun":
      if (kind !== "fire") return false;
      for (let i = 0; i < 4; i++) { a.burst(t + i * 0.035, 0.03, o, { type: "highpass", f0: 2600, gain: 0.55, attack: 0.001 }); a.tone(230, "square", t + i * 0.035, 0.03, 0.22, o, 90); }
      return true;
    case "rebar_crossbow":
      if (kind !== "fire") return false;
      a.tone(310, "triangle", t, 0.22, 0.45, o, 120); a.burst(t, 0.05, o, { type: "bandpass", f0: 1400, q: 2, gain: 0.45, attack: 0.001 }); ring(a, t + 0.02, 900, 0.2, 0.06, o);
      return true;
    case "arc_prod":
      if (kind !== "fire") return false;
      a.tone(1200, "sawtooth", t, 1.2, 0.08, o, 2400);
      for (let i = 0; i < 24; i++) a.burst(t + rr(0, 1.15), 0.02, o, { type: "highpass", f0: rr(3000, 8000), gain: rr(0.15, 0.45), attack: 0.001 });
      return true;
    case "dynamite": // the concussion shares the shotgun's low end, longer
      if (kind !== "fire" && kind !== "use") return false;
      a.duck(0.9, 0.9);
      a.tone(70, "sine", t, 1.1, 1, o, 18);
      a.burst(t, 1.2, o, { type: "lowpass", f0: 2600, f1: 90, q: 0.5, gain: 1, attack: 0.002 });
      for (let i = 0; i < 9; i++) a.burst(t + 0.2 + rr(0, 0.9), 0.05, o, { f0: rr(600, 2600), q: 2, gain: rr(0.12, 0.26) });
      return true;
    case "blast_charge":
      if (kind !== "fire" && kind !== "use") return false;
      a.duck(0.85, 0.6);
      a.burst(t, 0.06, o, { type: "highpass", f0: 2600, gain: 0.9, attack: 0.001 });
      a.tone(92, "sine", t, 0.65, 1, o, 22);
      a.burst(t, 0.75, o, { type: "lowpass", f0: 3200, f1: 140, q: 0.5, gain: 0.95, attack: 0.002 });
      for (let i = 0; i < 6; i++) a.burst(t + 0.16 + rr(0, 0.55), 0.04, o, { f0: rr(900, 3200), q: 2, gain: rr(0.12, 0.24) });
      return true;
  }
  return playItemSfx(a, id, kind, pos);
}

const sfxPitch = (v: number) => 1 + (v - 1) * 0.04 + (Math.random() * 0.08 - 0.04); // 3 variants + +/-8% total spread

/** Layered 3-part procedural SFX for every item in shared/items.ts (transient + body + tail). */
export function playItemSfx(a: AudioEngine, id: string, _kind = "use", pos?: XYZ): boolean {
  if (!a.ctx) return false;
  const prof = ITEM_SFX_PROFILES[id];
  if (!prof) return false;
  const t = a.ctx.currentTime, v = Math.floor(Math.random() * 3), pk = sfxPitch(v);
  const o = a.out({ pos, gain: 0.42, rev: 0.28 });
  switch (id) {
    case "rx_pills":
      for (let i = 0; i < 3; i++) a.burst(t + i * 0.045, 0.025, o, { f0: (2400 + i * 450) * pk, q: 5, gain: 0.28 });
      a.tone(240 * pk, "sine", t + 0.16, 0.12, 0.25, o, 140);
      return true;
    case "pocket_watch":
      a.burst(t, 0.025, o, { f0: 3600 * pk, q: 6, gain: 0.35 });
      a.tone(1800 * pk, "triangle", t + 0.04, 0.06, 0.14, o);
      a.tone(2150 * pk, "triangle", t + 0.26, 0.05, 0.12, o);
      return true;
    case "med_kit":
      a.burst(t, 0.04, o, { f0: 1400 * pk, q: 2.5, gain: 0.32 });
      a.burst(t + 0.06, 0.26, o, { type: "bandpass", f0: 2100 * pk, f1: 900, q: 1.2, gain: 0.26, attack: 0.03 });
      a.tone(190 * pk, "sine", t + 0.02, 0.16, 0.28, o, 120);
      return true;
    case "noise_maker":
      a.burst(t, 0.03, o, { f0: 3100 * pk, q: 4, gain: 0.42 });
      for (let i = 0; i < 4; i++) a.tone((950 + i * 240) * pk, "square", t + 0.06 + i * 0.05, 0.035, 0.12, o);
      return true;
    case "chalk_ward":
      a.burst(t, 0.32, o, { type: "bandpass", f0: 3900 * pk, f1: 2400, q: 5, gain: 0.24, attack: 0.04 });
      a.tone(392 * pk, "sine", t + 0.1, 0.55, 0.12, o);
      return true;
    case "smoke_flare":
      a.burst(t, 0.04, o, { f0: 2200 * pk, q: 2.5, gain: 0.4 });
      a.burst(t + 0.05, 0.9, o, { type: "lowpass", f0: 1800 * pk, f1: 600, gain: 0.34, attack: 0.08 });
      return true;
    case "battery":
      a.tone(240 * pk, "sine", t, 0.1, 0.42, o, 140);
      a.tone(880 * pk, "triangle", t + 0.08, 0.18, 0.16, o, 1240);
      return true;
    case "gas_mask":
      a.burst(t, 0.16, o, { type: "lowpass", f0: 950 * pk, f1: 320, gain: 0.38, attack: 0.03 });
      a.burst(t + 0.22, 0.12, o, { type: "bandpass", f0: 1500 * pk, q: 2.2, gain: 0.2 });
      return true;
    default: {
      // Distinct material-driven tactile fallback for keys, fuse, and all loot items.
      const f = prof.baseHz * pk;
      if (prof.mat === "ore") { a.tone(f, "triangle", t, 0.18, 0.18, o); a.tone(f * 1.48, "sine", t + 0.03, 0.26, 0.12, o); a.burst(t, 0.035, o, { f0: f * 1.2, q: 4, gain: 0.22 }); }
      else if (prof.mat === "glass") { a.tone(f, "sine", t, 0.22, 0.16, o); a.burst(t, 0.03, o, { f0: f * 1.4, q: 5, gain: 0.2 }); }
      else if (prof.mat === "paper") { a.burst(t, 0.14, o, { type: "bandpass", f0: f, f1: f * 0.65, q: 1.4, gain: 0.28, attack: 0.02 }); }
      else if (prof.mat === "stone") { a.tone(180 * pk, "sine", t, 0.12, 0.32, o, 95); a.tone(f, "sine", t + 0.03, 0.35, 0.1, o); }
      else { a.tone(f * 0.35, "triangle", t, 0.12, 0.18, o); a.burst(t, 0.04, o, { f0: f, q: 4, gain: 0.22 }); }
      return true;
    }
  }
}

/** Procedural action SFX covering every inventory, door, lamp, bench, trader, altar, and elevator action. */
export function playActionSfx(a: AudioEngine, action: ActionSfxId, pos?: XYZ) {
  if (!a.ctx) return;
  const t = a.ctx.currentTime, pk = sfxPitch(Math.floor(Math.random() * 3)), o = a.out({ pos, gain: 0.45, rev: 0.26 });
  switch (action) {
    case "hit_flesh": impact(a, "flesh", pos); break;
    case "hit_stone": impact(a, "stone", pos); break;
    case "hit_wood": impact(a, "wood", pos); break;
    case "hit_metal": impact(a, "metal", pos); break;
    case "hit_dust": impact(a, "dust", pos); break;
    case "lamp_on": a.burst(t, 0.02, o, { f0: 2800 * pk, q: 4, gain: 0.35 }); a.tone(180 * pk, "sine", t + 0.02, 0.22, 0.16, o, 260); break;
    case "lamp_off": a.burst(t, 0.02, o, { f0: 1900 * pk, q: 3.5, gain: 0.32 }); a.tone(160 * pk, "sine", t + 0.01, 0.14, 0.12, o, 85); break;
    case "lamp_flicker": a.burst(t, 0.018, o, { f0: 4200 * pk, q: 6, gain: 0.22 }); break;
    case "battery_swap": playItemSfx(a, "battery", "use", pos); break;
    case "flare_strike": weapon(a, "road_flare", "use", pos); break;
    case "flare_burn": a.burst(t, 0.6, o, { type: "highpass", f0: 4800 * pk, gain: 0.14, attack: 0.08 }); break;
    case "med_channel": playItemSfx(a, "med_kit", "use", pos); break;
    case "pills": playItemSfx(a, "rx_pills", "use", pos); break;
    case "gas_mask_on": playItemSfx(a, "gas_mask", "use", pos); break;
    case "gas_mask_tick": a.burst(t, 0.09, o, { type: "bandpass", f0: 1200 * pk, f1: 720, q: 2.2, gain: 0.18, attack: 0.02 }); break;
    case "empty_click": case "door_lock": a.burst(t, 0.025, o, { f0: 3400 * pk, q: 5, gain: 0.42 }); a.tone(240 * pk, "square", t + 0.02, 0.04, 0.14, o, 160); break;
    case "reload": a.burst(t, 0.04, o, { f0: 2100 * pk, q: 3.5, gain: 0.35 }); a.tone(360 * pk, "triangle", t + 0.09, 0.08, 0.2, o, 520); break;
    case "key_turn": a.tone(1900 * pk, "triangle", t, 0.06, 0.2, o); a.burst(t + 0.08, 0.05, o, { f0: 2900 * pk, q: 4, gain: 0.3 }); break;
    case "door_open": a.tone(110 * pk, "sawtooth", t, 0.36, 0.16, o, 72); a.burst(t, 0.28, o, { type: "bandpass", f0: 420 * pk, f1: 240, q: 1.5, gain: 0.32 }); break;
    case "fuse_insert": a.tone(220 * pk, "sine", t, 0.08, 0.36, o, 140); a.tone(1400 * pk, "triangle", t + 0.08, 0.14, 0.18, o); break;
    case "panel_power": a.tone(90 * pk, "sine", t, 0.55, 0.32, o, 180); a.tone(240 * pk, "triangle", t + 0.12, 0.7, 0.2, o, 480); break;
    case "elevator_bank": [330, 440, 554.37, 659.25].forEach((f, i) => a.tone(f * pk, "triangle", t + i * 0.07, 0.4, 0.18, o)); a.tone(110 * pk, "sine", t, 0.18, 0.42, o, 75); break;
    case "elevator_push": liftDescent(a, 2); break;
    case "elevator_extract": [392, 523.25, 659.25, 783.99].forEach((f, i) => a.tone(f * pk, "sine", t + i * 0.1, 0.85, 0.2, o)); break;
    case "craft": case "refill": a.burst(t, 0.05, o, { f0: 2600 * pk, q: 3.5, gain: 0.38 }); a.tone(420 * pk, "triangle", t + 0.06, 0.14, 0.22, o, 620); break;
    case "buy": case "sell": pickupChime(a, action === "buy" ? 180 : 280); break;
    case "altar_offer": a.tone(146.8 * pk, "sine", t, 0.9, 0.28, o, 110); a.tone(440 * pk, "sine", t + 0.12, 0.8, 0.1, o); break;
    case "pickup_ore": pickupChime(a, 260); break;
    case "pickup_metal": pickupChime(a, 120); break;
    case "pickup_cloth": a.burst(t, 0.11, o, { type: "bandpass", f0: 1100 * pk, f1: 680, q: 1.2, gain: 0.28, attack: 0.02 }); break;
    case "pickup_glass": a.tone(2900 * pk, "sine", t, 0.16, 0.16, o); break;
    case "pickup_paper": a.burst(t, 0.12, o, { type: "bandpass", f0: 1600 * pk, f1: 900, q: 1.4, gain: 0.28, attack: 0.02 }); break;
    case "drop_metal": drop(a); a.tone(1600 * pk, "triangle", t + 0.03, 0.14, 0.14, o); break;
    case "drop_stone": drop(a); a.tone(140 * pk, "sine", t, 0.14, 0.3, o, 75); break;
    case "drop_wood": drop(a); a.tone(220 * pk, "triangle", t, 0.12, 0.24, o, 120); break;
    case "drop_cloth": a.burst(t, 0.12, o, { type: "lowpass", f0: 780 * pk, gain: 0.26, attack: 0.02 }); break;
    case "inv_move": case "inv_stack": case "inv_split": case "inv_sort": case "inv_drop":
      a.burst(t, 0.028, o, { f0: (action === "inv_sort" ? 2600 : action === "inv_stack" ? 2100 : 1450) * pk, q: 3.5, gain: action === "inv_move" || action === "inv_drop" || action === "inv_split" ? 2.2 : 0.4 });
      if (action === "inv_sort" || action === "inv_stack") a.tone(520 * pk, "triangle", t + 0.03, 0.07, 0.14, o, 720);
      break;
    case "ui_open": a.tone(420 * pk, "triangle", t, 0.06, 0.14, o, 580); break;
    case "ui_close": a.tone(420 * pk, "triangle", t, 0.06, 0.12, o, 290); break;
    case "holster": equip(a, "cloth"); break;
    case "throw": case "place": a.burst(t, 0.14, o, { type: "bandpass", f0: 600 * pk, f1: 1400, q: 1.0, gain: 0.28, attack: 0.02 }); break;
    case "miss": a.burst(t, 0.16, o, { type: "bandpass", f0: 420 * pk, f1: 1100, q: 1.0, gain: 0.22, attack: 0.03 }); break;
    default: a.tone(360 * pk, "triangle", t, 0.08, 0.14, o); break;
  }
}

export function pickupByClass(a: AudioEngine, itemId: string, pos?: XYZ) {
  const mat = ITEM_SFX_PROFILES[itemId]?.mat ?? "metal";
  const map: Record<ItemMat, ActionSfxId> = { ore: "pickup_ore", metal: "pickup_metal", stone: "pickup_ore", wood: "pickup_cloth", cloth: "pickup_cloth", glass: "pickup_glass", paper: "pickup_paper" };
  playActionSfx(a, map[mat], pos);
}
export function dropByMaterial(a: AudioEngine, itemId: string, pos?: XYZ) {
  const mat = ITEM_SFX_PROFILES[itemId]?.mat ?? "stone";
  const map: Record<ItemMat, ActionSfxId> = { metal: "drop_metal", ore: "drop_stone", stone: "drop_stone", glass: "drop_stone", wood: "drop_wood", cloth: "drop_cloth", paper: "drop_cloth" };
  playActionSfx(a, map[mat], pos);
}

/** Part 2A: Lift/elevator descent design (cable groan, heavy rumble, ear-pop sweep, arrival chime). */
export function liftDescent(a: AudioEngine, floor: number) {
  if (!a.ctx) return;
  const t = a.ctx.currentTime, o = a.out({ gain: 0.36, rev: 0.65 });
  a.tone(48, "sine", t, 3.2, 0.52, o, 30);
  a.burst(t, 3.0, o, { type: "lowpass", f0: 260, f1: 90, q: 0.8, gain: 0.42, attack: 0.4 });
  a.burst(t + 0.35, 0.25, o, { type: "bandpass", f0: 1400, f1: 680, q: 4, gain: 0.22 }); // cable creak
  a.tone(220, "sine", t + 1.8, 0.45, 0.12, o, 140); // ear pop drop
  const chime = floor >= 7 ? 261.63 : floor >= 5 ? 293.66 : floor >= 3 ? 329.63 : 392;
  a.tone(chime, "triangle", t + 2.6, 0.9, 0.18, o); // arrival biome tone
}

/** Part 2A: Far reverberant mine acoustics (creaks, drips, rockfall, machinery, distant footstep). */
export function distantMineSound(a: AudioEngine, kind: DistantMineKind, pos?: XYZ) {
  if (!a.ctx) return;
  const t = a.ctx.currentTime, pk = sfxPitch(Math.floor(Math.random() * 3)), o = a.out({ pos, gain: 0.18, rev: 0.9 });
  if (kind === "drip") a.tone(1100 * pk, "sine", t, 0.14, 0.35, o, 620);
  else if (kind === "rockfall") a.burst(t, 1.4, o, { type: "lowpass", f0: 360 * pk, f1: 110, q: 0.7, gain: 0.48, attack: 0.18 });
  else if (kind === "machinery") a.tone(62 * pk, "sawtooth", t, 1.8, 0.14, o, 54);
  else if (kind === "footstep") a.tone(72 * pk, "sine", t, 0.16, 0.28, o, 42);
  else a.burst(t, 0.7, o, { type: "bandpass", f0: 290 * pk, f1: 150, q: 2.8, gain: 0.32, attack: 0.12 });
}

// ───────────────────────── enemies ─────────────────────────
export function enemyVoice(a: AudioEngine, kindE: EnemyId | string, kind: EnemyVoiceKind, pos?: XYZ) {
  if (rosterVoice(a, kindE, kind, pos)) return;
  if (!a.ready()) return;
  dreadLayer(a, kindE, kind, pos);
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
    case "tessellate": { // sheet metal ringing and clattering: plates fanning open (alert/attack) or a lone shiver of tin (idle)
      const n = alert ? 14 : 3; let st = t;
      for (let i = 0; i < n; i++) { const f = rr(520, 1500); a.burst(st, 0.05, o, { f0: rr(2200, 5200), q: 5, gain: rr(0.2, 0.4), attack: 0.001 }); ring(a, st, f, alert ? 1.1 : 0.7, alert ? 0.14 : 0.08, o); st += alert ? rr(0.04, 0.09) : rr(0.2, 0.5); }
      if (atk) { a.tone(rr(70, 90), "sine", t + 0.05, 0.25, 0.7, o, 40); a.burst(t, 0.12, o, { f0: 900, f1: 300, q: 0.6, gain: 0.6, attack: 0.002 }); }
      break; }
    case "scrivener": { // pen scratch: fast bandpassed strokes, quicker and higher while it writes a ring
      const n = alert ? 26 : 7; let st = t;
      for (let i = 0; i < n; i++) { const f = rr(2600, 6200); a.burst(st, rr(0.03, 0.09), o, { f0: f, f1: f * rr(0.6, 1.5), q: 9, gain: rr(0.15, 0.4), attack: 0.004 }); st += alert ? rr(0.035, 0.08) : rr(0.12, 0.3); }
      if (alert) a.tone(rr(1900, 2400), "sine", t, 0.9, 0.04, o, 3400, 0.4);
      break; }
    case "lamp_eater": { // a carbide lamp hiss played backwards: a swell that ends in a hard cut; the tell is a wet inhale. Carries (about 25 m).
      const d = alert ? 1.5 : 1.1, hf = a.out({ pos, rev: 0.5, gain: alert ? 1.2 : 0.9 });
      a.burst(t, d, hf, { type: "highpass", f0: 2600, f1: 5200, q: 0.8, gain: 0.5, attack: d * 0.92 }); // reversed envelope: slow attack, instant stop
      a.tone(rr(240, 300), "sine", t, d, 0.12, hf, 120);
      if (alert) { a.burst(t, d, o, { f0: 700, f1: 380, q: 3, gain: 0.35, attack: d * 0.8 }); a.tone(rr(70, 90), "sine", t + d * 0.7, 0.5, 0.3, o, 50); } // wet inhale into a low gulp
      break; }
    case "hollow_miner": { // silent while disguised (the silence is the tell); the unmask is a slack creak, the strike a heavy thud
      if (kind === "idle") break;
      if (atk) { a.tone(rr(52, 62), "sine", t, 0.45, 0.8, o, 36); a.burst(t, 0.12, o, { f0: 220, f1: 90, q: 1, gain: 0.5, attack: 0.002 }); break; }
      a.tone(rr(150, 190), "sawtooth", t, 1.1, 0.12, bp(a, o, 300, 5, "lowpass"), 70, 0.7);
      for (let i = 0; i < 4; i++) a.burst(t + i * 0.28, 0.05, o, { f0: rr(900, 1700), q: 6, gain: 0.2, attack: 0.002 });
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
  const t = a.ctx!.currentTime, o = a.out({ gain: 1.2 }), metal = /pick|shovel|rivet|flare|revolver|sledge|wrench|nail|crossbow|prod/.test(id);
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
/** The solo radio (shared/companion.ts). `click` is the two hard clicks before the real voice; without them only the hiss. */
export function radioSquelch(a: AudioEngine, click: boolean) {
  if (!a.ctx) return;
  const t = a.ctx.currentTime, o = a.out({ gain: 0.22, rev: 0.05 });
  if (click) for (const at of [0, 0.09]) a.burst(t + at, 0.012, o, { type: "highpass", f0: 1800, gain: 0.9, attack: 0.001 });
  a.burst(t + 0.18, 0.5, o, { type: "bandpass", f0: 1700, f1: 1300, q: 1.4, gain: 0.2, attack: 0.02 });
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
