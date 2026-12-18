import {
  CELL_SIZE, ENEMY_STATS, resolveCollision, worldToCell, isWalkable, bfs,
  type EnemyId, type Level, type Vec3,
} from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { round2, type Player, type SnapshotEntity } from "../rooms/state";
import { cellCenter, floodFrom, pathFromField } from "./pathing";

/**
 * Enemy simulation contract. Future archetypes subclass `Enemy` (or add new classes) and are registered in
 * `EnemyManager.spawnForFloor`. Only `Foreman` is implemented right now.
 */
export abstract class Enemy {
  x = 0; z = 0; yaw = 0;
  hp: number;
  readonly maxHp: number;
  radius = 0.5;
  staggerMs = 0;
  anim = "idle";
  /** Scope of visibility. Only "shared" entities exist in this stage; "private" is for the split-reality stage. */
  scope: "shared" | "private" = "shared";
  /** Player id that owns a private entity (never sent to anyone else). */
  ownerId = "";
  constructor(readonly id: string, readonly archetype: EnemyId) {
    const s = ENEMY_STATS[archetype];
    this.hp = s.hp;
    this.maxHp = s.hp;
  }
  get killable(): boolean { return Number.isFinite(this.maxHp) && this.maxHp > 0; }
  /** Weapon/melee damage. Returns true if the enemy died. */
  takeDamage(amount: number, fromX: number, fromZ: number, knockback: number, room: GameRoom): boolean {
    if (!this.killable) return false;
    this.hp -= amount;
    if (knockback > 0) {
      const dx = this.x - fromX, dz = this.z - fromZ;
      const l = Math.hypot(dx, dz) || 1;
      [this.x, this.z] = resolveCollision(room.level, this.x + (dx / l) * knockback, this.z + (dz / l) * knockback, this.radius);
    }
    return this.hp <= 0;
  }
  stagger(ms: number): void { if (this.killable) this.staggerMs = Math.max(this.staggerMs, ms); }
  abstract update(room: GameRoom, dt: number): void;
  toEntity(tick: number): SnapshotEntity {
    const e: SnapshotEntity = {
      id: this.id, archetype: this.archetype, scope: this.scope,
      pos: [round2(this.x), 0, round2(this.z)] as Vec3, yaw: round2(this.yaw),
      anim: this.anim, frame: Math.floor(tick / 3) % 1000,
    };
    if (this.killable) { e.hp = Math.max(0, Math.round(this.hp)); e.maxHp = this.maxHp; }
    if (this.staggerMs > 0) e.staggered = true;
    return e;
  }
}

export class Foreman extends Enemy {
  private repathMs = 0;
  private path: Array<[number, number]> = [];
  private hitCooldownMs = 0;
  private roarMs = 2200;
  constructor(id: string) { super(id, "foreman"); this.radius = 0.7; this.anim = "roar"; }

  override update(room: GameRoom, dt: number): void {
    const dtMs = dt * 1000;
    this.hitCooldownMs = Math.max(0, this.hitCooldownMs - dtMs);
    if (this.roarMs > 0) { this.roarMs -= dtMs; this.anim = "roar"; return; }

    const targets = [...room.players.values()].filter((p) => p.state === "alive" || p.state === "down");
    if (targets.length === 0) { this.anim = "idle"; return; }

    this.repathMs -= dtMs;
    if (this.repathMs <= 0) {
      this.repathMs = 400;
      const [fx, fy] = worldToCell(this.x, this.z);
      const field = floodFrom(room.level, fx, fy); // foreman smashes barricades: they never block it
      let best: Player | null = null, bestD = Infinity;
      for (const p of targets) {
        const [px, py] = worldToCell(p.x, p.z);
        const d = field.dist[py * room.level.w + px] ?? -1;
        if (d >= 0 && d < bestD - (p.state === "down" ? 3 : 0)) { bestD = d; best = p; }
      }
      this.path = best ? pathFromField(room.level, field, ...worldToCell(best.x, best.z)) : [];
      if (this.path.length > 1) this.path.shift(); // drop the cell we're standing in
    }

    const speed = ENEMY_STATS.foreman.speed;
    let tx = 0, tz = 0, haveTarget = false;
    // Drop waypoints already reached.
    while (this.path.length > 1) {
      const [wx, wy] = cellCenter(...this.path[0]!);
      if (Math.hypot(wx - this.x, wy - this.z) < 0.6) this.path.shift(); else break;
    }
    const nearest = nearestPlayer(targets, this.x, this.z);
    if (nearest && Math.hypot(nearest.x - this.x, nearest.z - this.z) < CELL_SIZE * 1.4 && room.lineClear(this.x, this.z, nearest.x, nearest.z, true)) {
      tx = nearest.x; tz = nearest.z; haveTarget = true;
    } else if (this.path.length > 0) {
      [tx, tz] = cellCenter(...this.path[0]!); haveTarget = true;
    }

    if (haveTarget && this.staggerMs <= 0) {
      const dx = tx - this.x, dz = tz - this.z;
      const l = Math.hypot(dx, dz);
      if (l > 0.05) {
        this.yaw = Math.atan2(-dx, -dz);
        const step = Math.min(l, speed * dt);
        [this.x, this.z] = resolveCollision(room.level, this.x + (dx / l) * step, this.z + (dz / l) * step, this.radius);
        this.anim = "walk";
        const [cx, cy] = worldToCell(this.x, this.z);
        room.breakBarricadeAt(cx, cy, true);
      }
    } else this.anim = "idle";

    if (nearest && this.hitCooldownMs <= 0) {
      const d = Math.hypot(nearest.x - this.x, nearest.z - this.z);
      if (d < this.radius + 0.9) {
        this.hitCooldownMs = 1400;
        this.anim = "attack";
        room.damagePlayer(nearest, ENEMY_STATS.foreman.dmg, this.x, this.z, 2.2);
      }
    }
  }
}

function nearestPlayer(players: Player[], x: number, z: number): Player | null {
  let best: Player | null = null, bd = Infinity;
  for (const p of players) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

export class EnemyManager {
  readonly enemies: Enemy[] = [];
  private counter = 0;
  private foremanSpawned = false;

  /** Reset for a new floor. Archetype placement for non-foreman enemies is added by later stages here. */
  spawnForFloor(_level: Level, _floor: number): void {
    this.enemies.length = 0;
    this.foremanSpawned = false;
  }

  get hasForeman(): boolean { return this.foremanSpawned; }

  /** Called when the collapse meter hits 0. Spawns the Foreman as far as possible from every living player. */
  spawnForeman(room: GameRoom): void {
    if (this.foremanSpawned) return;
    this.foremanSpawned = true;
    const level = room.level;
    const alive = [...room.players.values()].filter((p) => p.state !== "dead");
    let best = [level.spawn.x, level.spawn.y] as [number, number], bestScore = -1;
    // Candidate cells: every walkable cell; pick the one maximising min distance to players.
    const spawnDist = bfs(level, level.spawn.x, level.spawn.y);
    for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
      if (!isWalkable(level, x, y) || spawnDist[y * level.w + x]! < 0) continue;
      const [cx, cz] = cellCenter(x, y);
      let m = Infinity;
      for (const p of alive) m = Math.min(m, Math.hypot(p.x - cx, p.z - cz));
      if (!Number.isFinite(m)) m = 0;
      if (m > bestScore) { bestScore = m; best = [x, y]; }
    }
    const f = new Foreman(`e${++this.counter}`);
    [f.x, f.z] = cellCenter(best[0], best[1]);
    this.enemies.push(f);
    room.fxAll("foreman_roar", [f.x, 0, f.z]);
    room.broadcastNotice("The mine groans. Something is coming. RUN.");
  }

  update(room: GameRoom, dt: number): void {
    for (const e of this.enemies) {
      e.staggerMs = Math.max(0, e.staggerMs - dt * 1000);
      e.update(room, dt);
    }
    for (let i = this.enemies.length - 1; i >= 0; i--) if (this.enemies[i]!.killable && this.enemies[i]!.hp <= 0) this.enemies.splice(i, 1);
  }

  /** All entities for the "shared" reality. Per-viewer filtering is done by GameRoom.buildEntitiesFor. */
  getEntities(tick = 0): SnapshotEntity[] {
    return this.enemies.map((e) => e.toEntity(tick));
  }

  /** Enemies visible/hittable to combat code. */
  getHittable(): Enemy[] { return this.enemies.filter((e) => e.scope === "shared"); }
}
