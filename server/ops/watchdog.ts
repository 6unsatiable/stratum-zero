import type { GameRoom } from "../rooms/GameRoom";
import { logger } from "./log";
import { counters, roomsNow } from "./metrics";

const STALL_MS = Number(process.env.TICK_STALL_MS ?? 2000);
const SLOW_MS = Number(process.env.TICK_SLOW_MS ?? 40); // budget is 50ms per tick
const CRASH_STREAK = 40; // consecutive failing ticks (~2s) => quarantine the room
const lastWarn = new WeakMap<GameRoom, number>();

/** Per-room tick watchdog: logs stalled/slow rooms and quarantines a room that fails every tick, so one bad room never hurts the rest. */
export function startWatchdog(onRoomCrashed: (r: GameRoom) => void): () => void {
  const t = setInterval(() => {
    const now = Date.now();
    for (const r of [...roomsNow()]) {
      if (r.players.size === 0) continue;
      const quiet = now - (lastWarn.get(r) ?? 0) > 10_000;
      if (now - r.lastLoopAt > STALL_MS) {
        counters.tickStalls++;
        if (quiet) { lastWarn.set(r, now); logger.error("room tick stalled", { room: r.code, stalledMs: now - r.lastLoopAt, phase: r.phase, players: r.players.size }); }
      } else if (r.stepAvgMs > SLOW_MS && quiet) {
        lastWarn.set(r, now); logger.warn("room tick slow", { room: r.code, avgMs: +r.stepAvgMs.toFixed(2), phase: r.phase, players: r.players.size });
      }
      if (r.tickErrStreak >= CRASH_STREAK) {
        logger.error("room quarantined after repeated tick failures", { room: r.code, errors: r.tickErrors });
        counters.roomsCrashed++;
        crashRoom(r, onRoomCrashed);
      }
    }
  }, 1000);
  t.unref();
  return () => clearInterval(t);
}

export function crashRoom(r: GameRoom, after?: (r: GameRoom) => void) {
  try { r.broadcastNotice("This room hit an internal error and was closed"); } catch { /* ignore */ }
  for (const p of r.players.values()) { try { p.ws?.close(1011, "room error"); } catch { /* ignore */ } p.ws = null; p.connected = false; }
  try { r.dispose(); } catch { /* ignore */ }
  r.players.clear();
  try { r.onEmpty?.(); } catch { /* ignore */ }
  after?.(r);
}
