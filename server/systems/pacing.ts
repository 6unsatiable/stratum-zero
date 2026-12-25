import { CAMPAIGN_FLOORS, HELD_BREATH, PACING, TICK_MS, beatData, microMeanMs, type Vec3 } from "@stratum/shared";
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

/**
 * Per-floor director view of P5's beat table (`shared/pacingCurve.ts` is the single source of truth: headline, Foreman thresholds, rest stop,
 * tremor, ambushes). This adds only what the runtime derives from it: the epoch Foreman start and the endless micro-event tightening.
 */
export interface Beat {
  floor: number;
  headline: string;
  /** Foreman starts when the collapse meter has this fraction REMAINING or less (null = only at 0). */
  foremanAtFrac: number | null;
  /** Foreman starts this long after floor start (ms; null = never early). Used by the finale and Epoch 4+. */
  foremanAtMs: number | null;
  /** No director-spawned hunters for this long after floor start, and the squad gets a RELAX window (rest stop). */
  restStopMs: number;
  /** Chance of a scripted `tremor` set piece on this floor. */
  tremorP: number;
  /** Ambushes in the floor's long hall (2 on floor 10: the second is a director wave from behind). */
  ambushes: number;
  /** Scales the micro-event gap (<1 = more frequent): endless floors run 25% tighter. */
  microMult: number;
}
/** Epoch 4+ (floor 28+): the Foreman chases from the start of every floor. */
export const EPOCH_FOREMAN_START_MS = 20_000;

/** Beat for a floor (deeper floors get their epoch's rules). Pure; derived from the shared beat table. */
export function beatFor(floor: number, epoch = 0): Beat {
  const f = Math.max(1, Math.floor(floor)), d = beatData(f);
  const base: Beat = {
    floor: f, headline: d.title || "The Deep", foremanAtFrac: d.foremanStartRemaining ?? null, foremanAtMs: d.foremanChaseAtMs ?? null,
    restStopMs: d.restStopMs ?? 0, tremorP: d.tremor ?? 0, ambushes: d.ambushes ?? 1, microMult: f > CAMPAIGN_FLOORS ? 0.75 : 1,
  };
  if (epoch >= 4) {
    // The rest stop only delays the chase (the Foreman never starts inside it), see DIRECTOR REVIEW 6.
    return { ...base, foremanAtMs: Math.max(base.restStopMs + 5000, Math.min(base.foremanAtMs ?? Infinity, EPOCH_FOREMAN_START_MS)) };
  }
  return base;
}

/** Whether a Foreman should be released now. Pure; the earliest of every source wins (thresholds never stack). */
export function foremanDue(totalMs: number, leftMs: number, beat: Beat, huntedFrac: number | null): boolean {
  if (totalMs <= 0) return false;
  const frac = Math.max(beat.foremanAtFrac ?? 0, huntedFrac ?? 0); // largest REMAINING fraction = earliest start
  if (frac > 0 && leftMs / totalMs <= frac) return true;
  return beat.foremanAtMs != null && totalMs - leftMs >= beat.foremanAtMs;
}

/** A jolt (Occupant) may fire only outside PEAK and: late RELAX (<=25% left) or a calm BUILD (intensity < 0.35). Pure. */
export function joltWindow(state: PacingState, intensity: number, relaxLeftFrac: number): boolean {
  if (state === "peak") return false;
  return state === "relax" ? relaxLeftFrac <= 0.25 : intensity < 0.35;
}
export const JOLT_RELAX_MS = 60_000;
export { microMeanMs };
const RUNGS = 6;
const FAST = process.env.STRATUM_PACING_FAST === "1"; // leak test: micro events every ~1.5 s
const ticks = (ms: number) => Math.round(ms / TICK_MS);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface PP { nextHit: number; lastTickFx: number; wait: Map<string, { since: number; last: number }>;  lastHp: number; lastDmgTick: number; lastShockTick: number; lastMicro: number; nextMicro: number; micro: number; lastPos: [number, number]; foot: { until: number } | null; glimpses: number }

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
  /** Held Breath (A9): end tick of the guaranteed calm (0 = none) and whether the next swell still owes the squad its tell. */
  private heldUntil = 0;
  private tellPending = false;
  /** a swell may not start before this tick (set when the tell is shown) */
  private swellAt = 0;
  private lastDecision = 0;
  private lastCue = 0;
  /** tick of the last squad-wide big scare (scripted hit, Foreman, jolt) */
  private lastBig = -1e9;
  noteBig(): void { this.lastBig = this.room.tick; this.lastCue = this.room.tick; }
  /** May a squad-wide big scare land now? Not within bigGapMs of another one or of any player's private shock. */
  canBig(): boolean {
    const free = this.bigFree();
    // a scripted hit is waiting its turn: hold back personal scares so the gap it needs can open
    if (!free) this.wantBig = this.room.tick;
    return free;
  }
  /** The same question without booking a place (the Occupant asks every tick while someone stands near). */
  private bigFree(): boolean {
    const t = this.room.tick, gap = ticks(PACING.bigGapMs);
    if (t - this.lastBig < gap) return false;
    for (const s of this.pp.values()) if (t - s.lastShockTick < gap) return false;
    return true;
  }
  private wantBig = -1e9;

  // ── one rhythm for every personal scare (lookalike, hands, stalker, changed passage, hallucinations...) ──
  private open(s: PP): boolean {
    const t = this.room.tick;
    // a quiet floor (director.quiet) is left alone
    return !this.room.director?.quiet && !this.relaxing && t >= s.nextHit && t - this.lastBig >= ticks(PACING.bigGapMs) && t - this.wantBig > ticks(1000) && t - s.lastDmgTick >= ticks(PACING.postDamageQuietMs);
  }
  /** May a scare of this kind land on `pl` now? A refusal holds its place in line: the kind that has waited longest goes first. */
  ready(pl: Player, kind: string): boolean {
    const s = this.p(pl), t = this.room.tick;
    const w = s.wait.get(kind);
    if (!w || t - w.last > ticks(PACING.queueHoldMs)) s.wait.set(kind, { since: t, last: t }); else w.last = t;
    if (!this.open(s)) return false;
    const mine = s.wait.get(kind)!.since;
    for (const [k, o] of s.wait) if (k !== kind && t - o.last <= ticks(PACING.queueHoldMs) && o.since < mine) return false;
    return true;
  }
  /** The scare landed: quiet for `pl` until its relief is over (a random gap, so it never ticks like a clock). */
  take(pl: Player, kind: string): void {
    const s = this.p(pl), t = this.room.tick;
    s.wait.delete(kind);
    s.lastShockTick = t; s.nextHit = t + ticks(rnd(PACING.bigGapMs, PACING.shockBudgetMs));
    this.stats.shocks++; this.lastCue = t;
  }
  /** Could not fire after all (nowhere to put it): give up the place in line. */
  pass(pl: Player, kind: string): void { this.p(pl).wait.delete(kind); }
  /** True just after a scare: hints and small noises stay out of its relief. */
  justHit(pl: Player, ms: number = PACING.reliefQuietMs): boolean {
    const t = this.room.tick;
    return t - this.p(pl).lastShockTick < ticks(ms) || t - this.lastBig < ticks(ms);
  }
  private caches = 0;
  private lootSeenTotal = -1;
  /** Counters for tests / telemetry. */
  readonly stats = { shocks: 0, shockTicks: 0, falseAlarms: 0, payoffs: 0, relaxes: 0, huddles: 0, heldBreaths: 0, caches: 0, tells: 0, watchdogCaches: 0, watchdogCues: 0 };
  /** The squad is inside a Held Breath calm right now. */
  get holdingBreath(): boolean { return this.heldUntil > 0 && this.room.tick < this.heldUntil; }

  constructor(private readonly room: GameRoom) {}

  get relaxing(): boolean { return this.state === "relax"; }
  private relaxTotal = 0;

  /** Force a RELAX window of `ms` (suppresses scares, resets the intensity). */
  relax(ms: number): void {
    const t = this.room.tick;
    this.state = "relax"; this.relaxTotal = ticks(ms); this.until = t + this.relaxTotal;
    this.intensity = Math.min(this.intensity, 0.2);
    this.stats.relaxes++;
    this.room.broadcast({ t: "event", kind: "lull", ms, text: "" });
    this.lastCue = t;
  }

  /**
   * The Occupant fired: it counts as the squad's major shock. Resets every player's shock budget (the next major scare is a full
   * budget away), starts a 60 s RELAX so the squad can breathe, and tells the music (lull).
   */
  noteJolt(): void {
    const t = this.room.tick;
    for (const pl of this.room.players.values()) { const s = this.p(pl); s.lastShockTick = t; s.nextHit = t + ticks(PACING.shockBudgetMs); }
    this.stats.shocks++; this.noteBig();
    this.relax(JOLT_RELAX_MS);
  }

  /** Floor breather after a mini-boss falls (the squad just spent resources): a RELAX, but the shock budget is untouched. */
  noteBreather(ms = 60_000): void { if (!this.relaxing || this.until - this.room.tick < ticks(ms)) this.relax(ms); }

  /** Test hook: calm BUILD so the Occupant pacing gate is open. */
  testOpenWindow(): void { this.state = "build"; this.intensity = 0.1; this.until = 0; this.relaxTotal = 0; }

  /** Pacing half of the Occupant gate (see `joltWindow`). */
  joltWindowOpen(): boolean {
    const left = this.relaxTotal > 0 ? Math.max(0, this.until - this.room.tick) / this.relaxTotal : 1;
    return joltWindow(this.state, this.intensity, left) && this.bigFree();
  }

  reset(newbie = false): void {
    this.lastBig = -1e9; this.wantBig = -1e9;
    const t = this.room.tick;
    this.state = "build"; this.intensity = 0.1; this.until = 0; this.relaxTotal = 0; this.pp.clear();
    this.falseAlarm = null; this.nextAlarm = t + ticks(rnd(60_000, 100_000));
    this.huddleSince = -1; this.houndDone = false; this.lootSeen = -1; this.startTick = t;
    this.newbie = newbie;
    this.heldUntil = 0; this.tellPending = false; this.swellAt = 0; this.caches = 0; this.lootSeenTotal = -1;
    this.lastDecision = t; this.lastCue = t;
    this.tutorialAt = newbie && this.room.floor === 1 ? t + ticks(PACING.tutorialBeatMs) : -1;
  }

  private p(pl: Player): PP {
    let s = this.pp.get(pl.id);
    if (!s) { s = { lastHp: pl.hp, lastDmgTick: -9999, lastShockTick: -9999, lastMicro: -9999, nextMicro: this.room.tick + ticks(FAST ? 1500 : this.rising(pl) ? rnd(8_000, 15_000) : rnd(40_000, 90_000)), micro: 0, lastPos: [pl.x, pl.z], foot: null, glimpses: 0, nextHit: 0, lastTickFx: -1e9, wait: new Map() }; this.pp.set(pl.id, s); }
    return s;
  }

  /** A hallucination wants to form. Refused ones leave at most an occasional lamp tick. */
  shock(pl: Player): boolean {
    if (this.ready(pl, "private")) { this.take(pl, "private"); return true; }
    const s = this.p(pl), t = this.room.tick;
    if (t - s.lastTickFx >= ticks(PACING.bigGapMs)) {
      s.lastTickFx = t; this.stats.shockTicks++; this.lastCue = t;
      this.room.fx(pl, "shock_tick", [round2(pl.x), 1, round2(pl.z)], 0.3);
    }
    return false;
  }

  /** Whether a personal scare would currently be allowed (no side effects). */
  canShock(pl: Player): boolean { return this.open(this.p(pl)); }

  update(): void {
    const room = this.room, t = room.tick;
    if (t % 5 !== 0) return; // 4 Hz is plenty
    const dt = 5 * TICK_MS / 1000;
    const alive = room.enemies.alive;
    if (alive.length === 0) return;
    for (const pl of alive) { const s = this.p(pl); if (pl.hp < s.lastHp - 0.01) s.lastDmgTick = t; s.lastHp = pl.hp; }
    this.noteLoot(alive, t);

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
      if (t < this.swellAt) { /* the tell was shown: the swell waits out its lead */ }
      else if (this.tellPending) this.showTell(t); // Held Breath: no swell without the visible tell first
      else {
        this.state = "peak"; this.until = t + ticks(PACING.peakMs);
        room.broadcast({ t: "event", kind: "swell", ms: PACING.peakMs, text: "" });
        this.lastCue = this.lastDecision = t;
      }
    } else if (this.state === "peak" && (t >= this.until || (this.intensity <= PACING.peakToRelax && !threat))) {
      this.state = "relax"; this.relaxTotal = ticks(rnd(PACING.relaxMsMin, PACING.relaxMsMax)); this.until = t + this.relaxTotal; this.intensity = Math.min(this.intensity, 0.2);
      this.stats.relaxes++;
      room.broadcast({ t: "event", kind: "lull", ms: this.until - t > 0 ? (this.until - t) * TICK_MS : 0, text: "" });
      this.lastCue = t;
      this.heldBreath(alive, t); // a natural peak just ended: the squad gets its held breath
    } else if (this.state === "relax" && t >= this.until) {
      this.state = "build";
    }
    if (room.collapseMsLeft <= 0 && this.state === "relax") { this.state = "peak"; this.until = t + ticks(PACING.peakMs); } // the chase never relaxes

    this.falseAlarmTick(alive, t);
    this.huddleTick(alive, t);
    this.tutorialTick(alive, t);
    this.microTick(alive, t);
    this.watchdog(alive, t);
  }

  /** Any alive player's loot total rising is a decision the squad just made. */
  private noteLoot(alive: Player[], t: number): void {
    let total = 0;
    for (const p of alive) total += p.stats?.lootValue ?? 0;
    if (this.lootSeenTotal >= 0 && total > this.lootSeenTotal) this.lastDecision = t;
    this.lootSeenTotal = total;
  }

  /** The chase never softens, and a collapse nearly spent has no room for a breather. */
  private canBreathe(): boolean {
    const room = this.room;
    if (room.collapseMsLeft <= 0 || room.enemies.hasForeman) return false;
    return room.collapseTotalMs <= 0 || room.collapseMsLeft / room.collapseTotalMs >= HELD_BREATH.minCollapseFrac;
  }

  /**
   * Held Breath (A9): right after a natural peak, announce a 20-30 s calm (squad-wide, one timer for solo and party), put a small cache on the
   * path to the exit so the calm has something in it, and owe the squad a visible tell before the next swell. Pacing already holds back random
   * scares during the RELAX this sits in; this adds the guarantee, the cache and the tell. Never during the Foreman chase or the last quarter of the collapse.
   */
  private heldBreath(alive: Player[], t: number): void {
    const room = this.room;
    if (!this.canBreathe()) return;
    const ms = Math.round(rnd(HELD_BREATH.minMs, HELD_BREATH.maxMs));
    this.heldUntil = t + ticks(ms); this.tellPending = true; this.stats.heldBreaths++;
    room.broadcast({ t: "event", kind: "held_breath", ms, text: "" });
    room.soul?.radio("held_breath", 45_000);
    this.placeCache(alive, t, false);
    this.lastCue = t;
  }

  /** The tell before a swell: the lamp ticks and the air moves (clients flicker the lamp on held_breath ms 0), the swell follows after the lead. */
  private showTell(t: number): void {
    this.tellPending = false; this.heldUntil = 0; this.swellAt = t + ticks(HELD_BREATH.tellLeadMs); this.stats.tells++;
    this.room.broadcast({ t: "event", kind: "held_breath", ms: 0, text: "" });
    this.lastCue = t;
  }

  private placeCache(alive: Player[], t: number, watchdog: boolean): boolean {
    if (this.caches >= HELD_BREATH.maxCaches) return false;
    if (!this.room.world.placeHeldCache(alive, watchdog ? 1 : 2)) return false;
    this.caches++; this.stats.caches++; if (watchdog) this.stats.watchdogCaches++;
    this.lastDecision = t;
    return true;
  }

  /**
   * Numbness guard (docs/SOUL_PLAN.md S11): never 90 s without a decision (a cache to take, a swell to answer, loot picked up) or 120 s without a cue
   * (a sound or a visible beat). Only acts in calm: never inside a peak, the chase, or while an enemy is already alerted near the squad.
   */
  private watchdog(alive: Player[], t: number): void {
    const room = this.room;
    if (this.state === "peak" || !this.canBreathe()) return;
    if (t - this.lastDecision >= ticks(HELD_BREATH.decisionWatchMs)) {
      if (!this.placeCache(alive, t, true)) this.lastDecision = t - ticks(HELD_BREATH.decisionWatchMs) + ticks(10_000); // nothing placeable: retry in 10 s
    }
    if (t - this.lastCue >= ticks(HELD_BREATH.cueWatchMs)) {
      const pl = alive[Math.floor(Math.random() * alive.length)]!, a = Math.random() * Math.PI * 2, r = rnd(14, 22);
      room.fxAll("heard", [round2(pl.x + Math.cos(a) * r), 1.4, round2(pl.z + Math.sin(a) * r)], 0.35, "chain"); // a distant clank: a cue, not a threat
      this.stats.watchdogCues++; this.lastCue = t;
    }
  }

  private falseAlarmTick(alive: Player[], t: number): void {
    const room = this.room;
    if (this.falseAlarm && t >= this.falseAlarm.at && t >= this.heldUntil) { // never pays off inside a Held Breath
      const fa = this.falseAlarm; this.falseAlarm = null;
      if (room.collapseMsLeft > 0) { room.director.spawnFar(fa.arch, 1, fa.x, fa.z); this.stats.payoffs++; this.lastDecision = t; }
    }
    if (this.state !== "build" || this.falseAlarm || t < this.nextAlarm || room.floor < 2 && this.newbie) return;
    this.nextAlarm = t + ticks(rnd(120_000, 200_000));
    const pl = alive[Math.floor(Math.random() * alive.length)]!;
    const a = Math.random() * Math.PI * 2, r = rnd(12, 20);
    const x = pl.x + Math.cos(a) * r, z = pl.z + Math.sin(a) * r;
    // shared cue with NO enemy behind it; carries no private information
    room.fxAll("heard", [round2(x), 1.4, round2(z)], 0.7, Math.random() < 0.5 ? "slam" : "chain");
    this.lastCue = t;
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
    else if (t - this.huddleSince >= ticks(PACING.huddleMs) && this.canBig()) {
      this.huddleSince = -1; this.stats.huddles++;
      room.director.startBlackout();
    }
  }

  private tutorialTick(alive: Player[], t: number): void {
    const room = this.room;
    if (!this.newbie || room.floor !== 1) return;
    if (this.tutorialAt > 0 && t >= this.tutorialAt) {
      this.tutorialAt = -1;
      for (const pl of alive) { if (pl.scarePref < 2) room.fx(pl, "shock_tick", [round2(pl.x), 1, round2(pl.z)], 0.5, "flicker"); room.split.audio(pl, "footsteps", [-4, 0, -8], 0.9, 2400); }
      room.director.spawnFar("static_husk", 1, alive[0]!.x, alive[0]!.z);
    }
    if (!this.houndDone) {
      const total = alive.reduce((a, p) => a + (p.stats?.lootValue ?? 0), 0);
      if (this.lootSeen < 0) this.lootSeen = total;
      else if (total > this.lootSeen) { this.houndDone = true; room.director.spawnFar("spiral_hound", 1, alive[0]!.x, alive[0]!.z); }
    }
  }

  /** The first floors build: a cue every half minute or so, each a step nearer than the last. Off and quiet floors keep the slow mine. */
  private rising(pl: Player): boolean { return !FAST && this.room.floor <= PACING.risingFloors && pl.scarePref !== 2 && !this.room.director?.quiet; }

  /** One rung: far knock, a chain, steps that stop with you, a knock at your shoulder, someone down the tunnel (once), breath behind. */
  private climb(pl: Player, s: PP, t: number): void {
    const room = this.room, soft = pl.scarePref === 1;
    // never over a real fight
    if (room.enemies.enemies.some((e) => e.scope === "shared" && !e.removed && e.hp > 0 && Math.hypot(e.x - pl.x, e.z - pl.z) < 12)) return;
    let rung = s.micro % RUNGS;
    if (rung === 4 && s.micro >= RUNGS) rung = 3; // the sighting happens once a floor
    if (rung === 4 && !this.ready(pl, "glimpse")) return; // waits its turn behind the big scares
    const a = Math.random() * Math.PI * 2, far = (r: number): Vec3 => [round2(Math.cos(a) * r), 1, round2(Math.sin(a) * r)];
    const behind = (r: number): Vec3 => [round2(Math.sin(pl.yaw) * r), 0.3, round2(Math.cos(pl.yaw) * r)];
    const flicker = (v: number) => room.fx(pl, "shock_tick", [round2(pl.x), 1, round2(pl.z)], v, "flicker");
    if (rung === 0) room.split.audio(pl, "knock", far(14), 0.7, 900);
    else if (rung === 1) room.split.audio(pl, "chain", far(9), 0.7, 2200);
    else if (rung === 2) s.foot = { until: t + ticks(9000) };
    else if (rung === 3) { room.split.audio(pl, "knock", far(soft ? 8 : 3), 1, 900); flicker(0.4); }
    else if (rung === 4) { this.take(pl, "glimpse"); room.fx(pl, "first_scare", [round2(pl.x), 1, round2(pl.z)], 1); }
    else { room.split.audio(pl, "breath", behind(soft ? 6 : 1), 0.8, 1600); if (!soft) flicker(0.3); }
    s.micro++; s.lastMicro = t; this.lastCue = t;
    s.nextMicro = t + ticks(rnd(PACING.microGapMs, PACING.risingGapMaxMs));
  }

  /** Harmless clear-band micro events (no lucidity cost): stopping footsteps, a knock, a lamp flicker. */
  private microTick(alive: Player[], t: number): void {
    const room = this.room;
    if (this.state === "relax" && room.floor < 3 && !FAST) return;
    for (const pl of alive) {
      const s = this.p(pl);
      const moved = Math.hypot(pl.x - s.lastPos[0], pl.z - s.lastPos[1]) > 0.05;
      s.lastPos = [pl.x, pl.z];
      if (this.justHit(pl)) { s.foot = null; continue; }
      if (s.foot) { // a follower that stops when you stop
        if (!moved || t > s.foot.until) { s.foot = null; }
        else if (t % 10 === 0) room.split.audio(pl, "footsteps", [round2(-Math.sin(pl.yaw + Math.PI) * 4), 0, round2(-Math.cos(pl.yaw + Math.PI) * 4)], 1, 500);
      }
      if (t < s.nextMicro || pl.lucidity < 70 || pl.inWard || room.lucidity.isPinned(pl)) continue;
      if (t - s.lastMicro < ticks(FAST ? 1000 : PACING.microGapMs) || t - s.lastDmgTick < ticks(PACING.postDamageQuietMs)) continue;
      if (this.rising(pl)) { this.climb(pl, s, t); continue; }
      s.nextMicro = t + ticks(FAST ? 1500 : Math.min(PACING.microMaxGapMs, rnd(0.6, 1.4) * microMeanMs(room.floor) * (this.room.director.beat?.microMult ?? 1)));
      s.lastMicro = t; this.lastCue = t;
      const k = s.micro++ % 3;
      if (k === 0) s.foot = { until: t + ticks(9000) };
      else if (k === 1) { room.split.audio(pl, "knock", [round2(rnd(-8, 8)), 1, round2(rnd(-8, 8))], 1, 900); if (pl.scarePref < 2) room.fx(pl, "shock_tick", [round2(pl.x), 1, round2(pl.z)], 0.2, "flicker"); }
      else { if (pl.scarePref < 2) room.fx(pl, "shock_tick", [round2(pl.x), 1, round2(pl.z)], 0.4, "flicker"); room.split.audio(pl, "knock", [round2(rnd(-10, 10)), 1, round2(rnd(-10, 10))], 0.8, 700); }
    }
  }
}

export type { Vec3 };
