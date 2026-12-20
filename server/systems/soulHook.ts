import { TICK_MS, type FxKind, type RadioId, type Vec3 } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";

/**
 * SOUL HOOK, server half (docs/SOUL_HOOKS.md). The only place that turns a game fact into a soul event for the client. Three paths, all existing ones:
 *   radio(id)      BROADCAST fx "radio": honest, public facts only (a collapse threshold, the Foreman, a blackout). `id` is a closed union,
 *                  so no entity id, position or per-player value can ride on it.
 *   squad(...)     BROADCAST fx for SHARED, real things (a verified real threat the whole squad may see).
 *   only(players)  room.fx to the listed players only: anything the owner alone may perceive or be told (Grounded, handprints).
 * Never pass a private entity id or position to squad() / radio(). Private hallucination data keeps using `split.audio` / `split.entitiesFor`.
 */
export type SoulFxKind = Extract<FxKind, "radio" | "grounded" | "verified" | "settling" | "near_miss">;

export class SoulHook {
  /** game tick each radio id last went out (re-armed every floor) */
  private lastAt = new Map<string, number>();
  private nearMissAt = new Map<string, number>();

  constructor(private readonly room: GameRoom) {}

  /** New floor: radio one-shots and per-player near_miss cooldowns re-arm. */
  reset(): void { this.lastAt.clear(); this.nearMissAt.clear(); }

  /** S12: broadcast a shared floor Settling groan (at most once per `onceMs`, default once per floor). */
  settling(onceMs = Infinity): boolean {
    const now = this.room.tick;
    const last = this.lastAt.get("__settling");
    if (last !== undefined && (onceMs === Infinity || (now - last) * TICK_MS < onceMs)) return false;
    this.lastAt.set("__settling", now);
    this.room.fxAll("settling");
    return true;
  }

  /** S16: private near_miss event to one player (never leaks to non-owners, 15 s cooldown per player). */
  nearMiss(p: Player, cooldownMs = 15_000): boolean {
    const now = this.room.tick;
    const last = this.nearMissAt.get(p.id);
    if (last !== undefined && (now - last) * TICK_MS < cooldownMs) return false;
    this.nearMissAt.set(p.id, now);
    this.room.fx(p, "near_miss");
    return true;
  }

  /** Honest radio line id to every player. `onceMs`: also refuse a repeat of the same id inside that many ms of game time (default: once per floor). */
  radio(id: RadioId, onceMs = Infinity): boolean {
    const now = this.room.tick;
    const last = this.lastAt.get(id);
    if (last !== undefined && (onceMs === Infinity || (now - last) * TICK_MS < onceMs)) return false;
    this.lastAt.set(id, now);
    this.room.fxAll("radio", undefined, 0, id);
    return true;
  }

  /** Broadcast soul fx about SHARED facts. */
  squad(kind: SoulFxKind, pos?: Vec3, value?: number, text?: string): void { this.room.fxAll(kind, pos, value, text); }

  /** Soul fx for the listed players only (the existing private path: room.fx -> that player's socket). */
  only(players: Iterable<Player | null | undefined>, kind: SoulFxKind, pos?: Vec3, value?: number, text?: string): void {
    const seen = new Set<Player>();
    for (const p of players) { if (!p || seen.has(p)) continue; seen.add(p); this.room.fx(p, kind, pos, value, text); }
  }
}
