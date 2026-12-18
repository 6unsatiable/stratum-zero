import { TICK_MS, bfs, isWalkable, tuningFor, worldToCell, type Ambush, type EnemyId } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { cellCenter } from "./pathing";
import { Pacing } from "./pacing";

/**
 * Scripted events: lights-out blackout, whisper storm, the elevator power-flicker set piece, long-hall ambush and the
 * mini-boss announcement. Everything is server-driven; clients only receive `event` messages plus the usual private audio
 * (whispers go to each player individually, so the split-reality guarantee is untouched).
 */
const ticks = (ms: number) => Math.round(ms / TICK_MS);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Director {
  blackoutUntil = 0;
  private stormUntil = 0;
  private stormNext = 0;
  private blackoutAt = -1;
  private stormAt = -1;
  private flickerUntil = 0;
  private bossAnnounced = false;
  private blackoutLive = false;
  private stormLive = false;

  readonly pacing: Pacing;
  /** Set before reset() when the squad includes a first-timer (D passes the join flag). */
  newbie = false;
  constructor(private readonly room: GameRoom) { this.pacing = new Pacing(room); }

  get blackoutActive(): boolean { return this.room.tick < this.blackoutUntil; }
  get flickering(): boolean { return this.room.tick < this.flickerUntil; }

  reset(): void {
    const room = this.room, t = tuningFor(room.floor), now = room.tick;
    this.blackoutUntil = this.stormUntil = this.flickerUntil = 0;
    this.blackoutLive = this.stormLive = false;
    this.bossAnnounced = false;
    this.pacing.reset(this.newbie);
    const total = room.collapseTotalMs;
    this.blackoutAt = Math.random() < t.blackout ? now + ticks(total * rnd(0.2, 0.65)) : -1;
    this.stormAt = Math.random() < t.whisperStorm ? now + ticks(total * rnd(0.3, 0.7)) : -1;
    if (this.blackoutAt > 0 && this.stormAt > 0 && Math.abs(this.blackoutAt - this.stormAt) < ticks(40_000)) this.stormAt = this.blackoutAt + ticks(45_000);
  }

  update(): void {
    const room = this.room, tick = room.tick;
    if (this.blackoutAt > 0 && tick >= this.blackoutAt) { this.blackoutAt = -1; this.startBlackout(); }
    if (this.stormAt > 0 && tick >= this.stormAt) { this.stormAt = -1; this.startStorm(); }

    if (this.blackoutLive) {
      if (tick >= this.blackoutUntil) {
        this.blackoutLive = false;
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
        for (const p of room.enemies.alive) {
          p.stats.eventsSurvived++;
          if (!p.inWard && p.lucidity < 70 && room.enemies.privateOf(p.id).length < 3) room.split.spawnPrivate(p, "whisperer");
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
      room.broadcastNotice("Power stable. The elevator is ready.");
      room.broadcast({ t: "event", kind: "power_flicker", ms: 0, text: "Power stable." });
    }
    if (!this.bossAnnounced && tick % 10 === 0) this.checkBoss();
    this.pacing.update();
  }

  startBlackout(): void {
    const ms = Math.round(rnd(7000, 10_000));
    this.blackoutUntil = this.room.tick + ticks(ms);
    this.blackoutLive = true;
    this.room.broadcast({ t: "event", kind: "blackout", ms, text: "The lights die. Stay close. Do not wander." });
  }

  startStorm(): void {
    const ms = Math.round(rnd(11_000, 15_000));
    this.stormUntil = this.room.tick + ticks(ms);
    this.stormNext = this.room.tick;
    this.stormLive = true;
    this.room.broadcast({ t: "event", kind: "whisper_storm", ms, text: "The walls are whispering. Keep moving. Together." });
  }

  /** Elevator power flicker set piece: surge, lights stutter, something answers the noise. */
  onBreakerRestored(): void {
    const room = this.room, w = room.world;
    const ms = 7000;
    w.powerReadyTick = room.tick + ticks(ms);
    this.flickerUntil = w.powerReadyTick;
    w.dirty = true;
    room.broadcast({ t: "event", kind: "power_flicker", ms, text: "Power surging! Hold the line while the elevator stabilises." });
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
      const t = tuningFor(room.floor);
      const e = room.enemies.make(arch, t.hpMult, t.dmgMult);
      e.x = x; e.z = z;
      room.enemies.add(e);
    };
    spawn("spiral_hound", x0, z0);
    spawn(room.floor >= 6 ? "static_husk" : "spiral_hound", x1, z1);
    const [tx, tz] = cellCenter(a.tx, a.ty);
    room.emitNoise(tx, tz, 40, "", "ambush");
    room.fxAll("flash", [tx, 1.2, tz], 0, "feat:slam");
    room.broadcast({ t: "event", kind: "ambush", ms: 0, text: "The hall is not empty. Something at each end.", pos: [tx, 1, tz] });
  }

  /** Spawn `n` of an archetype on walkable cells far from every living player. */
  spawnFar(arch: "spiral_hound" | "static_husk" | "grinning_man", n: number, nearX: number, nearZ: number): void {
    const room = this.room, level = room.level, t = tuningFor(room.floor);
    const d = bfs(level, level.spawn.x, level.spawn.y);
    const cands: Array<[number, number]> = [];
    for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
      if (!isWalkable(level, x, y) || d[y * level.w + x]! < 0 || room.world.blocks(x, y) || room.world.inSecretRoom(x, y)) continue;
      const [wx, wz] = cellCenter(x, y);
      if (room.enemies.alive.some((p) => Math.hypot(p.x - wx, p.z - wz) < 16)) continue;
      cands.push([x, y]);
    }
    cands.sort((a, b) => {
      const [ax, az] = cellCenter(a[0], a[1]), [bx, bz] = cellCenter(b[0], b[1]);
      return Math.hypot(bx - nearX, bz - nearZ) - Math.hypot(ax - nearX, az - nearZ);
    });
    const pool = cands.slice(0, Math.max(n * 3, 6));
    for (let i = 0; i < n && pool.length; i++) {
      const [cx, cy] = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]!;
      const e = room.enemies.make(arch, t.hpMult, t.dmgMult);
      [e.x, e.z] = cellCenter(cx, cy);
      room.enemies.add(e);
    }
  }

  private checkBoss(): void {
    const room = this.room;
    for (const e of room.enemies.enemies) {
      if (!e.boss || e.removed) continue;
      for (const p of room.enemies.alive) {
        if (Math.hypot(p.x - e.x, p.z - e.z) < 18 && room.lineClear(p.x, p.z, e.x, e.z, false)) {
          this.bossAnnounced = true;
          const name = (e.archetype as EnemyId) === "static_husk" ? "The Bloated Husk" : "The Grin Warden";
          room.broadcast({ t: "event", kind: "mini_boss", ms: 0, text: `${name} turns toward you.`, pos: [e.x, 1, e.z] });
          return;
        }
      }
    }
    void worldToCell;
  }
}
