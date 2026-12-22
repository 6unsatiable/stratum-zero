import { CELL_SIZE, SCARES, TICK_MS, isWalkable, pickChangedCell, softFactor, worldToCell, type GhostFeature } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { round2, type Player } from "../rooms/state";
import { Beckoner, ShadowTall } from "./enemyAI";
import { DEG, gazeAngle } from "./perception";

/**
 * The lookalike who beckons, the hands at your ankles, the solo stalker and the passage that changes behind you.
 * Everything here is per player: private entities, `room.fx(owner)`, `room.split.audio(owner)` and per-viewer ghost features.
 * Tells: the lookalike has no name tag; the hands scratch for 1.2 s first; the stalker takes one step after you stop;
 * the blocked passage can be walked through. Scares Off gets none of it; Soft gets half as much and no slow.
 */
const STAND_MIN_M = 6;
const ALONE_M = 16; // four cells: out of earshot of the squad
const ticks = (ms: number) => Math.round(ms / TICK_MS);

interface S {
  nextBeckon: number; nextHands: number; nextStalk: number; nextRoom: number;
  grab: { at: number; x: number; z: number } | null;
  stalk: { until: number; trail: Array<[number, number, number]>; nextStep: number; stillSince: number; extra: boolean } | null;
  room: { until: number; cx: number; cy: number } | null;
}

export class Scares {
  private st = new Map<string, S>();
  constructor(private readonly room: GameRoom) {}
  reset(): void { this.st.clear(); }

  private state(p: Player): S {
    let s = this.st.get(p.id);
    if (!s) {
      const t = this.room.tick, j = () => 0.6 + Math.random() * 0.8;
      s = { nextBeckon: t + ticks(SCARES.beckon.everyMs * j()), nextHands: t + ticks(SCARES.hands.everyMs * j()), nextStalk: t + ticks(SCARES.stalker.everyMs * j()), nextRoom: t + ticks(SCARES.room.everyMs * j()), grab: null, stalk: null, room: null };
      this.st.set(p.id, s);
    }
    return s;
  }

  update(): void {
    const room = this.room;
    if (room.floor < 2) return; // floor 1 teaches the game
    for (const p of room.players.values()) {
      if (p.state !== "alive" || p.inWard || p.newbie || p.scarePref === 2 || room.lucidity?.isPinned?.(p)) { this.st.delete(p.id); continue; }
      const s = this.state(p);
      this.beckon(p, s); this.hands(p, s); this.stalk(p, s); this.changeRoom(p, s);
    }
  }

  private beckon(p: Player, s: S): void {
    const room = this.room, t = room.tick;
    if (t < s.nextBeckon) return;
    s.nextBeckon = t + ticks(SCARES.beckon.everyMs * softFactor(p.scarePref));
    if (p.lucidity >= SCARES.beckon.lucidityBelow) return;
    const mates = [...room.players.values()].filter((q) => q !== p && q.state === "alive");
    if (!mates.length || room.enemies.privateOf(p.id).some((e) => e instanceof Beckoner)) return;
    this.spawnBeckoner(p, mates[Math.floor(Math.random() * mates.length)]!);
  }

  /** Public for tests: put a copy of `mate` a few cells from `p`. */
  spawnBeckoner(p: Player, mate: Player, at?: { x: number; z: number }): Beckoner | null {
    const room = this.room;
    let spot = at;
    if (!spot) {
      const [cx, cy] = worldToCell(p.x, p.z), cands: Array<{ x: number; z: number }> = [];
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        if (Math.hypot(dx, dy) < 2 || Math.hypot(dx, dy) > 2.3 /* 8-9 m: further off the fog swallows it */ || !isWalkable(room.level, cx + dx, cy + dy)) continue;
        const x = (cx + dx + 0.5) * CELL_SIZE, z = (cy + dy + 0.5) * CELL_SIZE;
        if (Math.hypot(mate.x - x, mate.z - z) < 7 || !room.lineClear(p.x, p.z, x, z, false) || gazeAngle(p, x, z) / DEG > 70) continue;
        cands.push({ x, z });
      }
      spot = cands[Math.floor(Math.random() * cands.length)];
    }
    if (!spot) return null;
    const e = new Beckoner(room.enemies.newId(), p.id, mate.id, spot.x, spot.z);
    room.enemies.add(e);
    room.meta?.noteFake(p, `${mate.name}, waving you over`, "entity");
    return e;
  }

  private hands(p: Player, s: S): void {
    const room = this.room, t = room.tick;
    if (s.grab) {
      if (t < s.grab.at) return;
      const escaped = Math.hypot(p.x - s.grab.x, p.z - s.grab.z) > SCARES.hands.escapeM;
      s.grab = null;
      if (escaped) return;
      if (p.scarePref !== 1) { p.slowUntilTick = t + ticks(SCARES.hands.slowMs); p.slowK = SCARES.hands.slowK; }
      room.fx(p, "hands", [round2(p.x), 0.1, round2(p.z)], SCARES.hands.slowMs, "grab");
      room.meta?.sight(p, "hud", "hands at your ankles");
      return;
    }
    if (t < s.nextHands) return;
    s.nextHands = t + ticks(SCARES.hands.everyMs * softFactor(p.scarePref));
    if (p.lucidity >= SCARES.hands.lucidityBelow) return;
    s.grab = { at: t + ticks(SCARES.hands.tellMs), x: p.x, z: p.z };
    room.split.audio(p, "scratch", [0, -1.4, 0.3], 0.7, SCARES.hands.tellMs);
    room.fx(p, "hands", [round2(p.x), 0.1, round2(p.z)], SCARES.hands.tellMs, "tell");
  }

  /** Only a miner on their own (solo, or strayed from the squad): footsteps follow the path you just walked, and take one more step after you stop. */
  private stalk(p: Player, s: S): void {
    const room = this.room, t = room.tick;
    // company breaks it off, so splitting up is what costs nerve
    const solo = room.players.size === 1;
    if (!solo && [...room.players.values()].some((q) => q !== p && q.state === "alive" && Math.hypot(q.x - p.x, q.z - p.z) < ALONE_M)) { s.stalk = null; return; }
    if (!s.stalk) {
      if (t < s.nextStalk) return;
      s.nextStalk = t + ticks((SCARES.stalker.everyMs + SCARES.stalker.lastsMs) * softFactor(p.scarePref));
      s.stalk = { until: t + ticks(SCARES.stalker.lastsMs), trail: [], nextStep: 0, stillSince: 0, extra: false };
      room.meta?.sight(p, "voice", "footsteps that were following you");
    }
    const k = s.stalk;
    if (t >= k.until) {
      s.stalk = null;
      // sometimes it is standing there when you turn round
      // only from a distance and behind: a tall shadow point-blank fills the screen with a pale wash
      const spot = k.trail.find(([, x, z]) => Math.hypot(x - p.x, z - p.z) >= STAND_MIN_M && gazeAngle(p, x, z) / DEG > 90);
      if (solo && spot && Math.random() < 0.35 && room.enemies.privateOf(p.id).length < 2) room.split.spawnPrivate(p, "shadow_tall", { x: spot[1], z: spot[2] });
      return;
    }
    if (p.moving) { k.trail.push([t, p.x, p.z]); k.stillSince = 0; k.extra = false; }
    else if (!k.stillSince) k.stillSince = t;
    const cutoff = t - ticks(SCARES.stalker.lagMs);
    while (k.trail.length > 1 && k.trail[1]![0] <= cutoff) k.trail.shift();
    const tell = !p.moving && !k.extra && k.stillSince > 0 && t - k.stillSince >= ticks(450);
    if ((p.moving && t >= k.nextStep) || tell) {
      const from = k.trail[0];
      if (!from || (!tell && from[0] > cutoff)) return;
      k.nextStep = t + ticks(520); if (tell) k.extra = true;
      room.split.audio(p, "footsteps", [round2(from[1] - p.x), 0.1, round2(from[2] - p.z)], 0.85, 420);
    }
  }

  private changeRoom(p: Player, s: S): void {
    const room = this.room, t = room.tick;
    if (s.room) { if (t >= s.room.until) s.room = null; return; }
    if (t < s.nextRoom) return;
    s.nextRoom = t + ticks(SCARES.room.everyMs * softFactor(p.scarePref));
    if (room.floor < SCARES.room.fromFloor && p.lucidity >= SCARES.room.lucidityBelow) return;
    if (!this.openRoom(p, s)) s.nextRoom = t + ticks(4000); // no passage in sight behind them yet: try again shortly
  }

  private openRoom(p: Player, s: S): boolean {
    const [cx, cy] = worldToCell(p.x, p.z);
    const cell = pickChangedCell(this.room.level, cx, cy, [-Math.sin(p.yaw), -Math.cos(p.yaw)], (this.room.runSeed ^ Math.imul(this.room.tick, 2654435761)) >>> 0,
      (x, y) => this.room.lineClear(p.x, p.z, (x + 0.5) * CELL_SIZE, (y + 0.5) * CELL_SIZE, false));
    if (!cell) return false;
    s.room = { until: this.room.tick + ticks(SCARES.room.lastsMs), cx: cell[0], cy: cell[1] };
    this.room.meta?.sight(p, "room", "a passage that had caved in behind you");
    return true;
  }
  /** Test hook. */
  forceRoom(p: Player): boolean { return this.openRoom(p, this.state(p)); }
  forceHands(p: Player): void { const s = this.state(p); s.nextHands = this.room.tick; this.hands(p, s); }

  ghostFor(viewer: Player): GhostFeature[] {
    const r = this.st.get(viewer.id)?.room;
    if (!r) return [];
    return [{ id: `chg_${viewer.id}_${r.cx}_${r.cy}`, pos: [r.cx * CELL_SIZE, 0, r.cy * CELL_SIZE], facade: "collapsed_tunnel" }];
  }

  /** Reality Check is the verify verb: it ends the stalker and the changed passage for the checker. */
  onCheck(p: Player): void { const s = this.st.get(p.id); if (s) { s.stalk = null; s.room = null; s.grab = null; } }
}
