import type { ServerMsg } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";

/**
 * Server-authoritative ROOM PAUSE. While `on`, GameRoom.loop() skips step() entirely: every tick-based timer (AI, spawns, director,
 * Occupant, collapse, hazards, lamp, lucidity, bleed-out, trader/altar, mutators, hallucinations, cooldowns) is frozen because none
 * of them advances without a tick, and no snapshots are sent (positions stay frozen client-side). Anything that is measured against
 * the wall clock and belongs to the game world must read `gameNow()`, which excludes paused time (see GameRoom.clasp).
 * Network housekeeping (reconnect grace, idle timeout, keepalives, chat, leave/disconnect) deliberately keeps using real time.
 *
 * Rules: any alive player may pause (run phase only); ANY player may resume (so an AFK pauser can't lock the squad). Resuming runs a
 * short 3-2-1 countdown with the world still frozen. Co-op abuse limits: 3 pauses per player per floor, 20 s between a player's
 * pauses, auto-resume after 120 s. A solo run is never limited (nobody to grief), and does not auto-resume.
 */
export const PAUSE_PER_FLOOR = 3;
const TEST = process.env.STRATUM_TEST === "1";
const tuned = (key: string, dflt: number) => (TEST && process.env[key] !== undefined && Number.isFinite(Number(process.env[key])) ? Number(process.env[key]) : dflt);
export const PAUSE_GAP_MS = tuned("STRATUM_PAUSE_GAP_MS", 20_000);
export const PAUSE_AUTO_MS = tuned("STRATUM_PAUSE_AUTO_MS", 120_000);
export const PAUSE_COUNTDOWN_MS = tuned("STRATUM_PAUSE_CD_MS", 3000);
/** Refusal notices to one player are rate limited (a held key must not turn into a notice flood). */
const NOTICE_GAP_MS = 600;

export class RoomPause {
  on = false;
  byId = "";
  byName = "";
  private startedAt = 0;
  private autoAt = 0;
  /** wall time the resume countdown ends (0 = not resuming) */
  private cdUntil = 0;
  /** the running countdown may still be cancelled (only by the pauser, once per pause, never when the auto-resume or a drop started it) */
  private cancelable = false;
  private cancelled = false;
  /** wall ms spent paused in earlier pauses; gameNow() = now - totalMs - (current pause so far) */
  private totalMs = 0;
  private readonly uses = new Map<string, number>();
  private readonly lastEnd = new Map<string, number>();
  private readonly lastNotice = new Map<string, number>();

  constructor(private readonly room: GameRoom, private readonly now: () => number = Date.now) {}

  /** The game's own clock in epoch-ms terms: wall time minus every moment the room spent paused. Frozen while paused. */
  gameNow(): number { return this.now() - this.totalMs - (this.on ? this.now() - this.startedAt : 0); }

  get resuming(): boolean { return this.on && this.cdUntil > 0; }
  /** Soul hook: who stopped the room (null while running). Rides on every `paused` broadcast. */
  get pausedBy(): { id: string; name: string } | null { return this.on ? { id: this.byId, name: this.byName } : null; }

  private msg(): ServerMsg {
    const t = this.now();
    return {
      t: "paused", on: this.on, by: this.byName, byId: this.byId, ...(this.on ? { pausedBy: { id: this.byId, name: this.byName } } : {}),
      until: this.on && this.autoAt ? Math.max(0, this.autoAt - t) : 0,
      left: Math.max(0, PAUSE_PER_FLOOR - (this.uses.get(this.byId) ?? 0)),
      cd: this.on && this.cdUntil ? Math.max(0, this.cdUntil - t) : undefined,
    };
  }
  private broadcast() { this.room.broadcast(this.msg()); }
  /** Current state for one socket (reconnect while paused). */
  sendTo(p: Player) { if (this.on) this.room.send(p, this.msg()); }

  private reject(p: Player, text: string) {
    const t = this.now();
    if (t - (this.lastNotice.get(p.id) ?? -Infinity) < NOTICE_GAP_MS) return;
    this.lastNotice.set(p.id, t);
    this.room.notice(p, text);
  }

  /** A `pause` message from a player. */
  handle(p: Player, on: boolean) {
    const r = this.room, t = this.now();
    if (r.phase !== "run") return;
    if (on) {
      // pausing again during a resume countdown cancels it (same pause: no extra use, same auto-resume deadline). Only the pauser may, once per pause,
      // and never against an auto-resume / drop countdown: otherwise any squad-mate could loop cancel/resume and hold the whole room frozen forever.
      if (this.on) { if (this.cdUntil && this.cancelable && p.id === this.byId && !this.cancelled) { this.cdUntil = 0; this.cancelable = false; this.cancelled = true; this.broadcast(); } return; }
      if (p.state !== "alive") { this.reject(p, "You can't pause while down or dead"); return; }
      const solo = r.players.size <= 1;
      if (!solo) {
        if ((this.uses.get(p.id) ?? 0) >= PAUSE_PER_FLOOR) { this.reject(p, `Pause limit reached (${PAUSE_PER_FLOOR} per floor)`); return; }
        const wait = (this.lastEnd.get(p.id) ?? -Infinity) + PAUSE_GAP_MS - t;
        if (wait > 0) { this.reject(p, `You can pause again in ${Math.ceil(wait / 1000)} s`); return; }
      }
      this.uses.set(p.id, (this.uses.get(p.id) ?? 0) + 1);
      this.on = true; this.byId = p.id; this.byName = p.name; this.startedAt = t; this.cdUntil = 0; this.cancelable = false; this.cancelled = false;
      this.autoAt = solo ? 0 : t + PAUSE_AUTO_MS;
      this.broadcast();
    } else if (this.on && !this.cdUntil) {
      this.beginCountdown(t, true);
    }
  }

  private beginCountdown(t: number, cancelable = false) {
    if (PAUSE_COUNTDOWN_MS <= 0 || !this.anyConnected()) { this.finish(); return; }
    this.cancelable = cancelable && !(this.autoAt && t >= this.autoAt);
    this.cdUntil = t + PAUSE_COUNTDOWN_MS;
    this.broadcast();
  }
  private anyConnected(): boolean { for (const q of this.room.players.values()) if (q.connected) return true; return false; }

  /** Wall-clock upkeep, called every loop pass (also while paused): auto-resume deadline and the end of the countdown. */
  update() {
    if (!this.on) return;
    const t = this.now();
    if (!this.cdUntil && this.autoAt && t >= this.autoAt) this.beginCountdown(t);
    if (this.cdUntil && t >= this.cdUntil) this.finish();
  }

  /**
   * The pauser left or dropped: resume (with the countdown) so nobody is stuck frozen behind an absent player. If NOBODY is connected (a solo
   * player backgrounding the app, a whole squad losing wifi) the world stays frozen instead of running on empty: whoever reconnects
   * finds the pause (sendTo) and resumes it; the reconnect grace still removes absent players, and the auto-resume still applies in co-op.
   */
  onGone(p: Player) {
    if (this.on && this.byId === p.id && !this.cdUntil && this.anyConnected()) this.beginCountdown(this.now());
  }

  /** New floor / run end: never carry a pause across; a fresh floor gets fresh pause budgets. */
  onFloorStart() { if (this.on) this.finish(); this.uses.clear(); this.lastEnd.clear(); }
  forceOff() { if (this.on) this.finish(); }

  private finish() {
    const t = this.now();
    this.totalMs += t - this.startedAt;
    this.on = false; this.cdUntil = 0; this.autoAt = 0; this.cancelable = false;
    this.lastEnd.set(this.byId, t);
    this.room.resyncClock();
    this.broadcast();
  }
}
