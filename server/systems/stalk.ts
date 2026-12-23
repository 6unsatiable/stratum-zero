/**
 * The hunting mind shared by the common walkers: instead of walking straight at whoever it sees, it lies in wait off the
 * route, shadows from the dark, slips out of sight when a lamp finds it, gets ahead of its prey, goes quiet and then rushes.
 * After one swing it slips away to come again. Attack timing and damage stay with the monster itself.
 */
import { CELL_SIZE, WALK_SPEED, bfs, isWalkable, rngShuffle, type Level } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";
import { cellCenter } from "./pathing";
import { DEG, gazeAngle, isLookingAt, litBy } from "./perception";

export interface Stalker {
  x: number; z: number; yaw: number; hp: number; anim: string;
  /** walk toward a point; returns the distance left */
  go(room: GameRoom, x: number, z: number, speed: number, dt: number): number;
  /** ms until it may swing again (above 0 once it has attacked) */
  readonly cooling: number;
}

export type StalkState = "off" | "lurk" | "shadow" | "vanish" | "cut" | "hush" | "rush";
/** What the caller does: nothing special ("none"), nothing more this tick ("handled"), or its normal fight at RUSH_SPEED ("rush"). */
export type StalkStep = "none" | "handled" | "rush";

/** Faster than a walk, slower than a sprint: you cannot stroll away from it, you can run. */
export const RUSH_SPEED = 4.3;
export const SPRING_M = 5, HUSH_MS = 700;
const SHADOW_M = 8.5, SEEN_MS = 550, VANISH_SPEED = 4.6, CUT_SPEED = 4.2, CUT_WAIT_MS = 7000, LOST_MS = 3500, BREAKOFF_GAP_MS = 18_000, FOUGHT_MS = 4000, CROWD_M = 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class StalkMind {
  state: StalkState = "off";
  target: Player | null = null;
  private ms = 0;
  private lookedMs = 0;
  private lostMs = 0;
  private spot: [number, number] | null = null;
  private hp = NaN;
  private swung = false;
  private breakCd = 0;
  private foughtMs = 0;

  /** Waiting out of the way until someone comes close. */
  lurk(): void { this.state = "lurk"; this.target = null; }
  reset(): void { this.state = "off"; this.target = null; this.spot = null; }
  /**
   * One at a time: while another is already coming for them (or a boss is on them) this one keeps back in the dark.
   * Anyone who walks right into it gets it regardless.
   */
  private turnTaken(room: GameRoom, me: Stalker, t: Player): boolean {
    if (dist(t, me) < CROWD_M) return false;
    return room.enemies.enemies.some((e) => {
      if ((e as unknown) === me || e.removed || dist(t, e) > 12) return false;
      const m = (e as { mind?: StalkMind }).mind;
      return (e.boss && dist(t, e) < 6) || (!!m && m !== this && (m.state === "hush" || m.state === "rush") && m.target === t);
    });
  }
  /** Come for them now, if it is its turn; otherwise shadow. */
  press(room: GameRoom, me: Stalker, t: Player): void {
    if (this.turnTaken(room, me, t)) { this.target = t; this.shadow(); } else this.commit(t);
  }
  /** It is being fought or startled: no more games. */
  commit(t: Player): void { this.state = "rush"; this.target = t; this.lostMs = 0; this.swung = false; }

  step(room: GameRoom, me: Stalker, seen: Player | null, dt: number): StalkStep {
    const dtMs = dt * 1000, alive = room.enemies.alive;
    this.breakCd = Math.max(0, this.breakCd - dtMs);
    const hurt = me.hp < this.hp; this.hp = me.hp;
    if (this.target && (this.target.state !== "alive" || !alive.includes(this.target))) this.reset();
    this.foughtMs = hurt ? FOUGHT_MS : Math.max(0, this.foughtMs - dtMs);
    if (hurt) { const t = seen ?? this.target ?? nearest(alive, me); if (t) this.commit(t); }

    if (this.state === "lurk") {
      const near = alive.find((p) => dist(p, me) < SPRING_M && room.lineClear(me.x, me.z, p.x, p.z, false));
      if (near && !this.turnTaken(room, me, near)) this.hush(room, near); else { me.anim = "idle"; return "handled"; }
    }
    if (this.state === "off") {
      if (!seen) return "none";
      this.target = seen;
      if (dist(seen, me) < SPRING_M && !this.turnTaken(room, me, seen)) this.hush(room, seen); else this.shadow();
    }
    const t = this.target!;
    const d = dist(t, me);
    const face = () => { me.yaw = Math.atan2(-(t.x - me.x), -(t.z - me.z)); };

    switch (this.state) {
      case "shadow": {
        this.ms -= dtMs;
        if (!seen) { this.lostMs += dtMs; if (this.lostMs > LOST_MS * 2) { this.reset(); return "none"; } } else this.lostMs = 0;
        const held = this.turnTaken(room, me, t);
        if (!held && (d < SPRING_M || this.ms <= 0)) { this.hush(room, t); return this.step(room, me, seen, 0); }
        if (held && d < SHADOW_M - 2) { me.anim = "walk"; me.go(room, me.x + ((me.x - t.x) / d) * 3, me.z + ((me.z - t.z) / d) * 3, WALK_SPEED, dt); return "handled"; }
        const watched = alive.some((p) => watching(room, p, me.x, me.z));
        this.lookedMs = watched ? this.lookedMs + dtMs : 0;
        if (this.lookedMs > SEEN_MS) { this.vanish(room, me, t); return "handled"; }
        const back = gazeAngle(t, me.x, me.z) > 100 * DEG;
        if (watched) { face(); me.anim = "idle"; } // caught: it stands and stares back
        else if (d > SHADOW_M || back) { me.anim = "stalk"; me.go(room, t.x, t.z, back ? 2.4 : WALK_SPEED * 0.9, dt); }
        else { face(); me.anim = "idle"; }
        return "handled";
      }
      case "vanish": {
        this.ms -= dtMs;
        const left = this.spot ? me.go(room, this.spot[0], this.spot[1], VANISH_SPEED, dt) : 0;
        me.anim = "walk";
        // gone means out of the light and well away, not merely behind their back
        if (left < 1 || (d > 8 && !alive.some((p) => watching(room, p, me.x, me.z)))) this.cutOff(room, me, t);
        else if (this.ms <= 0) { if (this.turnTaken(room, me, t)) this.shadow(); else this.hush(room, t); } // nowhere to go: it turns on them
        return "handled";
      }
      case "cut": {
        this.ms -= dtMs;
        if (d < SPRING_M + 1 && this.ms < CUT_WAIT_MS - 1500 && room.lineClear(me.x, me.z, t.x, t.z, false) && !this.turnTaken(room, me, t)) { this.hush(room, t); return "handled"; }
        if (this.spot && me.go(room, this.spot[0], this.spot[1], CUT_SPEED, dt) > 0.8) me.anim = "walk";
        else { this.spot = null; face(); me.anim = "idle"; }
        if (this.ms <= 0) this.shadow();
        return "handled";
      }
      case "hush": {
        this.ms -= dtMs; face(); me.anim = "idle"; // dead still and silent: the moment before
        if (this.ms <= 0) {
          this.commit(t);
          room.fxAll("heard", [Math.round(me.x * 100) / 100, 1.6, Math.round(me.z * 100) / 100], 0.5, "rush");
        }
        return "handled";
      }
      default: { // rush
        if (seen) this.lostMs = 0; else this.lostMs += dtMs;
        if (this.lostMs > LOST_MS) { this.cutOff(room, me, t); return "handled"; }
        // one swing, then gone, unless they are fighting it or it has done this recently
        if (me.cooling > 0) this.swung = true;
        if (this.swung && this.breakCd <= 0 && this.foughtMs <= 0 && me.anim !== "attack" && me.anim !== "attack_tell") {
          this.breakCd = BREAKOFF_GAP_MS; this.swung = false; this.vanish(room, me, t); return "handled";
        }
        return "rush";
      }
    }
  }

  private hush(room: GameRoom, t: Player): void {
    this.state = "hush"; this.target = t; this.ms = HUSH_MS;
    room.send?.(t, { t: "event", kind: "hush", ms: HUSH_MS + 300, text: "" }); // the mine holds its breath
  }
  private shadow(): void { this.state = "shadow"; this.ms = rnd(6000, 12_000); this.lookedMs = 0; this.lostMs = 0; }
  private vanish(room: GameRoom, me: Stalker, t: Player): void {
    this.state = "vanish"; this.ms = 3500;
    this.spot = hidingSpot(room, me.x, me.z, 4, 10, (x, z) => Math.hypot(x - t.x, z - t.z) >= Math.max(8, dist(t, me) - 1));
  }
  /** Get somewhere out of sight ahead of the prey, and wait there. */
  private cutOff(room: GameRoom, me: Stalker, t: Player): void {
    const [ex, ez] = cellCenter(room.level.exit.x, room.level.exit.y);
    const l = Math.hypot(ex - t.x, ez - t.z) || 1;
    // ahead means where they are looking, or failing that the way they have to go
    const [hx, hz] = Math.random() < 0.5 ? [-Math.sin(t.yaw), -Math.cos(t.yaw)] : [(ex - t.x) / l, (ez - t.z) / l];
    this.state = "cut"; this.ms = CUT_WAIT_MS; this.lostMs = 0;
    this.spot = hidingSpot(room, t.x + hx * 10, t.z + hz * 10, 0, 6, (x, z) => Math.hypot(x - t.x, z - t.z) > 6) ?? hidingSpot(room, me.x, me.z, 0, 6);
  }
}

const dist = (p: Player, e: { x: number; z: number }) => Math.hypot(p.x - e.x, p.z - e.z);
const nearest = (ps: Player[], e: { x: number; z: number }): Player | null => ps.reduce<Player | null>((b, p) => (!b || dist(p, e) < dist(b, e) ? p : b), null);
/** A lamp is on it, or it stands in a flare: somebody can plainly see it. */
const watching = (room: GameRoom, p: Player, x: number, z: number) => (p.headlamp && isLookingAt(room, p, x, z, 32, 18)) || (!!litBy(room, x, z, 0) && room.lineClear(p.x, p.z, x, z, false));

/** Is any living player's lamp (or a flare they can see) on this spot? */
export const seenByAny = (room: GameRoom, x: number, z: number): boolean => room.enemies.alive.some((p) => watching(room, p, x, z));

/** Cells on the way from the lift to the exit, past the opening stretch: where something can wait that you cannot go round. */
export function routeCells(level: Level, rng: () => number, minFromSpawn = 7): Array<[number, number]> {
  const from = bfs(level, level.spawn.x, level.spawn.y), to = bfs(level, level.exit.x, level.exit.y);
  const total = from[level.exit.y * level.w + level.exit.x]!;
  const out: Array<[number, number]> = [];
  for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
    const a = from[y * level.w + x]!, b = to[y * level.w + x]!;
    if (a >= minFromSpawn && b >= 2 && a + b === total) out.push([x, y]);
  }
  rngShuffle(rng, out);
  return out;
}

/** A walkable point between `near` and `far` metres of (x, z) that no living player has a line to. */
export function hidingSpot(room: GameRoom, x: number, z: number, near: number, far: number, ok: (x: number, z: number) => boolean = () => true): [number, number] | null {
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2, r = rnd(near, far);
    const cx = Math.floor((x + Math.cos(a) * r) / CELL_SIZE), cy = Math.floor((z + Math.sin(a) * r) / CELL_SIZE);
    if (!isWalkable(room.level, cx, cy) || room.blockFn(cx, cy)) continue;
    const [px, pz] = cellCenter(cx, cy);
    if (ok(px, pz) && !room.enemies.alive.some((p) => room.lineClear(p.x, p.z, px, pz, false))) return [px, pz];
  }
  return null;
}

/** Nooks a step or two off the way from the lift to the exit, at least `minFromSpawn` cells out: where something can wait. */
export function ambushCells(level: Level, rng: () => number, minFromSpawn = 7): Array<[number, number]> {
  const from = bfs(level, level.spawn.x, level.spawn.y), to = bfs(level, level.exit.x, level.exit.y);
  const total = from[level.exit.y * level.w + level.exit.x]!;
  const out: Array<[number, number, number]> = [];
  for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
    const a = from[y * level.w + x]!, b = to[y * level.w + x]!;
    const off = a + b - total; // 0 on the shortest route, 2 per cell stepped aside
    if (a < minFromSpawn || b < 1 || off < 2 || off > 4) continue;
    const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => isWalkable(level, x + dx!, y + dy!)).length;
    out.push([x, y, open]);
  }
  rngShuffle(rng, out);
  return out.sort((p, q) => p[2] - q[2]).map(([x, y]) => [x, y]); // tightest first
}
