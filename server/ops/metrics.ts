import type { GameRoom } from "../rooms/GameRoom";
import { getVersion } from "./version";

/** Outbound traffic counters (fed from GameRoom.send). */
export const netStats = {
  bytes: 0, snapBytes: 0, msgs: 0, snaps: 0,
  add(isSnapshot: boolean, n: number) { this.bytes += n; this.msgs++; if (isSnapshot) { this.snapBytes += n; this.snaps++; } },
};

export const counters = { connections: 0, rejections: 0, rateLimited: 0, unhandledRejections: 0, uncaughtExceptions: 0, tickStalls: 0, roomsCrashed: 0, handlerErrors: 0, clientErrors: 0 };

interface Source { rooms: () => Iterable<GameRoom>; clients: () => number }
let source: Source = { rooms: () => [], clients: () => 0 };
export const attachSource = (s: Source) => { source = s; };
export const roomsNow = () => source.rooms();
export const clientsNow = () => source.clients();

const startedAt = Date.now();
export const uptimeS = () => (Date.now() - startedAt) / 1000;

// 1 Hz sampler: reads & resets each room's max tick cost, keeps a 60s window, and derives byte rates.
const WINDOW = 60;
const maxRing: number[] = [];
const avgRing: number[] = [];
let lastBytes = 0, lastSnapBytes = 0, lastAt = Date.now();
export const rates = { bytesPerS: 0, snapBytesPerS: 0 };
let loopLagMs = 0;

export function sample() {
  const now = Date.now();
  const dt = Math.max(0.001, (now - lastAt) / 1000);
  rates.bytesPerS = (netStats.bytes - lastBytes) / dt;
  rates.snapBytesPerS = (netStats.snapBytes - lastSnapBytes) / dt;
  lastBytes = netStats.bytes; lastSnapBytes = netStats.snapBytes; lastAt = now;
  let max = 0, sum = 0, n = 0;
  for (const r of source.rooms()) {
    if (r.players.size === 0) continue;
    max = Math.max(max, r.stepMaxMs); r.stepMaxMs = 0;
    if (r.phase === "run") { sum += r.stepAvgMs; n++; } // idle lobbies would only dilute the average
  }
  maxRing.push(max); avgRing.push(n ? sum / n : 0);
  if (maxRing.length > WINDOW) { maxRing.shift(); avgRing.shift(); }
}

/** Event-loop lag probe (how late a 1s timer fires beyond 1s). */
let lagExpect = Date.now() + 1000;
export function lagProbe() { const now = Date.now(); loopLagMs = Math.max(0, now - lagExpect); lagExpect = now + 1000; }

export const tickWindow = () => ({ avg: avgRing.length ? avgRing.reduce((a, b) => a + b, 0) / avgRing.length : 0, max: maxRing.length ? Math.max(...maxRing) : 0 });

export function startSampler(): () => void {
  const a = setInterval(() => { lagProbe(); sample(); }, 1000);
  a.unref();
  return () => clearInterval(a);
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");

export function renderMetrics(): string {
  const mem = process.memoryUsage();
  const rooms = [...source.rooms()];
  const players = rooms.reduce((n, r) => n + r.players.size, 0);
  const connected = rooms.reduce((n, r) => n + [...r.players.values()].filter((p) => p.connected).length, 0);
  const inRun = rooms.filter((r) => r.phase === "run").length;
  const tw = tickWindow();
  const v = getVersion();
  const L: string[] = [];
  const m = (name: string, help: string, type: "gauge" | "counter", val: number, labels = "") => {
    L.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`, `${name}${labels} ${Number.isFinite(val) ? val : 0}`);
  };
  m("stratum_info", "Build info (value always 1)", "gauge", 1, `{version="${esc(v.version)}",commit="${esc(v.commit)}"}`);
  m("stratum_uptime_seconds", "Process uptime", "counter", uptimeS());
  m("stratum_rooms", "Active rooms", "gauge", rooms.length);
  m("stratum_rooms_in_run", "Rooms currently in a run", "gauge", inRun);
  m("stratum_players", "Players in rooms (incl. reconnecting)", "gauge", players);
  m("stratum_players_connected", "Players with a live socket", "gauge", connected);
  m("stratum_ws_clients", "Open WebSocket connections", "gauge", source.clients());
  m("stratum_tick_ms_avg", "Mean room tick cost (ms), averaged over the last 60s", "gauge", tw.avg);
  m("stratum_tick_ms_max", "Worst single room tick cost (ms) in the last 60s", "gauge", tw.max);
  m("stratum_event_loop_lag_ms", "Event loop lag sampled each second", "gauge", loopLagMs);
  m("stratum_snapshot_bytes_per_second", "Outbound snapshot bytes/s (last second)", "gauge", rates.snapBytesPerS);
  m("stratum_out_bytes_per_second", "All outbound game bytes/s (last second)", "gauge", rates.bytesPerS);
  m("stratum_snapshot_bytes_total", "Total snapshot bytes sent", "counter", netStats.snapBytes);
  m("stratum_out_bytes_total", "Total game bytes sent", "counter", netStats.bytes);
  m("stratum_out_messages_total", "Total messages sent", "counter", netStats.msgs);
  m("stratum_memory_rss_bytes", "Resident set size", "gauge", mem.rss);
  m("stratum_memory_heap_used_bytes", "V8 heap used", "gauge", mem.heapUsed);
  m("stratum_tick_errors_total", "Exceptions thrown inside room ticks", "counter", rooms.reduce((n, r) => n + r.tickErrors, 0));
  for (const [k, val] of Object.entries(counters)) m(`stratum_${k.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())}_total`, `Counter: ${k}`, "counter", val);
  return L.join("\n") + "\n";
}
