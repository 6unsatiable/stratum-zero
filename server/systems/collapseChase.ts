import { mulberry32 } from "@stratum/shared";

/** S23 collapse chase (server). Pure + tick-based (the sim freezes while paused, so it is pause-safe by construction).
 *  Below LAMP_FRAC of the collapse timer lamps pop one by one behind the squad; once per floor (floor >= 3) the Last Lamp hits
 *  (all lamps out, LAST_LAMP_MS), with a cave_arm tell on the squad's route. Everything here is broadcast and honest: no private data. */
export const LAMP_FRAC = 0.2;
export const LAST_LAMP_FRAC = 0.12;
export const LAST_LAMP_MIN_FLOOR = 3;
export const LAST_LAMP_MS = 25_000;
export const LAMP_POPS = 4;
export const LAMP_POP_GAP_TICKS = 120; // 6 s at 20 Hz
export const CAVE_TELL_MS = 2500;

export type ChaseOut =
  | { kind: "lamp_pop"; x: number; z: number; idx: number }
  | { kind: "last_lamp"; phase: "start" | "end"; ms: number }
  | { kind: "cave_arm"; x: number; z: number; ms: number }
  | { kind: "cave_hit"; x: number; z: number };

export class CollapseChase {
  private rng = mulberry32(1);
  private pops = 0;
  private nextPop = 0;
  private lastLampAt = -1; // tick it started (-1 = not yet)
  private lastLampDone = false;
  private caveDone = false;
  private caveHit: { at: number; x: number; z: number } | null = null;

  reset(runSeed: number, floor: number) {
    this.rng = mulberry32(((runSeed >>> 0) ^ Math.imul(Math.max(1, floor), 0x85ebca6b) ^ 0x1a57) >>> 0);
    this.pops = 0; this.nextPop = 0; this.lastLampAt = -1; this.lastLampDone = false; this.caveDone = false;
    this.caveHit = null;
  }

  get lastLampActive(): boolean { return this.lastLampAt >= 0 && !this.lastLampDone; }

  /** frac = collapseMsLeft / collapseTotalMs. squad = positions of living players. tickMs = ms per tick. */
  step(tick: number, tickMs: number, floor: number, frac: number, squad: ReadonlyArray<{ x: number; z: number }>): ChaseOut[] {
    const out: ChaseOut[] = [];
    if (squad.length === 0 || frac > LAMP_FRAC) return out;
    let cx = 0, cz = 0;
    for (const p of squad) { cx += p.x; cz += p.z; }
    cx /= squad.length; cz /= squad.length;
    if (this.pops < LAMP_POPS && tick >= this.nextPop) {
      const a = this.rng() * Math.PI * 2, d = 9 + this.rng() * 6; // behind/around the squad, never on top of it
      out.push({ kind: "lamp_pop", x: Math.round((cx + Math.cos(a) * d) * 100) / 100, z: Math.round((cz + Math.sin(a) * d) * 100) / 100, idx: this.pops++ });
      this.nextPop = tick + LAMP_POP_GAP_TICKS;
    }
    if (floor >= LAST_LAMP_MIN_FLOOR && this.lastLampAt < 0 && frac <= LAST_LAMP_FRAC) {
      this.lastLampAt = tick;
      out.push({ kind: "last_lamp", phase: "start", ms: LAST_LAMP_MS });
    }
    if (this.lastLampAt >= 0 && !this.caveDone && (tick - this.lastLampAt) * tickMs >= 6000) {
      this.caveDone = true; // one pre-armed cave-in tell on the route, mid Last Lamp
      const a = this.rng() * Math.PI * 2;
      const ax = Math.round((cx + Math.cos(a) * 7) * 100) / 100, az = Math.round((cz + Math.sin(a) * 7) * 100) / 100;
      out.push({ kind: "cave_arm", x: ax, z: az, ms: CAVE_TELL_MS });
      this.caveHit = { at: tick + Math.ceil(CAVE_TELL_MS / tickMs), x: ax, z: az };
    }
    if (this.lastLampActive && (tick - this.lastLampAt) * tickMs >= LAST_LAMP_MS) {
      this.lastLampDone = true;
      out.push({ kind: "last_lamp", phase: "end", ms: 0 });
    }
    if (this.caveHit && tick >= this.caveHit.at) { out.push({ kind: "cave_hit", x: this.caveHit.x, z: this.caveHit.z }); this.caveHit = null; }
    return out;
  }
}
