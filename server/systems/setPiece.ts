import { CELL_SIZE, setPieceForFloor, weaponClassOf, type SetPiece, type SetPieceClass } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Enemy } from "./enemyAI";

/** Depth C6 (first version): floors 5 and 10 add one named boss. Each weapon class can land its named finisher on it once. */

const BODY = { collapse_hall: "grinning_man", deep_foreman: "static_husk" } as const;
/** share of the boss's max HP a finisher takes, and how long it reels */
const FINISHER_HP = 0.2;
const REEL_MS = { fast: 600, normal: 1500, slow: 2500 } as const;

export class SetPieceFight {
  private piece: SetPiece | null = null;
  private boss: Enemy | null = null;
  private used = new Set<SetPieceClass>();

  constructor(private readonly room: GameRoom) {}

  /** Call after the floor's enemies are spawned. `cells` are walkable cells away from spawn. */
  startFloor(cells: ReadonlyArray<readonly [number, number]>) {
    const { room } = this;
    this.piece = setPieceForFloor(room.floor);
    this.boss = null; this.used.clear();
    const piece = this.piece;
    if (!piece || (!cells.length && !room.level.rooms.some((r) => r.kind === "arena"))) return;
    const { spawn } = room.level;
    const arena = room.level.rooms.find((r) => r.kind === "arena");
    // the arena's centre; the farthest room is the fallback for a level without one
    const [cx, cy] = arena ? [arena.x + (arena.w >> 1), arena.y + (arena.h >> 1)]
      : [...cells].sort((a, b) => Math.hypot(b[0] - spawn.x, b[1] - spawn.y) - Math.hypot(a[0] - spawn.x, a[1] - spawn.y))[0]!;
    const e = room.enemies.make(BODY[piece.id as keyof typeof BODY], room.tuning.hpMult * 3, room.tuning.dmgMult * 1.3);
    e.boss = true; e.radius *= 1.35;
    e.x = (cx + 0.5) * CELL_SIZE; e.z = (cy + 0.5) * CELL_SIZE;
    room.enemies.enemies.push(e);
    this.boss = e;
  }

  /** A weapon connected with `e`. Returns true if this hit finished it off with the class's named method. */
  hit(weaponId: string, e: Enemy, fromX: number, fromZ: number): boolean {
    if (!this.piece || e !== this.boss) return false;
    const cls = weaponClassOf(weaponId);
    if (!cls || this.used.has(cls)) return false;
    this.used.add(cls);
    const method = this.piece.killMethods[cls];
    this.room.broadcastNotice(`${method.name}!`);
    e.stagger(REEL_MS[method.timeClass]);
    return e.takeDamage(e.maxHp * FINISHER_HP, fromX, fromZ, 0, this.room);
  }
}
