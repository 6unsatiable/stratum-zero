import { RADIO, RADIO_INTRO, TICK_MS, radioAnswer } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";

/** clear of the floor card and the floor's quiet opening */
const GREET_AFTER_MS = 12_000;
const ticks = (ms: number) => Math.round(ms / TICK_MS);

/**
 * The radio (shared/companion.ts). Solo only; every message goes to that one player. The server owns the truth,
 * the cooldown and the cost, so a client cannot ask for free or learn anything with a squad in the room.
 */
export class Companion {
  private readyAt = new Map<string, number>();
  private liedLast = new Set<string>();
  private greeted = new Set<string>();
  private floor = 0;
  private since = 0;
  /** Test hook. */
  roll: () => number = Math.random;
  constructor(private readonly room: GameRoom) {}

  /** New run: cooldowns clear and the radio introduces itself again. */
  reset(): void { this.readyAt.clear(); this.liedLast.clear(); this.greeted.clear(); this.floor = 0; }

  private get solo(): boolean { return this.room.players.size === 1; }

  /** Once a run, from floor 2 for a new miner (floor 1 teaches the basics) and floor 1 for anyone else. */
  update(): void {
    const room = this.room;
    if (room.phase !== "run" || !this.solo) return;
    if (room.floor !== this.floor) { this.floor = room.floor; this.since = room.tick; }
    if (room.tick - this.since < ticks(GREET_AFTER_MS)) return;
    for (const p of room.players.values()) {
      if (this.greeted.has(p.id) || p.state !== "alive" || (p.newbie && room.floor < 2)) continue;
      this.greeted.add(p.id);
      room.send(p, { t: "companion", text: RADIO_INTRO, click: true, cooldownMs: 0 });
    }
  }

  ask(p: Player, dir: [number, number, number]): boolean {
    const room = this.room;
    if (room.phase !== "run" || p.state !== "alive" || !this.solo) return false;
    if (room.tick < (this.readyAt.get(p.id) ?? 0)) return false;
    this.readyAt.set(p.id, room.tick + ticks(RADIO.cooldownMs));
    const truth = room.split.truthAlong(p, dir);
    const a = radioAnswer(truth, room.floor, p.scarePref, this.liedLast.has(p.id), this.roll(), this.roll());
    if (a.click) this.liedLast.delete(p.id); else this.liedLast.add(p.id);
    p.lamp = Math.max(0, p.lamp - RADIO.lampCost);
    room.emitNoise(p.x, p.z, RADIO.noiseM, p.id, "radio");
    room.send(p, { t: "companion", ...a, cooldownMs: RADIO.cooldownMs });
    return true;
  }
}
