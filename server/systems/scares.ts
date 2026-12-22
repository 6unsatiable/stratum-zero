import { CELL_SIZE, SCARES, SMALL_SCARES, TICK_MS, dueOnce, emptyScareMemory, isWalkable, pickChangedCell, scareDeck, setPieceForFloor, softFactor, worldToCell, type GhostFeature, type OnceId, type ScareKind, type ScareMemory } from "@stratum/shared";
import { accounts } from "../accounts/service";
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
/** gap between the small scares, and how long into a floor a once-ever moment waits */
export const SMALL_EVERY_MS = 70_000, ONCE_AFTER_MS = 40_000;
/** a once-ever moment only lands when nothing real is this close */
const ONCE_CLEAR_M = 14, BOSS_CLEAR_M = 25;
const runNo = (p: Player): number => (p.meta?.profile?.runs ?? 0) + 1;
const memoryOf = (p: Player): ScareMemory => (p.meta.scares ??= emptyScareMemory());
/** What `p` sees of the world lands in their memory (guests keep it for this seat only). */
function save(p: Player): void { if (p.accountId) accounts().store.touch(); }
function met(p: Player, kind: ScareKind): void { if (!p.meta) return; memoryOf(p).seen[kind] = runNo(p); save(p); }

interface S {
  nextBeckon: number; nextHands: number; nextStalk: number; nextRoom: number; nextSmall: number; nextOnce: number; small: Set<string>;
  grab: { at: number; x: number; z: number } | null;
  stalk: { until: number; trail: Array<[number, number, number]>; nextStep: number; stillSince: number; extra: boolean } | null;
  room: { until: number; cx: number; cy: number } | null;
}

export class Scares {
  private st = new Map<string, S>();
  constructor(private readonly room: GameRoom) {}
  reset(): void { this.st.clear(); }
  /** runId:playerId that already had its once-ever moment this run */
  private hadOnce = new Set<string>();

  /** The shared rhythm (systems/pacing.ts). Stub rooms in tests have none: everything may fire. */
  private may(p: Player, kind: string): boolean { return this.room.director?.pacing?.ready(p, kind) ?? true; }
  private fired(p: Player, kind: string): void { this.room.director?.pacing?.take(p, kind); }

  private state(p: Player): S {
    let s = this.st.get(p.id);
    if (!s) {
      const t = this.room.tick, j = () => 0.6 + Math.random() * 0.8;
      s = { nextBeckon: t + ticks(SCARES.beckon.everyMs * j()), nextHands: t + ticks(SCARES.hands.everyMs * j()), nextStalk: t + ticks(SCARES.stalker.everyMs * j()), nextRoom: t + ticks(SCARES.room.everyMs * j()), grab: null, stalk: null, room: null, nextSmall: t + ticks(SMALL_EVERY_MS * j()), nextOnce: t + ticks(ONCE_AFTER_MS * j()), small: new Set() };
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
      if (this.bossNear(p)) continue; // the fight is the scare
      const deck = scareDeck(p.meta?.scares ?? emptyScareMemory(), runNo(p));
      if (deck.has("beckon")) this.beckon(p, s);
      if (deck.has("hands") || s.grab) this.hands(p, s);
      if (deck.has("stalker") || s.stalk) this.stalk(p, s);
      if (deck.has("room") || s.room) this.changeRoom(p, s);
      this.smallScare(p, s, deck);
      this.once(p, s);
    }
  }

  private bossNear(p: Player): boolean {
    const list = this.room.enemies.enemies;
    if (!list) return false;
    return list.some((e) => e.boss && !e.removed && e.hp > 0 && (!!setPieceForFloor(this.room.floor) || Math.hypot(e.x - p.x, e.z - p.z) < BOSS_CLEAR_M));
  }

  /** One small scare at a time, one this miner has never met before anything they have. */
  private smallScare(p: Player, s: S, deck: Set<ScareKind>): void {
    const room = this.room, t = room.tick;
    if (t < s.nextSmall) return;
    if (room.director?.pacing?.justHit(p)) { s.nextSmall = t + ticks(5000); return; }
    s.nextSmall = t + ticks(SMALL_EVERY_MS * softFactor(p.scarePref) * (0.8 + Math.random() * 0.4));
    const left = SMALL_SCARES.filter((k) => deck.has(k) && !s.small.has(k));
    const unseen = left.filter((k) => p.meta?.scares?.seen[k] === undefined);
    const pool = unseen.length ? unseen : left;
    if (pool.length) this.playSmall(p, pool[Math.floor(Math.random() * pool.length)]!, s);
  }

  private playSmall(p: Player, kind: (typeof SMALL_SCARES)[number], s: S): void {
    const room = this.room, soft = p.scarePref === 1;
    const side = Math.random() < 0.5 ? -1 : 1;
    // listener-relative offsets: beside, and behind
    const bx = Math.sin(p.yaw), bz = Math.cos(p.yaw), sx = Math.cos(p.yaw) * side, sz = -Math.sin(p.yaw) * side;
    const at = (back: number, across: number): [number, number, number] => [round2(bx * back + sx * across), 0.3, round2(bz * back + sz * across)];
    s.small.add(kind);
    let label: string;
    if (kind === "knock") { room.split.audio(p, "knock", at(0, soft ? 7 : 2.5), 0.8, 1800); label = "knocking from inside the rock"; }
    else if (kind === "breath") { room.split.audio(p, "breath", at(soft ? 6 : 0.7, 0.2), 0.7, 1600); label = "breathing just behind you"; }
    else if (kind === "chain") { room.split.audio(p, "chain", at(soft ? 12 : 7, 3), 0.6, 2600); label = "something dragging a chain"; }
    else {
      room.fx(p, "shock_tick", [round2(p.x), 1, round2(p.z)], 0.4, "flicker");
      room.split.audio(p, "footsteps", at(soft ? 9 : 4, 0), 1, 1200);
      label = "steps while your lamp stuttered";
    }
    met(p, kind);
    room.meta?.sight(p, "voice", label);
  }

  /** The once-ever moments: only when it is calm, at most one a run. The client plays them (fx/onceMoment). */
  private once(p: Player, s: S): void {
    const room = this.room, t = room.tick;
    if (t < s.nextOnce || !p.accountId || setPieceForFloor(room.floor)) return;
    const key = `${room.runId}:${p.id}`;
    if (this.hadOnce.has(key)) return;
    const id = dueOnce(p.meta.scares ?? emptyScareMemory(), runNo(p));
    if (!id) return;
    if (room.enemies.enemies?.some((e) => e.scope === "shared" && !e.removed && e.hp > 0 && Math.hypot(e.x - p.x, e.z - p.z) < ONCE_CLEAR_M)) { s.nextOnce = t + ticks(5000); return; }
    if (!this.may(p, "once")) { s.nextOnce = t + ticks(3000); return; }
    this.fired(p, "once");
    this.playOnce(p, id);
    // nothing else lands on top of it
    s.nextSmall = Math.max(s.nextSmall, t + ticks(30_000));
  }

  playOnce(p: Player, id: OnceId): void {
    const room = this.room;
    this.hadOnce.add(`${room.runId}:${p.id}`);
    memoryOf(p).once.push(id); save(p);
    room.fx(p, "once", [round2(p.x), 1, round2(p.z)], room.floor, id);
    room.meta?.sight(p, "entity", id === "double" ? "someone in your clothes, walking away" : id === "plate" ? "your own name on a memorial plate" : id === "lift" ? "the lift opening onto the lobby" : "the radio saying you were already up top");
  }

  private beckon(p: Player, s: S): void {
    const room = this.room, t = room.tick;
    if (t < s.nextBeckon) return;
    s.nextBeckon = t + ticks(SCARES.beckon.everyMs * softFactor(p.scarePref));
    if (p.lucidity >= SCARES.beckon.lucidityBelow) return;
    const mates = [...room.players.values()].filter((q) => q !== p && q.state === "alive");
    if (!mates.length || room.enemies.privateOf(p.id).some((e) => e instanceof Beckoner)) return;
    if (!this.may(p, "beckon")) { s.nextBeckon = t + ticks(4000); return; }
    if (this.spawnBeckoner(p, mates[Math.floor(Math.random() * mates.length)]!)) { met(p, "beckon"); this.fired(p, "beckon"); }
    else this.room.director?.pacing?.pass(p, "beckon");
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
      met(p, "hands");
      return;
    }
    if (t < s.nextHands) return;
    s.nextHands = t + ticks(SCARES.hands.everyMs * softFactor(p.scarePref));
    if (p.lucidity >= SCARES.hands.lucidityBelow) return;
    if (!this.may(p, "hands")) { s.nextHands = t + ticks(4000); return; }
    this.fired(p, "hands");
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
      if (!this.may(p, "stalker")) { s.nextStalk = t + ticks(4000); return; }
      this.fired(p, "stalker");
      s.nextStalk = t + ticks((SCARES.stalker.everyMs + SCARES.stalker.lastsMs) * softFactor(p.scarePref));
      s.stalk = { until: t + ticks(SCARES.stalker.lastsMs), trail: [], nextStep: 0, stillSince: 0, extra: false };
      room.meta?.sight(p, "voice", "footsteps that were following you");
      met(p, "stalker");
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
    if (!this.may(p, "room")) { s.nextRoom = t + ticks(4000); return; }
    if (this.openRoom(p, s)) this.fired(p, "room");
    else { this.room.director?.pacing?.pass(p, "room"); s.nextRoom = t + ticks(4000); } // no passage in sight behind them yet: try again shortly
  }

  private openRoom(p: Player, s: S): boolean {
    const [cx, cy] = worldToCell(p.x, p.z);
    const cell = pickChangedCell(this.room.level, cx, cy, [-Math.sin(p.yaw), -Math.cos(p.yaw)], (this.room.runSeed ^ Math.imul(this.room.tick, 2654435761)) >>> 0,
      (x, y) => this.room.lineClear(p.x, p.z, (x + 0.5) * CELL_SIZE, (y + 0.5) * CELL_SIZE, false));
    if (!cell) return false;
    s.room = { until: this.room.tick + ticks(SCARES.room.lastsMs), cx: cell[0], cy: cell[1] };
    this.room.meta?.sight(p, "room", "a passage that had caved in behind you");
    met(p, "room");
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

  /** True while phantom footsteps are following this miner. */
  stalking(p: Player): boolean { return !!this.st.get(p.id)?.stalk; }

  /** Reality Check is the verify verb: it ends the stalker and the changed passage for the checker. */
  onCheck(p: Player): void { const s = this.st.get(p.id); if (s) { s.stalk = null; s.room = null; s.grab = null; } }
}
