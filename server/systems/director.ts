import { isQuietFloor, DreadLog, type DreadKind, MAX_SHARED_ENEMIES, PACING, TICK_MS, bfs, epochFor, hasFreightElevator, isWalkable, mulberry32, mutatorExtras, worldToCell, type Ambush, type EnemyId } from "@stratum/shared";
import { round2 } from "../rooms/state";
import type { GameRoom } from "../rooms/GameRoom";
import { cellCenter } from "./pathing";
import { Pacing, beatFor, foremanDue, type Beat } from "./pacing";

/**
 * Scripted events: lights-out blackout, whisper storm, the elevator power-flicker set piece, long-hall ambush and the
 * mini-boss announcement. Everything is server-driven; clients only receive `event` messages plus the usual private audio
 * (whispers go to each player individually, so the split-reality guarantee is untouched).
 */
const ticks = (ms: number) => Math.round(ms / TICK_MS);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Director-spawned monster groups (vault drill, radio squeal, packs). `spawnWave` is the only entry other systems use. */
export type WaveKind = "vault" | "pack" | "surge" | "ambush";
/** Pure: what a wave is made of, scaled by floor and squad size and hard-capped (never more than 6 at once). */
export function waveComposition(kind: WaveKind, floor: number, players: number): Array<["static_husk" | "spiral_hound", number]> {
  const f = Math.max(1, floor), extra = players >= 3 ? 1 : 0;
  let comp: Array<["static_husk" | "spiral_hound", number]>;
  switch (kind) {
    case "vault": comp = [["static_husk", 2], ["spiral_hound", 1 + (f >= 10 ? 1 : 0)]]; break; // spec: 2 husks + hound
    case "pack": comp = [["spiral_hound", 1 + Math.floor(f / 4) + extra]]; break;
    case "surge": comp = [["static_husk", 1 + Math.floor(f / 5)], ["spiral_hound", f >= 6 ? 1 : 0]]; break;
    default: comp = [["spiral_hound", 2], [f >= 6 ? "static_husk" : "spiral_hound", 1]]; break;
  }
  let left = 6; const out: Array<["static_husk" | "spiral_hound", number]> = [];
  for (const [a, n] of comp) { const k = Math.min(n, left); if (k > 0) out.push([a, k]); left -= k; }
  return out;
}
/** Seeded stream for scripted event rolls: a daily run shows every squad the same events at the same relative times. */
/** B07: floor-1 grace for accounts with fewer than this many completed runs. */
export const GRACE_RUNS = 3, GRACE_MOVE_M = 15, GRACE_MAX_MS = 90_000, GRACE_HUSK_WAKE_M = 10, GRACE_DAMAGE_SCALE = 0.4;
/** metres walked after the power comes back before the lamp scare fires */
export const LAMP_SCARE_WALK_M = 5;
const room1 = (r: { floor: number }): boolean => r.floor === 1;

export function directorRng(runSeed: number, floor: number): () => number {
  return mulberry32(((runSeed >>> 0) ^ Math.imul(Math.max(1, floor), 0x9e3779b1) ^ 0xd1ec7) >>> 0);
}

export class Director {
  blackoutUntil = 0;
  private stormUntil = 0;
  private stormNext = 0;
  private blackoutAt = -1;
  private stormAt = -1;
  private flickerUntil = 0;
  private bossAnnounced = false;
  /** a scripted hit in its quiet/hint lead-in */
  private pending: { kind: "blackout" | "storm"; at: number; hintAt: number } | null = null;
  private firstScareAt = -1;
  private blackoutLive = false;
  private stormLive = false;
  /** An empty floor now and then (shared/rollout.ts), so the next thing lands. */
  quiet = false;
  /** Beat for the current floor (headline, Foreman threshold, rest stop...). */
  beat: Beat = beatFor(1);
  /** Director spawns are refused until this tick (floor-9 rest stop). */
  private restUntil = 0;
  private huntedFrac: number | null = null;
  private tremorAt = -1;
  private settlingAt = -1;
  private nearClose = new Set<string>();
  private bossSeen = false;
  private startPending = false;
  private floorStartTick = 0;
  /** Floor 10's second ambush: a wave from the far end, a while after the first springs. */
  private ambush2At = -1;
  private ambush2Pos: { x: number; z: number } | null = null;

  readonly pacing: Pacing;
  /** Set before reset() when the squad includes a first-timer (D passes the join flag). */
  newbie = false;
  // ── B07 newbie grace (floor 1, accounts with < GRACE_RUNS completed runs; veterans and floors 2+ untouched) ──
  graceActive = false;
  private graceStart: Map<string, { x: number; z: number; items: number }> = new Map();
  private graceUntil = 0;
  graceHit = false;
  /** the first Husk of a grace floor sleeps until a player is within GRACE_HUSK_WAKE_M */
  graceHuskId = "";
  /** Structured timeline of scripted scares and reliefs (shared/dreadLog.ts), for the recap and tuning. */
  readonly dread = new DreadLog();
  private noteDread(kind: DreadKind) { this.dread.record(this.room.tick * TICK_MS, this.room.floor, kind); }
  constructor(private readonly room: GameRoom) { this.pacing = new Pacing(room); }

  get blackoutActive(): boolean { return this.room.tick < this.blackoutUntil; }
  get flickering(): boolean { return this.room.tick < this.flickerUntil; }

  reset(): void {
    const room = this.room, t = room.tuning, now = room.tick;
    const epoch = epochFor(room.floor), rng = directorRng(room.runSeed, room.floor);
    this.beat = beatFor(room.floor, epoch);
    this.blackoutUntil = this.stormUntil = this.flickerUntil = 0;
    this.blackoutLive = this.stormLive = false;
    this.bossAnnounced = false; this.bossSeen = false; this.floorStartTick = now;
    this.restUntil = now + ticks(this.beat.restStopMs);
    this.huntedFrac = mutatorExtras(room.mutators).foremanStartRemaining || null; // the `hunted` mutator's own data; earliest-wins with the beat
    this.ambush2At = -1; this.ambush2Pos = null;
    this.startPending = true;
    this.pacing.reset(this.newbie);
    this.graceActive = room.floor === 1 && room.mode !== "daily" && room.players.size > 0 && [...room.players.values()].every((p) => (p.meta?.profile?.runs ?? 0) < GRACE_RUNS);
    this.graceStart.clear(); this.graceUntil = now + ticks(GRACE_MAX_MS); this.graceHit = false; this.graceWindow = false; this.graceHuskId = "";
    const total = room.collapseTotalMs; // already includes the Epoch-4 shortening (roomTuning)
    const r = (a: number, b: number) => a + rng() * (b - a);
    const pBlack = t.blackout; // floor 7's 0.70 lives in the table row
    const pStorm = Math.min(0.95, t.whisperStorm); // the Epoch 2 "Static Tide" bonus is part of roomTuning (applyEpochTuning)
    this.blackoutAt = rng() < pBlack ? now + ticks(total * r(0.2, 0.65)) : -1;
    this.stormAt = rng() < pStorm ? now + ticks(total * r(0.3, 0.7)) : -1;
    this.tremorAt = rng() < this.beat.tremorP ? now + ticks(total * r(0.25, 0.6)) : -1;
    this.settlingAt = now + ticks(r(35_000, 75_000));
    this.nearClose.clear();
    this.pending = null;
    this.quiet = isQuietFloor(room.runSeed, room.floor);
    if (this.quiet) this.blackoutAt = this.stormAt = this.tremorAt = -1;
    this.lampFrom.clear(); this.lampDone.clear();
    this.firstScareAt = room.floor === 1 ? now + ticks(r(PACING.firstScareMinMs, PACING.firstScareMaxMs - 10_000)) : -1;
    if (this.blackoutAt > 0 && this.stormAt > 0 && Math.abs(this.blackoutAt - this.stormAt) < ticks(40_000)) this.stormAt = this.blackoutAt + ticks(45_000);
    if (this.tremorAt > 0 && this.blackoutAt > 0 && Math.abs(this.tremorAt - this.blackoutAt) < ticks(20_000)) this.tremorAt = this.blackoutAt + ticks(25_000);
  }

  /** S16: emit private near_miss when a SHARED hostile closes within 2.6 m and retreats past 3.0 m. Never reads private entities. */
  private checkNearMiss(): void {
    const room = this.room;
    if (!room.soul) return;
    for (const p of room.enemies.alive) {
      let minD = Infinity;
      for (const e of room.enemies.enemies) {
        if (e.removed || e.hp <= 0 || e.scope !== "shared") continue;
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d < minD) minD = d;
      }
      if (minD < 2.6) this.nearClose.add(p.id);
      else if (this.nearClose.has(p.id) && minD >= 3.0) {
        this.nearClose.delete(p.id);
        room.soul.nearMiss(p);
      }
    }
  }

  /** Director-spawned hunters are allowed (false during the floor-9 rest stop). */
  get spawnsAllowed(): boolean { return this.room.tick >= this.restUntil && !this.graceActive; }

  /** Items a player holds (hotbar + pack): any increase counts as a pickup. */
  private itemCount(p: { hotbar: Array<{ itemId?: string; count?: number }>; pack: Array<{ count?: number }> }): number { let n = 0; for (const s of p.hotbar ?? []) if (s.itemId !== "") n++; for (const s of p.pack ?? []) n += Math.max(1, s.count ?? 1); return n; }

  /** True while hostile AI must hold still: grace window, or the grace Husk before a player is within GRACE_HUSK_WAKE_M. */
  holdsHostile(e: { id: string; scope: string }): boolean {
    if (this.graceActive) return e.scope === "shared";
    if (this.graceHuskId !== e.id) return false;
    const en = this.room.enemies.enemies.find((x) => x.id === e.id);
    if (!en) return false;
    for (const p of this.room.enemies.alive) if (Math.hypot(p.x - en.x, p.z - en.z) < GRACE_HUSK_WAKE_M) { this.graceHuskId = ""; return false; }
    return true;
  }

  /** First hostile contact of a grace floor lands at GRACE_DAMAGE_SCALE. */
  graceDamageScale(): number {
    if (room1(this.room) && this.graceWindow && !this.graceHit) { this.graceHit = true; return GRACE_DAMAGE_SCALE; }
    return 1;
  }
  private graceWindow = false;

  private graceTick(): void {
    const room = this.room, alive = room.enemies.alive;
    if (alive.length === 0 || room.floor !== 1) return;
    if (this.graceStart.size === 0) for (const p of alive) this.graceStart.set(p.id, { x: p.x, z: p.z, items: this.itemCount(p) });
    if (!this.graceActive) return;
    let go = room.tick >= this.graceUntil;
    for (const p of alive) {
      const st = this.graceStart.get(p.id);
      if (!st) { this.graceStart.set(p.id, { x: p.x, z: p.z, items: this.itemCount(p) }); continue; }
      if (Math.hypot(p.x - st.x, p.z - st.z) >= GRACE_MOVE_M || this.itemCount(p) > st.items || (p.stats?.lootValue ?? 0) > 0) go = true;
    }
    if (!go) return;
    this.graceActive = false; this.graceWindow = true;
    const husk = room.enemies.enemies.find((e) => e.archetype === "static_husk" && e.scope === "shared" && !e.removed);
    if (husk) this.graceHuskId = husk.id;
  }

  /** The Occupant fired: start the 60 s RELAX, reset every shock budget (P4 calls this at `fire`). */
  noteJolt(): void { this.pacing.noteJolt(); }
  /** Pacing half of the Occupant gate: outside PEAK and (late RELAX or a calm BUILD). P4 adds its own distance/hp gates. */
  joltWindowOpen(): boolean { return this.pacing.joltWindowOpen(); }
  testOpenJoltWindow(): void { this.pacing.testOpenWindow(); }

  update(): void {
    const room = this.room, tick = room.tick;
    if (this.startPending && tick >= this.floorStartTick + 2) { // after floor_init reached the clients
      this.startPending = false;
      room.soul?.radio("floor_open"); // soul hook: honest, public (see systems/soulHook.ts)
      if (this.quiet) room.broadcastNotice("It is very quiet down here.");
      if (this.beat.restStopMs > 0) {
        this.pacing.relax(this.beat.restStopMs);
        this.noteDread("rest_stop");
        room.broadcastNotice("A rest stop. The mine is quiet. Use the time.");
      }
    }
    if (this.ambush2At > 0 && tick >= this.ambush2At && this.ambush2Pos) this.secondAmbush();
    if (this.tremorAt > 0 && tick >= this.tremorAt && !this.blackoutLive && !this.pending && this.pacing.canBig()) { this.tremorAt = -1; this.startTremor(); }
    if (this.settlingAt > 0 && tick >= this.settlingAt && !this.blackoutLive) { this.settlingAt = -1; room.soul?.settling(); }
    if (tick % 10 === 0) { this.floorBeats(); this.checkNearMiss(); }
    if (this.blackoutAt > 0 && tick >= this.blackoutAt && !this.pending && this.pacing.canBig()) { this.blackoutAt = -1; this.leadIn("blackout"); }
    if (this.stormAt > 0 && tick >= this.stormAt && !this.pending && this.pacing.canBig()) { this.stormAt = -1; this.leadIn("storm"); }
    if (this.pending) this.pendingTick();
    if (this.firstScareAt > 0 && tick >= this.firstScareAt && !this.pending && this.pacing.canBig()) this.firstScare();

    if (this.blackoutLive) {
      if (tick >= this.blackoutUntil) {
        this.blackoutLive = false;
        this.pacing.noteBreather(PACING.reliefMs);
        for (const p of room.enemies.alive) p.stats.eventsSurvived++;
        room.broadcast({ t: "event", kind: "blackout", ms: 0, text: "The lights flutter back." });
      } else if (tick % 30 === 0) {
        // something moves in the dark: private breath cues, one per player
        for (const p of room.enemies.alive) if (!p.inWard) room.split.audio(p, "breath", [rnd(-3, 3), 1.2, rnd(-3, 3)], rnd(0.6, 0.9), 1400);
      }
    }
    if (this.stormLive) {
      if (tick >= this.stormUntil) {
        this.stormLive = false;
        this.pacing.noteBreather(PACING.reliefMs);
        for (const p of room.enemies.alive) {
          p.stats.eventsSurvived++;
          if (p.scarePref < 2 && !p.inWard && p.lucidity < 70 && room.enemies.privateOf(p.id).length < 3) { room.split.spawnPrivate(p, "whisperer"); this.pacing.take(p, "private"); } // the storm's last word: relief follows (Scares Off skips hallucinations)
        }
        room.broadcast({ t: "event", kind: "whisper_storm", ms: 0, text: "The whispering thins out." });
      } else if (tick >= this.stormNext) {
        this.stormNext = tick + 10;
        for (const p of room.enemies.alive) {
          if (p.inWard) continue;
          const a = Math.random() * Math.PI * 2, r = rnd(1.5, 6);
          room.split.audio(p, "whisper", [Math.cos(a) * r, rnd(0.3, 1.6), Math.sin(a) * r], rnd(0.7, 1.15), Math.round(rnd(900, 1800)));
          room.lucidity.drain(p, 0.5);
        }
      }
    }
    if (this.flickerUntil > 0 && tick >= this.flickerUntil) {
      this.flickerUntil = 0;
      room.world.dirty = true;
      this.noteDread("relief");
      room.broadcastNotice("Power is back.");
      room.broadcast({ t: "event", kind: "power_flicker", ms: 0, text: "Power stable." });
    }
    if (!this.bossAnnounced && tick % 10 === 0) this.checkBoss();
    this.graceTick();
    if (tick % 5 === 0) this.lampScareTick();
    this.pacing.update();
  }

  /** Foreman threshold (earliest of beat / hunted / epoch) and the mini-boss breather. Every 0.5 s. */
  private floorBeats(): void {
    const room = this.room;
    if (room.collapseTotalMs > 0) { // soul hook: honest collapse call-outs, once each per floor (the radio has no private data)
      const frac = room.collapseMsLeft / room.collapseTotalMs;
      if (frac <= 0.1) room.soul?.radio("collapse_final"); else if (frac <= 0.25) room.soul?.radio("collapse_quarter"); else if (frac <= 0.5) room.soul?.radio("collapse_half");
    }
    if (room.collapseTotalMs > 0 && !room.draft && !room.shaftDraft) { // S23 collapse chase: honest broadcast tells only
      const squad = [...room.players.values()].filter((p) => p.state === "alive" && p.connected);
      for (const ev of room.chase?.step(room.tick, TICK_MS, room.floor, room.collapseMsLeft / room.collapseTotalMs, squad) ?? []) {
        if (ev.kind === "lamp_pop") room.fxAll("lamp_pop", [ev.x, 2.2, ev.z], ev.idx);
        else if (ev.kind === "last_lamp") room.fxAll("last_lamp", undefined, ev.ms, ev.phase);
        else if (ev.kind === "cave_arm") room.fxAll("cave_arm", [ev.x, 0, ev.z], ev.ms);
        else if (ev.kind === "cave_hit") { for (const p of squad) { if (Math.hypot(p.x - ev.x, p.z - ev.z) <= 3.5) room.damagePlayer(p, 25, ev.x, ev.z, 1.0, "cave_in"); } }
      }
    }
    if (!room.enemies.hasForeman && this.spawnsAllowed && room.enemies.alive.length > 0
        && foremanDue(room.collapseTotalMs, room.collapseMsLeft, this.beat, this.huntedFrac)) {
      room.enemies.spawnForeman(room);
      this.pacing.noteBig();
    }
    let boss = false;
    for (const e of room.enemies.enemies) if (e.boss && !e.removed && e.hp > 0) { boss = true; break; }
    if (this.bossSeen && !boss && room.floor > 0) this.pacing.noteBreather(); // the mini-boss fell: a breather, not an instant next scare
    this.bossSeen = boss;
  }

  /** Quiet: the bed drops away. The hint follows, then the hit (pendingTick). */
  private leadIn(kind: "blackout" | "storm"): void {
    const tick = this.room.tick;
    this.pacing.noteBig();
    this.pending = { kind, at: tick + ticks(PACING.leadMs), hintAt: tick + ticks(PACING.hintAtMs) };
    this.room.broadcast({ t: "event", kind: "hush", ms: PACING.leadMs, text: "" });
  }

  private pendingTick(): void {
    const room = this.room, p = this.pending!;
    if (p.hintAt > 0 && room.tick >= p.hintAt) {
      p.hintAt = -1;
      const pl = room.enemies.alive[0];
      if (pl) { const a = rnd(0, Math.PI * 2), r = rnd(14, 20); room.fxAll("heard", [pl.x + Math.cos(a) * r, 1.4, pl.z + Math.sin(a) * r], 0.35, "chain"); }
    }
    if (room.tick >= p.at) { this.pending = null; if (p.kind === "blackout") this.startBlackout(); else this.startStorm(); }
  }

  /** Floor 1's guaranteed, harmless scare: steps come up behind you and the lamp catches. Owner-only; Soft gets distant steps only, Off nothing. */
  private firstScare(): void {
    const room = this.room;
    this.firstScareAt = -1;
    if (room.floor !== 1) return;
    this.pacing.noteBig();
    this.noteDread("first_scare");
    for (const p of room.enemies.alive) {
      if (p.scarePref === 2) continue;
      const r = p.scarePref === 1 ? 8 : 3;
      room.split.audio(p, "footsteps", [Math.sin(p.yaw) * r, 0, Math.cos(p.yaw) * r], 1, 2400);
      if (p.scarePref !== 1) room.fx(p, "shock_tick", [p.x, 1, p.z], 0.4, "flicker");
    }
  }

  // ── the first-shift scare: once a new player has restored the power and walked on, their lamp plays it (client fx/lampScare) ──
  private lampFrom = new Map<string, { x: number; z: number }>();
  private lampDone = new Set<string>();
  private lampScareTick(): void {
    const room = this.room;
    if (room.floor !== 1 || room.mode === "daily" || !room.world.powered) return;
    for (const p of room.enemies.alive) {
      if (this.lampDone.has(p.id) || p.scarePref === 2 || p.inWard || (p.meta?.profile?.runs ?? 0) >= GRACE_RUNS) continue;
      const from = this.lampFrom.get(p.id);
      if (!from) { this.lampFrom.set(p.id, { x: p.x, z: p.z }); continue; }
      if (!this.pacing.canBig()) continue; // and never on top of another scare
      // never on top of a real fight
      if (Math.hypot(p.x - from.x, p.z - from.z) < LAMP_SCARE_WALK_M || room.enemies.enemies.some((e) => e.scope === "shared" && !e.removed && e.hp > 0 && Math.hypot(e.x - p.x, e.z - p.z) < 10)) continue;
      this.lampDone.add(p.id);
      this.pacing.noteBig(); this.noteDread("first_scare");
      room.fx(p, "first_scare", [round2(p.x), 1, round2(p.z)]);
      room.meta?.sight(p, "entity", "someone standing where your lamp came back on");
    }
  }

  /** Scripted tremor: the ceiling shudders. Harmless (no damage, no noise): dread plus a tell that things are loosening. */
  startTremor(): void {
    const room = this.room;
    this.noteDread("tremor"); this.pacing.noteBig();
    room.broadcast({ t: "event", kind: "tremor", ms: 2500, text: "The ceiling shudders. Dust sifts down." });
    for (const p of room.enemies.alive) room.fx(p, "flash", [p.x, 2.4, p.z], 2500, "feat:tremor");
    for (const p of room.enemies.alive) p.stats.eventsSurvived++;
  }

  startBlackout(): void {
    const ms = Math.round(rnd(7000, 10_000));
    this.blackoutUntil = this.room.tick + ticks(ms);
    this.blackoutLive = true;
    this.noteDread("blackout"); this.pacing.noteBig();
    this.room.broadcast({ t: "event", kind: "blackout", ms, text: "The lights die. Stay close. Do not wander." });
    this.room.soul?.radio("blackout");
  }

  startStorm(): void {
    const ms = Math.round(rnd(11_000, 15_000));
    this.stormUntil = this.room.tick + ticks(ms);
    this.stormNext = this.room.tick;
    this.stormLive = true;
    this.noteDread("whisper_storm"); this.pacing.noteBig();
    this.room.broadcast({ t: "event", kind: "whisper_storm", ms, text: "The walls are whispering. Keep moving. Together." });
  }

  /** Elevator power flicker set piece: surge, lights stutter, something answers the noise. */
  /** The generator's first cough: something far off turns towards it. */
  onGeneratorStart(): void {
    const room = this.room, pn = room.level.features?.panel;
    if (!pn) return;
    const [x, z] = cellCenter(pn.cx, pn.cy);
    room.emitNoise(x, z, 60, "", "generator");
    this.spawnFar("spiral_hound", room.floor < 3 ? 1 : 2 + Math.floor(room.floor / 4), x, z);
    this.noteDread("power_flicker"); this.pacing.noteBig();
  }

  onBreakerRestored(): void {
    const room = this.room, w = room.world;
    const ms = 7000;
    w.powerReadyTick = room.tick + ticks(ms);
    this.flickerUntil = w.powerReadyTick;
    w.dirty = true;
    this.noteDread("power_flicker"); this.pacing.noteBig();
    room.broadcast({ t: "event", kind: "power_flicker", ms, text: hasFreightElevator(room.floor) ? "Power surging! Hold the line while the elevator stabilises." : "Power surging! Something heard that. Get to the lift." });
    const ex = room.level.exit;
    const [exx, exz] = cellCenter(ex.x, ex.y);
    room.emitNoise(exx, exz, 70, "", "surge");
    const n = 1 + Math.floor(room.floor / 4);
    this.spawnFar("spiral_hound", n, exx, exz);
    room.fxAll("flash", [exx, 2, exz], 0, "feat:surge");
  }

  ambush(a: Ambush): void {
    const room = this.room;
    const [x0, z0] = cellCenter(a.x0, a.y0), [x1, z1] = cellCenter(a.x1, a.y1);
    const spawn = (arch: "spiral_hound" | "static_husk", x: number, z: number) => {
      const t = room.tuning;
      const e = room.enemies.make(arch, t.hpMult, t.dmgMult);
      e.x = x; e.z = z;
      room.enemies.add(e);
    };
    spawn("spiral_hound", x0, z0);
    spawn(room.floor >= 6 ? "static_husk" : "spiral_hound", x1, z1);
    const [tx, tz] = cellCenter(a.tx, a.ty);
    room.emitNoise(tx, tz, 40, "", "ambush");
    room.fxAll("flash", [tx, 1.2, tz], 0, "feat:slam");
    this.noteDread("ambush"); this.pacing.noteBig();
    room.broadcast({ t: "event", kind: "ambush", ms: 0, text: "The hall is not empty. Something at each end.", pos: [tx, 1, tz] });
    if (this.beat.ambushes >= 2) { this.ambush2At = room.tick + ticks(rnd(24_000, 32_000)); this.ambush2Pos = { x: tx, z: tz }; } // "The Long Hall": it was not alone
  }

  /** Floor 10 second ambush: the first pair is dead or running; a wave answers the noise from outside the hall. Never inside a rest stop / on a lone corpse. */
  private secondAmbush(): void {
    const room = this.room, pos = this.ambush2Pos!;
    if (!this.spawnsAllowed) { this.ambush2At = room.tick + ticks(5000); return; }
    this.ambush2At = -1; this.ambush2Pos = null;
    if (room.enemies.alive.length === 0) return;
    // anchor on the nearest living player so the wave converges on the squad that is still in the hall, not on empty corridor
    let near = room.enemies.alive[0]!;
    for (const p of room.enemies.alive) if (Math.hypot(p.x - pos.x, p.z - pos.z) < Math.hypot(near.x - pos.x, near.z - pos.z)) near = p;
    if (this.spawnWave("ambush", { x: near.x, z: near.z }) > 0) room.broadcast({ t: "event", kind: "ambush", ms: 0, text: "Something else heard that. It is coming from behind.", pos: [near.x, 1, near.z] });
  }

  /** Walkable, reachable, unblocked cells at least `minPlayer` m from every living player. */
  private spawnCandidates(minPlayer: number): Array<[number, number]> {
    const room = this.room, level = room.level;
    const d = bfs(level, level.spawn.x, level.spawn.y);
    const cands: Array<[number, number]> = [];
    for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
      if (!isWalkable(level, x, y) || d[y * level.w + x]! < 0 || room.world.blocks(x, y) || room.world.inSecretRoom(x, y)) continue;
      const [wx, wz] = cellCenter(x, y);
      if ((room.midrun as GameRoom["midrun"] | undefined)?.inSafe(wx, wz)) continue; // trader / bench safe zone: hunters may walk in, nothing spawns there
      if (room.enemies.alive.some((p) => Math.hypot(p.x - wx, p.z - wz) < minPlayer)) continue;
      cands.push([x, y]);
    }
    return cands;
  }

  /** Shared spawn finish: the 900 ms emerge window P3 reads (`spawnMs`) so a spawn never strikes the frame it appears. */
  private place(arch: "spiral_hound" | "static_husk" | "grinning_man", cx: number, cy: number): void {
    const room = this.room, t = room.tuning;
    const e = room.enemies.make(arch, t.hpMult, t.dmgMult);
    [e.x, e.z] = cellCenter(cx, cy);
    const sm = e as unknown as { spawnMs?: number };
    if ("spawnMs" in sm) sm.spawnMs = 900;
    room.enemies.add(e);
  }

  /** Spawn `n` of an archetype on walkable cells far from every living player. */
  spawnFar(arch: "spiral_hound" | "static_husk" | "grinning_man", n: number, nearX: number, nearZ: number): void {
    if (!this.spawnsAllowed) return;
    const cands = this.spawnCandidates(16);
    cands.sort((a, b) => {
      const [ax, az] = cellCenter(a[0], a[1]), [bx, bz] = cellCenter(b[0], b[1]);
      return Math.hypot(bx - nearX, bz - nearZ) - Math.hypot(ax - nearX, az - nearZ);
    });
    const pool = cands.slice(0, Math.max(n * 3, 6));
    for (let i = 0; i < n && pool.length; i++) {
      const [cx, cy] = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]!;
      this.place(arch, cx, cy);
    }
  }

  /**
   * Spawn a monster group converging on `pos` (vault drill, radio squeal, ...). Cells lie 16-30 m from `pos` and never within 16 m of a
   * living player (no pop-in in someone's face), the group is capped by `waveComposition` and the shared enemy cap, and it is refused
   * during a rest stop. The wave "hears" the site (noise at `pos`) so it arrives, not wanders. Returns how many spawned.
   */
  spawnWave(kind: WaveKind, pos: { x: number; z: number }): number {
    const room = this.room;
    if (!this.spawnsAllowed || room.enemies.alive.length === 0) return 0;
    const plan = waveComposition(kind, room.floor, room.enemies.alive.length);
    const shared = room.enemies.enemies.filter((e) => e.scope === "shared" && !e.removed).length;
    let budget = Math.max(0, MAX_SHARED_ENEMIES - shared), spawned = 0;
    let band = this.spawnCandidates(16).filter(([x, y]) => { const [wx, wz] = cellCenter(x, y); const d = Math.hypot(wx - pos.x, wz - pos.z); return d >= 16 && d <= 30; });
    if (band.length < 4) band = this.spawnCandidates(16).filter(([x, y]) => { const [wx, wz] = cellCenter(x, y); return Math.hypot(wx - pos.x, wz - pos.z) >= 12; });
    for (const [arch, n] of plan) {
      for (let i = 0; i < n && budget > 0 && band.length; i++) {
        const [cx, cy] = band.splice(Math.floor(Math.random() * band.length), 1)[0]!;
        // keep a wave from stacking on one cell
        band = band.filter(([x, y]) => Math.abs(x - cx) + Math.abs(y - cy) >= 3);
        this.place(arch, cx, cy); budget--; spawned++;
      }
    }
    if (spawned > 0) room.emitNoise(pos.x, pos.z, 45, "", "wave");
    return spawned;
  }

  private checkBoss(): void {
    const room = this.room;
    for (const e of room.enemies.enemies) {
      if (!e.boss || e.removed) continue;
      for (const p of room.enemies.alive) {
        if (Math.hypot(p.x - e.x, p.z - e.z) < 18 && room.lineClear(p.x, p.z, e.x, e.z, false)) {
          this.bossAnnounced = true;
          const name = (e.archetype as EnemyId) === "static_husk" ? "The Bloated Husk" : "The Grin Warden";
          this.noteDread("mini_boss");
          room.broadcast({ t: "event", kind: "mini_boss", ms: 0, text: `${name} turns toward you.`, pos: [e.x, 1, e.z] });
          return;
        }
      }
    }
    void worldToCell;
  }
}
