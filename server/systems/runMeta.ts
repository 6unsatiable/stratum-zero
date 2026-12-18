import { ACHIEVEMENTS, TICK_MS, emptyProfile, evaluateAchievements, type EnemyId, type RunMode, type RunStats } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { beginRunStats, type Player } from "../rooms/state";
import type { Enemy } from "./enemyAI";
import { gazeAngle, DEG } from "./perception";

/**
 * Per-run meta tracking: stats, bestiary sightings/kills and mid-run achievements. Pure data goes out through
 * RunStats (shared/achievements.ts); persistence is the accounts branch's job via applyRunResult(profile, stats).
 */
export class RunMeta {
  constructor(private readonly room: GameRoom) {}

  startRun(mode: RunMode, dailyId?: string): void {
    for (const p of this.room.players.values()) beginRunStats(p, mode, dailyId);
  }

  floorReached(floor: number): void {
    for (const p of this.room.players.values()) p.stats.floorReached = Math.max(p.stats.floorReached, floor);
  }

  onKill(e: Enemy): void {
    const room = this.room;
    if (e.scope !== "shared") return;
    const killer = room.players.get(e.lastHitBy);
    const credit = killer ? [killer] : [...room.players.values()].filter((p) => p.state === "alive");
    for (const p of credit) {
      p.stats.killsTotal++;
      p.stats.kills[e.archetype] = (p.stats.kills[e.archetype] ?? 0) + 1;
      if (e.boss) p.stats.bossesKilled++;
      if (!p.killedArch.has(e.archetype)) { p.killedArch.add(e.archetype); room.send(p, { t: "bestiary", id: e.archetype, how: "killed" }); }
    }
  }

  onDissolved(...ps: Array<Player | null | undefined>): void {
    for (const p of new Set(ps)) if (p) p.stats.hallucinationsDissolved++;
  }

  /** Per-tick: playtime, sightings (every 10 ticks), achievements (every 20 ticks). */
  update(): void {
    const room = this.room, tick = room.tick;
    for (const p of room.players.values()) p.stats.timeMs += TICK_MS;
    if (tick % 10 === 0) this.sightings();
    if (tick % 20 === 0) for (const p of room.players.values()) this.checkAchievements(p);
  }

  private sightings(): void {
    const room = this.room;
    for (const p of room.enemies.alive) {
      for (const e of room.enemies.enemies) {
        if (e.removed || p.seenArch.has(e.archetype)) continue;
        if (e.scope === "private" && e.ownerId !== p.id) continue;
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d > (e.archetype === "foreman" ? 26 : 15)) continue;
        if (gazeAngle(p, e.x, e.z) > 100 * DEG || !room.lineClear(p.x, p.z, e.x, e.z, false)) continue;
        p.seenArch.add(e.archetype);
        if (!p.stats.seen.includes(e.archetype)) p.stats.seen.push(e.archetype);
        room.send(p, { t: "bestiary", id: e.archetype as EnemyId, how: "seen" });
      }
    }
  }

  checkAchievements(p: Player): void {
    // already-owned account achievements never re-fire; p.achieved only holds what THIS run unlocked
    const owned = new Set([...p.achieved, ...p.meta.profile.achievements]);
    const hits = evaluateAchievements(p.stats, emptyProfile(), owned, ["run"]);
    for (const a of hits) {
      p.achieved.add(a.id);
      this.room.send(p, { t: "achievement", id: a.id, name: a.name, description: a.description });
    }
  }

  /** Finalise stats for run_end. */
  finish(p: Player, extracted: boolean, earned: number, floor: number): RunStats {
    p.stats.extracted = extracted;
    p.stats.lootValue = earned;
    p.stats.floorReached = Math.max(p.stats.floorReached, floor);
    this.checkAchievements(p);
    return p.stats;
  }

  achievementIds(p: Player): string[] {
    return ACHIEVEMENTS.filter((a) => p.achieved.has(a.id)).map((a) => a.id);
  }
}
