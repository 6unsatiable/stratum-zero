/**
 * P4 Occupant server (enemies.md section 6): a rare, fair, shared-reality jump scare that lives in deterministic dens.
 *
 * Fairness contract (each rule has a row in server/test/occupant.ts):
 *  - it NEVER touches hp (no damagePlayer, no knockback): it costs lucidity (8, soft 4, off 0) + a 900 ms slow, then retreats;
 *  - a 3-6 s audible tell (`den_tell` fx) always precedes it; 12 % of tells are duds (tell, nothing opens, a small loot drop);
 *  - gated: floor >= 3 and != 12, hp >= 40 %, nobody down, lucidity >= 20, no damage in 8 s, no collapse < 25 % / Foreman, no
 *    roar / ambush / blackout in 20 s, no hunter within 20 m, not near a trader, pacing window open, squad cooldown 150 s,
 *    player cooldown 300 s, run cap 4, a pref-2 ("off") player within 25 m turns the den into a plain supply cache;
 *  - fire -> removed <= 2.5 s (350 ms lunge, <= 300 ms linger, 1400 ms retreat); always paired with a reward in the den cell;
 *  - leak: the entity is created at floor start but only joins `room.enemies` at `fire`, and its id is in `hiddenIds()` until then
 *    (splitReality.entitiesFor also skips hidden ids), so it is neither serialized, hittable nor reality-checkable beforehand.
 *    `den_tell` goes only to players within 24 m, `den_open` within 30 m, `jolt` only to players within 3.2 m of it.
 * Variants: 0 locker, 1 vent (floor 4+), 2 doorway (floor 5+: it stands IN the doorway cell, fires on approach within 2.4 m or when someone who walked past
 *   turns back to look; its reach is `JOLT.doorHitRangeM` with line of sight), 3 dead-end turnaround (floor 6+: fires when a player who reached 2.4 m turns to leave).
 * Armed selection is seeded (`mulberry32(runSeed ^ floor ^ 0x0cc0)`): arm roll, dud roll and den order are identical for a daily squad.
 */
import {
  CELL_SIZE, ITEMS, JOLT, LOOT_WEIGHTS, TICK_MS, bfs, computeDens, midrunCells, mulberry32, resolveCollision, rngShuffle, worldToCell,
  type Den, type Level,
} from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { round2, type Player, type WorldItem } from "../rooms/state";
import { Enemy } from "./enemyAI";
import { DEG, gazeAngle } from "./perception";

/** Optional probes the trader/bench runtime (P17) may expose; absent while that package is a stub. */
interface MidrunProbe { safeZones?: () => ReadonlyArray<readonly [number, number]>; tradeOpen?: () => boolean }

export type Variant = 0 | 1 | 2 | 3;
type DenState = "dormant" | "primed" | "tell" | "ready" | "fired" | "spent";
type Phase = "lunge" | "linger" | "retreat" | "banished";

/** The figure itself: real (shared scope, hittable once revealed), never killed, never moves on its own. One solid hit banishes it. */
class OccupantEntity extends Enemy {
  /** ms since fire */
  ageMs = 0;
  /** ageMs at which the retreat began */
  retreatAt = 0;
  /** player id -> ageMs of their first hit while it was still standing */
  readonly hitBy = new Map<string, number>();
  phase: Phase = "lunge";
  constructor(id: string) { super(id, "occupant"); this.evolved = true; }
  /** hp is 1e9 only so JSON stays finite; it is never killable, never listed with hp, never dropped loot for. */
  override get killable(): boolean { return false; }
  override takeDamage(_amount: number, _fx: number, _fz: number, _kb: number, room: GameRoom): boolean {
    if (this.phase === "retreat" || this.phase === "banished") return false;
    this.phase = "banished"; this.retreatAt = this.ageMs; this.setAnim("banish");
    this.staggerMs = Math.max(this.staggerMs, JOLT.staggerMs);
    room.fxAll("dust_pop", [round2(this.x), 1.2, round2(this.z)], 0, "banish");
    const p = this.lastHitBy ? room.players.get(this.lastHitBy) : undefined;
    if (p && !this.hitBy.has(p.id)) { this.hitBy.set(p.id, this.ageMs); p.stats.joltsHit++; }
    return false;
  }
  override update(): void { /* driven by OccupantSystem */ }
  setAnim(a: string): void { this.anim = a; }
}

interface Armed {
  den: Den;
  variant: Variant;
  dud: boolean;
  state: DenState;
  ent: OccupantEntity;
  x: number; z: number;
  tellLeft: number; tellTotal: number; fxGap: number;
  tells: number;
  holdUntil: number;
  /** doorway: which side of the doorway each player was first seen on within 8 m (sign of the dot with the den's facing) */
  side: Map<string, number>;
}

interface Active { a: Armed; ent: OccupantEntity; fromX: number; fromZ: number; toX: number; toZ: number }

export interface ArmedView { id: number; state: DenState; variant: Variant; dud: boolean; x: number; z: number }

const FIRE_TEXT: Record<Variant, string> = {
  0: "Something unfolded from the locker.", 1: "Something dropped out of the ceiling.",
  2: "Something was standing in the doorway.", 3: "Something was waiting at the end of the dead end.",
};
const DUD_TEXT: Record<Variant, string> = {
  0: "The locker stays shut. Something was breathing in there.", 1: "The grate stays shut. Something was breathing behind it.",
  2: "The doorway is empty. The curtain is still moving.", 3: "Nothing at the dead end. You are sure you heard it breathe.",
};
const ticks = (ms: number) => Math.round(ms / TICK_MS);
const lookAt = (fromX: number, fromZ: number, toX: number, toZ: number) => Math.atan2(-(toX - fromX), -(toZ - fromZ));

export class OccupantSystem {
  private armed: Armed[] = [];
  private active: Active | null = null;
  private hidden = new Set<string>();
  private rng: () => number = Math.random;
  // run-level squad state (survives floor swaps, cleared when a new run starts)
  private runFired = 0;
  private lastVariant: Variant | -1 = -1;
  private lastSquadTick = -1e9;
  private lastFloor = 0;
  private lastSeed = NaN;
  private lastDisturbTick = -1e9;

  constructor(readonly room: GameRoom) {}

  /** After the floor's enemies are spawned: computeDens(level), choose armed dens, create the hidden Occupant entity. */
  onFloorStart(): void {
    const room = this.room;
    this.dropFloorState();
    if (room.floor <= this.lastFloor || room.runSeed !== this.lastSeed) this.newRun();
    this.lastFloor = room.floor; this.lastSeed = room.runSeed;
    if (room.floor < JOLT.minFloor || room.floor === JOLT.noFloor) return;
    const seed = (room.runSeed ^ Math.imul(room.floor, 0x9e3779b1) ^ 0x0cc0) >>> 0;
    const rng = mulberry32(seed);
    this.rng = mulberry32(seed ^ 0x5bd1e995);
    const slots = JOLT.armedDensMax(room.floor, room.mode === "endless");
    const chance = JOLT.armChance(room.floor);
    // draw every roll up front so the stream never depends on the candidate list (daily squads see identical dens)
    const rolls: Array<{ armed: boolean; dud: boolean }> = [];
    for (let i = 0; i < slots; i++) { const armed = rng() < chance; const dud = rng() < JOLT.dudChance; rolls.push({ armed, dud }); }
    if (!rolls.some((r) => r.armed) || this.runFired >= this.runCap()) return;
    const cands = this.candidates(room.level);
    rngShuffle(rng, cands);
    const chosen: Den[] = [];
    for (const r of rolls) {
      if (!r.armed) continue;
      const c = cands.find((d) => this.variantOf(d) !== this.lastVariant && chosen.every((o) => Math.hypot(o.cx - d.cx, o.cy - d.cy) >= 10));
      if (!c) continue;
      chosen.push(c);
      this.arm(c, r.dud);
    }
  }

  /** Every tick, after `enemies.update`. */
  update(dt: number): void {
    const room = this.room;
    if (room.phase !== "run") return;
    const dtMs = dt * 1000;
    this.trackDisturbances();
    if (this.active) this.stepActive(dtMs);
    if (!this.armed.length) return;
    const players = [...room.players.values()].filter((p) => p.state !== "dead" && p.connected);
    if (!players.length) return;
    for (const a of this.armed) if (a.state !== "spent" && a.state !== "fired") this.stepDen(a, players, dtMs);
  }

  /** Entity ids not yet revealed; splitReality.entitiesFor must skip these for EVERY viewer. */
  hiddenIds(): ReadonlySet<string> { return this.hidden; }

  /** Floor swap / run end / hub return. */
  reset(): void { this.dropFloorState(); }

  /** Test / debug view of the armed dens (never sent to clients). */
  armedDens(): ArmedView[] { return this.armed.map((a) => ({ id: a.den.id, state: a.state, variant: a.variant, dud: a.dud, x: a.x, z: a.z })); }
  /** Test hook: arm an explicit den (bypasses the roll and the path rules; every runtime gate still applies). */
  armForTest(den: Den, opts: { dud?: boolean } = {}): void { this.arm(den, !!opts.dud); }
  /** Test hook: force a den's variant (the choice is otherwise derived from the den; every rule for that variant still applies). */
  setVariantForTest(denId: number, v: Variant): void { const a = this.armed.find((x) => x.den.id === denId); if (a) a.variant = v; }
  /** Test hook (STRATUM_TEST only): arm the nearest locker/vent den to the player, clear the squad-level gates, and stand the player 1.9 m in front of it facing it. */
  forceScareForTest(p: Player, dud = false, skip = 0, kind: "locker" | "vent" | "doorway" | "deadend" = "locker"): { den: number; x: number; z: number; variant: Variant } | null {
    const room = this.room;
    const all = computeDens(room.level, midrunCells(room.level));
    const dens = kind === "vent" ? all.filter((d) => d.kind === "vent") : kind === "doorway" ? all.filter((d) => d.kind === "doorway")
      : kind === "deadend" ? all.filter((d) => d.deadEnd && d.kind === "locker") : all.filter((d) => d.kind === "locker" || d.kind === "vent");
    if (!dens.length) return null;
    dens.sort((a, b) => Math.hypot((a.cx + 0.5) * CELL_SIZE - p.x, (a.cy + 0.5) * CELL_SIZE - p.z) - Math.hypot((b.cx + 0.5) * CELL_SIZE - p.x, (b.cy + 0.5) * CELL_SIZE - p.z));
    const den = dens[Math.min(skip, dens.length - 1)]!;
    this.armForTest(den, { dud });
    const variant: Variant = kind === "vent" ? 1 : kind === "doorway" ? 2 : kind === "deadend" ? 3 : den.kind === "vent" ? 1 : 0;
    this.setVariantForTest(den.id, variant);
    this.lastSquadTick = -1e9; this.lastDisturbTick = -1e9; this.runFired = 0; p.lastDamageTick = -1e9; p.lastJoltTick = -1e9;
    room.director.testOpenJoltWindow();
    const x = (den.cx + 0.5) * CELL_SIZE, z = (den.cy + 0.5) * CELL_SIZE;
    p.x = x - Math.sin(den.face) * 3.2; p.z = z - Math.cos(den.face) * 3.2; p.yaw = Math.atan2(-(x - p.x), -(z - p.z));
    return { den: den.id, x, z, variant };
  }
  get firedThisRun(): number { return this.runFired; }
  /** Why the gate blocks a jolt for players near (x, z) right now; null = fair to fire. Pure read (tests + tell start). */
  gateReason(x: number, z: number): string | null { return this.gate(x, z); }

  // ─────────────────────────── internals ───────────────────────────
  private arm(den: Den, dud: boolean): void {
    const ent = new OccupantEntity(this.room.enemies.newId());
    const x = (den.cx + 0.5) * CELL_SIZE, z = (den.cy + 0.5) * CELL_SIZE;
    ent.x = x; ent.z = z;
    this.armed.push({ den, variant: this.variantOf(den), dud, state: "dormant", ent, x, z, tellLeft: 0, tellTotal: 0, fxGap: 0, tells: 0, holdUntil: 0, side: new Map() });
    this.hidden.add(ent.id);
  }

  private newRun(): void { this.runFired = 0; this.lastVariant = -1; this.lastSquadTick = -1e9; this.lastDisturbTick = -1e9; }

  private dropFloorState(): void {
    for (const a of this.armed) a.ent.removed = true;
    if (this.active) this.active.ent.removed = true;
    this.armed = []; this.active = null; this.hidden = new Set();
  }

  private runCap(): number {
    const room = this.room;
    return JOLT.runCap + (room.mode === "endless" && room.floor > 12 ? Math.floor((room.floor - 12) / JOLT.runCapEndlessEvery) : 0);
  }

  /** locker 0, vent 1 (floor 4+), doorway 2 (floor 5+), dead-end turnaround 3 (floor 6+; half of the dead ends, picked by a hash of the den id so it is stable). */
  private variantOf(d: Den): Variant {
    if (d.kind === "vent") return 1;
    if (d.kind === "doorway") return 2;
    if (d.deadEnd && this.room.floor >= 6 && (Math.imul(d.id + 1, 0x9e3779b1) >>> 7 & 1) === 1) return 3;
    return 0;
  }

  private candidates(level: Level): Den[] {
    const room = this.room;
    const dens = computeDens(level, midrunCells(level)).filter((d) => d.kind === "locker" || (d.kind === "vent" && room.floor >= 4) || (d.kind === "doorway" && room.floor >= 5));
    const fromS = bfs(level, level.spawn.x, level.spawn.y);
    const fromE = bfs(level, level.exit.x, level.exit.y);
    const total = fromS[level.exit.y * level.w + level.exit.x]!;
    const loot: Array<[number, number]> = [];
    for (const it of room.items.values()) if (it.kind === "loot") loot.push(worldToCell(it.x, it.z));
    const nearPathOrLoot = (d: Den, slack: number): boolean => {
      const i = d.cy * level.w + d.cx;
      if (total > 0 && fromS[i]! >= 0 && fromE[i]! >= 0 && fromS[i]! + fromE[i]! <= total + 2 * slack) return true; // within `slack` cells of a shortest path
      return loot.some(([lx, ly]) => Math.max(Math.abs(lx - d.cx), Math.abs(ly - d.cy)) <= slack);
    };
    const dist = (d: Den) => fromS[d.cy * level.w + d.cx]!;
    // spec rule first (12..40 cells from spawn, within 2 cells of the spawn->exit path or a loot cell); a floor with no such den
    // widens the path rule (then the far limit) rather than going without, so the armed rate stays near the documented chance
    const tiers: Array<(d: Den) => boolean> = [
      (d) => dist(d) >= JOLT.denBfsMin && dist(d) <= JOLT.denBfsMax && nearPathOrLoot(d, 2),
      (d) => dist(d) >= JOLT.denBfsMin && dist(d) <= JOLT.denBfsMax + 15 && nearPathOrLoot(d, 6),
      (d) => dist(d) >= JOLT.denBfsMin,
    ];
    for (const t of tiers) { const c = dens.filter(t); if (c.length) return c; }
    return [];
  }

  private trackDisturbances(): void {
    const room = this.room;
    if (room.director.blackoutActive) this.lastDisturbTick = room.tick;
    for (const n of room.noises) if (n.kind === "ambush" || n.kind === "foreman") this.lastDisturbTick = Math.max(this.lastDisturbTick, n.tick);
  }

  /** Every rule that can stop a jolt, evaluated for the players who would witness it near (x, z). Null = fair to fire. */
  private gate(x: number, z: number): string | null {
    const room = this.room, tick = room.tick;
    if (room.floor < JOLT.minFloor || room.floor === JOLT.noFloor) return "floor";
    if (this.runFired >= this.runCap()) return "run_cap";
    if (tick - this.lastSquadTick < ticks(JOLT.cooldownSquadMs)) return "squad_cooldown";
    if (room.enemies.hasForeman) return "foreman";
    if (room.enemies.apex && !room.enemies.apex.removed && room.enemies.apex.hp > 0) return "apex";
    if (room.collapseTotalMs > 0 && room.collapseMsLeft / room.collapseTotalMs < JOLT.collapseMinFrac) return "collapse";
    if (tick - this.lastDisturbTick < ticks(JOLT.quietAfterEventMs)) return "recent_event";
    const wit: Player[] = [];
    for (const p of room.players.values()) {
      if (p.state === "dead" || !p.connected) continue;
      if (Math.hypot(p.x - x, p.z - z) <= JOLT.tellRangeM) wit.push(p);
    }
    for (const p of wit) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (p.state === "down") return "down";
      if (p.hp < p.maxHp * JOLT.hpMin) return "hp";
      if (p.lucidity < JOLT.lucMin) return "lucidity";
      if (tick - p.lastDamageTick < ticks(JOLT.quietAfterDamageMs)) return "recent_damage";
      if (p.scarePref === 2 && d <= JOLT.offDisableM) return "pref_off";
      if (d <= JOLT.hitRangeM + 1 && tick - p.lastJoltTick < ticks(JOLT.cooldownPlayerMs)) return "player_cooldown";
    }
    for (const e of room.enemies.enemies) {
      if (e.removed || e.scope !== "shared" || e.archetype === "occupant") continue;
      if (e.archetype !== "foreman" && e.alertLevel() <= 0) continue;
      for (const p of wit) if (Math.hypot(e.x - p.x, e.z - p.z) < JOLT.noHunterWithinM) return "hunter";
    }
    const probe = room.midrun as unknown as MidrunProbe;
    if (probe.tradeOpen?.()) return "trade_open";
    for (const [sx, sz] of probe.safeZones?.() ?? []) {
      const wx = (sx + 0.5) * CELL_SIZE, wz = (sz + 0.5) * CELL_SIZE;
      if (Math.hypot(wx - x, wz - z) <= JOLT.safeZoneM || wit.some((p) => Math.hypot(wx - p.x, wz - p.z) <= JOLT.safeZoneM)) return "safe_zone";
    }
    if (!room.director.joltWindowOpen()) return "pacing";
    return null;
  }

  private stepDen(a: Armed, players: Player[], dtMs: number): void {
    const room = this.room, tick = room.tick;
    const alive = players.filter((p) => p.state === "alive" && !p.inElevator);
    const near = (r: number) => alive.filter((p) => Math.hypot(p.x - a.x, p.z - a.z) <= r);

    // scare "off": a pref-2 player within 25 m turns this den into a plain supply cache (no tell, no entity, nothing observable)
    if (players.some((p) => p.scarePref === 2 && Math.hypot(p.x - a.x, p.z - a.z) <= JOLT.offDisableM)) {
      if (a.state === "tell" || a.state === "ready") a.state = "dormant";
      const reach = near(JOLT.fireRangeM);
      if (reach.length) {
        this.dropReward(a, false);
        room.notice(reach[0]!, "A locker with supplies.");
        a.state = "spent"; this.hidden.delete(a.ent.id);
      }
      return;
    }

    if (a.variant === 2) { // note which side of the doorway each player first approached from
      const fx = -Math.sin(a.den.face), fz = -Math.cos(a.den.face);
      for (const p of alive) {
        const d = Math.hypot(p.x - a.x, p.z - a.z);
        if (d <= 8 && d >= 0.4 && !a.side.has(p.id)) a.side.set(p.id, Math.sign((p.x - a.x) * fx + (p.z - a.z) * fz) || 1);
      }
    }
    switch (a.state) {
      case "dormant":
      case "primed": {
        if (tick < a.holdUntil) return;
        const noticed = near(JOLT.primedRangeM).some((p) => {
          const d = Math.hypot(p.x - a.x, p.z - a.z);
          return d <= JOLT.primedHeardM || (gazeAngle(p, a.x, a.z) <= JOLT.primedGazeDeg * DEG && room.lineClear(p.x, p.z, a.x, a.z, false));
        });
        a.state = noticed ? "primed" : "dormant";
        if (!noticed || this.gate(a.x, a.z)) return;
        a.state = "tell";
        a.tellTotal = a.tellLeft = JOLT.tellMs[0] + this.rng() * (JOLT.tellMs[1] - JOLT.tellMs[0]);
        a.fxGap = 0;
        return;
      }
      case "tell": {
        if (!alive.some((p) => Math.hypot(p.x - a.x, p.z - a.z) <= JOLT.giveUpM)) { this.abandon(a, JOLT.primedHoldMs, true); return; }
        if (this.gate(a.x, a.z)) { this.abandon(a, 8000, false); return; } // something unfair came up: stand down, never punish
        a.tellLeft = Math.max(0, a.tellLeft - dtMs);
        a.fxGap -= dtMs;
        if (a.fxGap <= 0) {
          a.fxGap = 1000 + 600 * (a.tellTotal > 0 ? a.tellLeft / a.tellTotal : 0); // the gap falls as it gets ready
          for (const p of players) if (Math.hypot(p.x - a.x, p.z - a.z) <= JOLT.tellRangeM) room.fx(p, "den_tell", [round2(a.x), 1, round2(a.z)], Math.round(a.tellLeft));
        }
        if (a.tellLeft <= 0) a.state = "ready";
        return;
      }
      case "ready": {
        if (!alive.some((p) => Math.hypot(p.x - a.x, p.z - a.z) <= JOLT.giveUpM)) { this.abandon(a, JOLT.primedHoldMs, true); return; }
        // fire when somebody comes within reach (and everything is still fair); doorway / dead-end have their own trigger
        const reach = this.triggerers(a, alive);
        if (!reach.length || this.gate(a.x, a.z)) return;
        reach.sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z));
        if (a.dud) this.resolveDud(a, reach[0]!); else this.fire(a, reach[0]!, players);
        return;
      }
      default: return;
    }
  }

  /**
   * Who sets the den off right now. 0/1: within 2.4 m. 2 (doorway): within 2.4 m, or a player who walked past it (crossed to the far side
   * of the doorway, >= 3 m away, <= 8 m) and turned to look back within 40 degrees. 3 (dead end): within 2.4 m and facing away (> 100 degrees off the den)
   * so it appears behind them, never in a cell they already left.
   */
  private triggerers(a: Armed, alive: Player[]): Player[] {
    const fx = -Math.sin(a.den.face), fz = -Math.cos(a.den.face);
    return alive.filter((p) => {
      const d = Math.hypot(p.x - a.x, p.z - a.z);
      if (a.variant === 3) return d <= JOLT.fireRangeM && gazeAngle(p, a.x, a.z) > 100 * DEG;
      if (a.variant === 2) {
        if (d <= JOLT.fireRangeM) return true;
        const was = a.side.get(p.id);
        const now = Math.sign((p.x - a.x) * fx + (p.z - a.z) * fz) || 1;
        return d >= 3 && d <= 8 && was !== undefined && was !== now && gazeAngle(p, a.x, a.z) <= 40 * DEG;
      }
      return d <= JOLT.fireRangeM && (gazeAngle(p, a.x, a.z) <= JOLT.fireGazeDeg * DEG || d <= JOLT.fireCloseM);
    });
  }

  /** Players left (or something unfair came up): back to primed with a hold. Two abandoned tells and the den is spent as a dud. */
  private abandon(a: Armed, holdMs: number, counts: boolean): void {
    if (counts && ++a.tells >= JOLT.maxTellsPerDen) {
      this.dropReward(a, true); a.state = "spent"; this.hidden.delete(a.ent.id); return;
    }
    a.state = "primed"; a.holdUntil = this.room.tick + ticks(holdMs);
  }

  private resolveDud(a: Armed, p: Player): void {
    const room = this.room;
    for (const q of room.players.values()) if (Math.hypot(q.x - a.x, q.z - a.z) <= JOLT.tellRangeM) room.fx(q, "den_tell", [round2(a.x), 1, round2(a.z)], 0);
    this.dropReward(a, true);
    room.notice(p, DUD_TEXT[a.variant]);
    a.state = "spent"; this.hidden.delete(a.ent.id);
  }

  private fire(a: Armed, primary: Player, players: Player[]): void {
    const room = this.room, ent = a.ent, tick = room.tick;
    a.state = "fired";
    this.hidden.delete(ent.id);
    this.runFired++; this.lastVariant = a.variant; this.lastSquadTick = tick;
    room.director.noteJolt(); // 60 s RELAX + shock budget reset + lull for the music
    // it lunges to 1.1 m ahead of the target's face (2.0 m if anyone near has the soft setting), never past its den
    const soft = players.some((p) => p.scarePref === 1 && p.state === "alive" && Math.hypot(p.x - a.x, p.z - a.z) <= JOLT.fireRangeM + 2);
    const stop = soft ? JOLT.softMinDistM : JOLT.aheadM;
    const dx = primary.x - a.x, dz = primary.z - a.z, d = Math.hypot(dx, dz) || 1;
    const go = a.variant === 2 ? 0 : Math.max(0, d - stop); // the doorway figure stands where it is; it is never relocated
    const [tx, tz] = resolveCollision(room.level, a.x + (dx / d) * go, a.z + (dz / d) * go, ent.radius, room.blockFn);
    ent.x = a.x; ent.z = a.z; ent.yaw = lookAt(a.x, a.z, primary.x, primary.z);
    ent.ageMs = 0; ent.retreatAt = 0; ent.phase = "lunge"; ent.setAnim("jolt"); ent.staggerMs = 0; ent.hitBy.clear();
    room.enemies.enemies.push(ent);
    this.active = { a, ent, fromX: a.x, fromZ: a.z, toX: tx, toZ: tz };
    for (const q of players) if (Math.hypot(q.x - a.x, q.z - a.z) <= JOLT.openRangeM) room.fx(q, "den_open", [round2(a.x), 1, round2(a.z)], a.variant, String(a.den.id));
  }

  private stepActive(dtMs: number): void {
    const room = this.room, act = this.active!, ent = act.ent;
    ent.ageMs += dtMs;
    const lungeEnd = JOLT.lungeMs, lingerEnd = lungeEnd + JOLT.lingerMs;
    if (ent.phase === "lunge") {
      const k = Math.min(1, ent.ageMs / lungeEnd);
      const e = 1 - (1 - k) * (1 - k); // ease-out: it arrives fast
      [ent.x, ent.z] = resolveCollision(room.level, act.fromX + (act.toX - act.fromX) * e, act.fromZ + (act.toZ - act.fromZ) * e, ent.radius, room.blockFn);
      if (ent.ageMs >= lungeEnd) { ent.phase = "linger"; this.impact(act); }
    }
    // banished by a hit: it is torn away at once. Hit before it arrived, it never lands (no drain), and the den still pays out.
    if (ent.phase === "banished") {
      if (ent.ageMs - ent.retreatAt < JOLT.banishMs) return;
      if (ent.retreatAt < lungeEnd) { this.dropReward(act.a, false); for (const id of ent.hitBy.keys()) room.meta.note("jolt", FIRE_TEXT[act.a.variant], 9, id); }
      ent.removed = true; act.a.state = "spent"; this.active = null;
      return;
    }
    if (ent.phase === "linger" && ent.ageMs >= lingerEnd) {
      ent.phase = "retreat"; ent.retreatAt = ent.ageMs; ent.setAnim("retreat");
    }
    if (ent.phase === "retreat" && ent.ageMs - ent.retreatAt >= JOLT.retreatMs) {
      ent.removed = true;
      room.fxAll("dust_pop", [round2(ent.x), 1, round2(ent.z)], 0, "occupant");
      act.a.state = "spent";
      this.active = null;
    }
  }

  /** The figure arrived: drain / slow / fx for every living player within 3.2 m, drop the reward, record the testimony. hp is never touched. */
  private impact(act: Active): void {
    const room = this.room, ent = act.ent, a = act.a, tick = room.tick;
    const reachM = a.variant === 2 ? JOLT.doorHitRangeM : JOLT.hitRangeM;
    for (const p of room.players.values()) {
      if (p.state !== "alive" || p.scarePref === 2) continue;
      const dd = Math.hypot(p.x - ent.x, p.z - ent.z);
      if (dd > reachM || (a.variant === 2 && dd > JOLT.hitRangeM && !room.lineClear(ent.x, ent.z, p.x, p.z, false))) continue;
      const soft = p.scarePref === 1;
      room.lucidity.drain(p, soft ? JOLT.softDrain : JOLT.lucDrain);
      p.slowUntilTick = Math.max(p.slowUntilTick, tick + ticks(JOLT.slowMs));
      p.slowK = soft ? JOLT.softSlowK : JOLT.slowK;
      p.joltsSeen++; p.lastJoltTick = tick; p.stats.jolts++;
      room.fx(p, "jolt", [round2(ent.x), 1.4, round2(ent.z)], soft ? 0.5 : 1, ent.hitBy.has(p.id) ? "hit" : "miss");
      room.meta.note("jolt", FIRE_TEXT[a.variant], 9, p.id);
    }
    this.dropReward(a, false);
  }

  /** Reward in the den cell: a loot piece worth lootMult*1.5 (+25 % med kit); duds drop one small scrap. */
  private dropReward(a: Armed, dud: boolean): void {
    const room = this.room;
    const put = (itemId: string, kind: "loot" | "tool", value?: number) => {
      const def = ITEMS[itemId];
      if (!def) return;
      const [x, z] = resolveCollision(room.level, a.x + (this.rng() - 0.5) * 0.8, a.z + (this.rng() - 0.5) * 0.8, 0.3, room.blockFn);
      const it: WorldItem = { id: room.nextId(kind === "loot" ? "l" : "t"), itemId, kind, x, y: 0.35, z };
      if (kind === "loot") it.value = value ?? Math.round((def.value ?? 0) * room.tuning.lootMult); else it.count = 1;
      room.items.set(it.id, it);
    };
    if (dud) { put("scrap_copper", "loot"); return; }
    let tot = 0;
    const ids = ["scrap_copper", "quartz_cluster", "survey_compass", "mine_log"];
    for (const i of ids) tot += LOOT_WEIGHTS[i] ?? 1;
    let r = this.rng() * tot, pick = ids[0]!;
    for (const i of ids) { r -= LOOT_WEIGHTS[i] ?? 1; if (r <= 0) { pick = i; break; } }
    put(pick, "loot", Math.round((ITEMS[pick]?.value ?? 0) * room.tuning.lootMult * JOLT.rewardMult));
    if (this.rng() < JOLT.rewardMedKitChance) put("med_kit", "tool");
  }
}
