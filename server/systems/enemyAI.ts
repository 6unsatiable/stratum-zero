import { randomBytes } from "node:crypto";
import { strike } from "./lag";
import { RUSH_SPEED, StalkMind, ambushCells, hidingSpot, routeCells, seenByAny } from "./stalk";
import { hasLineOfSight,
  CELL_SIZE, TICK_MS, SCARES, ENEMY_STATS, FLINCH, FOREMAN, STRIKE_CONE_DEG, WINDUP_MS, flinchMs, foremanSpeed, foremanKnockDamage, ITEMS, LOOT_WEIGHTS, MAX_SHARED_ENEMIES, bfs, isWalkable, mulberry32, resolveCollision, rngShuffle, scaledCount, squadHpMult, tuningFor, type FloorTuning,
  SPRINT_SPEED, WALK_SPEED, LAMP_EATER, HOLLOW_MINER, lampShieldM, lampIsBright, APEX_DEFS, apexForFloor, worldToCell, type EnemyId, type Level, type SpawnArch, type Vec3,
  TESSELLATE, SCRIVENER, wave2Counts, TICK_HEAP, WEIGHT, SHADOWCASTER, SURVEYOR, wave3Picks, type Wave3Arch,
} from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { applyApex, applyEvolution, memoryOf, takeSpawnCtx, type SpawnCtx } from "./evolution";
import {
  ALPHA, ASHEN, CEIL, EMERGE_MS, FLANK, FLUENT, GAUNT, HOLD_STRIKE_MS, HOLLOW, HOWL, LAMPWISE, MATRON, MUT, NEUTRAL_MODS, PATIENT, SNIFF, capSpeed, findPeekSpot, flankBlockCells, gauntIsPrey,
  growlMs, howlTargets, isFlankFollower, lampAdapted, lurePoint, maskOf, pulseVictims, pupOffsets, type Mods,
} from "./mutations";
import { round2, type Player, type SnapshotEntity, type WorldItem } from "../rooms/state";
import { cellCenter, findPath, floodFrom, localRoute, pathFromField, type Blocked } from "./pathing";
import {
  DEG, gazeAngle, isLookingAt, isolationOf, litBy, loudestNoise, nearestOf, senseRange,
} from "./perception";

/**
 * Enemy simulation. Every archetype is a subclass of `Enemy`; `EnemyManager` owns the list, spawns floor tables,
 * ticks them and drops loot on death. Shared enemies are hittable and damage players; private ones (hallucinations)
 * live in the same list but are only ever serialized to their `ownerId` (see systems/splitReality.ts).
 */
/** No enemy lands a blow before it has been around (audible or visible) this long. */
export const FAIR_HEARD_MS = 1500;

export abstract class Enemy {
  x = 0; z = 0; yaw = 0;
  /** Fairness (Horror Pass): how long this enemy has existed, so it cannot land a blow before it could be heard or seen. */
  seenMs = 1500; // mid-floor arrivals (add, spawnForeman) reset this to 0
  hp: number;
  maxHp: number;
  radius = 0.5;
  staggerMs = 0;
  /** Last flinch duration applied (ms) and remaining flinch immunity. */
  flinchMs = 0;
  flinchImmuneMs = 0;
  /** Wind-up remaining (ms); lives on Enemy so takeDamage can cancel it. */
  atkWind = 0;
  anim = "idle";
  scope: "shared" | "private" = "shared";
  /** Player id that owns a private entity (never sent to anyone else). */
  ownerId = "";
  /** Marked for removal by the manager. */
  removed = false;
  /** Mini-boss variant (bigger, tougher Husk/Grinner). */
  boss = false;
  /** Proper name shown on the boss bar (a returning grudge); "" for everything else. */
  title = "";
  /** Player id of the last attacker (kill credit for run stats). */
  lastHitBy = "";
  /** Contagious hallucinations can jump to low-lucidity teammates. */
  contagious = false;
  /** Test hook: AI frozen in place. */
  inert = false;
  dmgScale = 1;
  /** Reality-check marks: player id -> tick of their last check against this entity. */
  readonly checks = new Map<string, number>();
  /** Teammates already infected by passive contagion. */
  readonly infected = new Set<string>();
  /** How wide a reality-check ray must pass to count as aimed at it. */
  checkRadius = 0.9;
  // ── evolution (P3): mutation indexes (shared/evolution MUTATIONS idx), elite flag, composed stat mods ──
  muts: number[] = [];
  elite: 0 | 1 | 2 = 0;
  mods: Mods = NEUTRAL_MODS;
  /** set once the evolution roll was applied (or deliberately skipped) so a spawn is never rolled twice */
  evolved = false;
  /** emerge window (ms): anim "emerge", no AI, no strikes (director spawns) */
  spawnMs = 0;
  /** howl windup remaining (cancelled by a flinch / stagger) */
  howlMs = 0;
  /** other readable tells (peek, growl) remaining */
  softTellMs = 0;
  /** short held animation (e.g. the 200 ms "attack" strike pose) */
  private animHold = ""; animHoldMs = 0;
  has(idx: number): boolean { return this.muts.length > 0 && this.muts.includes(idx); }
  /** the floor's apex (elite 2): Matron Static / Alpha Spiral */
  get isApex(): boolean { return this.elite === 2; }
  holdAnim(anim: string, ms: number): void { this.animHold = anim; this.animHoldMs = ms; }
  /** ms of tell / windup remaining for the client pose curve */
  get tellMs(): number { return Math.max(this.atkWind, this.howlMs, this.softTellMs, 0); }

  /** walking round a solid thing the grid does not know about (pillar, cart, safe): which way, and for how much longer */
  private dodgeMs = 0;
  private dodgeSide = 1;
  /** Move one step along the unit vector (ux, uz), sliding round whatever solid thing is in the way. */
  protected slide(room: GameRoom, ux: number, uz: number, step: number, dt: number, blocked?: (cx: number, cy: number) => boolean): void {
    const ox = this.x, oz = this.z;
    const go = (turn: number): [number, number] => {
      const c = Math.cos(turn), s = Math.sin(turn);
      return resolveCollision(room.level, ox + (ux * c - uz * s) * step, oz + (ux * s + uz * c) * step, Math.min(this.radius, WALK_RADIUS_MAX), blocked);
    };
    const moved = ([x, z]: [number, number]) => Math.hypot(x - ox, z - oz);
    this.dodgeMs = Math.max(0, this.dodgeMs - dt * 1000);
    let next = go(this.dodgeMs > 0 ? this.dodgeSide * DODGE_TURN : 0);
    // pressed against something: take whichever side has room, and stick with it long enough to get round
    if (this.dodgeMs <= 0 && (next[0] - ox) * ux + (next[1] - oz) * uz < step * 0.4) {
      const a = go(DODGE_TURN), b = go(-DODGE_TURN);
      this.dodgeSide = Math.abs(moved(a) - moved(b)) < step * 0.05 ? (Math.random() < 0.5 ? 1 : -1) : moved(a) > moved(b) ? 1 : -1;
      this.dodgeMs = DODGE_MS; next = this.dodgeSide > 0 ? a : b;
    } else if (this.dodgeMs > 0 && moved(next) < step * 0.25) this.dodgeSide = -this.dodgeSide;
    [this.x, this.z] = next;
  }

  constructor(readonly id: string, readonly archetype: EnemyId, hpScale = 1) {
    const s = ENEMY_STATS[archetype];
    this.hp = Number.isFinite(s.hp) ? s.hp * hpScale : s.hp;
    this.maxHp = this.hp;
  }
  get killable(): boolean { return Number.isFinite(this.maxHp) && this.maxHp > 0; }
  /** Weapon/melee damage. Returns true if the enemy died. */
  takeDamage(amount: number, fromX: number, fromZ: number, knockback: number, room: GameRoom): boolean {
    if (!this.killable) return false;
    this.hp -= amount;
    const fl = this.flinchImmuneMs <= 0 ? flinchMs(amount, this.maxHp) : 0;
    if (fl > 0 && this.hp > 0) { this.flinchMs = fl; this.staggerMs = Math.max(this.staggerMs, fl); this.atkWind = 0; this.howlMs = 0; this.softTellMs = 0; this.flinchImmuneMs = Math.max(FLINCH.immuneMs, this.mods.flinchImmuneMs); }
    if (knockback > 0) {
      const dx = this.x - fromX, dz = this.z - fromZ;
      const l = Math.hypot(dx, dz) || 1;
      [this.x, this.z] = resolveCollision(room.level, this.x + (dx / l) * knockback, this.z + (dz / l) * knockback, this.radius, room.blockFn);
    }
    return this.hp <= 0;
  }
  /** 0 unaware, 0.5 investigating, 1 hunting. Used for backstab detection. */
  alertLevel(): number { const m = (this as unknown as { mode?: string }).mode; return m === "hunt" ? 1 : m === "investigate" ? 0.5 : 0; }
  /** True if (x,z) is behind this enemy's facing. */
  isBehind(x: number, z: number): boolean {
    const dx = x - this.x, dz = z - this.z, l = Math.hypot(dx, dz) || 1;
    return (dx * -Math.sin(this.yaw) + dz * -Math.cos(this.yaw)) / l < -0.35;
  }
  stagger(ms: number): void { if (this.killable) this.staggerMs = Math.max(this.staggerMs, ms); }
  abstract update(room: GameRoom, dt: number): void;
  /** Takes up floor room: false while it hangs overhead, rides someone's back or lies folded against a wall. */
  get solid(): boolean { return true; }
  /** World point a reality check must aim at. */
  markPos(): [number, number] { return [this.x, this.z]; }
  protected decorate(_e: SnapshotEntity): void { /* subclass hook */ }
  toEntity(tick: number): SnapshotEntity {
    const e: SnapshotEntity = {
      id: this.id, archetype: this.archetype, scope: this.scope,
      pos: [round2(this.x), 0, round2(this.z)] as Vec3, yaw: round2(this.yaw),
      anim: this.animHoldMs > 0 ? this.animHold : this.anim, frame: Math.floor(tick / 3) % 1000,
    };
    if (this.muts.length) e.mu = maskOf(this.muts);
    if (this.elite) e.el = this.elite;
    const tl = this.tellMs;
    if (tl > 0) e.tl = Math.min(2000, Math.round(tl / 50) * 50);
    if (this.killable && this.scope === "shared") { e.hp = Math.max(0, Math.round(this.hp)); e.maxHp = Math.round(this.maxHp); }
    if (this.staggerMs > 0) e.staggered = true;
    if (this.boss) e.boss = true;
    if (this.title) e.nm = this.title;
    this.decorate(e);
    return e;
  }
}

// ───────────────────────────── Walker base (path following, wandering, melee) ─────────────────────────────
abstract class Walker extends Enemy {
  protected path: Array<[number, number]> = [];
  protected pathFailed = false;
  private repathMs = 0;
  private stuckMs = 0;
  /** after getting stuck, follow the cells one by one for a moment instead of cutting corners */
  private carefulMs = 0;
  /** points round a solid thing that sliding could not get past, and where the walker was when progress was last checked */
  private around: Array<[number, number]> = [];
  private mark: [number, number] = [0, 0];
  private markMs = 0;
  private goal: [number, number] | null = null;
  private restMs = 0;
  protected atkCd = 0;
  /** extra cells this walker must route around (flanker packs); null = none */
  protected extraBlock: Blocked | null = null;
  /** the shared hunting mind reads and steers the body through these (systems/stalk.ts) */
  get cooling(): number { return this.atkCd; }
  go(room: GameRoom, x: number, z: number, speed: number, dt: number): number { return this.walkTo(room, x, z, speed, dt); }
  /** true for walkers a Howler can wake */
  get canHear(): boolean { return false; }
  /** Wake toward a point (Howler call). Returns nothing; only huskies / hounds react. */
  summon(_x: number, _z: number): void { /* default: deaf */ }
  /** First `n` cells of the current path (flank leader preview). */
  pathCells(n: number): Array<[number, number]> { return this.path.slice(0, n); }

  protected resetPath(): void { this.path = []; this.repathMs = 0; this.around = []; }

  /** Speed after mutation + mutator multipliers (never raises a non-hound past sprint - 0.3). */
  protected spd(room: GameRoom, base: number, extra = 1): number {
    return capSpeed(this.archetype, base, this.mods.speedK * (room.mutatorFlags?.hunterSpeedMult ?? 1) * (this.archetype === "static_husk" ? room.epoch?.huskSpeedMult ?? 1 : 1) * extra);
  }

  private howled = false;
  private howlAt: [number, number] = [0, 0];
  private howlWho = "";
  /** Start the 1.2 s howl tell if this howler has not yet and the squad cooldown allows. */
  protected beginHowl(room: GameRoom, t: Player): boolean {
    if (this.howled || !this.has(MUT.HOWLER) || !room.enemies.howlReady(room.tick)) return false;
    this.howled = true; room.enemies.noteHowl(room.tick);
    this.howlMs = HOWL.windMs; this.howlAt = [t.x, t.z]; this.howlWho = t.id; this.atkWind = 0; this.anim = "howl";
    this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z)); this.resetPath();
    room.fxAll("static_shriek", [round2(this.x), 1.4, round2(this.z)], 0, "howl");
    return true;
  }
  /** Ticks an active howl. Returns true while howling (caller must not move or attack). */
  protected tickHowl(room: GameRoom, dt: number): boolean {
    if (this.howlMs <= 0) return false;
    this.howlMs -= dt * 1000; this.anim = "howl";
    if (this.howlMs > 0) return true;
    this.howlMs = 0;
    const cands = room.enemies.enemies.filter((w): w is Walker => w instanceof Walker && w !== this && w.scope === "shared" && !w.removed && w.canHear);
    for (const w of howlTargets(this, cands)) (w as Walker).summon(this.howlAt[0], this.howlAt[1]);
    const victim = room.players.get(this.howlWho);
    if (victim && victim.state === "alive") room.lucidity.drain(victim, HOWL.lucidity);
    room.fxAll("static_shriek", [round2(this.x), 1.4, round2(this.z)], 0, "howl_call");
    return true;
  }

  /** Move toward a world point along an A* path (throttled). Returns the remaining straight distance. */
  protected walkTo(room: GameRoom, gx: number, gz: number, speed: number, dt: number): number {
    const total = Math.hypot(gx - this.x, gz - this.z);
    if (total < 0.12) return total;
    let tx = gx, tz = gz;
    if (total < CELL_SIZE * 2.5 && room.lineClear(this.x, this.z, gx, gz, false)) {
      this.path = []; this.repathMs = 0; this.pathFailed = false;
    } else {
      this.repathMs -= dt * 1000;
      if (this.repathMs <= 0) {
        this.repathMs = 420 + Math.random() * 220;
        const [sx, sy] = worldToCell(this.x, this.z), [ex, ey] = worldToCell(gx, gz);
        this.path = findPath(room.level, sx, sy, ex, ey, this.extraBlock ? ((cx, cy) => room.blockFn(cx, cy) || this.extraBlock!(cx, cy)) : room.blockFn);
        this.pathFailed = this.path.length === 0;
        if (this.path.length > 1) this.path.shift();
      }
      while (this.path.length > 1) {
        const [wx, wz] = cellCenter(...this.path[0]!);
        if (Math.hypot(wx - this.x, wz - this.z) < 0.7) this.path.shift(); else break;
      }
      if (this.path.length === 0) return total;
      this.carefulMs = Math.max(0, this.carefulMs - dt * 1000);
      if (this.path.length > 1) {
        // head for the furthest waypoint it can walk straight to: it sweeps round corners instead of zigzagging cell to cell
        let i = 0;
        if (!this.extraBlock && this.carefulMs <= 0) while (i + 1 < Math.min(this.path.length, 6) && this.corridorClear(room, ...cellCenter(...this.path[i + 1]!))) i++;
        if (i < this.path.length - 1) [tx, tz] = cellCenter(...this.path[i]!);
      }
    }
    while (this.around.length && Math.hypot(this.around[0]![0] - this.x, this.around[0]![1] - this.z) < 0.3) this.around.shift();
    if (this.around.length) [tx, tz] = this.around[0]!;
    const dx = tx - this.x, dz = tz - this.z;
    const l = Math.hypot(dx, dz);
    if (l > 0.02) {
      const step = Math.min(l, speed * dt);
      const ox = this.x, oz = this.z, ux = dx / l, uz = dz / l;
      this.slide(room, ux, uz, step, dt, room.blockFn);
      // face the way it is really going; wedged, face where it means to go rather than twitching with every scrape
      const going = Math.hypot(this.x - ox, this.z - oz) >= step * 0.5;
      this.yaw = Math.atan2(-(going ? this.x - ox : ux), -(going ? this.z - oz : uz));
      if (Math.hypot(this.x - ox, this.z - oz) < step * 0.25) {
        this.stuckMs += dt * 1000;
        if (this.stuckMs > 500) { this.repathMs = 0; this.stuckMs = 0; this.carefulMs = 1500; }
      } else this.stuckMs = 0;
      // sliding back and forth in a pocket counts as moving, so also check real progress and plan a way round when there is none
      this.markMs += dt * 1000;
      if (this.markMs >= 1500) {
        if (!this.around.length && Math.hypot(this.x - this.mark[0], this.z - this.mark[1]) < speed * 0.6) {
          const [ax, az] = this.path.length ? cellCenter(...this.path[Math.min(2, this.path.length - 1)]!) : [gx, gz];
          this.around = localRoute(room.level, this.x, this.z, ax, az, Math.min(this.radius, WALK_RADIUS_MAX), room.blockFn);
        }
        this.mark = [this.x, this.z]; this.markMs = 0;
      }
    }
    return Math.hypot(gx - this.x, gz - this.z);
  }

  /** Nothing solid anywhere across the body's width between here and (gx, gz). */
  private corridorClear(room: GameRoom, gx: number, gz: number): boolean {
    const dx = gx - this.x, dz = gz - this.z, l = Math.hypot(dx, dz) || 1;
    const sx = (-dz / l) * (this.radius + 0.1), sz = (dx / l) * (this.radius + 0.1);
    return [-1, 0, 1].every((k) => room.lineClear(this.x + sx * k, this.z + sz * k, gx + sx * k, gz + sz * k, false));
  }

  // ── hunting a lost target: press on the way they were heading, stop and listen, try one more corner ──
  private heading: [number, number] = [0, 0];
  private seenAt: [number, number] | null = null;
  private spots: Array<[number, number]> = [];
  private lookMs = 0;
  private lookFrom = 0;
  /** Call every tick with the player it can see (or null) to remember which way they were going. */
  protected track(seen: Player | null): void {
    if (!seen) { this.seenAt = null; return; }
    if (this.seenAt) {
      const dx = seen.x - this.seenAt[0], dz = seen.z - this.seenAt[1];
      if (Math.hypot(dx, dz) > 0.05) { const l = Math.hypot(dx, dz); this.heading = [dx / l, dz / l]; }
    }
    this.seenAt = [seen.x, seen.z];
  }
  /** Plan the places to check around `from`: first further along the way they fled, then somewhere else close by. */
  protected beginSearch(room: GameRoom, from: [number, number]): void {
    const open = (x: number, z: number) => { const [cx, cy] = worldToCell(x, z); return isWalkable(room.level, cx, cy) && !room.blockFn(cx, cy); };
    this.spots = []; this.lookMs = SEARCH_LOOK_MS; this.lookFrom = this.yaw; this.resetPath();
    const [hx, hz] = this.heading;
    for (let d = 6; d >= 3 && !this.spots.length; d -= 1.5) if ((hx || hz) && open(from[0] + hx * d, from[1] + hz * d)) this.spots.push([from[0] + hx * d, from[1] + hz * d]);
    for (let i = 0; i < 12 && this.spots.length < 2; i++) {
      const a = Math.random() * Math.PI * 2, d = 3 + Math.random() * 4, x = from[0] + Math.cos(a) * d, z = from[1] + Math.sin(a) * d;
      if (open(x, z)) this.spots.push([x, z]);
    }
    this.heading = [0, 0];
  }
  /** One tick of the search. "look" = standing, sweeping its head side to side; "move" = going to the next spot; "done" = gave up. */
  protected searchStep(room: GameRoom, speed: number, dt: number): "look" | "move" | "done" {
    if (this.lookMs > 0) {
      this.lookMs -= dt * 1000;
      this.yaw = this.lookFrom + Math.sin((1 - this.lookMs / SEARCH_LOOK_MS) * Math.PI * 2) * 1.2;
      return "look";
    }
    const g = this.spots[0];
    if (!g) return "done";
    if (this.walkTo(room, g[0], g[1], speed, dt) < 1 || this.pathFailed) { this.spots.shift(); this.lookMs = SEARCH_LOOK_MS; this.lookFrom = this.yaw; this.resetPath(); }
    return "move";
  }

  private corneredMs = 0;
  /** Back off from (px, pz); with nowhere left to go it turns on them and holds still instead of running on the spot. */
  protected backAway(room: GameRoom, px: number, pz: number, far: number, speed: number, dt: number): boolean {
    const ox = this.x, oz = this.z, dx = ox - px, dz = oz - pz, l = Math.hypot(dx, dz) || 1;
    this.corneredMs = Math.max(0, this.corneredMs - dt * 1000);
    if (this.corneredMs > 0) { this.yaw = Math.atan2(dx, dz); this.anim = "idle"; return false; }
    this.walkTo(room, ox + (dx / l) * far, oz + (dz / l) * far, speed, dt);
    if (Math.hypot(this.x - ox, this.z - oz) >= speed * dt * 0.3) return true;
    this.yaw = Math.atan2(dx, dz); this.anim = "idle"; this.corneredMs = CORNERED_MS;
    return false;
  }

  /** Aimless patrol between random nearby cells with rests. */
  protected wander(room: GameRoom, speed: number, dt: number, rangeCells = 8): void {
    if (this.restMs > 0) { this.restMs -= dt * 1000; this.anim = "idle"; return; }
    if (!this.goal || this.pathFailed) {
      this.goal = null; this.pathFailed = false;
      const [cx, cy] = worldToCell(this.x, this.z);
      for (let i = 0; i < 14; i++) {
        const nx = cx + Math.round((Math.random() * 2 - 1) * rangeCells), ny = cy + Math.round((Math.random() * 2 - 1) * rangeCells);
        if (!isWalkable(room.level, nx, ny) || room.blockFn(nx, ny)) continue;
        this.goal = cellCenter(nx, ny);
        this.resetPath();
        break;
      }
      if (!this.goal) { this.restMs = 1000; return; }
    }
    this.anim = "walk";
    if (this.walkTo(room, this.goal[0], this.goal[1], speed, dt) < 0.9) { this.goal = null; this.restMs = 800 + Math.random() * 2200; }
  }

  protected stunned(): boolean {
    if (this.staggerMs <= 0) return false;
    this.anim = "stagger"; this.atkWind = 0; this.howlMs = 0; this.softTellMs = 0;
    return true;
  }

  /**
   * Wind-up melee against one target. Returns true while attacking (caller should not move).
   * `onHit` runs after damage lands.
   */
  protected melee(
    room: GameRoom, t: Player, dt: number,
    o: { reach: number; windMs: number; cdMs: number; dmg: number; knock: number; lucidity?: number; onHit?: (t: Player) => void },
  ): boolean {
    const dtMs = dt * 1000;
    this.atkCd = Math.max(0, this.atkCd - dtMs);
    const d = Math.hypot(t.x - this.x, t.z - this.z);
    if (this.atkWind > 0) {
      this.atkWind -= dtMs; this.anim = "attack_tell";
      if (this.atkWind > 120) this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z)); // locks on, then commits to the heading
      if (this.atkWind <= 0) {
        this.atkCd = o.cdMs; this.anim = "attack"; this.holdAnim("attack", HOLD_STRIKE_MS);
        const [fx, fz] = [-Math.sin(this.yaw), -Math.cos(this.yaw)];
        const dd = Math.hypot(t.x - this.x, t.z - this.z);
        const inCone = dd < 0.7 || ((t.x - this.x) * fx + (t.z - this.z) * fz) / dd >= Math.cos(STRIKE_CONE_DEG * DEG);
        if (t.state === "alive" && dd <= o.reach + 0.55 && inCone && room.lineClear(this.x, this.z, t.x, t.z, false)) {
          strike(room, this, t, o.reach + 0.55, () => {
            room.damagePlayer(t, o.dmg * this.dmgScale * (room.director.graceDamageScale?.() ?? 1), this.x, this.z, o.knock);
            if (o.lucidity) room.lucidity.drain(t, o.lucidity);
            o.onHit?.(t);
          });
        }
      }
      return true;
    }
    if (this.atkCd <= 0 && d <= o.reach && t.state === "alive" && this.seenMs + (WINDUP_MS[this.archetype] ?? o.windMs) >= FAIR_HEARD_MS) { this.atkWind = WINDUP_MS[this.archetype] ?? o.windMs; this.anim = "attack_tell"; return true; }
    return false;
  }
}

const LUNGE_SPEED = 5.2;
const LAMP_EDGE_M = 1.5, GRIN_REACH_M = 2.2, CORNERED_MS = 900;
/** Room a miner's own body takes: a monster stops against it instead of standing inside them (which spun it on the spot and hid it in the lens). */
/** squat thing: any closer and it is under the bottom of the screen */
const LAMP_EATER_STAND_M = 1.9;
const BOSS_STAND_M = 0.75;
const MINER_RADIUS = 0.45, SHOVE_M = 0.3, CROWD_M = 0.06;
/** Widest body used for walking: a table or cart in the middle of a 4 m cell leaves 1.42 m on each side, so anything wider wedged there for good. */
const WALK_RADIUS_MAX = 0.65;
const DODGE_TURN = 1.35, DODGE_MS = 450;
const SEARCH_LOOK_MS = 1300, SEARCH_MAX_MS = 9000;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

// ───────────────────────────── Private hallucinations ─────────────────────────────
export abstract class Hallucination extends Walker {
  protected lifeMs: number;
  constructor(id: string, arch: EnemyId, ownerId: string, lifeMs: number, hpScale = 1) {
    super(id, arch, hpScale);
    this.scope = "private"; this.ownerId = ownerId; this.lifeMs = lifeMs;
  }
  protected owner(room: GameRoom): Player | null {
    const o = room.players.get(this.ownerId);
    return o && o.state === "alive" ? o : null;
  }
  /** Remove with a chalk-dust pop shown only to the owner. */
  fade(room: GameRoom, loud = false): void {
    if (this.removed) return;
    this.removed = true;
    const o = room.players.get(this.ownerId);
    if (o) room.fx(o, loud ? "shatter" : "dust_pop", [round2(this.x), 1.2, round2(this.z)]);
  }
  /** Returns the owner while the hallucination is still alive; handles expiry. */
  protected tickLife(room: GameRoom, dt: number): Player | null {
    const o = this.owner(room);
    this.lifeMs -= dt * 1000;
    if (!o || this.lifeMs <= 0) { this.fade(room); return null; }
    return o;
  }
}

/** A copy of a living teammate that only one player sees: it waits, lets you come close, then walks on, away from the real one. Never attacks. */
export class Beckoner extends Hallucination {
  private goalAway: [number, number] | null = null;
  constructor(id: string, ownerId: string, readonly mateId: string, x: number, z: number) {
    super(id, "mimic", ownerId, SCARES.beckon.lifeMs);
    this.x = x; this.z = z; this.radius = 0.4;
  }
  override update(room: GameRoom, dt: number): void {
    const o = this.tickLife(room, dt);
    if (!o) return;
    const mate = room.players.get(this.mateId);
    if (!mate || mate.state !== "alive" || o.lucidity >= 70 || (mate !== o && Math.hypot(o.x - mate.x, o.z - mate.z) <= SCARES.beckon.mateDispelM)) { this.fade(room); return; }
    const d = Math.hypot(o.x - this.x, o.z - this.z);
    if (!this.goalAway && d < SCARES.beckon.leaveRangeM) {
      // pick somewhere further from both the owner and the real mate
      const [cx, cy] = worldToCell(this.x, this.z);
      let best = -1;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        if (!isWalkable(room.level, cx + dx, cy + dy)) continue;
        const [wx, wz] = cellCenter(cx + dx, cy + dy);
        const score = Math.hypot(wx - o.x, wz - o.z) + Math.hypot(wx - mate.x, wz - mate.z);
        if (score > best) { best = score; this.goalAway = [wx, wz]; }
      }
    }
    if (this.goalAway) {
      if (this.walkTo(room, this.goalAway[0], this.goalAway[1], 3, dt) < 0.8) this.goalAway = null;
      this.anim = "walk";
    } else { this.anim = "idle"; this.yaw = Math.atan2(-(o.x - this.x), -(o.z - this.z)); }
  }
  protected override decorate(e: SnapshotEntity): void { e.disguise = this.mateId; }
}

/** Shadow Person: shared (real, 60hp) or private. Staring with the lamp on builds anger; then it lunges. */
export class ShadowTall extends Hallucination {
  anger = 0;
  private mode: "stalk" | "lunge" | "retreat" = "stalk";
  private modeMs = 0;
  private passBy: [number, number] | null = null;
  /** the rooted wind-up before a lunge */
  private rearMs = 0;
  // gaunt (shared only): lurk -> stalk -> tell -> lunge -> retreat
  private gState: "lurk" | "stalk" | "tell" | "lunge" | "retreat" = "lurk";
  private gMs = 0;
  private gTarget = "";

  constructor(id: string, scope: "shared" | "private", ownerId = "", hpScale = 1) {
    super(id, "shadow_tall", ownerId, scope === "private" ? rnd(34_000, 50_000) : Infinity, hpScale);
    this.scope = scope; this.radius = 0.45; this.checkRadius = 0.8;
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    let targets: Player[];
    if (this.scope === "private") {
      const o = this.tickLife(room, dt);
      if (!o) return;
      targets = [o];
    } else targets = room.enemies.alive;
    if (this.stunned()) {
      if (this.gState === "tell" || this.gState === "lunge") { this.gState = "retreat"; this.gMs = 2500; }
      if (this.mode === "lunge") { this.mode = "stalk"; this.anger = 0.4; this.rearMs = 0; this.softTellMs = 0; }
      return;
    }
    if (this.scope === "shared" && this.has(MUT.GAUNT)) { this.updateGaunt(room, dtMs, targets); return; }
    const t = nearestOf(targets, this.x, this.z);
    if (!t) { this.anim = "idle"; return; }
    const d = Math.hypot(t.x - this.x, t.z - this.z);

    // Anger: a watcher with a lit headlamp makes it furious; darkness calms it.
    let stared = false;
    for (const p of targets) if (p.headlamp && isLookingAt(room, p, this.x, this.z, 25, 24)) { stared = true; break; }
    if (this.mode === "stalk") {
      if (stared) this.anger = Math.min(1, this.anger + dt / 2.5);
      else this.anger = Math.max(0, this.anger - dt / (t.headlamp ? 6 : 1.8));
      if (this.anger >= 1) {
        // Scares Off: a hallucination gives up instead of lunging (real shadows are monsters and behave as ever)
        if (this.scope === "private" && t.scarePref >= 2) { this.fade(room); return; }
        this.mode = "lunge"; this.modeMs = 3200; this.resetPath();
        this.rearMs = this.softTellMs = WINDUP_MS.shadow_tall!;
        const at: Vec3 = [round2(this.x), 1.6, round2(this.z)];
        if (this.scope === "private") room.fx(t, "static_shriek", at, 0, "tell"); else room.fxAll("static_shriek", at, 0, "tell");
      }
    }

    if (this.mode === "lunge") {
      if (this.rearMs > 0) { // it draws itself up first: putting the lamp out in time calls it off
        this.rearMs -= dtMs; this.softTellMs = Math.max(0, this.rearMs); this.anim = "attack_tell";
        this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z));
        if (!t.headlamp) { this.mode = "stalk"; this.anger = 0.5; this.rearMs = 0; this.softTellMs = 0; }
        return;
      }
      this.modeMs -= dtMs;
      this.walkTo(room, t.x, t.z, LUNGE_SPEED, dt);
      this.anim = "lunge";
      if (Math.hypot(t.x - this.x, t.z - this.z) < this.radius + 0.9 && room.lineClear(this.x, this.z, t.x, t.z, false)) { this.anim = "attack"; this.holdAnim("attack", HOLD_STRIKE_MS); this.strike(room, t); return; }
      if (this.modeMs <= 0) { this.mode = "stalk"; this.anger = 0.3; }
      return;
    }
    if (this.mode === "retreat") {
      this.modeMs -= dtMs;
      const dx = this.x - t.x, dz = this.z - t.z, l = Math.hypot(dx, dz) || 1;
      this.walkTo(room, this.x + (dx / l) * 6, this.z + (dz / l) * 6, 3.0, dt);
      this.anim = "walk";
      if (this.modeMs <= 0) this.mode = "stalk";
      return;
    }

    // stalk: lamp off -> it drifts past without interest; lamp on -> it closes to ~4m and looms.
    const lampsOn = targets.some((p) => p.headlamp);
    if (!lampsOn && this.anger < 0.2) {
      if (!this.passBy || Math.hypot(this.passBy[0] - this.x, this.passBy[1] - this.z) < 1) this.passBy = this.farGoal(room, t);
      this.walkTo(room, this.passBy[0], this.passBy[1], ENEMY_STATS.shadow_tall.speed, dt);
      this.anim = "stalk";
      return;
    }
    this.passBy = null;
    this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z));
    if (d > 4.2 && !seenByAny(room, this.x, this.z)) {
      this.walkTo(room, t.x, t.z, WALK_SPEED * 1.15, dt);
      this.anim = "walk";
    } else if (d > 4.2 && !stared) {
      const speed = ENEMY_STATS.shadow_tall.speed + (LUNGE_SPEED - ENEMY_STATS.shadow_tall.speed) * this.anger * this.anger;
      this.walkTo(room, t.x, t.z, speed, dt);
      this.anim = "walk";
    } else this.anim = this.anger > 0.5 ? "twitch" : "idle";
  }

  /**
   * Gaunt: tall, thin and fast, but it only hunts a player whose lamp is OFF or who is crouched. Anyone standing in their own lamplight is
   * ignored (it lurks and keeps its distance). Closing within 7 m it leans in for a 1.2 s tell, then lunges (speed capped under sprint).
   * Relighting the lamp and standing up during the tell or lunge breaks it off. Light zones drive it away.
   */
  private updateGaunt(room: GameRoom, dtMs: number, alive: Player[]): void {
    if (!alive.length) { this.anim = "idle"; return; }
    const dt = dtMs / 1000;
    const near = nearestOf(alive, this.x, this.z)!;
    const nd = Math.hypot(near.x - this.x, near.z - this.z);
    if (litBy(room, this.x, this.z, 1) && this.gState !== "retreat") { this.gState = "retreat"; this.gMs = 3000; this.softTellMs = 0; }
    const away = (speed: number) => { const dx = this.x - near.x, dz = this.z - near.z, l = Math.hypot(dx, dz) || 1; this.walkTo(room, this.x + (dx / l) * 6, this.z + (dz / l) * 6, speed, dt); };
    const sp = (b: number) => capSpeed(this.archetype, b, this.mods.speedK * (room.mutatorFlags?.hunterSpeedMult ?? 1));
    const tgt = this.gTarget ? alive.find((p) => p.id === this.gTarget) : undefined;
    switch (this.gState) {
      case "retreat":
        this.gMs -= dtMs; this.anim = "walk"; away(sp(3.0));
        if (this.gMs <= 0) this.gState = "lurk";
        return;
      case "tell":
        if (!tgt || tgt.state !== "alive" || !gauntIsPrey(tgt)) { this.gState = "lurk"; this.softTellMs = 0; return; } // lamp back on / standing up: it loses interest
        this.gMs -= dtMs; this.softTellMs = Math.max(0, this.gMs); this.anim = "tell"; this.yaw = Math.atan2(-(tgt.x - this.x), -(tgt.z - this.z));
        if (this.gMs <= 0) { this.gState = "lunge"; this.gMs = GAUNT.lungeMs; this.softTellMs = 0; this.resetPath(); }
        return;
      case "lunge":
        if (!tgt || tgt.state !== "alive") { this.gState = "retreat"; this.gMs = 2500; return; }
        if (!gauntIsPrey(tgt)) { this.gState = "retreat"; this.gMs = 2500; return; }
        this.gMs -= dtMs; this.anim = "lunge"; this.walkTo(room, tgt.x, tgt.z, sp(GAUNT.lungeSpeed), dt);
        if (this.seenMs >= FAIR_HEARD_MS && Math.hypot(tgt.x - this.x, tgt.z - this.z) < this.radius + 0.9 && room.lineClear(this.x, this.z, tgt.x, tgt.z, false)) {
          room.damagePlayer(tgt, ENEMY_STATS.shadow_tall.dmg * this.dmgScale, this.x, this.z, 1.4);
          room.lucidity.drain(tgt, 6);
          this.gState = "retreat"; this.gMs = GAUNT.retreatMs; this.anim = "attack"; this.holdAnim("attack", HOLD_STRIKE_MS);
        } else if (this.gMs <= 0) { this.gState = "lurk"; }
        return;
      case "stalk": {
        const prey = nearestOf(alive.filter((p) => gauntIsPrey(p) && Math.hypot(p.x - this.x, p.z - this.z) <= GAUNT.senseM), this.x, this.z);
        if (!prey) { this.gState = "lurk"; return; }
        if (Math.hypot(prey.x - this.x, prey.z - this.z) <= GAUNT.engageM && room.lineClear(this.x, this.z, prey.x, prey.z, false)) {
          this.gState = "tell"; this.gTarget = prey.id; this.gMs = GAUNT.tellMs; this.softTellMs = GAUNT.tellMs; this.resetPath();
          return;
        }
        this.anim = "stalk"; this.walkTo(room, prey.x, prey.z, sp(ENEMY_STATS.shadow_tall.speed), dt);
        return;
      }
      default: {
        const prey = alive.some((p) => gauntIsPrey(p) && Math.hypot(p.x - this.x, p.z - this.z) <= GAUNT.senseM);
        if (prey) { this.gState = "stalk"; return; }
        if (nd < GAUNT.lurkKeepM) { this.anim = "walk"; away(sp(1.6)); }
        else { this.anim = "lurk"; this.yaw = Math.atan2(-(near.x - this.x), -(near.z - this.z)); }
      }
    }
  }

  private farGoal(room: GameRoom, t: Player): [number, number] {
    const f = floodFrom(room.level, ...worldToCell(this.x, this.z), room.blockFn);
    let best: [number, number] | null = null, bs = -1;
    for (let i = 0; i < 10; i++) {
      const idx = Math.floor(Math.random() * f.dist.length);
      const dist = f.dist[idx] ?? -1;
      if (dist < 4 || dist > 10) continue;
      const [cx, cz] = cellCenter(idx % room.level.w, (idx / room.level.w) | 0);
      const s = Math.hypot(cx - t.x, cz - t.z) + Math.random() * 3;
      if (s > bs) { bs = s; best = [cx, cz]; }
    }
    return best ?? [this.x, this.z];
  }

  private strike(room: GameRoom, t: Player): void {
    if (this.scope === "private") {
      room.lucidity.drain(t, 18);
      room.fx(t, "hurt", [round2(t.x), 1, round2(t.z)], 0, "phantom");
      room.split.audio(t, "static", [0, 1.4, 0], 1, 900);
      t.blurMs = Math.max(t.blurMs, 1200);
      this.fade(room, true);
      return;
    }
    strike(room, this, t, this.radius + 0.9, () => {
      room.damagePlayer(t, ENEMY_STATS.shadow_tall.dmg * this.dmgScale, this.x, this.z, 1.4);
      room.lucidity.drain(t, 6);
    });
    this.anger = 0; this.mode = "retreat"; this.modeMs = 5000;
  }

  protected override decorate(e: SnapshotEntity): void {
    e.alert = this.has(MUT.GAUNT) ? (this.gState === "lunge" ? 1 : this.gState === "tell" ? 0.6 : 0) : round2(this.mode === "lunge" ? 1 : this.anger);
  }
}

/** Wall Watcher: immobile private mass of eyes. Drain is applied by systems/lucidity.ts while its cone has LOS. */
export class EyeCluster extends Hallucination {
  constructor(id: string, ownerId: string, x: number, z: number, yaw: number) {
    super(id, "eye_cluster", ownerId, rnd(26_000, 42_000));
    this.x = x; this.z = z; this.yaw = yaw; this.contagious = true; this.checkRadius = 1.5; this.anim = "stare";
  }
  /** True if (px,pz) is inside the cluster's 10m vision cone (half-angle 55deg). */
  sees(px: number, pz: number): boolean {
    const dx = px - this.x, dz = pz - this.z;
    const d = Math.hypot(dx, dz);
    if (d > 10 || d < 0.3) return d < 0.3;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    return (dx * fx + dz * fz) / d >= Math.cos(55 * DEG);
  }
  override update(room: GameRoom, dt: number): void {
    const o = this.tickLife(room, dt);
    if (!o) return;
    // Slowly "turns" its stare toward the owner so hiding behind a corner is a real choice.
    const want = Math.atan2(-(o.x - this.x), -(o.z - this.z));
    let diff = want - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += Math.max(-0.35 * dt, Math.min(0.35 * dt, diff));
  }
}

const WHISPER_RADIUS = 9;
/** Tunnel Whisperer: invisible except chalk scratches; keep moving or it locks on and ambushes. */
export class Whisperer extends Hallucination {
  lock = 0;
  needNow = 4;
  strikeMs = 0;
  private told = false;
  private whisperMs = 600;
  private moveGrace = 0;
  constructor(id: string, ownerId: string, x: number, z: number) {
    super(id, "whisperer", ownerId, 18_000);
    this.x = x; this.z = z; this.contagious = true; this.checkRadius = 2.2; this.radius = 0.3;
  }
  override update(room: GameRoom, dt: number): void {
    const o = this.tickLife(room, dt);
    if (!o) return;
    const d = Math.hypot(o.x - this.x, o.z - this.z);
    this.moveGrace = o.moving ? 300 : Math.max(0, this.moveGrace - dt * 1000);
    const still = this.moveGrace <= 0;
    // Shadow the owner at 3-5m, pacing around them.
    if (d > 4.6) { this.walkTo(room, o.x, o.z, still ? 2.6 : 4.2, dt); this.anim = "chase"; } else this.anim = "lurk";

    // Standing still inside its radius locks on. Pocket watch stretches the lock-on window.
    const watch = room.tick < o.watchUntilTick;
    const need = watch ? 7 : 4;
    if (d <= WHISPER_RADIUS && still) this.lock = Math.min(need, this.lock + dt);
    else this.lock = Math.max(0, this.lock - dt * 1.5);

    this.needNow = need;
    const urgent = this.lock / need;
    const stage = this.strikeMs > 0 ? 4 : urgent >= 0.8 ? 3 : urgent >= 0.5 ? 2 : urgent >= 0.25 ? 1 : 0;
    // Readable rule, owner-only: the first time it starts to lock on, tell them how to break it.
    if (stage >= 2 && !this.told) { this.told = true; room.notice(o, "It is listening. Keep moving."); }
    if (stage === 0) this.told = this.told && this.lock > 0;

    this.whisperMs -= dt * 1000;
    if (this.whisperMs <= 0 && this.strikeMs <= 0) {
      this.whisperMs = rnd(1800, 3200) * (1 - 0.6 * urgent);
      const ox = round2(this.x - o.x), oz = round2(this.z - o.z);
      // directional approach: it gets louder, lower and closer as it locks on
      room.split.audio(o, "whisper", [ox, 0.6, oz], round2(1.15 - 0.35 * urgent), 1600);
      if (stage >= 1) room.split.audio(o, "scratch", [round2(ox * 0.6), 1.0, round2(oz * 0.6)], rnd(0.9, 1.2), 900);
      // chalk marks sweep from the whisperer toward the owner as the lock rises
      if (stage >= 1) {
        const k = 0.15 + 0.7 * urgent;
        room.fx(o, "chalk_note", [round2(this.x + (o.x - this.x) * k), 1.1, round2(this.z + (o.z - this.z) * k)], stage);
      }
    }
    // Scares Off: same window and same price, told by a closing whisper instead of a shriek and blur
    const quiet = o.scarePref >= 2;
    if (this.strikeMs <= 0 && this.lock >= need) {
      this.strikeMs = 700;
      if (!quiet) room.fx(o, "static_shriek", [round2(this.x), 1.4, round2(this.z)], 0, "tell");
      room.split.audio(o, quiet ? "whisper" : "static", [round2(this.x - o.x), 1.2, round2(this.z - o.z)], 0.8, 700);
    }
    if (this.strikeMs > 0) {
      // telegraphed, avoidable ambush: any movement during the 700 ms window cancels it
      this.strikeMs -= dt * 1000; this.anim = "attack_tell";
      if (o.moving) { this.strikeMs = 0; this.lock = need * 0.4; this.anim = "lurk"; room.split.audio(o, "whisper", [round2(this.x - o.x), 0.6, round2(this.z - o.z)], 0.6, 900); }
      else if (this.strikeMs <= 0) {
        room.lucidity.drain(o, 14);
        if (quiet) room.split.audio(o, "breath", [0, 1.4, 0.8], 0.8, 1100);
        else {
          room.fx(o, "static_shriek", [round2(o.x), 1.4, round2(o.z)], 0, "ambush");
          room.split.audio(o, "static", [0, 1.6, 0], 1, 1100);
          o.blurMs = Math.max(o.blurMs, 1500);
        }
        this.fade(room, !quiet);
      }
    }
  }
  protected override decorate(e: SnapshotEntity): void {
    e.alert = this.strikeMs > 0 ? 1 : round2(Math.min(0.95, this.lock / this.needNow));
  }
}

// ───────────────────────────── Shared monsters ─────────────────────────────
type HuskMode = "wander" | "hunt" | "investigate" | "search" | "recoil";

/** Static Husk: slow relentless stalker. Flares stagger it for 3s. */
export class StaticHusk extends Walker {
  private mode: HuskMode = "wander";
  private target: Player | null = null;
  private lastSeen: [number, number] = [0, 0];
  private modeMs = 0;
  private noiseTick = 0;
  private zoneCd = 0;
  /** lampwise: lamp recoils suffered this floor; apex: static pulse timers */
  private litRecoils = 0;
  private pulseMs = 0;
  private pulseCd = MATRON.pulseCdMs * 0.4;
  private lampDetourOffMs = 0;
  readonly mind = new StalkMind();
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "static_husk", hpScale); this.radius = 0.55; this.dmgScale = dmgScale; }
  override get canHear(): boolean { return true; }
  override summon(x: number, z: number): void {
    if (this.mode === "hunt" || this.mode === "recoil") return;
    this.mode = "investigate"; this.lastSeen = [x, z]; this.modeMs = 7000; this.mind.reset(); this.resetPath();
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    this.zoneCd = Math.max(0, this.zoneCd - dtMs);
    const lit = litBy(room, this.x, this.z, 0.5);
    this.pulseCd = Math.max(0, this.pulseCd - dtMs); this.lampDetourOffMs = Math.max(0, this.lampDetourOffMs - dtMs);
    if (lit && this.zoneCd <= 0) {
      if (this.has(MUT.LAMPWISE) && lampAdapted(this.litRecoils)) {
        // lampwise: it has learned the light. It still flinches (capped) but no longer backs off, and routes around lit cells.
        this.stagger(LAMPWISE.staggerCapMs); this.zoneCd = 8000;
      } else {
        this.litRecoils++;
        this.stagger(this.boss ? 1400 : 3000); this.zoneCd = 8000; this.mode = "recoil"; this.modeMs = 3000 + 2200;
        this.lastSeen = [lit.x, lit.z]; this.resetPath();
      }
    }
    if (this.stunned()) { if (this.pulseMs > 0) { this.pulseMs = 0; this.pulseCd = Math.max(this.pulseCd, MATRON.pulseCdMs * 0.5); } return; }
    if (this.tickHowl(room, dt)) return;
    this.lampRoute(room);

    const players = room.enemies.alive;
    const seen = this.spotTarget(room, players, 15);
    this.track(seen);
    if (seen && this.mode !== "recoil") {
      this.target = seen; this.lastSeen = [seen.x, seen.z]; this.modeMs = 5000;
      if (this.mode !== "hunt") { this.mode = "hunt"; this.resetPath(); }
      if (this.has(MUT.HOWLER) && this.beginHowl(room, seen)) return;
    }
    const n = loudestNoise(room, this.x, this.z, this.noiseTick, 1);
    if (n) {
      this.noiseTick = n.tick;
      if (this.mode !== "hunt" && this.mode !== "recoil") { if (this.mode !== "investigate") room.fxAll("heard", [round2(this.x), 1.6, round2(this.z)], 0.5); this.mode = "investigate"; this.lastSeen = [n.x, n.z]; this.modeMs = 7000; this.resetPath(); }
    }

    // bosses and the apex meet you head on; the rest stalk (a lamp recoil interrupts that)
    let pace = 1;
    if (this.mode === "recoil") this.mind.reset();
    else if (!this.boss && !this.isApex) {
      const s = this.mind.step(room, this, seen, dt);
      if (s === "handled") { this.mode = "wander"; return; }
      if (s === "rush") {
        const t = this.mind.target!;
        this.mode = "hunt"; this.target = t; this.modeMs = 5000; if (seen) this.lastSeen = [seen.x, seen.z];
        pace = RUSH_SPEED / ENEMY_STATS.static_husk.speed;
      }
    }

    switch (this.mode) {
      case "recoil": {
        this.modeMs -= dtMs;
        const dx = this.x - this.lastSeen[0], dz = this.z - this.lastSeen[1], l = Math.hypot(dx, dz) || 1;
        if (this.modeMs < 2200) { this.walkTo(room, this.x + (dx / l) * 5, this.z + (dz / l) * 5, 2.0, dt); this.anim = "walk"; }
        if (this.modeMs <= 0) this.mode = "wander";
        return;
      }
      case "hunt": {
        const t = this.target;
        if (!t || t.state !== "alive") { this.mode = "search"; this.modeMs = SEARCH_MAX_MS; this.beginSearch(room, this.lastSeen); return; }
        if (!seen) { this.modeMs -= dtMs; if (this.modeMs <= 0) { this.mode = "search"; this.modeMs = SEARCH_MAX_MS; this.beginSearch(room, this.lastSeen); return; } }
        const [gx, gz] = seen ? [t.x, t.z] : this.lastSeen;
        if (this.isApex && this.tickPulse(room, dtMs, seen ? t : null)) return;
        if (this.melee(room, t, dt, { reach: this.radius + 0.9, windMs: 450, cdMs: 1800, dmg: ENEMY_STATS.static_husk.dmg, knock: 1.8, lucidity: 3 })) return;
        this.anim = "walk";
        this.walkTo(room, gx, gz, this.spd(room, ENEMY_STATS.static_husk.speed, pace), dt);
        return;
      }
      case "investigate": {
        this.modeMs -= dtMs; this.anim = "walk";
        if (this.walkTo(room, this.lastSeen[0], this.lastSeen[1], this.spd(room, ENEMY_STATS.static_husk.speed * 0.85), dt) < 1.2 || this.modeMs <= 0 || this.pathFailed) { this.mode = "search"; this.modeMs = SEARCH_MAX_MS; this.beginSearch(room, this.lastSeen); }
        return;
      }
      case "search": {
        this.modeMs -= dtMs;
        const step = this.searchStep(room, this.spd(room, ENEMY_STATS.static_husk.speed * 0.65), dt);
        this.anim = step === "move" ? "stalk" : "idle";
        if (this.modeMs <= 0 || step === "done") this.mode = "wander";
        return;
      }
      default: this.wander(room, this.spd(room, 1.4), dt, 7);
    }
  }

  /** Lampwise, once adapted: path around lit cells (falls back to a direct route for 2.5 s when the route is blocked by light). */
  private lampRoute(room: GameRoom): void {
    if (!this.has(MUT.LAMPWISE) || !lampAdapted(this.litRecoils)) return;
    if (this.extraBlock && this.pathFailed) { this.extraBlock = null; this.lampDetourOffMs = 2500; this.resetPath(); return; }
    if (!this.extraBlock && this.lampDetourOffMs <= 0 && room.zones.length) { this.extraBlock = (cx, cy) => !!litBy(room, (cx + 0.5) * CELL_SIZE, (cy + 0.5) * CELL_SIZE, 0.3); this.resetPath(); }
    else if (this.extraBlock && !room.zones.length) { this.extraBlock = null; this.resetPath(); }
  }

  /**
   * Apex Matron Static: a telegraphed static pulse. 1.6 s head-back pose + shriek (cancelled by a flinch), then everyone within 9 m
   * in line of sight loses lucidity and gets their vision blurred. Never touches hp; breaking line of sight or backing off avoids it.
   * Returns true while it is winding up (caller must not move or attack).
   */
  private tickPulse(room: GameRoom, dtMs: number, t: Player | null): boolean {
    if (this.pulseMs > 0) {
      if (this.softTellMs <= 0) { this.pulseMs = 0; this.pulseCd = MATRON.pulseCdMs * 0.5; return false; } // flinch cancelled it
      this.pulseMs -= dtMs; this.softTellMs = Math.max(0, this.pulseMs); this.anim = "howl";
      if (this.pulseMs > 0) return true;
      this.pulseMs = 0; this.softTellMs = 0; this.pulseCd = MATRON.pulseCdMs;
      for (const p of pulseVictims(this, room.enemies.alive, (q) => room.lineClear(this.x, this.z, q.x, q.z, false))) {
        room.lucidity.drain(p, MATRON.lucidity); p.blurMs = Math.max(p.blurMs, MATRON.blurMs);
        room.fx(p, "static_shriek", [round2(this.x), 1.4, round2(this.z)], 0, "pulse"); // the full-screen burst only for those it actually reached
      }
      room.fxAll("heard", [round2(this.x), 1.4, round2(this.z)], 0.5, "pulse");
      return true;
    }
    if (!t || this.pulseCd > 0 || Math.hypot(t.x - this.x, t.z - this.z) > MATRON.triggerM) return false;
    this.pulseMs = MATRON.tellMs; this.softTellMs = MATRON.tellMs; this.atkWind = 0; this.anim = "howl";
    this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z)); this.resetPath();
    room.fxAll("static_shriek", [round2(this.x), 1.4, round2(this.z)], 0, "pulse_tell");
    return true;
  }

  private spotTarget(room: GameRoom, players: Player[], base: number): Player | null {
    let best: Player | null = null, bd = Infinity;
    for (const p of players) {
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d > senseRange(base, p) || d >= bd) continue;
      if (!room.lineClear(this.x, this.z, p.x, p.z, false)) continue;
      bd = d; best = p;
    }
    return best;
  }
  protected override decorate(e: SnapshotEntity): void { e.alert = this.mode === "hunt" ? 1 : this.mode === "investigate" ? 0.5 : 0; }
}

/** Doppelganger: wears a teammate's face, shadows the squad and strikes whoever wanders off alone. */
export class Mimic extends Walker {
  disguise: string | null = null;
  private victimId = "";
  private spider = false;
  private noiseTick = 0;
  // patient mutation: isolation hold timer, peek sequence state
  private isoHoldMs = 0;
  private peeked = false;
  private peekCdMs = 0;
  private peekSpot: [number, number] | null = null;
  private peekWalkMs = 0;
  private peekSearched = false;
  // ceilingborn: crawl -> hold (1.2 s skitter tell) -> drop (350 ms) -> done (normal spider hunt); fluent: lure cooldown
  ceil: "none" | "crawl" | "hold" | "drop" | "done" = "none";
  private ceilMs = 0;
  private skitterMs = 0;
  private fluentCd = 3000;
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "mimic", hpScale); this.radius = 0.45; this.dmgScale = dmgScale; }

  private resetPatience(): void { this.isoHoldMs = 0; this.peeked = false; this.peekSpot = null; this.peekWalkMs = 0; this.peekSearched = false; this.softTellMs = 0; }

  /** Hold ~14 m from the victim, silent and slow; a friend keeping its distance. */
  private loiter(room: GameRoom, v: Player, dt: number): void {
    const d = Math.hypot(v.x - this.x, v.z - this.z);
    this.anim = "mimic_walk";
    if (d > PATIENT.stalkM + PATIENT.stalkBandM) this.walkTo(room, v.x, v.z, this.spd(room, 2.6), dt);
    else if (d < PATIENT.stalkM - PATIENT.stalkBandM) { const dx = this.x - v.x, dz = this.z - v.z, l = Math.hypot(dx, dz) || 1; this.walkTo(room, this.x + (dx / l) * 3, this.z + (dz / l) * 3, this.spd(room, 2.2), dt); }
    else { this.anim = "idle"; this.yaw = Math.atan2(-(v.x - this.x), -(v.z - this.z)); }
  }

  /**
   * Patient gate: may only strike once the victim has been > 8 m from every other player for 4 s AND a 2 s edge peek
   * (visible tell) has played. Returns true when the strike run is allowed.
   */
  private patientReady(room: GameRoom, v: Player, dt: number): boolean {
    const dtMs = dt * 1000;
    if (this.peeked) return true;
    if (this.isoHoldMs < PATIENT.isoMs) { this.loiter(room, v, dt); return false; }
    if (this.softTellMs > 0) { // peeking: hold still, face them, lean out of cover
      this.softTellMs -= dtMs; this.anim = "peek"; this.yaw = Math.atan2(-(v.x - this.x), -(v.z - this.z));
      if (this.softTellMs <= 0) { this.softTellMs = 0; this.peeked = true; this.peekCdMs = PATIENT.peekCdMs; }
      return false;
    }
    if (this.peekCdMs > 0) { this.loiter(room, v, dt); return false; }
    if (!this.peekSearched) {
      this.peekSearched = true;
      this.peekSpot = findPeekSpot(this.x, this.z, v.x, v.z, 3, (cx, cy) => isWalkable(room.level, cx, cy) && !room.blockFn(cx, cy), (ax, az, bx, bz) => room.lineClear(ax, az, bx, bz, false));
      this.peekWalkMs = 2500;
    }
    if (this.peekSpot && this.peekWalkMs > 0) {
      this.peekWalkMs -= dtMs; this.anim = "mimic_walk";
      if (this.walkTo(room, this.peekSpot[0], this.peekSpot[1], this.spd(room, 2.4), dt) > 0.9) return false;
    }
    this.softTellMs = PATIENT.peekMs; this.anim = "peek";
    return false;
  }

  get isDisguised(): boolean { return !this.spider; }
  breakDisguise(room: GameRoom): void {
    if (this.spider) return;
    this.spider = true; this.disguise = null;
    room.fxAll("flash", [round2(this.x), 1.2, round2(this.z)], 0, "mimic_unmask");
  }
  override takeDamage(amount: number, fromX: number, fromZ: number, knockback: number, room: GameRoom): boolean {
    this.breakDisguise(room);
    if (this.ceil === "crawl" || this.ceil === "hold") this.land(room, 1200); // area damage knocks it off the ceiling
    return super.takeDamage(amount, fromX, fromZ, knockback, room);
  }
  /** Ceilingborn comes down for good (lamp light, area damage); `staggerMs` of helplessness. */
  private land(room: GameRoom, staggerMs: number): void {
    this.ceil = "done"; this.softTellMs = 0; this.ceilMs = 0;
    room.fxAll("dust_pop", [round2(this.x), 0.4, round2(this.z)], 0, "ceilingborn");
    if (staggerMs > 0) this.stagger(staggerMs);
  }

  override update(room: GameRoom, dt: number): void {
    const alive = room.enemies.alive;
    if (litBy(room, this.x, this.z, 0.3) && !this.spider) { this.breakDisguise(room); this.stagger(1500); }
    else if ((this.ceil === "crawl" || this.ceil === "hold") && litBy(room, this.x, this.z, 0.3)) this.land(room, 1200); // light drops it
    if (this.stunned()) return;
    if (alive.length === 0) { this.anim = "idle"; return; }

    // Choose the disguise: someone who is still alive and is not the current victim.
    if (!this.spider && (!this.disguise || !alive.some((p) => p.id === this.disguise) || this.disguise === this.victimId)) {
      const pool = alive.filter((p) => p.id !== this.victimId);
      const pick = pool.length ? pool[Math.floor(Math.random() * pool.length)]! : null;
      if (pick) this.disguise = pick.id; else this.breakDisguise(room);
    }

    // Victim: the most isolated player (a lone survivor counts as isolated).
    const patient = this.has(MUT.PATIENT) && !this.spider;
    const isoMin = patient ? PATIENT.isoM : 11;
    let victim: Player | null = null, vi = -1;
    for (const p of alive) {
      const iso = isolationOf(p, alive);
      if ((iso > isoMin || alive.length === 1) && iso > vi) { vi = iso; victim = p; }
    }
    if (patient) {
      if (victim && victim.id === this.victimId) this.isoHoldMs += dt * 1000;
      else this.resetPatience();
      this.peekCdMs = Math.max(0, this.peekCdMs - dt * 1000);
    }
    this.victimId = victim ? victim.id : "";

    if (this.has(MUT.FLUENT) && !this.spider) this.fluentLure(room, dt * 1000, victim, alive);
    if (this.has(MUT.CEILINGBORN) && this.ceil !== "done" && this.tickCeiling(room, dt, victim, alive)) return;
    if (this.spider) {
      const t = victim ?? nearestOf(alive, this.x, this.z);
      this.hunt(room, t, dt, this.spd(room, 4.0));
      return;
    }
    const n = loudestNoise(room, this.x, this.z, this.noiseTick, 0.5);
    if (n) this.noiseTick = n.tick;
    if (victim && Math.hypot(victim.x - this.x, victim.z - this.z) < 26) {
      // Closing in as a "friend": nobody else is watching.
      const d = Math.hypot(victim.x - this.x, victim.z - this.z);
      if (patient && !this.patientReady(room, victim, dt)) return;
      if (d < 2.0 && this.melee(room, victim, dt, { reach: 2.0, windMs: 350, cdMs: 1300, dmg: ENEMY_STATS.mimic.dmg, knock: 1.2, lucidity: 5 })) { this.breakDisguise(room); return; }
      if (d < 4.5) this.breakDisguise(room);
      this.anim = "mimic_walk";
      this.walkTo(room, victim.x, victim.z, this.spd(room, ENEMY_STATS.mimic.speed * (d < 8 ? 0.75 : 1)), dt);
      return;
    }
    // Blend in: tag along with the group at ~7m, loitering like a teammate.
    const near = nearestOf(alive, this.x, this.z)!;
    const d = Math.hypot(near.x - this.x, near.z - this.z);
    if (d > 8) { this.anim = "mimic_walk"; this.walkTo(room, near.x, near.z, 3.4, dt); }
    else if (d < 5.5) { const dx = this.x - near.x, dz = this.z - near.z, l = Math.hypot(dx, dz) || 1; this.walkTo(room, this.x + (dx / l) * 3, this.z + (dz / l) * 3, 2.4, dt); this.anim = "mimic_walk"; }
    else { this.anim = "idle"; this.yaw = Math.atan2(-(near.x - this.x), -(near.z - this.z)); }
  }

  /**
   * Fluent: speaks in a friend's voice. While it trails an isolated victim it sends them (and only them, the private fx channel)
   * a fake ping from one of their teammates, pointing at its own side of the map. A lure only: it deals no damage and the ping can be
   * checked with the teammate. 40 s cooldown.
   */
  private fluentLure(room: GameRoom, dtMs: number, victim: Player | null, alive: Player[]): void {
    this.fluentCd -= dtMs;
    if (this.fluentCd > 0 || !victim || alive.length < 2) return;
    if (Math.hypot(victim.x - this.x, victim.z - this.z) > FLUENT.rangeM || isolationOf(victim, alive) < FLUENT.minIsoM) return;
    const mate = alive.find((p) => p.id === this.disguise && p.id !== victim.id) ?? alive.find((p) => p.id !== victim.id);
    if (!mate) return;
    this.fluentCd = FLUENT.cdMs;
    const [lx, lz] = lurePoint(this.x, this.z, Math.random);
    room.fx(victim, "flash", [round2(lx), 1.2, round2(lz)], 0, `ping:${mate.id}`);
  }

  /**
   * Ceilingborn: once it is unmasked it climbs onto the ceiling (anim "ceiling", y 2.3, not hittable) and crawls toward its victim with a
   * skitter every 1.2 s. Within 3.4 m it holds still overhead for 1.2 s (visible pose + skitter), then drops over 350 ms and fights as a
   * normal spider (its melee keeps its own wind-up). Light or area damage brings it down staggered. Returns true when it handled the tick.
   */
  private tickCeiling(room: GameRoom, dt: number, victim: Player | null, alive: Player[]): boolean {
    const dtMs = dt * 1000;
    const t = victim ?? nearestOf(alive, this.x, this.z);
    if (this.ceil === "none") {
      if (!victim) return false;
      const d = Math.hypot(victim.x - this.x, victim.z - this.z);
      if (d > CEIL.wakeM || d < CEIL.holdM + 1.5) return false; // too far to care / too close to climb: plain behaviour
      this.breakDisguise(room); this.ceil = "crawl"; this.skitterMs = 0; this.resetPath();
    }
    if (!t) { this.land(room, 0); return false; }
    const d = Math.hypot(t.x - this.x, t.z - this.z);
    if (this.ceil === "crawl") {
      this.anim = "ceiling";
      this.skitterMs -= dtMs;
      if (this.skitterMs <= 0 && d <= CEIL.skitterRangeM) { this.skitterMs = CEIL.skitterGapMs; room.fxAll("heard", [round2(this.x), 2.2, round2(this.z)], 0.5, "skitter"); }
      if (d <= CEIL.holdM) { this.ceil = "hold"; this.ceilMs = CEIL.tellMs; this.softTellMs = CEIL.tellMs; this.skitterMs = 0; this.resetPath(); return true; }
      this.walkTo(room, t.x, t.z, this.spd(room, CEIL.speed), dt);
      return true;
    }
    if (this.ceil === "hold") {
      this.anim = "ceiling"; this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z));
      if (d > CEIL.holdM + 2.5) { this.ceil = "crawl"; this.softTellMs = 0; return true; } // they moved on: it keeps crawling
      this.ceilMs -= dtMs; this.softTellMs = Math.max(0, this.ceilMs);
      this.skitterMs -= dtMs;
      if (this.skitterMs <= 0) { this.skitterMs = CEIL.skitterGapMs; room.fxAll("heard", [round2(this.x), 2.2, round2(this.z)], 0.5, "skitter"); }
      if (this.ceilMs <= 0) { this.ceil = "drop"; this.ceilMs = CEIL.dropMs; this.softTellMs = 0; }
      return true;
    }
    // drop
    this.anim = "drop"; this.ceilMs -= dtMs; this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z));
    if (this.ceilMs <= 0) { this.ceil = "done"; room.fxAll("dust_pop", [round2(this.x), 0.4, round2(this.z)], 0, "ceilingborn"); }
    return true;
  }

  private hunt(room: GameRoom, t: Player | null, dt: number, speed: number): void {
    if (!t) { this.anim = "idle"; return; }
    if (this.melee(room, t, dt, { reach: this.radius + 1.0, windMs: 300, cdMs: 1100, dmg: ENEMY_STATS.mimic.dmg, knock: 1.0, lucidity: 4 })) return;
    this.anim = "spider"; this.walkTo(room, t.x, t.z, speed, dt);
  }
  override get solid(): boolean { return !this.onCeiling && this.ceil !== "drop"; }
  /** Not hittable while it hangs from the ceiling. */
  get onCeiling(): boolean { return this.ceil === "crawl" || this.ceil === "hold"; }
  protected override decorate(e: SnapshotEntity): void {
    if (this.disguise && !this.spider) e.disguise = this.disguise;
    if (this.spider && !/attack|stagger/.test(e.anim)) e.anim = "spider"; // keep its tell, strike and flinch readable
    if (this.ceil === "crawl" || this.ceil === "hold") { e.anim = "ceiling"; e.pos = [e.pos[0], CEIL.y, e.pos[2]]; }
    else if (this.ceil === "drop") e.anim = "drop";
  }
}

/** The Grinner: flees light and groups, stalks the isolated, charges when unwatched. */
export class GrinningMan extends Walker {
  private fleeMs = 0;
  private fleeFrom: [number, number] = [0, 0];
  private statue = false;
  /** lampwise: times light has driven it off this floor */
  private litFlees = 0;
  readonly mind = new StalkMind();
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "grinning_man", hpScale); this.radius = 0.5; this.dmgScale = dmgScale; }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    if (this.stunned()) return;
    const alive = room.enemies.alive;
    if (alive.length === 0) { this.anim = "idle"; return; }

    // Light check: a flare/road flare, or 2+ headlamps shining on it.
    const zone = litBy(room, this.x, this.z, 3);
    let beams = 0, cx = 0, cz = 0;
    for (const p of alive) {
      if (p.headlamp && isLookingAt(room, p, this.x, this.z, 35, 16)) { beams++; cx += p.x; cz += p.z; }
    }
    if (zone || beams >= (this.boss ? 3 : 2)) {
      const adapted = this.has(MUT.LAMPWISE) && lampAdapted(this.litFlees);
      if (this.fleeMs <= 0) this.litFlees++;
      this.fleeMs = adapted ? LAMPWISE.fleeAdaptMs : this.boss ? 1800 : 3500;
      this.fleeFrom = zone ? [zone.x, zone.z] : [cx / beams, cz / beams];
      this.resetPath();
    }
    if (this.fleeMs > 0) {
      this.mind.reset(); this.fleeMs -= dtMs;
      const dx = this.x - this.fleeFrom[0], dz = this.z - this.fleeFrom[1], l = Math.hypot(dx, dz) || 1;
      this.anim = "flee";
      this.walkTo(room, this.x + (dx / l) * 8, this.z + (dz / l) * 8, ENEMY_STATS.grinning_man.speed * 1.35, dt);
      return;
    }
    // Hollow: frozen mid-step while any player's gaze rests on it; 35% faster the moment nobody is looking.
    const hollow = this.has(MUT.HOLLOW);
    let hk = 1;
    if (hollow) {
      this.statue = false;
      const w = alive.find((p) => isLookingAt(room, p, this.x, this.z, HOLLOW.gazeDeg, HOLLOW.range));
      if (w) {
        this.statue = true; this.atkWind = 0; this.anim = "grin"; this.yaw = Math.atan2(-(w.x - this.x), -(w.z - this.z));
        return;
      }
      hk = HOLLOW.speedK;
    }

    // Prey: lone players. When everyone is together it keeps its distance.
    let prey: Player | null = null, pd = Infinity;
    for (const p of alive) {
      const iso = isolationOf(p, alive);
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if ((iso > 13 || alive.length === 1) && d < pd) { pd = d; prey = p; }
    }
    if (!prey) {
      const c = nearestOf(alive, this.x, this.z)!;
      const d = Math.hypot(c.x - this.x, c.z - this.z);
      if (d < 16) { const dx = this.x - c.x, dz = this.z - c.z, l = Math.hypot(dx, dz) || 1; this.walkTo(room, this.x + (dx / l) * 6, this.z + (dz / l) * 6, this.spd(room, 2.4, hk), dt); this.anim = "walk"; }
      else this.wander(room, this.spd(room, 1.8, hk), dt, 8);
      return;
    }
    if (!this.boss && !hollow && (this.mind.state !== "off" || (pd >= 9 && pd < 18))) {
      const s = this.mind.step(room, this, room.lineClear(this.x, this.z, prey.x, prey.z, false) ? prey : null, dt);
      if (s === "handled") { this.anim = this.anim === "idle" ? "grin" : "stalk"; return; }
    }
    const watched = prey.headlamp && isLookingAt(room, prey, this.x, this.z, 30, 14);
    const turnedAway = gazeAngle(prey, this.x, this.z) > 70 * DEG || !prey.headlamp;
    // watching it holds it off, but not from arm's reach: you cannot walk up and stand in its face
    const inReach = pd < GRIN_REACH_M;
    this.statue = !hollow && watched && pd < 9 && !inReach;
    if (this.statue) { this.anim = "grin"; this.yaw = Math.atan2(-(prey.x - this.x), -(prey.z - this.z)); return; }
    if (pd < 7 && (turnedAway || inReach)) {
      if (this.melee(room, prey, dt, { reach: this.radius + 1.0, windMs: 500, cdMs: 2000, dmg: ENEMY_STATS.grinning_man.dmg, knock: 1.6, lucidity: 8 })) return;
      this.anim = "rush"; this.walkTo(room, prey.x, prey.z, this.spd(room, ENEMY_STATS.grinning_man.speed * 1.5, hk), dt);
      return;
    }
    this.anim = pd >= 7 ? "stalk" : "walk";
    this.walkTo(room, prey.x, prey.z, this.spd(room, ENEMY_STATS.grinning_man.speed, hk), dt);
  }
  protected override decorate(e: SnapshotEntity): void { e.alert = this.statue ? 1 : this.fleeMs > 0 ? 0.2 : 0; }
}

/** Spiral Crawler: noise-driven, fast, bleeds. Crouch-walking slips past it. */
type HoundMode = "patrol" | "investigate" | "hunt" | "search" | "growl" | "visit";
export class SpiralHound extends Walker {
  mode: HoundMode = "patrol";
  private modeMs = 0;
  private target: Player | null = null;
  private lastSeen: [number, number] = [0, 0];
  private noiseTick = 0;
  private huntMs = 0;
  /** ms with nothing seen or heard (gates learned-cell patrols) */
  private quietMs = 0;
  private visits: Array<[number, number]> = [];
  private visitPauseMs = 0;
  private flankKey = "";
  private flankGiveUpMs = -1;
  private flankOff = false;
  /** ashen: the 2 s growl before it commits; apex: id of the Alpha this pup follows */
  private ashenWait = false;
  packOf = "";
  /** it bites, is gone, and comes back from somewhere else */
  readonly mind = new StalkMind();
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "spiral_hound", hpScale); this.radius = 0.4; this.dmgScale = dmgScale; }
  override get canHear(): boolean { return true; }
  override summon(x: number, z: number): void {
    if (this.mode === "hunt") return;
    this.mode = "investigate"; this.lastSeen = [x, z]; this.modeMs = 8000; this.softTellMs = 0; this.resetPath();
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    if (this.stunned()) return;
    if (this.tickHowl(room, dt)) return;
    if (this.mode !== "hunt" && this.extraBlock) { this.extraBlock = null; this.flankKey = ""; }
    const alive = room.enemies.alive;
    if (litBy(room, this.x, this.z, 0)) { // skitters away from flare light
      const z = litBy(room, this.x, this.z, 0)!;
      const dx = this.x - z.x, dz = this.z - z.z, l = Math.hypot(dx, dz) || 1;
      this.walkTo(room, this.x + (dx / l) * 6, this.z + (dz / l) * 6, this.spd(room, ENEMY_STATS.spiral_hound.speed), dt); this.anim = "skitter";
      return;
    }

    // Hearing: gunshots, sprinting, melee. Crouch-walking is silent (GameRoom emits no step noise).
    const n = loudestNoise(room, this.x, this.z, this.noiseTick, 1.15 * this.mods.hearingK);
    if (n) {
      this.noiseTick = n.tick;
      if (this.mode !== "hunt") { if (this.mode !== "investigate") room.fxAll("heard", [round2(this.x), 1.2, round2(this.z)], 0.5); this.mode = "investigate"; this.lastSeen = [n.x, n.z]; this.modeMs = 8000; this.softTellMs = 0; this.resetPath(); }
    }
    // Sight: tiny when crouched, small in the dark.
    let seen: Player | null = null, sd = Infinity;
    for (const p of alive) {
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      const range = p.crouch ? 2.5 : senseRange(9, p);
      if (d > range || d >= sd || !room.lineClear(this.x, this.z, p.x, p.z, false)) continue;
      sd = d; seen = p;
    }
    this.track(seen);
    if (seen || n) this.quietMs = 0; else this.quietMs += dtMs;
    if (seen) {
      this.target = seen; this.lastSeen = [seen.x, seen.z]; this.modeMs = 4000; if (!this.ashenWait) this.softTellMs = 0;
      if (this.mode !== "hunt") {
        this.mode = "hunt"; this.huntMs = 0; this.flankOff = false; this.flankGiveUpMs = -1; this.resetPath();
        if (this.isApex) this.callPups(room, seen);
        if (this.beginHowl(room, seen)) return;
        if (this.has(MUT.ASHEN)) { // the growl is always heard and seen before it commits
          this.ashenWait = true; this.softTellMs = ASHEN.growlMs; this.atkWind = 0;
          room.fxAll("heard", [round2(this.x), 1.2, round2(this.z)], 0.5, "growl");
        }
      }
    }

    switch (this.mode) {
      case "hunt": {
        const t = this.target;
        if (!t || t.state !== "alive") { this.mode = "search"; this.modeMs = SEARCH_MAX_MS; this.beginSearch(room, this.lastSeen); return; }
        if (!seen) { this.modeMs -= dtMs; if (this.modeMs <= 0) { this.mode = "search"; this.modeMs = SEARCH_MAX_MS; this.beginSearch(room, this.lastSeen); return; } }
        if (this.ashenWait) { // growl pose: rooted, facing the target; a flinch (softTellMs -> 0) cuts it short
          this.softTellMs -= dtMs;
          if (this.softTellMs > 0) { this.anim = "tell"; this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z)); return; }
          this.softTellMs = 0; this.ashenWait = false;
        }
        this.huntMs += dtMs;
        if (!this.boss && !this.isApex && !this.packOf) {
          if (this.mind.state === "off") this.mind.press(room, this, t);
          if (this.mind.step(room, this, seen, dt) === "handled") {
            this.modeMs = 4000; if (seen) this.lastSeen = [seen.x, seen.z];
            this.anim = this.anim === "idle" ? "sniff" : "skitter";
            return;
          }
        }
        const [gx, gz] = seen ? [t.x, t.z] : this.lastSeen;
        if (this.melee(room, t, dt, {
          reach: this.radius + 0.8, windMs: 160, cdMs: 1100, dmg: ENEMY_STATS.spiral_hound.dmg, knock: 0.6, lucidity: 2,
          onHit: (p) => { p.bleedDotMs = 5000; room.notice(p, "You are bleeding"); },
        })) return;
        if (this.has(MUT.FLANKER)) this.updateFlank(room, t, dtMs);
        // brief crouch before it commits (readable 'here it comes' pose), purely cosmetic
        this.anim = this.huntMs < 300 && Math.hypot(t.x - this.x, t.z - this.z) < 6 ? "stalk" : "skitter";
        this.walkTo(room, gx, gz, this.spd(room, ENEMY_STATS.spiral_hound.speed), dt);
        return;
      }
      case "investigate": {
        this.modeMs -= dtMs; this.anim = "skitter"; this.mind.reset();
        if (this.walkTo(room, this.lastSeen[0], this.lastSeen[1], this.spd(room, ENEMY_STATS.spiral_hound.speed * 0.9), dt) < 1.4 || this.modeMs <= 0 || this.pathFailed) { this.mode = "search"; this.modeMs = SEARCH_MAX_MS; this.beginSearch(room, this.lastSeen); }
        return;
      }
      case "search": {
        this.modeMs -= dtMs; this.mind.reset();
        const step = this.searchStep(room, this.spd(room, ENEMY_STATS.spiral_hound.speed * 0.55), dt);
        this.anim = step === "move" ? "skitter" : "sniff";
        // a sniffer follows up a lost trail by checking where the squad hid
        if (this.modeMs <= 0 || step === "done") { if (!(this.has(MUT.SNIFFER) && this.beginGrowl(room))) this.mode = "patrol"; }
        return;
      }
      case "growl": { // readable tell (>= 2 s) before it goes to check the learned hiding places
        this.modeMs -= dtMs; this.softTellMs = Math.max(0, this.modeMs); this.anim = "sniff"; this.yaw += dt * 1.2;
        if (this.modeMs <= 0) { this.softTellMs = 0; this.mode = this.visits.length ? "visit" : "patrol"; this.modeMs = 45_000; this.resetPath(); this.visitPauseMs = 0; }
        return;
      }
      case "visit": {
        this.modeMs -= dtMs;
        const goal = this.visits[0];
        if (!goal || this.modeMs <= 0) { this.mode = "patrol"; this.visits = []; return; }
        if (this.visitPauseMs > 0) { this.visitPauseMs -= dtMs; this.anim = "sniff"; this.yaw += dt * 2; if (this.visitPauseMs <= 0) { this.visits.shift(); this.resetPath(); } return; }
        this.anim = "skitter";
        if (this.walkTo(room, goal[0], goal[1], this.spd(room, ENEMY_STATS.spiral_hound.speed * 0.8), dt) < 1.4 || this.pathFailed) this.visitPauseMs = SNIFF.visitPauseMs;
        return;
      }
      default:
        // after 45 s of quiet a hound goes to check the single most-used hiding place (never during RELAX)
        if (this.quietMs >= SNIFF.quietMs && this.beginGrowl(room)) { this.quietMs = 0; return; }
        this.wander(room, this.spd(room, 2.4), dt, 9);
    }
  }

  /** Alpha Spiral: its pups join the hunt the moment it picks up a target. */
  private callPups(room: GameRoom, t: Player): void {
    for (const o of room.enemies.enemies) if (o instanceof SpiralHound && o.packOf === this.id && !o.removed) o.summon(t.x, t.z);
  }

  /** Learned hiding cells -> growl tell -> visit. Returns false when there is nothing to check or the pacing is RELAX. */
  private beginGrowl(room: GameRoom): boolean {
    if (room.director?.pacing?.relaxing) return false;
    const sniffer = this.has(MUT.SNIFFER);
    const cells = memoryOf(room).hideCells().slice(0, sniffer ? SNIFF.snifferVisits : SNIFF.baseVisits);
    if (!cells.length) return false;
    this.visits = cells.map(([cx, cy]) => cellCenter(cx, cy));
    this.mode = "growl"; this.modeMs = growlMs(Math.random, sniffer); this.softTellMs = this.modeMs;
    room.fxAll("heard", [round2(this.x), 1.2, round2(this.z)], 0.5, "growl");
    return true;
  }

  /** Flanker: hound #2+ routes around the lead hound's next cells so the pack arrives from two sides; falls back to direct after 1.5 s without a route. */
  private updateFlank(room: GameRoom, t: Player, dtMs: number): void {
    if (this.flankOff || Math.hypot(t.x - this.x, t.z - this.z) < FLANK.minDistM) { this.extraBlock = null; this.flankKey = ""; return; }
    const hunters = room.enemies.enemies.filter((o): o is SpiralHound => o instanceof SpiralHound && o !== this && !o.removed && o.mode === "hunt" && o.target === t);
    if (!hunters.length || !isFlankFollower(this.id, hunters.map((h) => h.id))) { this.extraBlock = null; this.flankKey = ""; return; }
    const lead = hunters.reduce((a, b) => (a.id < b.id ? a : b));
    const cells = lead.pathCells(FLANK.pathAhead);
    const [gx, gy] = worldToCell(t.x, t.z);
    const block = flankBlockCells(cells, [gx, gy], room.level.w, room.level.h);
    const key = [...block].sort((a, b) => a - b).join(",");
    if (key !== this.flankKey) {
      this.flankKey = key; this.resetPath();
      const w = room.level.w;
      this.extraBlock = block.size ? (cx, cy) => block.has(cy * w + cx) : null;
    }
    if (this.extraBlock && this.pathFailed) {
      if (this.flankGiveUpMs < 0) this.flankGiveUpMs = FLANK.giveUpMs;
      this.flankGiveUpMs -= dtMs;
      if (this.flankGiveUpMs <= 0) { this.flankOff = true; this.extraBlock = null; this.flankKey = ""; this.resetPath(); }
    } else this.flankGiveUpMs = -1;
  }
  protected override decorate(e: SnapshotEntity): void { e.alert = this.mode === "hunt" ? 1 : this.mode === "investigate" || this.mode === "growl" ? 0.5 : 0; }
}

// ───────────────────────────── The Foreman ─────────────────────────────
export type ForemanMode = "sniff" | "track";
/**
 * Relentless predator. Speed ramps over ~90 s (shared/horror.ts), with a short burst on close line of sight.
 * For its first `sniffMs` it only goes to the loudest noise / last-seen spot (a crouched, quiet player is safe);
 * afterwards it tracks by flood distance, but loses the scent again if it neither sees nor hears anyone for a while.
 * Flares / rivets stagger it (capped), and a flare shakes its scent.
 */
export class Foreman extends Enemy {
  private repathMs = 0;
  private path: Array<[number, number]> = [];
  private hitCooldownMs = 0;
  private windMs = 0;
  private roarMs = 2200;
  /** ms since the roar finished (drives the speed ramp). */
  ageMs = 0;
  sniffLeftMs: number = FOREMAN.sniffMs;
  private lostMs = 0;
  private burstLeftMs = 0;
  private burstCdMs = 0;
  private noiseTick = 0;
  private known: [number, number] | null = null;
  private wanderGoal: [number, number] | null = null;
  private flareCdMs = 0;
  private quietCd = 0;
  /** Last speed actually applied (m/s); tests read it. */
  lastSpeed = 0;
  squad = 1;
  constructor(id: string) { super(id, "foreman"); this.radius = 0.7; this.anim = "roar"; }

  get mode(): ForemanMode { return this.sniffLeftMs > 0 ? "sniff" : "track"; }
  override stagger(ms: number): void { this.staggerMs = Math.max(this.staggerMs, Math.min(ms, FOREMAN.staggerCapMs)); }

  /** Damage built up toward a knockdown; fades, so it takes a burst. */
  poise = 0;
  /** ms left on the ground (rise included), then ms left in which he cannot be dropped again */
  downMs = 0;
  immuneMs = 0;
  /** He is never hurt: heavy damage only knocks him down for a moment. */
  override takeDamage(amount: number, _fx: number, _fz: number, _kb: number, room: GameRoom): boolean {
    if (this.downMs > 0 || this.immuneMs > 0) return false;
    this.poise += amount;
    if (this.poise < foremanKnockDamage(this.squad)) return false;
    this.poise = 0; this.downMs = FOREMAN.downMs; this.windMs = 0; this.softTellMs = 0; this.staggerMs = 0; this.burstLeftMs = 0; this.path = []; this.repathMs = 0;
    this.anim = "knocked"; this.animHoldMs = 0; this.lastSpeed = 0;
    room.fxAll("dust_pop", [round2(this.x), 0.4, round2(this.z)], 0, "knockdown");
    room.broadcastNotice("The Foreman is down. Run.");
    return false;
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    this.hitCooldownMs = Math.max(0, this.hitCooldownMs - dtMs);
    if (this.roarMs > 0) { this.roarMs -= dtMs; this.anim = "roar"; return; }
    this.poise = Math.max(0, this.poise - FOREMAN.poiseDecayPerSec * dt);
    if (this.downMs > 0) {
      const rising = this.downMs <= FOREMAN.riseMs;
      this.downMs -= dtMs;
      this.anim = this.downMs > FOREMAN.riseMs ? "knocked" : "roar";
      if (!rising && this.anim === "roar") room.fxAll("foreman_roar", [this.x, 0, this.z]);
      if (this.downMs <= 0) { this.downMs = 0; this.immuneMs = FOREMAN.knockImmuneMs; this.hitCooldownMs = 800; this.burstCdMs = FOREMAN.burstCooldownMs; }
      return;
    }
    this.immuneMs = Math.max(0, this.immuneMs - dtMs);

    const targets = [...room.players.values()].filter((p) => p.state === "alive" || p.state === "down");
    if (targets.length === 0) { this.anim = "idle"; return; }
    this.squad = targets.length;
    this.ageMs += dtMs;
    this.burstLeftMs = Math.max(0, this.burstLeftMs - dtMs);
    this.burstCdMs = Math.max(0, this.burstCdMs - dtMs);
    this.flareCdMs = Math.max(0, this.flareCdMs - dtMs);
    if (this.sniffLeftMs > 0) this.sniffLeftMs = Math.max(0, this.sniffLeftMs - dtMs);

    // flares / smoke shake the scent and stagger it
    const lit = litBy(room, this.x, this.z, 0.5);
    if (lit && this.flareCdMs <= 0) {
      this.flareCdMs = 4000; this.stagger(FOREMAN.staggerCapMs);
      this.known = null; this.sniffLeftMs = Math.max(this.sniffLeftMs, 4000); this.lostMs = 0; this.path = [];
    }

    // senses: line of sight (crouch/dark trims range) and noise
    const alive = targets.filter((p) => p.state === "alive");
    let seen: Player | null = null, sd = Infinity;
    for (const p of alive) {
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d > senseRange(18, p) || d >= sd || !room.lineClear(this.x, this.z, p.x, p.z, true)) continue;
      sd = d; seen = p;
    }
    const n = loudestNoise(room, this.x, this.z, this.noiseTick, 1.3);
    if (n) { this.noiseTick = n.tick; if (n.sourceId || n.kind !== "step") { this.known = [n.x, n.z]; this.lostMs = 0; this.repathMs = 0; } }
    this.quietCd = Math.max(0, this.quietCd - dtMs);
    if (seen) {
      if (this.quietCd <= 0 && sd < 14) { this.quietCd = 40_000; room.send?.(seen, { t: "event", kind: "hush", ms: 1400, text: "" }); }
      this.known = [seen.x, seen.z]; this.lostMs = 0;
      if (sd < FOREMAN.burstRange && this.burstCdMs <= 0 && this.burstLeftMs <= 0) { this.burstLeftMs = FOREMAN.burstMs; this.burstCdMs = FOREMAN.burstMs + FOREMAN.burstCooldownMs; }
    } else if (!n) this.lostMs += dtMs;
    if (this.mode === "track" && this.lostMs > FOREMAN.loseTrackMs && !seen) { this.sniffLeftMs = 5000; this.lostMs = 0; this.repathMs = 0; }

    // goal selection
    this.repathMs -= dtMs;
    if (this.repathMs <= 0) {
      this.repathMs = 400;
      const [fx, fy] = worldToCell(this.x, this.z);
      const field = floodFrom(room.level, fx, fy); // foreman smashes barricades: they never block it
      let goal: [number, number] | null = null;
      if (this.mode === "track") {
        let bestD = Infinity;
        for (const p of targets) {
          const [px, py] = worldToCell(p.x, p.z);
          const d = field.dist[py * room.level.w + px] ?? -1;
          if (d >= 0 && d < bestD - (p.state === "down" ? 3 : 0)) { bestD = d; goal = [p.x, p.z]; }
        }
      } else if (this.known) {
        goal = this.known;
        if (Math.hypot(goal[0] - this.x, goal[1] - this.z) < 1.5) { this.known = null; goal = null; }
      }
      if (!goal && this.mode === "sniff") {
        // nothing to follow: shuffle around a nearby spot (never toward a specific player)
        if (!this.wanderGoal || Math.hypot(this.wanderGoal[0] - this.x, this.wanderGoal[1] - this.z) < 1.5) {
          for (let i = 0; i < 12; i++) {
            const nx = fx + Math.round((Math.random() * 2 - 1) * 10), ny = fy + Math.round((Math.random() * 2 - 1) * 10);
            if (isWalkable(room.level, nx, ny) && (field.dist[ny * room.level.w + nx] ?? -1) >= 0) { this.wanderGoal = cellCenter(nx, ny); break; }
          }
        }
        goal = this.wanderGoal;
      }
      this.path = goal ? pathFromField(room.level, field, ...worldToCell(goal[0], goal[1])) : [];
      if (this.path.length > 1) this.path.shift();
    }

    // hunterSpeedMult (mutators) applies to the Foreman too, but never past his own ceiling (sprint - margin; the burst keeps its fixed speed)
    const hm = room.mutatorFlags?.hunterSpeedMult ?? 1, burst = this.burstLeftMs > 0;
    const speed = Math.min(burst ? FOREMAN.burstSpeed : SPRINT_SPEED - FOREMAN.sprintMargin, (this.mode === "sniff" && !seen ? foremanSpeed(this.ageMs, this.squad, false) * 0.8 : foremanSpeed(this.ageMs, this.squad, burst)) * hm);
    let tx = 0, tz = 0, haveTarget = false;
    while (this.path.length > 1) {
      const [wx, wy] = cellCenter(...this.path[0]!);
      if (Math.hypot(wx - this.x, wy - this.z) < 0.6) this.path.shift(); else break;
    }
    const nearest = nearestOf(targets, this.x, this.z);
    const close = nearest && Math.hypot(nearest.x - this.x, nearest.z - this.z) < CELL_SIZE * 1.4 && room.lineClear(this.x, this.z, nearest.x, nearest.z, true);
    if (close && nearest && (this.mode === "track" || seen === nearest)) { tx = nearest.x; tz = nearest.z; haveTarget = true; }
    else if (this.path.length > 0) { [tx, tz] = cellCenter(...this.path[0]!); haveTarget = true; }

    this.lastSpeed = 0;
    if (haveTarget && this.staggerMs <= 0) {
      const dx = tx - this.x, dz = tz - this.z;
      const l = Math.hypot(dx, dz);
      if (l > 0.05) {
        this.yaw = Math.atan2(-dx, -dz);
        const step = Math.min(l, speed * dt);
        this.lastSpeed = speed;
        this.slide(room, dx / l, dz / l, step, dt);
        this.anim = speed > 4.2 ? "rush" : "walk"; // flat out: the run clip
        const [cx, cy] = worldToCell(this.x, this.z);
        room.breakBarricadeAt(cx, cy, true);
      }
    } else this.anim = this.staggerMs > 0 ? "stagger" : "idle";

    // Fair telegraph: the swing winds up for 400ms (arm rises, chain rattles) and only lands if you are still in reach.
    if (this.windMs > 0) {
      this.windMs -= dtMs; this.anim = "attack_tell"; this.softTellMs = Math.max(0, this.windMs); // tl drives the tell clip
      if (this.windMs <= 0) { this.anim = "attack"; this.holdAnim("attack", HOLD_STRIKE_MS); }
      if (this.windMs <= 0 && nearest && Math.hypot(nearest.x - this.x, nearest.z - this.z) < this.radius + 1.3 && room.lineClear(this.x, this.z, nearest.x, nearest.z, true)) {
        this.hitCooldownMs = 1500;
        const hit = nearest;
        strike(room, this, hit, this.radius + 1.3, () => { room.damagePlayer(hit, ENEMY_STATS.foreman.dmg, this.x, this.z, 2.2); room.lucidity.drain(hit, 8); });
      } else if (this.windMs <= 0) this.hitCooldownMs = 500;
    } else if (nearest && this.hitCooldownMs <= 0 && this.staggerMs <= 0 && Math.hypot(nearest.x - this.x, nearest.z - this.z) < this.radius + 0.9 && room.lineClear(this.x, this.z, nearest.x, nearest.z, true)) {
      this.windMs = 400; this.anim = "attack_tell"; this.softTellMs = 400;
    }
  }
}

// ───────────────────────────── Wave 1: Lamp Eater and Hollow Miner (plan v3) ─────────────────────────────
/** Lamp Eater: lives in the dark, dims lamps near it, will not enter a bright lamp cone or flare bubble. "Snuff": your lamp gutters for 1.5 s, goes out for 4 s, and it bites in the dark. */
export class LampEater extends Walker {
  private mode: "prowl" | "tell" | "recoil" = "prowl";
  private modeMs = 0;
  private target = "";
  private hungerMs = 0;
  private shielded = false;
  /** where it slinks off to once it has fed, and for how long it stays gone */
  private hide: [number, number] | null = null;
  private fedMs = 0;
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "lamp_eater", hpScale); this.radius = 0.55; this.dmgScale = dmgScale; this.checkRadius = 0.9; }

  /** Source of light that keeps it out: a flare bubble, or a bright lamp shining on it. Returns the light's position or null. */
  private lightSource(room: GameRoom, margin = 0): [number, number] | null {
    const z = litBy(room, this.x, this.z, 1.5 + margin);
    if (z) return [z.x, z.z];
    for (const p of this.alive_(room)) {
      const shield = lampShieldM(p);
      // a low lamp gets no waiting margin: that would hold it beyond its own bite, and turning the lamp down would be perfectly safe
      if (shield > 0 && isLookingAt(room, p, this.x, this.z, 30, shield + (p.lampLow ? 0 : margin))) return [p.x, p.z];
    }
    return null;
  }
  private alive_(room: GameRoom): Player[] { return room.enemies.alive; }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    const alive = room.enemies.alive;
    this.hungerMs += dtMs;
    // The aura: lamps within auraM dim as it nears (read by GameRoom snapshot as self.lampDim; the manager zeroes it each tick).
    for (const p of alive) {
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d < LAMP_EATER.auraM) p.lampDim = Math.max(p.lampDim, ((LAMP_EATER.auraM - d) / LAMP_EATER.auraM) * 0.7);
    }
    if (this.stunned()) { if (this.mode === "tell") { this.mode = "prowl"; this.atkWind = 0; this.softTellMs = 0; } return; }
    if (alive.length === 0) { this.anim = "idle"; return; }

    if (this.mode === "tell") {
      const t = room.players.get(this.target);
      this.modeMs -= dtMs; this.softTellMs = Math.max(0, this.modeMs); this.anim = "inhale";
      if (!t || t.state !== "alive") { this.mode = "prowl"; this.softTellMs = 0; return; }
      this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z));
      const ramp = 1 - Math.max(0, this.modeMs) / LAMP_EATER.tellMs;
      t.lampDim = Math.max(t.lampDim, 0.7 + 0.3 * ramp); // your lamp gutters
      if (this.modeMs > 0) return;
      // Snuff: the lamp goes out for snuffMs and it bites in the dark.
      t.snuffUntilTick = room.tick + Math.ceil(LAMP_EATER.snuffMs / TICK_MS); t.headlamp = false;
      this.hungerMs = 0; this.anim = "snuff"; this.holdAnim("snuff", 400); this.atkCd = LAMP_EATER.cdMs;
      const dd = Math.hypot(t.x - this.x, t.z - this.z);
      if (dd <= this.radius + 1.8 && room.lineClear(this.x, this.z, t.x, t.z, false)) {
        room.damagePlayer(t, LAMP_EATER.bite * this.dmgScale * (room.director.graceDamageScale?.() ?? 1), this.x, this.z, 1.2);
        room.lucidity.drain(t, 5);
      }
      room.fx(t, "lamp_pop", [round2(t.x), 1.6, round2(t.z)], 0, "snuff");
      this.mode = "prowl"; this.softTellMs = 0;
      this.fedMs = 7000; this.hide = hidingSpot(room, this.x, this.z, 6, 12);
      return;
    }

    this.atkCd = Math.max(0, this.atkCd - dtMs);
    this.fedMs = Math.max(0, this.fedMs - dtMs);
    // fed, it is gone: when your lamp comes back there is nothing there
    if (this.fedMs > 0 && this.hide && this.hp >= this.maxHp) {
      this.anim = "walk";
      if (this.walkTo(room, this.hide[0], this.hide[1], RUSH_SPEED, dt) < 1 || this.pathFailed) this.hide = null;
      return;
    }
    // It will not stand in light: back off from the source, slowly.
    const src = this.lightSource(room);
    this.shielded = !!src;
    if (src) {
      const dx = this.x - src[0], dz = this.z - src[1], l = Math.hypot(dx, dz) || 1;
      this.anim = "recoil_light"; this.resetPath();
      this.walkTo(room, this.x + (dx / l) * 5, this.z + (dz / l) * 5, LAMP_EATER.lightSpeed, dt);
      return;
    }
    // At the edge of the light it waits and watches. Without this margin it stepped in and out of the beam several times a second.
    const edge = this.lightSource(room, LAMP_EDGE_M);
    if (edge) { this.anim = "idle"; this.yaw = Math.atan2(-(edge[0] - this.x), -(edge[1] - this.z)); this.resetPath(); return; }
    // Prey: whoever it can sense, preferring the dark (a low or dead lamp, or a lamp-less miner).
    let prey: Player | null = null, best = Infinity;
    for (const p of alive) {
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d > senseRange(LAMP_EATER.senseM, p)) continue;
      const score = d + (lampIsBright(p) ? 6 : 0) + (p.headlamp ? 0 : -3);
      if (score < best) { best = score; prey = p; }
    }
    if (!prey) { this.wander(room, this.spd(room, 1.6), dt, 7); return; }
    const d = Math.hypot(prey.x - this.x, prey.z - this.z);
    if (d < 2.2 && this.atkCd <= 0 && room.lineClear(this.x, this.z, prey.x, prey.z, false)) {
      this.mode = "tell"; this.modeMs = LAMP_EATER.tellMs; this.target = prey.id; this.softTellMs = this.modeMs; this.anim = "inhale"; this.resetPath();
      return;
    }
    const beaten = d < 6 && room.enemies.enemies.some((e) => e !== this && e instanceof LampEater && !e.removed && e.fedMs <= 0 && e.id < this.id && Math.hypot(e.x - prey.x, e.z - prey.z) < d + 0.5);
    if (beaten || d <= LAMP_EATER_STAND_M) { this.anim = "idle"; this.yaw = Math.atan2(-(prey.x - this.x), -(prey.z - this.z)); this.resetPath(); return; }
    this.anim = "walk";
    // it creeps while anyone's lamp is on it and runs the moment every beam has left it
    const unseen = d > 3 && d < 14 && !seenByAny(room, this.x, this.z);
    this.walkTo(room, prey.x, prey.z, unseen ? RUSH_SPEED : this.spd(room, ENEMY_STATS.lamp_eater.speed), dt);
  }
  /** alert = how fed it is (1 = glowing sac, 0 = hungry and dim) */
  protected override decorate(e: SnapshotEntity): void { e.alert = round2(Math.max(0, 1 - this.hungerMs / 40_000)); }
}

/** Hollow Miner (multiplayer only): wears a teammate's face, walks with the squad, drifts toward wrong turns. Unmask: 1.2 s slack, one heavy strike, then it flees and returns as someone else. */
export class HollowMiner extends Walker {
  disguise: string | null = null;
  private state: "walk_with" | "unmask" | "flee" | "rest" = "walk_with";
  private stateMs = 0;
  private stalkMs = 0;
  private detour: [number, number] | null = null;
  private detourMs = 0;
  private victim = "";
  private standing = false;
  constructor(id: string, hpScale = 1, dmgScale = 1) {
    super(id, "hollow_miner", hpScale); this.radius = 0.4; this.dmgScale = dmgScale;
    this.stalkMs = HOLLOW_MINER.firstStrikeMs[0] + Math.random() * (HOLLOW_MINER.firstStrikeMs[1] - HOLLOW_MINER.firstStrikeMs[0]);
  }
  get disguised(): boolean { return this.state === "walk_with" || this.state === "rest"; }
  /** A hit on the disguise breaks it: it is unmasked on the spot and runs. */
  override takeDamage(amount: number, fromX: number, fromZ: number, knockback: number, room: GameRoom): boolean {
    if (this.disguised) { this.state = "flee"; this.stateMs = HOLLOW_MINER.fleeMs; this.resetPath(); }
    return super.takeDamage(amount, fromX, fromZ, knockback, room);
  }

  private pickDisguise(alive: Player[]): void {
    const others = alive.filter((p) => p.id !== this.disguise);
    const pick = others[Math.floor(Math.random() * others.length)] ?? alive[0];
    this.disguise = pick ? pick.id : null;
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    const alive = room.enemies.alive;
    if (alive.length < HOLLOW_MINER.minPlayers) { this.removed = true; return; } // a lone miner has no squad to hide in
    if (!this.disguise || !alive.some((p) => p.id === this.disguise)) this.pickDisguise(alive);
    if (this.stunned()) { if (this.state === "unmask") { this.state = "flee"; this.stateMs = HOLLOW_MINER.fleeMs; this.atkWind = 0; this.softTellMs = 0; } return; }
    const cx = alive.reduce((a, p) => a + p.x, 0) / alive.length, cz = alive.reduce((a, p) => a + p.z, 0) / alive.length;
    const near = nearestOf(alive, this.x, this.z)!;
    const nd = Math.hypot(near.x - this.x, near.z - this.z);

    if (this.state === "unmask") {
      const t = room.players.get(this.victim);
      this.stateMs -= dtMs; this.atkWind = Math.max(0, this.stateMs); this.softTellMs = this.atkWind; this.anim = "unmask";
      if (t && t.state === "alive") this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z));
      if (this.stateMs > 0) return;
      this.atkWind = 0; this.softTellMs = 0;
      if (t && t.state === "alive") {
        const dd = Math.hypot(t.x - this.x, t.z - this.z);
        this.anim = "attack"; this.holdAnim("attack", HOLD_STRIKE_MS);
        if (dd <= this.radius + 1.9 && room.lineClear(this.x, this.z, t.x, t.z, false)) {
          strike(room, this, t, this.radius + 1.9, () => {
            room.damagePlayer(t, HOLLOW_MINER.dmg * this.dmgScale * (room.director.graceDamageScale?.() ?? 1), this.x, this.z, 2);
            room.lucidity.drain(t, 8);
          });
        }
      }
      this.state = "flee"; this.stateMs = HOLLOW_MINER.fleeMs; this.resetPath();
      return;
    }
    if (this.state === "flee") {
      this.stateMs -= dtMs; this.anim = "flee";
      const dx = this.x - near.x, dz = this.z - near.z, l = Math.hypot(dx, dz) || 1;
      this.walkTo(room, this.x + (dx / l) * 8, this.z + (dz / l) * 8, ENEMY_STATS.hollow_miner.speed * 1.15, dt);
      if (this.stateMs <= 0) { this.state = "rest"; this.stateMs = HOLLOW_MINER.restMs; this.disguise = null; this.pickDisguise(alive); } // back as someone else
      return;
    }
    // disguised: walks with the squad. No footsteps (the client plays none), a locked head, wrong turns.
    if (this.state === "rest") { this.stateMs -= dtMs; if (this.stateMs <= 0) { this.state = "walk_with"; this.stalkMs = HOLLOW_MINER.firstStrikeMs[0] * 0.6 + Math.random() * 30_000; } }
    else this.stalkMs -= dtMs;
    this.detourMs -= dtMs;
    if (this.detourMs <= 0) {
      this.detourMs = 7000 + Math.random() * 6000; this.detour = null;
      if (Math.random() < 0.4) { // a wrong turn: a walkable cell off to one side of the squad
        const [ccx, ccy] = worldToCell(cx, cz);
        for (let i = 0; i < 10 && !this.detour; i++) {
          const nx = ccx + Math.round((Math.random() * 2 - 1) * 9), ny = ccy + Math.round((Math.random() * 2 - 1) * 9);
          if (isWalkable(room.level, nx, ny) && !room.blockFn(nx, ny)) this.detour = cellCenter(nx, ny);
        }
      }
    }
    if (this.state === "walk_with" && this.stalkMs <= 0 && nd < 2.2 && room.lineClear(this.x, this.z, near.x, near.z, false)) {
      this.state = "unmask"; this.stateMs = HOLLOW_MINER.unmaskMs; this.victim = near.id; this.atkWind = this.stateMs; this.softTellMs = this.stateMs; this.anim = "unmask"; this.resetPath();
      return;
    }
    const ready = this.state === "walk_with" && this.stalkMs <= 0; // closes on the nearest miner to arm's length
    const gx = ready ? near.x : this.detour ? this.detour[0] : cx, gz = ready ? near.z : this.detour ? this.detour[1] : cz;
    const dGoal = Math.hypot(gx - this.x, gz - this.z);
    // standing about, not walking on the spot; it lets the squad get a way off before it follows, so it does not stop and start at their heels
    this.standing = !ready && dGoal < (this.detour ? 0.9 : this.standing ? 4.5 : 3);
    if (this.standing) {
      this.anim = "idle";
      // nobody looking: its head is squared on the nearest of them; caught, it is busy looking elsewhere
      this.yaw = Math.atan2(-(near.x - this.x), -(near.z - this.z)) + (seenByAny(room, this.x, this.z) ? Math.PI * 0.6 : 0);
      return;
    }
    this.anim = "walk_with";
    this.walkTo(room, gx, gz, dGoal > 12 ? 4.4 : 3.3, dt);
  }
  protected override decorate(e: SnapshotEntity): void {
    if (this.disguised && this.disguise) e.disguise = this.disguise;
  }
}

// ───────────────────────────── Wave 2: Tessellate + Scrivener ─────────────────────────────
const R2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Tessellate: rests folded flat like a patterned panel; once a miner comes close it unfolds and MIRRORS that one target
 * (step left and it steps its left, back away and it advances, advance and it backs off), drifting a little closer every second.
 * Inside strike range, or when pinned against a wall, it fans open for 1.2 s and snaps shut across a 3 m arc ("Shutter").
 * It can only mirror one miner: everybody else is ignored, so a second player simply walks up to it.
 */
export class Tessellate extends Walker {
  private state: "folded" | "unfold" | "mirror" | "shutter" | "recover" = "folded";
  private stateMs = 0;
  private cdMs = 0;
  private targetId = "";
  private prev: [number, number] | null = null;
  private cornerMs = 0;
  private perched = false;
  /** outward normal of the wall it is folded against, and how far it must still step out to stand */
  private wall: [number, number] | null = null;
  private off = 0;
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "tessellate", hpScale); this.radius = 0.7; this.checkRadius = 1.0; this.dmgScale = dmgScale; }

  private lockOn(t: Player): void { this.targetId = t.id; this.prev = [t.x, t.z]; this.cornerMs = 0; }
  private unfold(room: GameRoom, t: Player): void {
    this.state = "unfold"; this.stateMs = TESSELLATE.unfoldMs; this.lockOn(t);
    this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z));
    room.fxAll("shutter", [R2(this.x), 1.2, R2(this.z)], 0, "unfold");
  }
  override get solid(): boolean { return this.state !== "folded" && this.state !== "unfold"; }
  /** Shooting the panel on the wall wakes it. */
  override takeDamage(amount: number, fromX: number, fromZ: number, knockback: number, room: GameRoom): boolean {
    const dead = super.takeDamage(amount, fromX, fromZ, knockback, room);
    const by = room.players.get(this.lastHitBy);
    if (!dead && this.state === "folded" && by) { if (!this.perched) this.perch(room); this.unfold(room, by); }
    return dead;
  }

  /** Flatten against the nearest wall (model origin 0.25 m out, facing into the room). Open ground: fold where it is. */
  private perch(room: GameRoom): void {
    this.perched = true;
    const cx = Math.floor(this.x / CELL_SIZE), cy = Math.floor(this.z / CELL_SIZE);
    for (let k = 1; k <= 2; k++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      if (isWalkable(room.level, cx + dx * k, cy + dy * k)) continue;
      if (k === 2 && !isWalkable(room.level, cx + dx, cy + dy)) continue;
      if (dx) this.x = (dx > 0 ? (cx + k) * CELL_SIZE - 0.25 : (cx - k + 1) * CELL_SIZE + 0.25);
      else this.z = (dy > 0 ? (cy + k) * CELL_SIZE - 0.25 : (cy - k + 1) * CELL_SIZE + 0.25);
      this.wall = [-dx, -dy]; this.off = this.radius + 0.1 - 0.25;
      this.yaw = Math.atan2(dx, dy);
      return;
    }
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    this.cdMs = Math.max(0, this.cdMs - dtMs);
    if (this.stunned()) { if (this.state === "shutter") { this.state = "mirror"; this.cdMs = Math.max(this.cdMs, 1500); } return; }
    const alive = room.enemies.alive;
    if (alive.length === 0) { this.state = "folded"; this.anim = "folded"; return; }
    const near = nearestOf(alive, this.x, this.z);
    const nd = near ? Math.hypot(near.x - this.x, near.z - this.z) : Infinity;

    if (this.state === "folded") {
      this.anim = "folded"; this.atkWind = 0;
      if (!this.perched) this.perch(room);
      // under your eye it stays a panel on the wall until you are nearly on it
      if (near && nd <= TESSELLATE.wakeRange && room.lineClear(this.x, this.z, near.x, near.z, false) && (nd <= 3 || !seenByAny(room, this.x, this.z))) this.unfold(room, near);
      return;
    }
    if (this.state === "unfold") {
      this.anim = "unfold"; this.stateMs -= dtMs;
      if (this.wall && this.off > 0) { const k = Math.min(this.off, ((this.radius - 0.15) * dtMs) / TESSELLATE.unfoldMs); this.x += this.wall[0] * k; this.z += this.wall[1] * k; this.off -= k; }
      if (this.stateMs <= 0) this.state = "mirror";
      return;
    }
    if (this.state === "shutter") {
      this.anim = "attack_tell";
      const t = room.players.get(this.targetId);
      if (t && this.atkWind > 350) this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z)); // tracks, then commits to the heading
      this.atkWind -= dtMs;
      if (this.atkWind <= 0) {
        this.atkWind = 0; this.anim = "attack"; this.holdAnim("attack", 400);
        const [fx, fz] = [-Math.sin(this.yaw), -Math.cos(this.yaw)];
        for (const p of alive) {
          const dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz) || 1;
          if (d > TESSELLATE.shutterReach + this.radius || (dx * fx + dz * fz) / d < Math.cos(TESSELLATE.shutterHalfDeg * DEG)) continue;
          if (!room.lineClear(this.x, this.z, p.x, p.z, false)) continue;
          strike(room, this, p, TESSELLATE.shutterReach + this.radius, () => {
            room.damagePlayer(p, ENEMY_STATS.tessellate.dmg * this.dmgScale * (room.director.graceDamageScale?.() ?? 1), this.x, this.z, 2.0);
            room.lucidity.drain(p, TESSELLATE.lucidity);
          });
        }
        room.fxAll("shutter", [R2(this.x), 1.2, R2(this.z)], 0, "snap");
        this.state = "recover"; this.stateMs = 900; this.cdMs = TESSELLATE.cooldownMs;
      }
      return;
    }
    if (this.state === "recover") {
      this.stateMs -= dtMs;
      if (this.stateMs <= 0) this.state = "mirror";
      return;
    }

    // mirror
    if (!near || nd > TESSELLATE.restRange) { this.state = "folded"; this.targetId = ""; return; }
    let tgt = room.players.get(this.targetId);
    if (!tgt || tgt.state !== "alive") { this.lockOn(near); tgt = near; }
    const dx = tgt.x - this.x, dz = tgt.z - this.z, gap = Math.hypot(dx, dz) || 1;
    const ax = dx / gap, az = dz / gap;                       // unit vector Tessellate -> target
    const pdx = tgt.x - this.prev![0], pdz = tgt.z - this.prev![1];
    this.prev = [tgt.x, tgt.z];
    const r = pdx * ax + pdz * az;                            // target motion along the axis (+ = backing away)
    const tx = pdx - r * ax, tz = pdz - r * az;               // target motion across the axis
    let mx = r * ax - tx, mz = r * az - tz;                   // radial copied (keeps the gap), lateral mirrored
    // drift closer unless the target is walking at it; far gaps close faster
    const walkingAtIt = r < -0.01;
    let close = walkingAtIt ? 0 : TESSELLATE.drift;
    if (gap > TESSELLATE.holdDist) close += Math.min(ENEMY_STATS.tessellate.speed * 0.6, (gap - TESSELLATE.holdDist) * 0.8);
    mx += ax * close * dt; mz += az * close * dt;
    const cap = this.spd(room, ENEMY_STATS.tessellate.speed, 1) * dt, ml = Math.hypot(mx, mz);
    if (ml > cap) { mx = (mx / ml) * cap; mz = (mz / ml) * cap; }
    const ox = this.x, oz = this.z;
    if (ml > 1e-4) [this.x, this.z] = resolveCollision(room.level, ox + mx, oz + mz, this.radius, room.blockFn);
    const moved = Math.hypot(this.x - ox, this.z - oz);
    this.yaw = Math.atan2(-(tgt.x - this.x), -(tgt.z - this.z));
    // animation: lateral steps read as the mirror steps, axial ones as a walk
    if (moved < 0.004) this.anim = "idle";
    else {
      const lat = (this.x - ox) * -az + (this.z - oz) * ax;   // + = to Tessellate's own left (it faces the target)
      this.anim = Math.abs(lat) > moved * 0.6 ? (lat > 0 ? "mirror_step_L" : "mirror_step_R") : "walk";
    }
    // pinned: the target is advancing and a wall stops the retreat
    this.cornerMs = walkingAtIt && ml > cap * 0.5 && moved < ml * 0.35 && gap < TESSELLATE.holdDist ? this.cornerMs + dtMs : Math.max(0, this.cornerMs - dtMs * 2);
    if (this.cdMs <= 0 && tgt.state === "alive" && (gap <= TESSELLATE.strikeDist || this.cornerMs > 600) && room.lineClear(this.x, this.z, tgt.x, tgt.z, false)) {
      this.state = "shutter"; this.atkWind = TESSELLATE.shutterMs; this.anim = "attack_tell"; this.cornerMs = 0;
      room.fxAll("shutter", [R2(this.x), 1.2, R2(this.z)], 0, "open");
    }
  }
  protected override decorate(e: SnapshotEntity): void { e.alert = this.state === "folded" ? 0 : this.state === "shutter" ? 1 : 0.5; }
}

interface InkRing { x: number; z: number; r: number; closeMs: number; lifeMs: number; burnMs: number }

/**
 * Scrivener: never chases. Shuffles about keeping its distance, then writes a ring of ink around a miner over 2 s ("Ledger ring").
 * Anyone inside when the ring closes is hurt; closed rings stay as slow ground, so the safe floor shrinks the longer it lives.
 * A flare or a held headlamp burns script away; killing the Scrivener erases every ring (they live on it).
 */
export class Scrivener extends Walker {
  private rings: InkRing[] = [];
  private castCd: number = SCRIVENER.firstDelayMs;
  private writing: InkRing | null = null;
  private lead: { id: string; x: number; z: number } | null = null;
  private hide: [number, number] | null = null;
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "scrivener", hpScale); this.radius = 0.4; this.checkRadius = 0.8; this.dmgScale = dmgScale; }

  get ringCount(): number { return this.rings.length; }
  /** test hook */
  ringsView(): ReadonlyArray<Readonly<InkRing>> { return this.rings; }

  private dropRing(room: GameRoom, r: InkRing, fx = true): void {
    const i = this.rings.indexOf(r);
    if (i >= 0) this.rings.splice(i, 1);
    if (this.writing === r) { this.writing = null; this.atkWind = 0; }
    if (fx) room.fxAll("ink_ring", [R2(r.x), 0.1, R2(r.z)], r.r, "burn");
  }

  private tickRings(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    for (const r of [...this.rings]) {
      if (r.closeMs > 0) {
        if (litBy(room, r.x, r.z, 0)) { this.dropRing(room, r); continue; } // a flare ruins the page mid-line
        r.closeMs -= dtMs;
        if (r.closeMs > 0) continue;
        r.closeMs = 0; r.lifeMs = SCRIVENER.ringLifeMs;
        if (this.writing === r) { this.writing = null; this.atkWind = 0; this.holdAnim("attack", 300); }
        for (const p of room.enemies.alive) {
          if (Math.hypot(p.x - r.x, p.z - r.z) > r.r + 0.1) continue;
          strike(room, this, p, r.r + 0.1, () => {
            room.damagePlayer(p, SCRIVENER.dmg * this.dmgScale * (room.director.graceDamageScale?.() ?? 1), r.x, r.z, 0.8, "scrivener");
            room.lucidity.drain(p, SCRIVENER.lucidity);
          }, r);
        }
        room.fxAll("ink_ring", [R2(r.x), 0.1, R2(r.z)], r.r, "close");
        continue;
      }
      r.lifeMs -= dtMs;
      if (r.lifeMs <= 0 || litBy(room, r.x, r.z, r.r * 0.5)) { this.dropRing(room, r, true); continue; }
      let lit = false;
      for (const p of room.enemies.alive) {
        if (p.headlamp && isLookingAt(room, p, r.x, r.z, 22, 7)) lit = true;
        if (Math.hypot(p.x - r.x, p.z - r.z) <= r.r) { // slow ground
          p.slowK = p.slowUntilTick > room.tick ? Math.max(p.slowK, SCRIVENER.slowK) : SCRIVENER.slowK;
          p.slowUntilTick = Math.max(p.slowUntilTick, room.tick + 4);
        }
      }
      r.burnMs = lit ? r.burnMs + dtMs : Math.max(0, r.burnMs - dtMs * 0.5);
      if (r.burnMs >= SCRIVENER.lampBurnMs) this.dropRing(room, r, true);
    }
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    this.tickRings(room, dt);
    if (this.writing && this.atkWind > 0) this.atkWind = Math.max(1, this.writing.closeMs);
    // light on its page: it recoils, and the half-written line is lost
    if (this.staggerMs <= 0 && litBy(room, this.x, this.z, 1)) { this.staggerMs = 800; this.flinchMs = 800; }
    if (this.stunned()) { if (this.writing) this.dropRing(room, this.writing); if (this.staggerMs > 0 && this.anim === "stagger" && litBy(room, this.x, this.z, 1.5)) this.anim = "flinch_light"; return; }
    if (this.writing) { this.anim = "write_floor"; return; }
    this.castCd = Math.max(0, this.castCd - dtMs);
    const alive = room.enemies.alive;
    const t = nearestOf(alive, this.x, this.z);
    if (!t) { this.wander(room, this.spd(room, ENEMY_STATS.scrivener.speed, 1), dt, 5); if (this.anim === "walk") this.anim = "write_wall"; return; }
    const d = Math.hypot(t.x - this.x, t.z - this.z);
    if (this.castCd <= 0 && d <= SCRIVENER.castRange && this.rings.length < SCRIVENER.maxRings && room.lineClear(this.x, this.z, t.x, t.z, false)) {
      // on the move, the line is written a step ahead: it shuts the way instead of chasing your heels
      const [ax, az] = this.lead && this.lead.id === t.id && Math.hypot(t.x - this.lead.x, t.z - this.lead.z) > 0.04 ? [t.x - this.lead.x, t.z - this.lead.z] : [0, 0];
      const al = Math.hypot(ax, az) || 1, lx = t.x + (ax / al) * 1.2, lz = t.z + (az / al) * 1.2;
      const [rx, rz] = room.lineClear(t.x, t.z, lx, lz, false) ? [lx, lz] : [t.x, t.z];
      const ring: InkRing = { x: rx, z: rz, r: SCRIVENER.ringR, closeMs: SCRIVENER.writeMs, lifeMs: SCRIVENER.ringLifeMs, burnMs: 0 };
      this.rings.push(ring); this.writing = ring; this.atkWind = SCRIVENER.writeMs; this.castCd = SCRIVENER.cooldownMs;
      this.anim = "write_floor"; this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z)); this.resetPath();
      room.fxAll("ink_ring", [R2(ring.x), 0.1, R2(ring.z)], ring.r, "write");
      return;
    }
    const spd = this.spd(room, ENEMY_STATS.scrivener.speed, 1);
    this.lead = { id: t.id, x: t.x, z: t.z };
    if (d < 14 && seenByAny(room, this.x, this.z)) this.hide ??= hidingSpot(room, this.x, this.z, 3, 8);
    if (this.hide) { // slips out of the light before it writes again
      this.anim = "write_wall";
      if (this.walkTo(room, this.hide[0], this.hide[1], spd * 1.8, dt) < 1 || this.pathFailed) this.hide = null;
    } else if (d < SCRIVENER.keepAway) { // keeps its distance: shuffles away along whatever wall it can reach
      this.anim = "write_wall";
      this.backAway(room, t.x, t.z, 6, spd * 1.15, dt);
    } else {
      this.wander(room, spd, dt, 6); if (this.anim === "walk") this.anim = "write_wall";
    }
  }
  protected override decorate(e: SnapshotEntity): void {
    if (!this.rings.length) return;
    const rg: number[] = [];
    for (const r of this.rings) rg.push(R2(r.x), R2(r.z), R2(r.r), Math.max(0, Math.round(r.closeMs / 50) * 50));
    e.rg = rg;
  }
}

// ───────────────────────────── Wave 3: Tick Heap, The Weight, Shadowcaster ─────────────────────────────
const cue = (room: GameRoom, x: number, z: number, text: string, value = 0) => room.fxAll("cue", [R2(x), 1, R2(z)], value, text);
/** Grace-scaled damage, same rule as every melee. */
const hurt = (room: GameRoom, p: Player, amt: number, x: number, z: number, knock = 0) => room.damagePlayer(p, amt * (room.director.graceDamageScale?.() ?? 1), x, z, knock);

/**
 * Tick Heap: blind. It goes to the loudest recent noise, rears for 1.2 s beside whoever made it and leaps onto their back.
 * Latched it slows them and clicks (drawing others), then bites. A teammate's hit or a flare knocks it off; it lets go eventually.
 */
export class TickHeap extends Walker {
  private state: "hunt" | "rear" | "leap" | "latched" = "hunt";
  private stateMs = 0;
  private cdMs = 0;
  private victim = "";
  private heard = 0;
  private listenMs = 0;
  private lure: [number, number] | null = null;
  private freshMs = 0;
  private clickMs = 0;
  private biteAcc = 0;
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "tick_heap", hpScale); this.radius = 0.55; this.checkRadius = 0.9; this.dmgScale = dmgScale; }
  override get canHear(): boolean { return true; }
  override summon(x: number, z: number): void { this.lure = [x, z]; this.freshMs = TICK_HEAP.freshMs; }
  get latchedOn(): string { return this.state === "latched" ? this.victim : ""; }
  override get solid(): boolean { return this.state !== "latched" && this.state !== "leap"; }

  private letGo(room: GameRoom): void {
    this.state = "hunt"; this.victim = ""; this.cdMs = TICK_HEAP.cooldownMs; this.lure = null; this.freshMs = 0; this.heard = room.tick;
    cue(room, this.x, this.z, "tick_heap:off");
  }

  override takeDamage(amount: number, fromX: number, fromZ: number, knockback: number, room: GameRoom): boolean {
    if (this.state === "latched") {
      if (this.lastHitBy === this.victim) return false; // you cannot reach your own back
      const dead = super.takeDamage(amount, fromX, fromZ, knockback, room);
      this.letGo(room); this.stagger(700);
      return dead;
    }
    return super.takeDamage(amount, fromX, fromZ, knockback, room);
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    this.cdMs = Math.max(0, this.cdMs - dtMs);
    this.freshMs = Math.max(0, this.freshMs - dtMs);
    if (this.state === "latched") { this.tickLatched(room, dt); return; }
    if (this.stunned()) { if (this.state !== "hunt") this.state = "hunt"; return; }
    const n = loudestNoise(room, this.x, this.z, this.heard, TICK_HEAP.hearing);
    if (n) { this.heard = n.tick; this.lure = [n.x, n.z]; this.freshMs = TICK_HEAP.freshMs; }

    if (this.state === "rear" || this.state === "leap") {
      this.stateMs -= dtMs;
      const t = room.players.get(this.victim);
      if (this.state === "rear") {
        this.anim = "attack_tell"; this.atkWind = Math.max(1, this.stateMs);
        if (t) this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z));
        if (this.stateMs <= 0) { this.state = "leap"; this.stateMs = TICK_HEAP.leapMs; this.atkWind = 0; cue(room, this.x, this.z, "tick_heap:leap"); }
        return;
      }
      this.anim = "leap";
      if (t) { const k = Math.min(1, dtMs / Math.max(dtMs, this.stateMs + dtMs)); this.x += (t.x - this.x) * k; this.z += (t.z - this.z) * k; }
      if (this.stateMs > 0) return;
      if (t && t.state === "alive" && Math.hypot(t.x - this.x, t.z - this.z) <= TICK_HEAP.latchReach && !room.enemies.enemies.some((e) => e !== this && e instanceof TickHeap && e.latchedOn === t.id)) {
        this.state = "latched"; this.stateMs = 0; this.clickMs = 400; this.biteAcc = 0; cue(room, t.x, t.z, "tick_heap:latch");
      } else { this.state = "hunt"; this.cdMs = 1500; }
      return;
    }

    // hunt: walk to the noise, or shuffle about when it is quiet
    if (this.lure) {
      const fast = this.freshMs > 0;
      const d = this.walkTo(room, this.lure[0], this.lure[1], this.spd(room, fast ? TICK_HEAP.rushSpeed : ENEMY_STATS.tick_heap.speed, 1), dt);
      this.anim = "walk";
      if (d < 0.9) { this.lure = null; this.listenMs = 12_000; }
    } else if (this.listenMs > 0) {
      this.listenMs -= dtMs; this.anim = "idle"; // not a click, not a twitch: still there
    } else {
      this.wander(room, this.spd(room, ENEMY_STATS.tick_heap.speed * 0.6, 1), dt, 5);
      if (this.anim === "idle") this.anim = "seethe";
    }
    // it can only find someone it has just heard, and only up close
    if (this.cdMs <= 0 && this.freshMs > 0) {
      const t = nearestOf(room.enemies.alive, this.x, this.z);
      if (t && Math.hypot(t.x - this.x, t.z - this.z) <= TICK_HEAP.rearReach && room.lineClear(this.x, this.z, t.x, t.z, false)) {
        this.state = "rear"; this.stateMs = TICK_HEAP.rearMs; this.victim = t.id; this.atkWind = TICK_HEAP.rearMs; this.anim = "attack_tell"; this.resetPath();
        cue(room, this.x, this.z, "tick_heap:rear");
      }
    }
  }

  private tickLatched(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    const t = room.players.get(this.victim);
    if (!t || t.state !== "alive" || litBy(room, t.x, t.z, 0)) { this.letGo(room); return; }
    this.stateMs += dtMs; this.anim = "latched"; this.atkWind = 0;
    this.x = t.x + Math.sin(t.yaw) * 0.25; this.z = t.z + Math.cos(t.yaw) * 0.25; this.yaw = t.yaw; // on their back
    t.slowK = t.slowUntilTick > room.tick ? Math.max(t.slowK, TICK_HEAP.slowK) : TICK_HEAP.slowK;
    t.slowUntilTick = Math.max(t.slowUntilTick, room.tick + 4);
    this.clickMs -= dtMs;
    if (this.clickMs <= 0) { this.clickMs = TICK_HEAP.clickMs; room.emitNoise(t.x, t.z, TICK_HEAP.clickRadius, this.id, "tick_click"); cue(room, t.x, t.z, "tick_heap:click"); }
    if (this.stateMs >= TICK_HEAP.biteAfterMs) {
      this.biteAcc += dt;
      if (this.biteAcc >= 1) { this.biteAcc -= 1; hurt(room, t, ENEMY_STATS.tick_heap.dmg * this.dmgScale, this.x, this.z); }
    }
    // alone there is nobody to knock it off, so it drops sooner
    if (this.stateMs >= (room.players.size > 1 ? TICK_HEAP.giveUpMs : TICK_HEAP.soloGiveUpMs)) this.letGo(room);
  }
  protected override decorate(e: SnapshotEntity): void {
    if (this.state === "latched") { e.pos = [e.pos[0], 1.05, e.pos[2]]; e.anim = "latched"; }
  }
}

/**
 * The Weight: waits on the ceiling. Stop or pass beneath it and dust trickles for over two seconds, then it drops and pins one miner.
 * They can look, lamp and swing but not walk; a breath meter runs out, then it crushes. A teammate lifts it, a flare rolls it off.
 */
export class Weight extends Walker {
  private state: "ceiling" | "tell" | "drop" | "pin" | "roll" | "crawl" = "ceiling";
  private stateMs = 0;
  private victim = "";
  private liftMs = 0;
  private breathMs = 0;
  private acc = 0;
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "weight", hpScale); this.radius = 0.8; this.checkRadius = 1.1; this.dmgScale = dmgScale; }
  get pinning(): string { return this.state === "pin" ? this.victim : ""; }
  get onCeiling(): boolean { return this.state === "ceiling" || this.state === "tell"; }
  override get solid(): boolean { return !this.onCeiling && this.state !== "drop" && this.state !== "pin"; }
  private creak(room: GameRoom): void { this.state = "tell"; this.stateMs = WEIGHT.tellMs; this.atkWind = WEIGHT.tellMs; cue(room, this.x, this.z, "weight:creak", WEIGHT.tellMs); }

  private release(room: GameRoom): void {
    const t = room.players.get(this.victim);
    if (t) t.pinnedUntilTick = 0;
    this.victim = ""; this.state = "roll"; this.stateMs = WEIGHT.rollMs; cue(room, this.x, this.z, "weight:roll");
  }
  override takeDamage(amount: number, fromX: number, fromZ: number, knockback: number, room: GameRoom): boolean {
    const dead = super.takeDamage(amount, fromX, fromZ, this.state === "pin" || this.onCeiling ? 0 : knockback, room);
    if (dead) { const t = room.players.get(this.victim); if (t) t.pinnedUntilTick = 0; }
    else if (this.state === "ceiling") this.creak(room); // shot off its perch: it lets go, after the usual warning
    return dead;
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    if (this.state === "pin") { this.tickPin(room, dt); return; }
    if (this.state !== "drop" && this.stunned()) { if (this.state === "tell") { this.state = "ceiling"; this.atkWind = 0; } return; }
    const alive = room.enemies.alive;
    if (this.state === "ceiling") {
      this.anim = "ceiling_sag"; this.atkWind = 0;
      const t = nearestOf(alive, this.x, this.z);
      if (t && Math.hypot(t.x - this.x, t.z - this.z) <= WEIGHT.triggerM) this.creak(room);
      return;
    }
    if (this.state === "tell") {
      this.anim = "attack_tell"; this.stateMs -= dtMs; this.atkWind = Math.max(1, this.stateMs);
      if (this.stateMs <= 0) { this.state = "drop"; this.stateMs = WEIGHT.dropMs; this.atkWind = 0; }
      return;
    }
    if (this.state === "drop") {
      this.anim = "drop"; this.stateMs -= dtMs;
      if (this.stateMs > 0) return;
      cue(room, this.x, this.z, "weight:land");
      const t = nearestOf(alive, this.x, this.z);
      const busy = room.enemies.enemies.some((e) => e !== this && e instanceof Weight && e.pinning !== "");
      if (t && !busy && Math.hypot(t.x - this.x, t.z - this.z) <= WEIGHT.pinReach) {
        this.state = "pin"; this.victim = t.id; this.liftMs = 0; this.acc = 0; this.stateMs = 0;
        this.breathMs = WEIGHT.breathMs; // same on every Scares setting: Soft is never harsher than Full
        this.x = t.x; this.z = t.z; this.holdAnim("attack", 250);
      } else { this.state = "crawl"; this.stateMs = WEIGHT.exposedMs; }
      return;
    }
    if (this.state === "roll") { this.anim = "roll_off"; this.stateMs -= dtMs; if (this.stateMs <= 0) { this.state = "crawl"; this.stateMs = WEIGHT.exposedMs; } return; }
    // crawl: slow and exposed, then it climbs back up where it is
    this.stateMs -= dtMs;
    this.wander(room, ENEMY_STATS.weight.speed, dt, 3); if (this.anim === "walk") this.anim = "crawl";
    if (this.stateMs <= 0) {
      this.state = "ceiling"; cue(room, this.x, this.z, "weight:climb");
      // nobody saw it go up: it is over the way ahead now
      if (!seenByAny(room, this.x, this.z)) {
        const t = nearestOf(alive, this.x, this.z);
        const ahead = t && routeCells(room.level, Math.random).map(([cx, cy]) => cellCenter(cx, cy))
          .find(([x, z]) => { const d = Math.hypot(x - t.x, z - t.z); return d > 8 && d < 20 && !alive.some((p) => room.lineClear(p.x, p.z, x, z, false)); });
        if (ahead) [this.x, this.z] = ahead;
      }
    }
  }

  private tickPin(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    const t = room.players.get(this.victim);
    if (!t || t.state !== "alive" || litBy(room, this.x, this.z, 0)) { this.release(room); return; }
    this.anim = "pin"; this.x = t.x; this.z = t.z; this.stateMs += dtMs;
    t.pinnedUntilTick = room.tick + 4;
    const helpers = room.enemies.alive.filter((p) => p !== t && Math.hypot(p.x - t.x, p.z - t.z) <= WEIGHT.liftReach).length;
    if (helpers > 0) this.liftMs += dtMs * (helpers >= 2 ? WEIGHT.liftMs / WEIGHT.liftMsTwo : 1); else this.liftMs = Math.max(0, this.liftMs - dtMs);
    if (this.liftMs >= WEIGHT.liftMs || this.stateMs >= WEIGHT.maxPinMs) { this.release(room); return; }
    this.breathMs -= dtMs;
    if (this.breathMs <= 0) {
      this.acc += dt;
      if (this.acc >= 1) { this.acc -= 1; hurt(room, t, ENEMY_STATS.weight.dmg * this.dmgScale, this.x, this.z); cue(room, this.x, this.z, "weight:crush"); }
    }
  }
  protected override decorate(e: SnapshotEntity): void {
    // ceiling origin, then it travels down to the floor during the 350 ms drop
    const y = this.onCeiling ? CEIL.y : this.state === "drop" ? CEIL.y * Math.max(0, this.stateMs / WEIGHT.dropMs) : 0;
    if (y) e.pos = [e.pos[0], R2(y), e.pos[2]];
    if (this.state === "ceiling") e.anim = "ceiling_sag";
  }
}

/**
 * Shadowcaster: a lamp for a head. It aims (2 s, your shadow stretches ahead of you), holds you in the beam while your view
 * washes out, then rushes down it. Break line of sight or hit it hard to crack the lens. It throws shared, harmless shadow shapes on walls.
 */
export class Shadowcaster extends Walker {
  private state: "roam" | "aim" | "hold" | "rush" | "broken" = "roam";
  private stateMs = 0;
  private cdMs = 2500;
  private victim = "";
  private beam = 0;
  private shadow: number[] | null = null;
  private shadowMs = 0;
  private spin = 0;
  private hide: [number, number] | null = null;
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "shadowcaster", hpScale); this.radius = 0.45; this.checkRadius = 0.9; this.dmgScale = dmgScale; }

  private cancel(cooldown: number): void { this.state = "roam"; this.victim = ""; this.beam = 0; this.atkWind = 0; this.cdMs = cooldown; }

  override takeDamage(amount: number, fromX: number, fromZ: number, knockback: number, room: GameRoom): boolean {
    const beaming = this.state === "aim" || this.state === "hold";
    const dead = super.takeDamage(amount, fromX, fromZ, knockback, room);
    if (!dead && beaming && amount >= this.maxHp * SHADOWCASTER.breakDmgFrac) {
      this.cancel(SHADOWCASTER.cooldownMs); this.state = "broken"; this.stateMs = SHADOWCASTER.breakMs; this.stagger(SHADOWCASTER.breakStaggerMs);
      cue(room, this.x, this.z, "shadowcaster:break");
    }
    return dead;
  }

  /** Cast a ray from the lamp to the first wall and put a shape there. */
  private throwShadow(room: GameRoom): void {
    this.spin += 1.9;
    const a = this.spin, dx = Math.sin(a), dz = Math.cos(a);
    let d = 1;
    while (d < SHADOWCASTER.shadowRangeM && room.lineClear(this.x, this.z, this.x + dx * d, this.z + dz * d, false)) d += 0.4;
    if (d >= SHADOWCASTER.shadowRangeM || d < 2.5) { this.shadow = null; return; }
    const r = d - 0.5;
    this.shadow = [R2(this.x + dx * r), R2(this.z + dz * r), R2(Math.atan2(-dx, -dz)), Math.floor(Math.abs(this.spin * 7)) % 4];
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    this.cdMs = Math.max(0, this.cdMs - dtMs);
    this.shadowMs -= dtMs;
    if (this.shadowMs <= 0) { this.shadowMs = 3500; this.throwShadow(room); }
    if (this.state === "broken") { this.stateMs -= dtMs; this.anim = "lens_break"; if (this.stateMs <= 0) this.state = "roam"; return; }
    if (this.stunned()) { if (this.state !== "roam") this.cancel(SHADOWCASTER.cooldownMs); return; }
    const alive = room.enemies.alive;
    if (this.state === "aim" || this.state === "hold") {
      const t = room.players.get(this.victim);
      const d = t ? Math.hypot(t.x - this.x, t.z - this.z) : Infinity;
      if (!t || t.state !== "alive" || d > SHADOWCASTER.sightM + 2 || !room.lineClear(this.x, this.z, t.x, t.z, false)) { this.cancel(2500); cue(room, this.x, this.z, "shadowcaster:lost"); return; }
      this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z)); this.beam = d;
      this.stateMs -= dtMs; this.anim = "aim";
      if (this.state === "aim") {
        this.atkWind = Math.max(1, this.stateMs);
        if (this.stateMs <= 0) { this.state = "hold"; this.stateMs = SHADOWCASTER.holdMs; this.atkWind = 0; cue(room, t.x, t.z, "shadowcaster:expose"); }
        return;
      }
      const k = Math.min(1, 1 - this.stateMs / SHADOWCASTER.holdMs);
      t.exposure = Math.max(t.exposedUntilTick && t.exposedUntilTick > room.tick ? t.exposure ?? 0 : 0, k); t.exposedUntilTick = room.tick + 6;
      room.lucidity.drain(t, SHADOWCASTER.drainPerS * dt);
      if (this.stateMs <= 0) { this.state = "rush"; this.stateMs = SHADOWCASTER.rushMaxMs; cue(room, this.x, this.z, "shadowcaster:rush"); }
      return;
    }
    if (this.state === "rush") {
      const t = room.players.get(this.victim);
      this.stateMs -= dtMs; this.anim = "rush";
      if (!t || t.state !== "alive" || this.stateMs <= 0) { this.cancel(SHADOWCASTER.cooldownMs); return; }
      const d = Math.hypot(t.x - this.x, t.z - this.z); this.beam = d;
      t.exposure = 1; t.exposedUntilTick = room.tick + 6;
      if (d <= SHADOWCASTER.strikeReach && room.lineClear(this.x, this.z, t.x, t.z, false)) {
        this.holdAnim("attack", 250); hurt(room, t, ENEMY_STATS.shadowcaster.dmg * this.dmgScale, this.x, this.z, 1.6);
        this.cancel(SHADOWCASTER.cooldownMs);
        return;
      }
      this.walkTo(room, t.x, t.z, SHADOWCASTER.rushSpeed, dt);
      return;
    }
    // roam, projecting; keeps its body behind its light
    const t = nearestOf(alive, this.x, this.z);
    const d = t ? Math.hypot(t.x - this.x, t.z - this.z) : Infinity;
    if (t && this.cdMs <= 0 && d <= SHADOWCASTER.sightM && d > SHADOWCASTER.strikeReach && room.lineClear(this.x, this.z, t.x, t.z, false)) {
      this.state = "aim"; this.stateMs = SHADOWCASTER.aimMs; this.victim = t.id; this.atkWind = SHADOWCASTER.aimMs; this.anim = "aim"; this.resetPath();
      this.yaw = Math.atan2(-(t.x - this.x), -(t.z - this.z)); cue(room, this.x, this.z, "shadowcaster:aim");
      return;
    }
    if (t && this.cdMs > 1000 && d < SHADOWCASTER.sightM && seenByAny(room, this.x, this.z)) this.hide ??= hidingSpot(room, this.x, this.z, 4, 10);
    if (this.hide) {
      this.anim = "walk";
      if (this.walkTo(room, this.hide[0], this.hide[1], SHADOWCASTER.rushSpeed * 0.8, dt) < 1 || this.pathFailed) this.hide = null;
    } else if (t && d < SHADOWCASTER.keepM) {
      this.anim = "walk";
      this.backAway(room, t.x, t.z, 6, this.spd(room, ENEMY_STATS.shadowcaster.speed, 1), dt);
    } else {
      this.wander(room, this.spd(room, ENEMY_STATS.shadowcaster.speed * 0.7, 1), dt, 6);
      if (this.anim === "idle") this.anim = "project";
    }
  }
  protected override decorate(e: SnapshotEntity): void {
    if (this.beam && (this.state === "aim" || this.state === "hold" || this.state === "rush")) e.bm = R2(this.beam);
    if (this.shadow) e.sw = this.shadow;
    e.alert = this.state === "roam" ? 0.2 : 1;
  }
}

/**
 * Surveyor: a walking frame of rods that only moves and strikes along the grid axes, like a rook. Line up with it and it snaps a
 * chalk line down the floor and thrusts 6 m along it. Stand on the diagonal and it has to stop and re-align.
 */
export class Surveyor extends Walker {
  private state: "walk" | "align" | "tell" | "thrust" = "walk";
  private stateMs = 0;
  private cdMs = 1500;
  private axis: 0 | 1 = 0; // 0 = along x, 1 = along z
  /** set where the floor places it: it has not moved yet */
  waiting = false;
  constructor(id: string, hpScale = 1, dmgScale = 1) { super(id, "surveyor", hpScale); this.radius = 0.45; this.checkRadius = 0.9; this.dmgScale = dmgScale; }
  /** Turn down its axis toward (dx, dz). Nearly level with them it keeps the way it faces, or it would spin end for end every tick. */
  private face(dx: number, dz: number): void {
    const along = this.axis === 0 ? -Math.sin(this.yaw) : -Math.cos(this.yaw), d = this.axis === 0 ? dx : dz;
    if (Math.abs(along) > 0.9 && Math.abs(d) < 0.5) return;
    this.yaw = this.axis === 0 ? Math.atan2(-Math.sign(dx || 1), 0) : Math.atan2(0, -Math.sign(dz || 1));
  }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    this.cdMs = Math.max(0, this.cdMs - dtMs);
    if (this.stunned()) { if (this.state !== "walk") { this.state = "walk"; this.cdMs = Math.max(this.cdMs, 1200); } return; }
    if (this.state === "tell") {
      this.anim = "attack_tell"; this.stateMs -= dtMs; this.atkWind = Math.max(1, this.stateMs);
      if (this.stateMs > 0) return;
      this.atkWind = 0; this.state = "thrust"; this.stateMs = SURVEYOR.thrustMs + SURVEYOR.recoverMs;
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      for (const p of room.enemies.alive) {
        const dx = p.x - this.x, dz = p.z - this.z, along = dx * fx + dz * fz;
        if (along < -0.2 || along > SURVEYOR.reach || Math.abs(dx * fz - dz * fx) > SURVEYOR.halfWidth || !room.lineClear(this.x, this.z, p.x, p.z, false)) continue;
        hurt(room, p, ENEMY_STATS.surveyor.dmg * this.dmgScale, this.x, this.z, 1.4);
      }
      cue(room, this.x, this.z, "surveyor:thrust");
      return;
    }
    if (this.state === "thrust") {
      this.stateMs -= dtMs; this.anim = this.stateMs > SURVEYOR.recoverMs ? "attack" : "idle";
      if (this.stateMs <= 0) { this.state = "walk"; this.cdMs = SURVEYOR.cooldownMs; }
      return;
    }
    if (this.state === "align") {
      this.anim = "align"; this.stateMs -= dtMs;
      if (this.stateMs <= 0) this.state = "walk";
      return;
    }
    const t = nearestOf(room.enemies.alive, this.x, this.z);
    const d = t ? Math.hypot(t.x - this.x, t.z - this.z) : Infinity;
    if (!t || d > SURVEYOR.sightM) { this.wander(room, ENEMY_STATS.surveyor.speed * 0.5, dt, 6); if (this.anim === "idle") this.anim = "plumb_swing"; return; }
    const dx = t.x - this.x, dz = t.z - this.z, ax = Math.abs(dx), az = Math.abs(dz);
    // it waits, a frame of rods among the props, until you step onto its line or close on it
    if (this.waiting) {
      const onLine = Math.min(ax, az) <= SURVEYOR.halfWidth && d <= SURVEYOR.reach + 1;
      if (!(onLine || d < 6 || this.hp < this.maxHp) || !room.lineClear(this.x, this.z, t.x, t.z, false)) { this.anim = "idle"; return; }
      this.waiting = false;
    }
    // the rook picks the axis with the longer leg; flipping it costs a full second of standing still
    const want: 0 | 1 = this.axis === 0 ? (az > ax + 0.6 ? 1 : 0) : (ax > az + 0.6 ? 0 : 1);
    if (want !== this.axis) {
      this.axis = want; this.face(dx, dz);
      if (d < 10) { this.state = "align"; this.stateMs = SURVEYOR.alignMs; this.anim = "align"; cue(room, this.x, this.z, "surveyor:align"); return; }
    }
    const along = this.axis === 0 ? ax : az, across = this.axis === 0 ? az : ax;
    const clear = room.lineClear(this.x, this.z, t.x, t.z, false);
    if (this.cdMs <= 0 && clear && across <= SURVEYOR.halfWidth && along <= SURVEYOR.reach - 0.3) {
      this.face(dx, dz); this.state = "tell"; this.stateMs = SURVEYOR.tellMs; this.atkWind = SURVEYOR.tellMs; this.anim = "attack_tell";
      cue(room, this.x, this.z, "surveyor:line");
      return;
    }
    const speed = this.spd(room, ENEMY_STATS.surveyor.speed, 1);
    if (!clear) { this.walkTo(room, t.x, t.z, speed, dt); this.anim = "walk"; return; }
    // one axis at a time: first close up along the long leg, then slide across to line up
    const step = speed * dt;
    const onLong = along > 3.5;
    const useX = onLong ? this.axis === 0 : this.axis === 1;
    const delta = useX ? dx : dz;
    const move = Math.sign(delta) * Math.min(step, Math.abs(delta));
    const ox = this.x, oz = this.z;
    if (move) this.slide(room, useX ? Math.sign(move) : 0, useX ? 0 : Math.sign(move), Math.abs(move), dt, room.blockFn);
    this.face(dx, dz);
    this.anim = Math.hypot(this.x - ox, this.z - oz) > 0.01 ? "walk" : "plumb_swing";
  }
  protected override decorate(e: SnapshotEntity): void { if (this.state === "tell") e.bm = SURVEYOR.reach; }
}

// ───────────────────────────── Manager / spawn tables ─────────────────────────────
interface SpawnPlan { arch: SpawnArch; count: number }

/** Floor spawn table: driven by the difficulty curve in shared/constants.ts (tuningFor), scaled a little by squad size. */
export function spawnPlan(floor: number, playerCount: number, tuning?: FloorTuning): SpawnPlan[] {
  const t = tuning ?? tuningFor(floor);
  const order: SpawnArch[] = ["static_husk", "spiral_hound", "mimic", "grinning_man", "shadow_tall"];
  return order.map((arch) => ({ arch, count: scaledCount(arch, t.counts[arch], playerCount) })).filter((p) => p.count > 0);
}

const newId = () => "e" + randomBytes(5).toString("hex");

/** How far (in cells of path from the lift) monsters are placed when the floor has room: floors 1-2, then deeper. */
export const OPENING_CELLS_EARLY = 14, OPENING_CELLS = 10;

export class EnemyManager {
  readonly enemies: Enemy[] = [];
  /** Living players, refreshed each update; AI reads this instead of re-filtering. */
  alive: Player[] = [];
  private foremanSpawned = false;
  /** evolution roll context for this floor (null = nobody prepared one: no mutations) and the director's late-spawn slot counter */
  private evoCtx: SpawnCtx | null = null;
  private lateSlot = 0;
  private populated = false;
  private howlLastTick = -1e9;
  /** Squad-wide Howler cooldown (60 s). */
  howlReady(tick: number): boolean { return tick - this.howlLastTick >= HOWL.squadCdMs / TICK_MS; }
  noteHowl(tick: number): void { this.howlLastTick = tick; }

  /** Opaque, shape-identical ids for every entity so ids never reveal reality. */
  newId(): string { return newId(); }

  clear(): void { this.enemies.length = 0; this.foremanSpawned = false; this.alive = []; this.evoCtx = null; this.lateSlot = 0; this.populated = false; this.howlLastTick = -1e9; this.apex = null; }

  /** Reset for a new floor and populate it from the spawn table. */
  spawnForFloor(level: Level, floor: number, playerCount = 1, exclude?: (x: number, y: number) => boolean, tuning?: FloorTuning, withheld: ReadonlySet<string> = new Set()): void {
    this.clear();
    const ctx = takeSpawnCtx();
    this.evoCtx = ctx;
    const rng = mulberry32(((level.seed ^ Math.imul(floor, 0x9e3779b1)) >>> 0) ^ 0xa5a5a5);
    const dist = bfs(level, level.spawn.x, level.spawn.y);
    const cells: Array<[number, number]> = [];
    for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) if ((dist[y * level.w + x] ?? -1) >= 7 && !exclude?.(x, y)) cells.push([x, y]);
    rngShuffle(rng, cells);
    // Slow opening: fill places well down the tunnels and out of sight of the lift first, so a floor is heard before anything is seen.
    const [sx, sz] = cellCenter(level.spawn.x, level.spawn.y);
    const opening = floor <= 2 ? OPENING_CELLS_EARLY : OPENING_CELLS;
    const tier = new Map(cells.map((c) => {
      const hidden = !hasLineOfSight(level, sx, sz, ...cellCenter(c[0], c[1]));
      return [c, hidden && dist[c[1] * level.w + c[0]]! >= opening ? 0 : hidden ? 1 : 2] as const;
    }));
    cells.sort((a, b) => tier.get(a)! - tier.get(b)!);
    const taken: Array<[number, number]> = [];
    const t = tuning ?? tuningFor(floor);
    const hpScale = t.hpMult * squadHpMult(playerCount), dmgScale = t.dmgMult; // a bigger squad brings more guns: creatures soak a little more per extra miner
    // waves 1 and 2 reserve their slots under the shared cap so the deepest floors never squeeze them out
    const wave: Array<"lamp_eater" | "hollow_miner"> = [];
    if (LAMP_EATER.released && floor >= LAMP_EATER.startFloor) { wave.push("lamp_eater"); if (floor >= LAMP_EATER.twoFromFloor) wave.push("lamp_eater"); }
    if (floor >= HOLLOW_MINER.startFloor && playerCount >= HOLLOW_MINER.minPlayers) wave.push("hollow_miner");
    for (let k = wave.length - 1; k >= 0; k--) if (withheld.has(wave[k]!)) wave.splice(k, 1); // not arrived yet (shared/rollout.ts)
    const w2 = wave2Counts(floor), w3 = wave3Picks(floor, level.seed).filter((a) => !withheld.has(a));
    for (const a of ["scrivener", "tessellate"] as const) if (withheld.has(a)) w2[a] = 0;
    const reserve = wave.length + w2.scrivener + w2.tessellate + w3.length + 1; // +1: the floor boss slot
    const nooks = ambushCells(level, mulberry32(level.seed ^ 0x51a1)).filter(([x, y]) => !exclude?.(x, y) && dist[y * level.w + x]! >= opening && !hasLineOfSight(level, sx, sz, ...cellCenter(x, y)));
    const apart = ([x, y]: [number, number]) => taken.every(([tx, ty]) => Math.abs(tx - x) + Math.abs(ty - y) >= 5);
    // the ones that wait: on the way you must go, or folded and crouched just off it
    const route = routeCells(level, mulberry32(level.seed ^ 0x7e11), opening).filter(([x, y]) => !exclude?.(x, y) && !hasLineOfSight(level, sx, sz, ...cellCenter(x, y)));
    const lair = (arch: string) => (arch === "weight" || arch === "surveyor" ? route : arch === "tessellate" || arch === "tick_heap" ? nooks : []).find(apart);
    for (const { arch, count } of spawnPlan(floor, playerCount, t)) {
      for (let k = 0; k < count && this.enemies.length < MAX_SHARED_ENEMIES - reserve; k++) {
        const nook = arch === "static_husk" && k % 2 === 0 ? nooks.find(apart) : undefined;
        const c = nook ?? cells.find(apart);
        if (!c) break;
        taken.push(c);
        const e = this.make(arch, hpScale, dmgScale);
        [e.x, e.z] = cellCenter(c[0], c[1]);
        if (nook && e instanceof StaticHusk) e.mind.lurk();
        if (ctx) applyEvolution(e, ctx, this.enemies.length);
        this.enemies.push(e);
      }
    }
    const apexArch = ctx ? apexForFloor({ runSeed: ctx.runSeed, floor, mode: ctx.mode, rank: ctx.rank, daily: ctx.daily }) : null;
    if (apexArch) {
      // an apex REPLACES the floor's mini-boss (one boss fight per floor): far from the spawn, same placement rule
      const far = cells.filter(([x, y]) => dist[y * level.w + x]! >= 10).sort((a, b) => dist[b[1] * level.w + b[0]]! - dist[a[1] * level.w + a[0]]!);
      const c = far.find(([x, y]) => taken.every(([tx, ty]) => Math.abs(tx - x) + Math.abs(ty - y) >= 4)) ?? far[0] ?? cells[0];
      if (c) this.spawnApex(apexArch, c, ctx!, hpScale, dmgScale, level);
    } else if (t.miniBoss) {
      // far from the spawn lift: the farthest candidate that is not crowded by another monster
      const far = cells.filter(([x, y]) => dist[y * level.w + x]! >= 10).sort((a, b) => dist[b[1] * level.w + b[0]]! - dist[a[1] * level.w + a[0]]!);
      const c = far.find(([x, y]) => taken.every(([tx, ty]) => Math.abs(tx - x) + Math.abs(ty - y) >= 4)) ?? far[0] ?? cells[0];
      if (c) {
        const husk = t.miniBoss === "static_husk";
        // the deep husk boss was most of a lone miner's deaths on floor 9: alone, it is softer; a squad meets the full one
        const softHusk = husk && playerCount === 1 && floor >= 9;
        const bossHp = softHusk ? 1.6 : husk ? 3.0 : 2.6;
        const e = this.make(t.miniBoss, hpScale * bossHp, dmgScale * (softHusk ? 0.85 : 1.3));
        e.boss = true; e.radius *= 1.35;
        [e.x, e.z] = cellCenter(c[0], c[1]);
        if (ctx) applyEvolution(e, ctx, 100 + floor, { isMiniBoss: true, bossK: bossHp });
        this.enemies.push(e);
      }
    }
    // Wave 1 (plan v3): placed after the table with their own rng so existing floors keep their layout.
    for (const arch of wave) {
      if (this.enemies.length >= MAX_SHARED_ENEMIES) break;
      const c = cells.find(([x, y]) => taken.every(([tx, ty]) => Math.abs(tx - x) + Math.abs(ty - y) >= 5));
      if (!c) break;
      taken.push(c);
      const e = this.make(arch, hpScale, dmgScale);
      [e.x, e.z] = cellCenter(c[0], c[1]);
      this.enemies.push(e);
    }
    // wave 2: Scrivener and Tessellate, same rule (after everything, never shifts earlier placements)
    for (const arch of ["scrivener", "tessellate"] as const) {
      for (let k = 0; k < w2[arch] && this.enemies.length < MAX_SHARED_ENEMIES; k++) {
        const c = lair(arch) ?? cells.find(([x, y]) => taken.every(([tx, ty]) => Math.abs(tx - x) + Math.abs(ty - y) >= 5))
          ?? cells.find(([x, y]) => taken.every(([tx, ty]) => Math.abs(tx - x) + Math.abs(ty - y) >= 3)); // crowded floor: tighter, never dropped
        if (!c) break;
        taken.push(c);
        const e = this.make(arch, hpScale, dmgScale);
        [e.x, e.z] = cellCenter(c[0], c[1]);
        this.enemies.push(e);
      }
    }
    // wave 3: one of Tick Heap / Weight / Shadowcaster from floor 5, two from floor 8 (picked by the level seed)
    for (const arch of w3) {
      if (this.enemies.length >= MAX_SHARED_ENEMIES) break;
      const c = lair(arch) ?? cells.find(([x, y]) => taken.every(([tx, ty]) => Math.abs(tx - x) + Math.abs(ty - y) >= 5))
        ?? cells.find(([x, y]) => taken.every(([tx, ty]) => Math.abs(tx - x) + Math.abs(ty - y) >= 3));
      if (!c) break;
      taken.push(c);
      const e = this.make(arch, hpScale, dmgScale);
      [e.x, e.z] = cellCenter(c[0], c[1]);
      if (e instanceof Surveyor) e.waiting = true;
      this.enemies.push(e);
    }
    this.populated = true;
  }

  /** Floor apex (Matron Static / Alpha Spiral), set by `spawnForFloor`; GameRoom announces it. */
  apex: Enemy | null = null;

  /** Spawn the floor's apex and (for the Alpha) its pups. Pups are plain shared hounds that count toward the cap; the roster is trimmed to make room. */
  spawnApex(arch: "static_husk" | "spiral_hound", cell: [number, number], ctx: SpawnCtx, hpScale: number, dmgScale: number, level: Level): Enemy {
    const e = this.make(arch, hpScale, dmgScale);
    [e.x, e.z] = cellCenter(cell[0], cell[1]);
    applyApex(e, ctx);
    const pups = APEX_DEFS[arch]?.pups ?? 0;
    // normal spawns make way for the pups so the shared cap (plus the one boss slot) holds
    while (this.enemies.length + pups + 1 > MAX_SHARED_ENEMIES + 1) {
      let i = this.enemies.length - 1;
      while (i >= 0 && this.enemies[i]!.boss) i--;
      if (i < 0) break;
      this.enemies.splice(i, 1);
    }
    this.enemies.push(e);
    this.apex = e;
    for (const [ox, oz] of pupOffsets(pups, e.yaw)) {
      const pup = this.make("spiral_hound", ALPHA.pupHp / ENEMY_STATS.spiral_hound.hp, dmgScale * ALPHA.pupDmgK) as SpiralHound;
      [pup.x, pup.z] = resolveCollision(level, e.x + ox, e.z + oz, pup.radius);
      pup.evolved = true; pup.packOf = e.id;
      this.enemies.push(pup);
    }
    return e;
  }

  make(arch: SpawnPlan["arch"] | "lamp_eater" | "hollow_miner" | "tessellate" | "scrivener" | Wave3Arch | "foreman", hpScale: number, dmgScale: number): Enemy {
    const id = newId();
    switch (arch) {
      case "foreman": return new Foreman(id);
      case "static_husk": return new StaticHusk(id, hpScale, dmgScale);
      case "spiral_hound": return new SpiralHound(id, hpScale, dmgScale);
      case "mimic": return new Mimic(id, hpScale, dmgScale);
      case "grinning_man": return new GrinningMan(id, hpScale, dmgScale);
      case "lamp_eater": return new LampEater(id, hpScale, dmgScale);
      case "hollow_miner": return new HollowMiner(id, hpScale, dmgScale);
      case "tick_heap": return new TickHeap(id, hpScale, dmgScale);
      case "weight": return new Weight(id, hpScale, dmgScale);
      case "shadowcaster": return new Shadowcaster(id, hpScale, dmgScale);
      case "surveyor": return new Surveyor(id, hpScale, dmgScale);
      case "tessellate": return new Tessellate(id, hpScale, dmgScale);
      case "scrivener": return new Scrivener(id, hpScale, dmgScale);
      default: { const s = new ShadowTall(id, "shared", "", hpScale); s.dmgScale = dmgScale; return s; }
    }
  }

  /** Test helper / split-reality: add an arbitrary prebuilt enemy. */
  add(e: Enemy): void {
    // late shared spawns (director waves, test hooks): same evolution roll on a deterministic late slot, and they climb out of the dark for 900 ms
    if (this.populated && e.scope === "shared" && e.killable && e.archetype !== "foreman") {
      if (this.evoCtx && !e.evolved) applyEvolution(e, this.evoCtx, 200 + this.lateSlot++);
      e.spawnMs = EMERGE_MS;
      e.seenMs = 0; // fairness: anything arriving mid-floor is heard or seen before it can hit
    }
    this.enemies.push(e);
  }

  get hasForeman(): boolean { return this.foremanSpawned; }

  /** Called when the collapse meter hits 0. Spawns the Foreman as far as possible from every living player. */
  spawnForeman(room: GameRoom): void {
    if (this.foremanSpawned) return;
    this.foremanSpawned = true;
    const level = room.level;
    const alive = [...room.players.values()].filter((p) => p.state !== "dead");
    let best = [level.spawn.x, level.spawn.y] as [number, number], bestScore = -1;
    const spawnDist = bfs(level, level.spawn.x, level.spawn.y);
    for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
      if (!isWalkable(level, x, y) || spawnDist[y * level.w + x]! < 0 || room.world.inSecretRoom(x, y)) continue;
      const [cx, cz] = cellCenter(x, y);
      let m = Infinity;
      for (const p of alive) m = Math.min(m, Math.hypot(p.x - cx, p.z - cz));
      if (!Number.isFinite(m)) m = 0;
      if (m > bestScore) { bestScore = m; best = [x, y]; }
    }
    const f = new Foreman(newId());
    [f.x, f.z] = cellCenter(best[0], best[1]);
    f.seenMs = 0;
    this.enemies.push(f);
    room.fxAll("foreman_roar", [f.x, 0, f.z]);
    room.fxAll("blackout", [f.x, 0, f.z], FOREMAN.blackoutMs);
    room.broadcastNotice("The mine groans. Something is coming. RUN.");
    room.soul?.radio("foreman_loose"); // soul hook: also covers the collapse-at-0 spawn in GameRoom.step (one-shot per floor)
  }

  update(room: GameRoom, dt: number): void {
    this.alive = [];
    for (const p of room.players.values()) { p.lampDim = 0; if (p.state === "alive") this.alive.push(p); } // Lamp Eaters raise it again below
    const dtMs = dt * 1000;
    for (const e of this.enemies) {
      if (e.removed || e.inert) continue;
      e.staggerMs = Math.max(0, e.staggerMs - dtMs);
      e.flinchImmuneMs = Math.max(0, e.flinchImmuneMs - dtMs);
      if (e.animHoldMs > 0) e.animHoldMs = Math.max(0, e.animHoldMs - dtMs);
      if (room.director.holdsHostile?.(e)) { e.anim = "idle"; continue; } // B07 newbie grace: hostiles dormant
      e.seenMs += dtMs; // counts the climb out: it is visible and audible then
      if (e.spawnMs > 0) { e.spawnMs -= dtMs; e.anim = "emerge"; continue; } // no AI, no strikes while it climbs out
      e.update(room, dt);
      this.keepOff(room, e);
    }
    this.spread(room);
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]!;
      const dead = e.scope === "shared" && e.killable && e.hp <= 0;
      if (!dead && !e.removed) continue;
      this.enemies.splice(i, 1);
      if (dead) this.onDeath(room, e);
    }
    this.tickBleed(room, dt);
  }

  private nudge(room: GameRoom, e: Enemy, dx: number, dz: number): void {
    [e.x, e.z] = resolveCollision(room.level, e.x + dx, e.z + dz, Math.min(e.radius, WALK_RADIUS_MAX), room.blockFn);
  }

  private keepOff(room: GameRoom, e: Enemy): void {
    if (!e.solid || e.removed) return;
    for (const p of this.alive) {
      if (e.scope === "private" && p.id !== e.ownerId) continue;
      // a boss is tall: held a little further off it stays a shape in front of you instead of a wall of ribs
      const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz), gap = e instanceof LampEater ? LAMP_EATER_STAND_M : e.radius + (e.boss ? BOSS_STAND_M : MINER_RADIUS);
      if (d >= gap) continue;
      const k = Math.min(gap - d, SHOVE_M);
      if (d > 0.01) this.nudge(room, e, (dx / d) * k, (dz / d) * k);
      else this.nudge(room, e, Math.sin(e.yaw) * k, Math.cos(e.yaw) * k); // dead centre: back the way it came
    }
  }

  /** Packs keep their own space rather than merging into one shape. A gentle push, so nothing gets wedged in a doorway. */
  private spread(room: GameRoom): void {
    const list = this.enemies.filter((e) => e.scope === "shared" && !e.removed && !e.inert && e.solid && e.spawnMs <= 0);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i]!, b = list[j]!, gap = (a.radius + b.radius) * 0.9;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d >= gap) continue;
      const k = Math.min((gap - d) / 2, CROWD_M), ux = d > 0.01 ? dx / d : 1, uz = d > 0.01 ? dz / d : 0;
      this.nudge(room, a, -ux * k, -uz * k); this.nudge(room, b, ux * k, uz * k);
    }
  }

  private tickBleed(room: GameRoom, dt: number): void {
    if (room.phase !== "run" || room.draft || room.shaftDraft) return;
    for (const p of this.alive) {
      if (p.state !== "alive" || p.bleedDotMs <= 0) continue; // `alive` was listed before this tick's hits
      if (p.invulnUntilTick !== undefined && room.tick < p.invulnUntilTick) continue;
      p.bleedDotMs = Math.max(0, p.bleedDotMs - dt * 1000);
      p.bleedAcc += dt;
      if (p.bleedAcc < 1) continue;
      p.bleedAcc -= 1;
      if (p.hp <= 2) {
        room.damagePlayer(p, 2, p.x, p.z, 0, "bleed");
      } else {
        p.hp -= 2;
        if (p.stats) p.stats.damageTaken += 2;
        room.fx(p, "hurt", [round2(p.x), 1, round2(p.z)], 2, "bleed");
      }
    }
  }

  /** Loot drops for killed monsters. */
  private onDeath(room: GameRoom, e: Enemy): void {
    room.meta.onKill(e);
    const drop = (itemId: string, kind: "tool" | "loot", count = 1) => {
      const def = ITEMS[itemId];
      if (!def) return;
      const a = Math.random() * Math.PI * 2, r = Math.random() * 0.6;
      const [x, z] = resolveCollision(room.level, e.x + Math.cos(a) * r, e.z + Math.sin(a) * r, 0.3, room.blockFn);
      const it: WorldItem = { id: room.nextId(kind === "loot" ? "l" : "t"), itemId, kind, x, y: 0.35, z };
      if (kind === "loot") it.value = Math.round((def.value ?? 0) * room.tuning.lootMult); else it.count = count;
      room.items.set(it.id, it);
    };
    const lootRoll = () => {
      let tot = 0;
      const ids = ["scrap_copper", "quartz_cluster", "survey_compass", "mine_log"];
      for (const i of ids) tot += LOOT_WEIGHTS[i] ?? 1;
      let r = Math.random() * tot;
      for (const i of ids) { r -= LOOT_WEIGHTS[i] ?? 1; if (r <= 0) return i; }
      return "scrap_copper";
    };
    if (e.isApex) {
      // apex purse: two gem geodes at double cash value, supplies, and a loud, visible end
      for (let i = 0; i < 2; i++) {
        const [x, z] = resolveCollision(room.level, e.x + (i ? 0.5 : -0.5), e.z + 0.3, 0.3, room.blockFn);
        const it: WorldItem = { id: room.nextId("l"), itemId: "gem_geode", kind: "loot", x, y: 0.35, z, value: Math.round((ITEMS.gem_geode?.value ?? 0) * room.tuning.lootMult * 2) };
        room.items.set(it.id, it);
      }
      drop("med_kit", "tool"); drop("rx_pills", "tool"); drop(lootRoll(), "loot");
      room.fxAll("dust_pop", [round2(e.x), 1, round2(e.z)]);
      room.fxAll("mon_death", [round2(e.x), 0, round2(e.z)], round2(e.yaw), `${e.archetype}:apex`);
      room.broadcastNotice(`${APEX_DEFS[e.archetype as SpawnArch]?.name ?? "The apex"} comes apart into static. The floor goes quiet.`);
      return;
    }
    if (e.boss) {
      // mini-boss purse: guaranteed supplies and a pile of the good stuff
      drop("med_kit", "tool"); drop("rx_pills", "tool");
      for (const id of ["survey_compass", "mine_log", "gem_geode", "quartz_cluster"]) drop(id, "loot");
      if (Math.random() < 0.6) drop("blast_charge", "tool", 2);
      room.fxAll("dust_pop", [round2(e.x), 1, round2(e.z)]);
      room.fxAll("mon_death", [round2(e.x), 0, round2(e.z)], round2(e.yaw), e.archetype);
      room.broadcastNotice("It falls apart into graphite dust, and something glints in the pile.");
      return;
    }
    if (e.elite) { drop(lootRoll(), "loot"); if (Math.random() < 0.4) drop("med_kit", "tool"); }
    switch (e.archetype) {
      case "static_husk": if (Math.random() < 0.4) { if (Math.random() < 0.6) drop("road_flare", "tool", 1 + Math.floor(Math.random() * 2)); else drop("rivet_gun", "tool", 3); } break;
      case "spiral_hound": if (Math.random() < 0.2) drop("rx_pills", "tool"); break;
      case "grinning_man": drop(lootRoll(), "loot"); if (Math.random() < 0.35) drop("med_kit", "tool"); break;
      case "mimic": if (Math.random() < 0.5) drop(lootRoll(), "loot"); break;
      case "shadow_tall": if (Math.random() < 0.25) drop("rx_pills", "tool"); break;
      case "lamp_eater": if (Math.random() < 0.5) drop("battery", "tool"); else if (Math.random() < 0.4) drop("road_flare", "tool"); break;
      case "hollow_miner": if (Math.random() < 0.3) drop(lootRoll(), "loot"); break;
      case "tessellate": drop(lootRoll(), "loot"); break;
      case "tick_heap": if (Math.random() < 0.35) drop("road_flare", "tool"); break;
      case "weight": drop(lootRoll(), "loot"); if (Math.random() < 0.5) drop("med_kit", "tool"); break;
      case "surveyor": drop(lootRoll(), "loot"); break;
      case "shadowcaster": drop(lootRoll(), "loot"); if (Math.random() < 0.4) drop("battery", "tool"); break;
      case "scrivener": if (Math.random() < 0.5) drop("mine_log", "loot"); break;
      default: break;
    }
    room.fxAll("dust_pop", [round2(e.x), 1, round2(e.z)]);
    room.fxAll("mon_death", [round2(e.x), 0, round2(e.z)], round2(e.yaw), e.archetype);
  }

  /** Enemies visible/hittable to combat code (shared reality only). */
  getHittable(): Enemy[] { return this.enemies.filter((e) => e.scope === "shared" && !e.removed && !(e instanceof Mimic && e.onCeiling)); }

  privateOf(ownerId: string): Enemy[] { return this.enemies.filter((e) => e.scope === "private" && e.ownerId === ownerId && !e.removed); }
}
