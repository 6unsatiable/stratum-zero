import { PACING, TICK_MS, type Vec3 } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";
import { round2 } from "../rooms/state";

/**
 * Dread pacing: a per-squad intensity (0..1) cycling BUILD -> PEAK -> RELAX.
 * RELAX (60-90 s) suppresses random private scares so the next spike lands. Also owns the shock budget (one major shock
 * per player per 45 s, never within 3 s of taking damage), the false alarm -> real threat payoff, separation pressure,
 * the floor-1 tutorial beat and harmless clear-band micro events. Pure server state; output goes through room.fx/split.audio
 * (owner-only) or shared fx/events that carry no private information.
 */
export type PacingState = "build" | "peak" | "relax";
const FAST = process.env.STRATUM_PACING_FAST === "1"; // leak test: micro events every ~1.5 s
const ticks = (ms: number) => Math.round(ms / TICK_MS);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface PP { lastHp: number; lastDmgTick: number; lastShockTick: number; lastMicro: number; nextMicro: number; micro: number; lastPos: [number, number]; foot: { until: number } | null; glimpses: number }

export class Pacing {
  state: PacingState = "build";
  intensity = 0.1;
  private until = 0;
  private pp = new Map<string, PP>();
  private falseAlarm: { at: number; x: number; z: number; arch: "static_husk" | "spiral_hound" } | null = null;
  private nextAlarm = 0;
  private huddleSince = -1;
  private tutorialAt = -1;
  private houndDone = false;
  private lootSeen = 0;
  private startTick = 0;
  newbie = false;
  /** Counters for tests / telemetry. */
  readonly stats = { shocks: 0, shockTicks: 0, falseAlarms: 0, payoffs: 0, relaxes: 0, huddles: 0 };

  constructor(private readonly room: GameRoom) {}

  get relaxing(): boolean { return this.state === "relax"; }

  reset(newbie = false): void {
    const t = this.room.tick;
    this.state = "build"; this.intensity = 0.1; this.until = 0; this.pp.clear();
    this.falseAlarm = null; this.nextAlarm = t + ticks(rnd(60_000, 100_000));
    this.huddleSince = -1; this.houndDone = false; this.lootSeen = -1; this.startTick = t;
    this.newbie = newbie;
    this.tutorialAt = newbie && this.room.floor === 1 ? t + ticks(PACING.tutorialBeatMs) : -1;
  }

  private p(pl: Player): PP {
    let s = this.pp.get(pl.id);
    if (!s) { s = { lastHp: pl.hp, lastDmgTick: -9999, lastShockTick: -9999, lastMicro: -9999, nextMicro: this.room.tick + ticks(FAST ? 1500 : rnd(40_000, 90_000)), micro: 0, lastPos: [pl.x, pl.z], foot: null, glimpses: 0 }; this.pp.set(pl.id, s); }
    return s;
  }

  /**
   * Ask permission for a major scare on `pl`. Returns true if it may fire; false means it was downgraded
   * (a `shock_tick` fx is sent to the owner only) or suppressed by RELAX.
   */
  shock(pl: Player, major = true): boolean {
    const room = this.room, s = this.p(pl), t = room.tick;
    if (!major) return true;
    if (this.relaxing || t - s.lastDmgTick < ticks(PACING.postDamageQuietMs) || t - s.lastShockTick < ticks(PACING.shockBudgetMs)) {
      this.stats.shockTicks++;
      room.fx(pl, "shock_tick", [round2(pl.x), 1, round2(pl.z)], 0.3);
      return false;
    }
    s.lastShockTick = t; this.stats.shocks++;
    return true;
  }

  /** Whether a shock would currently be allowed (no side effects). */
  canShock(pl: Player): boolean {
    const s = this.p(pl), t = this.room.tick;
    return !this.relaxing && t - s.lastDmgTick >= ticks(PACING.postDamageQuietMs) && t - s.lastShockTick >= ticks(PACING.shockBudgetMs);
  }

  update(): void {
    const room = this.room, t = room.tick;
    if (t % 5 !== 0) return; // 4 Hz is plenty
    const dt = 5 * TICK_MS / 1000;
    const alive = room.enemies.alive;
    if (alive.length === 0) return;
    for (const pl of alive) { const s = this.p(pl); if (pl.hp < s.lastHp - 0.01) s.lastDmgTick = t; s.lastHp = pl.hp; }

    // intensity: rises while a shared enemy is alerted near someone, otherwise decays
    let threat = false;
    for (const e of room.enemies.enemies) {
      if (e.scope !== "shared" || e.removed || e.alertLevel() < 0.5) continue;
      for (const pl of alive) if (Math.hypot(e.x - pl.x, e.z - pl.z) < 20) { threat = true; break; }
      if (threat) break;
    }
    if (room.collapseMsLeft <= 0) threat = true;
    this.intensity = Math.max(0, Math.min(1, this.intensity + (threat ? PACING.intensityRiseOnThreat : -PACING.decayPerSec) * dt));

    if (this.state === "build" && this.intensity >= PACING.buildToPeak) {
      this.state = "peak"; this.until = t + ticks(PACING.peakMs);
      room.broadcast({ t: "event", kind: "swell", ms: PACING.peakMs, text: "" });
    } else if (this.state === "peak" && (t >= this.until || (this.intensity <= PACING.peakToRelax && !threat))) {
      this.state = "relax"; this.until = t + ticks(rnd(PACING.relaxMsMin, PACING.relaxMsMax)); this.intensity = Math.min(this.intensity, 0.2);
      this.stats.relaxes++;
      room.broadcast({ t: "event", kind: "lull", ms: this.until - t > 0 ? (this.until - t) * TICK_MS : 0, text: "" });
    } else if (this.state === "relax" && t >= this.until) {
      this.state = "build";
    }
    if (room.collapseMsLeft <= 0 && this.state === "relax") { this.state = "peak"; this.until = t + ticks(PACING.peakMs); } // the chase never relaxes

    this.falseAlarmTick(alive, t);
    this.huddleTick(alive, t);
    this.tutorialTick(alive, t);
    this.microTick(alive, t);
  }

  private falseAlarmTick(alive: Player[], t: number): void {
    const room = this.room;
    if (this.falseAlarm && t >= this.falseAlarm.at) {
      const fa = this.falseAlarm; this.falseAlarm = null;
      if (room.collapseMsLeft > 0) { room.director.spawnFar(fa.arch, 1, fa.x, fa.z); this.stats.payoffs++; }
    }
    if (this.state !== "build" || this.falseAlarm || t < this.nextAlarm || room.floor < 2 && this.newbie) return;
    this.nextAlarm = t + ticks(rnd(120_000, 200_000));
    const pl = alive[Math.floor(Math.random() * alive.length)]!;
    const a = Math.random() * Math.PI * 2, r = rnd(12, 20);
    const x = pl.x + Math.cos(a) * r, z = pl.z + Math.sin(a) * r;
    // shared cue with NO enemy behind it; carries no private information
    room.fxAll("heard", [round2(x), 1.4, round2(z)], 0.7, Math.random() < 0.5 ? "slam" : "chain");
    this.falseAlarm = { at: t + ticks(rnd(PACING.falseAlarmDelayMin, PACING.falseAlarmDelayMax)), x, z, arch: room.floor >= 3 && Math.random() < 0.5 ? "spiral_hound" : "static_husk" };
    this.stats.falseAlarms++;
  }

  private huddleTick(alive: Player[], t: number): void {
    const room = this.room;
    if (alive.length < 2 || this.state === "relax" || room.director.blackoutActive) { this.huddleSince = -1; return; }
    let cx = 0, cz = 0;
    for (const p of alive) { cx += p.x; cz += p.z; }
    cx /= alive.length; cz /= alive.length;
    const tight = alive.every((p) => Math.hypot(p.x - cx, p.z - cz) <= PACING.huddleRadius);
    if (!tight) { this.huddleSince = -1; return; }
    if (this.huddleSince < 0) this.huddleSince = t;
    else if (t - this.huddleSince >= ticks(PACING.huddleMs)) {
      this.huddleSince = -1; this.stats.huddles++;
      room.director.startBlackout();
    }
  }

  private tutorialTick(alive: Player[], t: number): void {
    const room = this.room;
    if (!this.newbie || room.floor !== 1) return;
    if (this.tutorialAt > 0 && t >= this.tutorialAt) {
      this.tutorialAt = -1;
      for (const pl of alive) { room.fx(pl, "shock_tick", [round2(pl.x), 1, round2(pl.z)], 0.5, "flicker"); room.split.audio(pl, "footsteps", [-4, 0, -8], 0.9, 2400); }
      room.director.spawnFar("static_husk", 1, alive[0]!.x, alive[0]!.z);
    }
    if (!this.houndDone) {
      const total = alive.reduce((a, p) => a + (p.stats?.lootValue ?? 0), 0);
      if (this.lootSeen < 0) this.lootSeen = total;
      else if (total > this.lootSeen) { this.houndDone = true; room.director.spawnFar("spiral_hound", 1, alive[0]!.x, alive[0]!.z); }
    }
  }

  /** Harmless clear-band micro events (no lucidity cost): stopping footsteps, a knock, a lamp flicker. */
  private microTick(alive: Player[], t: number): void {
    const room = this.room;
    if (this.state === "relax" && room.floor < 3 && !FAST) return;
    for (const pl of alive) {
      const s = this.p(pl);
      const moved = Math.hypot(pl.x - s.lastPos[0], pl.z - s.lastPos[1]) > 0.05;
      s.lastPos = [pl.x, pl.z];
      if (s.foot) { // a follower that stops when you stop
        if (!moved || t > s.foot.until) { s.foot = null; }
        else if (t % 10 === 0) room.split.audio(pl, "footsteps", [round2(-Math.sin(pl.yaw + Math.PI) * 4), 0, round2(-Math.cos(pl.yaw + Math.PI) * 4)], 1, 500);
      }
      if (t < s.nextMicro || pl.lucidity < 70 || pl.inWard || room.lucidity.isPinned(pl)) continue;
      if (t - s.lastMicro < ticks(FAST ? 1000 : PACING.microGapMs) || t - s.lastDmgTick < ticks(PACING.postDamageQuietMs)) continue;
      s.nextMicro = t + ticks(FAST ? 1500 : rnd(0.6, 1.4) * PACING.microMeanMs(room.floor));
      s.lastMicro = t;
      const k = s.micro++ % 3;
      if (k === 0) s.foot = { until: t + ticks(9000) };
      else if (k === 1) { room.split.audio(pl, "knock", [round2(rnd(-8, 8)), 1, round2(rnd(-8, 8))], 1, 900); room.fx(pl, "shock_tick", [round2(pl.x), 1, round2(pl.z)], 0.2, "flicker"); }
      else { room.fx(pl, "shock_tick", [round2(pl.x), 1, round2(pl.z)], 0.4, "flicker"); room.split.audio(pl, "knock", [round2(rnd(-10, 10)), 1, round2(rnd(-10, 10))], 0.8, 700); }
    }
  }
}

export type { Vec3 };
