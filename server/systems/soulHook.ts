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
export type SoulFxKind = Extract<FxKind, "radio" | "grounded" | "verified">;

export class SoulHook {
  /** game tick each radio id last went out (re-armed every floor) */
  private lastAt = new Map<string, number>();

  constructor(private readonly room: GameRoom) {}

  /** New floor: radio one-shots re-arm. */
  reset(): void { this.lastAt.clear(); }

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
