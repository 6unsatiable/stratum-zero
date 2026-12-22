// Dread director event log (Horror Pass P1a). Pure. The server director records every scripted scare/relief here so the recap,
// tests and tuning can read one structured timeline: { tMs, floor, kind, intensity }.
export type DreadKind = "blackout" | "whisper_storm" | "power_flicker" | "tremor" | "ambush" | "mini_boss" | "first_scare" | "silence" | "relief" | "rest_stop";
export interface DreadEvent { tMs: number; floor: number; kind: DreadKind }
export type DreadPhase = "calm" | "build" | "release";

/** Scare weight per kind: how much each event raises dread. relief/rest_stop/silence lower it. */
export const DREAD_WEIGHT: Record<DreadKind, number> = { blackout: 3, whisper_storm: 2, power_flicker: 2, tremor: 1, ambush: 4, mini_boss: 4, first_scare: 2, silence: 0, relief: 0, rest_stop: 0 };

export class DreadLog {
  readonly events: DreadEvent[] = [];
  constructor(private readonly cap = 200) {}
  record(tMs: number, floor: number, kind: DreadKind) { this.events.push({ tMs, floor, kind }); if (this.events.length > this.cap) this.events.shift(); }
  /** Dread level 0..10 at tMs: each scare adds its weight and decays over 45 s; reliefs and rest stops zero it. */
  level(tMs: number): number {
    let v = 0;
    for (const e of this.events) {
      if (e.tMs > tMs) break;
      if (e.kind === "relief" || e.kind === "rest_stop") { v = 0; continue; }
      v += DREAD_WEIGHT[e.kind];
    }
    const last = this.events.filter((e) => e.tMs <= tMs && DREAD_WEIGHT[e.kind] > 0).pop();
    const decay = last ? Math.max(0, 1 - (tMs - last.tMs) / 45_000) : 0;
    return Math.min(10, v * decay);
  }
  /** calm: nothing recent; build: rising; release: a relief or a quiet stretch right after a scare. */
  phase(tMs: number): DreadPhase {
    const last = this.events.filter((e) => e.tMs <= tMs).pop();
    if (!last) return "calm";
    if (last.kind === "relief" || last.kind === "rest_stop") return "release";
    const lv = this.level(tMs);
    return lv > 1.5 ? "build" : tMs - last.tMs < 20_000 ? "release" : "calm";
  }
}
