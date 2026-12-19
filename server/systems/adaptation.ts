/**
 * Squad memory (enemies.md 4.3): the squad's play style sampled at 4 Hz, blended floor to floor, plus the cells they
 * hide in. Style biases mutation rolls (shared rollEvolution); hide cells feed hound patrols. Per run, per room; the only
 * thing that persists across runs is `careerRank`. Server only: nothing here is ever sent to a client.
 */
import { CELL_SIZE, type SquadStyle } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";
import { isolationOf } from "./perception";

const STEP_MS = 250;
const HIDE_HOLD_MS = 3000;
const MAX_CELLS = 6;
const HIDE_DECAY_PER_MIN = 0.97;
export const ZERO_STYLE: Readonly<SquadStyle> = Object.freeze({ lamp: 0, hide: 0, loud: 0, split: 0, flare: 0 });

interface FloorAcc { ms: number; lamp: number; hide: number; loud: number; loudN: number; iso: number; isoDenom: number; flares: number }
const newAcc = (): FloorAcc => ({ ms: 0, lamp: 0, hide: 0, loud: 0, loudN: 0, iso: 0, isoDenom: 0, flares: 0 });
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export class SquadMemory {
  private acc = newAcc();
  private styleV: SquadStyle = { ...ZERO_STYLE };
  /** cell index -> seconds spent hiding there */
  private hide = new Map<number, number>();
  private hold = new Map<string, number>();
  private zonesSeen = new Set<string>();
  private carry = 0;
  private w = 0;

  reset(): void {
    this.acc = newAcc(); this.styleV = { ...ZERO_STYLE }; this.hide.clear(); this.hold.clear(); this.zonesSeen.clear(); this.carry = 0;
  }

  /** Called every tick; does the real work at 4 Hz. */
  sample(room: GameRoom, dt: number): void {
    this.carry += dt * 1000;
    if (this.carry < STEP_MS) return;
    const step = this.carry; this.carry = 0;
    this.w = room.level.w;
    const alive: Player[] = [];
    for (const p of room.players.values()) if (p.state === "alive") alive.push(p);
    if (alive.length === 0) return;
    const decay = Math.pow(HIDE_DECAY_PER_MIN, step / 60_000);
    for (const [k, v] of this.hide) { const nv = v * decay; if (nv < 0.05) this.hide.delete(k); else this.hide.set(k, nv); }
    for (const p of alive) {
      const s = p.style;
      s.totalMs += step; this.acc.ms += step;
      if (p.headlamp) { s.lampOnMs += step; this.acc.lamp += step; }
      s.loudSum += p.noiseNow; s.loudN++; this.acc.loud += p.noiseNow; this.acc.loudN++;
      if (alive.length > 1) {
        this.acc.isoDenom += step;
        if (isolationOf(p, alive) > 10) { s.isoMs += step; this.acc.iso += step; }
      }
      const still = p.crouch && !p.moving;
      const h = still ? (this.hold.get(p.id) ?? 0) + step : 0;
      this.hold.set(p.id, h);
      if (h >= HIDE_HOLD_MS) {
        const cell = Math.floor(p.z / CELL_SIZE) * this.w + Math.floor(p.x / CELL_SIZE);
        this.hide.set(cell, (this.hide.get(cell) ?? 0) + step / 1000);
        s.hideMs += step; this.acc.hide += step;
        if (this.hide.size > MAX_CELLS * 3) this.trim();
      }
    }
    // flares: new light zones this floor, credited to the nearest living player
    for (const z of room.zones) {
      if (this.zonesSeen.has(z.id)) continue;
      this.zonesSeen.add(z.id);
      let near = alive[0]!, bd = Infinity;
      for (const p of alive) { const d = Math.hypot(p.x - z.x, p.z - z.z); if (d < bd) { bd = d; near = p; } }
      near.style.flares++; this.acc.flares++;
    }
  }

  private trim(): void {
    const keep = [...this.hide.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_CELLS);
    this.hide = new Map(keep);
  }

  /** The style the next floor's rolls read (completed floors only). */
  style(): SquadStyle { return { ...this.styleV }; }

  /** Style of the floor in progress (tests / debugging). */
  floorStyle(): SquadStyle {
    const a = this.acc;
    if (a.ms <= 0) return { ...ZERO_STYLE };
    return {
      lamp: clamp01(a.lamp / a.ms),
      hide: clamp01(a.hide / 1000 / 40),
      loud: clamp01(a.loudN ? a.loud / a.loudN / 0.35 : 0),
      split: a.isoDenom > 0 ? clamp01(a.iso / a.isoDenom) : 0,
      flare: clamp01(a.flares / 4),
    };
  }

  /** Blend this floor into the run style (0.5 old + 0.5 floor) and start a fresh floor accumulator. */
  endFloor(): void {
    if (this.acc.ms > 0) {
      const f = this.floorStyle();
      for (const k of Object.keys(this.styleV) as Array<keyof SquadStyle>) this.styleV[k] = clamp01(0.5 * this.styleV[k] + 0.5 * f[k]);
    }
    // hide cells are coordinates on THIS floor's level: they never carry to the next one
    this.acc = newAcc(); this.zonesSeen.clear(); this.hide.clear(); this.hold.clear(); this.w = 0;
  }

  /** Most-used hiding cells, strongest first: [cx, cy, seconds]. */
  hideCells(): Array<[number, number, number]> {
    if (!this.w) return [];
    return [...this.hide.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_CELLS).map(([i, s]) => [i % this.w, Math.floor(i / this.w), s] as [number, number, number]);
  }
}
