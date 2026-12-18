import type { Server } from "node:http";
import type { WebSocketServer } from "ws";
import type { GameRoom } from "../rooms/GameRoom";
import { logger } from "./log";
import { counters } from "./metrics";

type Flush = () => void | Promise<void>;
const flushers: Array<{ name: string; fn: Flush }> = [];
/** Other modules (accounts/saves) register a flush here; it runs on SIGTERM before the process exits. */
export function registerShutdownFlush(name: string, fn: Flush) { flushers.push({ name, fn }); }

/** Log (never crash) on stray errors; exit only when they storm so systemd can restart a truly broken process. */
export function installProcessGuards() {
  const recent: number[] = [];
  const storm = () => { const n = Date.now(); recent.push(n); while (recent.length && n - recent[0]! > 60_000) recent.shift(); return recent.length > 20; };
  process.on("unhandledRejection", (reason) => {
    counters.unhandledRejections++;
    logger.error("unhandledRejection", { err: reason instanceof Error ? reason : String(reason) });
    if (storm()) { logger.error("error storm, exiting for restart"); process.exit(1); }
  });
  process.on("uncaughtException", (err) => {
    counters.uncaughtExceptions++;
    logger.error("uncaughtException", { err });
    if (storm()) { logger.error("error storm, exiting for restart"); process.exit(1); }
  });
}

let shuttingDown = false;
export const isShuttingDown = () => shuttingDown;

export function installGracefulShutdown(ctx: { http: Server; wss: WebSocketServer; rooms: () => Iterable<GameRoom>; stopTimers: Array<() => void> }) {
  const run = async (sig: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("shutdown requested", { signal: sig });
    const hard = setTimeout(() => { logger.error("shutdown timed out, forcing exit"); process.exit(1); }, 8000);
    hard.unref();
    try {
      ctx.http.close(); // stop accepting new connections (existing sockets continue until closed below)
      for (const r of ctx.rooms()) { try { r.broadcastNotice("Server restarting - you will be reconnected shortly"); } catch { /* ignore */ } }
      await new Promise((res) => setTimeout(res, 400)); // let the notice flush
      for (const f of flushers) {
        try { await f.fn(); logger.info("flushed", { name: f.name }); } catch (err) { logger.error("flush failed", { name: f.name, err }); }
      }
      for (const r of ctx.rooms()) { try { r.dispose(); } catch { /* ignore */ } }
      for (const c of ctx.wss.clients) { try { c.close(1012, "Service restart"); } catch { /* ignore */ } }
      for (const s of ctx.stopTimers) s();
      await new Promise((res) => setTimeout(res, 200));
      ctx.wss.close();
    } catch (err) { logger.error("shutdown error", { err }); }
    logger.info("bye");
    process.exit(0);
  };
  process.on("SIGTERM", () => void run("SIGTERM"));
  process.on("SIGINT", () => void run("SIGINT"));
}
