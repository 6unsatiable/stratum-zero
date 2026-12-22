import { CHALK_MAX_PER_FLOOR, type ChalkKind, type ChalkMarkView } from "@stratum/shared";

/** S21 squad chalk wall. Server authoritative: a mark must be placed within REACH of the placer, 1 per COOLDOWN ticks per player, FIFO-capped per floor.
 *  Private fake marks (splitReality) are NOT stored here; they travel in the owner's chalk_state only. */
export const CHALK_REACH = 4.5;
export const CHALK_COOLDOWN_TICKS = 30;

export class ChalkBoard {
  private marks: ChalkMarkView[] = [];
  private seq = 0;
  private readonly last = new Map<string, number>();

  reset() { this.marks = []; this.last.clear(); }

  /** Returns the new mark, or null if refused. */
  place(by: string, px: number, pz: number, tick: number, kind: ChalkKind, x: number, z: number, face: number): ChalkMarkView | null {
    if (Math.hypot(x - px, z - pz) > CHALK_REACH) return null;
    if (tick < (this.last.get(by) ?? 0)) return null;
    this.last.set(by, tick + CHALK_COOLDOWN_TICKS);
    const m: ChalkMarkView = { id: `ch${++this.seq}`, kind, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, face, by };
    this.marks.push(m);
    while (this.marks.length > CHALK_MAX_PER_FLOOR) this.marks.shift();
    return m;
  }

  /** A mark nobody in this room made (strangers' chalk). */
  scrawl(mark: Omit<ChalkMarkView, "id">): void { this.marks.push({ id: `ch${++this.seq}`, ...mark }); }

  remove(id: string): boolean { const n = this.marks.length; this.marks = this.marks.filter((m) => m.id !== id); return this.marks.length !== n; }
  list(): ChalkMarkView[] { return this.marks.slice(); }
}
