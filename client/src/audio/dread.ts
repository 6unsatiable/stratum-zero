// Synthesized dread cues (Horror Pass P1a): one short Web Audio sting per director event kind, so nothing waits on audio files.
import type { AudioEngine } from "../engine/audio";

export type DreadCue = "blackout" | "whisper_storm" | "power_flicker" | "tremor" | "ambush" | "mini_boss";
const CUES = new Set<string>(["blackout", "whisper_storm", "power_flicker", "tremor", "ambush", "mini_boss"]);
export const isDreadCue = (k: string): k is DreadCue => CUES.has(k);

export function playDreadCue(a: AudioEngine, kind: DreadCue): void {
  if (!a.ready()) return;
  const t = a.ctx!.currentTime, o = a.out({ gain: 0.45, rev: 0.8 });
  switch (kind) {
    case "blackout": a.tone(90, "sine", t, 1.8, 0.7, o, 28, 0.02); a.burst(t, 0.25, o, { f0: 1800, f1: 200, gain: 0.25 }); break; // power dies
    case "power_flicker": a.tone(50, "sawtooth", t, 0.5, 0.18, o, 110); a.burst(t + 0.15, 0.12, o, { f0: 3000, gain: 0.3 }); break;
    case "tremor": a.burst(t, 2.2, o, { type: "lowpass", f0: 140, f1: 60, gain: 0.8, attack: 0.4, brown: true }); break;
    case "whisper_storm": for (let i = 0; i < 4; i++) a.burst(t + i * 0.22, 0.6, o, { type: "bandpass", f0: 1400 + i * 350, f1: 700, q: 6, gain: 0.18, attack: 0.15 }); break;
    case "ambush": a.tone(311, "sawtooth", t, 0.9, 0.16, o, 290, 0.3); a.tone(329, "sawtooth", t, 0.9, 0.16, o, 350, 0.3); a.tone(55, "sine", t, 0.9, 0.5, o, 40); break; // rising cluster
    case "mini_boss": a.tone(44, "sine", t, 2.4, 0.8, o, 36, 0.3); a.tone(66, "triangle", t + 0.1, 2.0, 0.3, o, 62, 0.3); break;
  }
}
