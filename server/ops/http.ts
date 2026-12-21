import type { IncomingMessage, ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { GameRoom } from "../rooms/GameRoom";
import { kickPlayer, listPublicRooms, isPublic } from "../social/rooms";
import { clientsNow, renderMetrics, roomsNow, tickWindow, uptimeS } from "./metrics";
import { isShuttingDown } from "./lifecycle";
import { getVersion } from "./version";
import { readDeployStatus } from "./deployStatus";
import { reportError, scrubUrl } from "./errorReport";
import { clientIp } from "../accounts/http";

const ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "";
const METRICS_TOKEN = process.env.METRICS_TOKEN ?? "";

function json(res: ServerResponse, code: number, body: unknown) {
  res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

function tokenOk(req: IncomingMessage, expected: string): boolean {
  const h = String(req.headers.authorization ?? "");
  const got = h.startsWith("Bearer ") ? h.slice(7) : String(req.headers["x-admin-token"] ?? "");
  const a = Buffer.from(got), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function readBody(req: IncomingMessage, max = 4096): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    let buf = "";
    req.on("data", (c) => { buf += c; if (buf.length > max) { req.destroy(); resolve({}); } });
    req.on("end", () => { try { const j = JSON.parse(buf || "{}"); resolve(j && typeof j === "object" ? j : {}); } catch { resolve({}); } });
    req.on("error", () => resolve({}));
  });
}

// Per-IP cap on client error reports (30/min) so the endpoint can't be used to flood the tracker.
const errHits = new Map<string, number[]>();
function clientErrLimit(ip: string): boolean {
  const now = Date.now(), arr = (errHits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (arr.length >= 30) { errHits.set(ip, arr); return false; }
  arr.push(now); errHits.set(ip, arr);
  if (errHits.size > 2000) for (const [k, v] of errHits) if (!v.some((t) => now - t < 60_000)) errHits.delete(k);
  return true;
}

// /api/rooms is public and polled by clients: cache for 1s so it can't amplify load.
let roomsCache: { at: number; body: string } | null = null;

function roomSummary(r: GameRoom) {
  return {
    code: r.code, phase: r.phase, floor: r.floor, public: isPublic(r), tick: r.tick, ageS: Math.round((Date.now() - r.createdAt) / 1000),
    tickAvgMs: +r.stepAvgMs.toFixed(3), tickErrors: r.tickErrors,
    players: [...r.players.values()].map((p) => ({ id: p.id, name: p.name, connected: p.connected, host: p.id === r.hostId, state: p.state })),
  };
}

/** Handles ops/social HTTP routes. Returns true if the request was consumed. */
export function handleOpsRequest(req: IncomingMessage, res: ServerResponse, rooms: Map<string, GameRoom>): boolean {
  const url = new URL(req.url ?? "/", "http://x");
  const path = url.pathname;
  const method = req.method ?? "GET";

  if (path === "/health") {
    const v = getVersion();
    json(res, isShuttingDown() ? 503 : 200, { status: isShuttingDown() ? "shutting_down" : "ok", version: v.version, commit: v.commit, branch: v.branch, deployedAt: v.deployedAt, uptimeS: Math.round(uptimeS()), rooms: rooms.size, deploy: readDeployStatus() });
    return true;
  }
  if (path === "/metrics") {
    if (METRICS_TOKEN && !tokenOk(req, METRICS_TOKEN)) { res.writeHead(401); res.end(); return true; }
    res.writeHead(200, { "content-type": "text/plain; version=0.0.4" });
    res.end(renderMetrics());
    return true;
  }
  if (path === "/api/telemetry" && method === "GET") {
    // Public, non-secret client config: lets the Umami host/website id change without rebuilding the client. Never contains DSNs.
    const host = (process.env.UMAMI_HOST ?? "").replace(/\/+$/, ""), id = process.env.UMAMI_WEBSITE_ID ?? "";
    res.writeHead(200, { "content-type": "application/json", "cache-control": "public, max-age=300" });
    res.end(JSON.stringify(/^https?:\/\//.test(host) && id ? { umami: { host, id } } : {}));
    return true;
  }
  if (path === "/api/client-error" && method === "POST") {
    const ip = clientIp(req);
    if (!clientErrLimit(ip)) { res.writeHead(429); res.end(); return true; }
    void readBody(req, 8192).then((b) => {
      const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
      const message = str(b.message, 500);
      if (message) {
        const kind = str(b.kind, 24).replace(/[^\w-]/g, "") || "error";
        reportError({ source: "client", type: kind, message, stack: str(b.stack, 3000), extra: {
          kind, page: scrubUrl(b.page), version: str(b.version, 20), commit: str(b.commit, 12), ua: str(b.ua, 200),
          floor: Number.isFinite(b.floor) ? Number(b.floor) : undefined, mode: str(b.mode, 16),
        } });
      }
      res.writeHead(204); res.end();
    });
    return true;
  }
  if (path === "/api/rooms" && method === "GET") {
    const now = Date.now();
    if (!roomsCache || now - roomsCache.at > 1000) roomsCache = { at: now, body: JSON.stringify({ rooms: listPublicRooms(rooms.values()) }) };
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(roomsCache.body);
    return true;
  }
  if (path.startsWith("/admin/")) {
    if (!ADMIN_TOKEN) { res.writeHead(404); res.end(); return true; } // admin API disabled unless ADMIN_TOKEN is set
    if (!tokenOk(req, ADMIN_TOKEN)) { res.writeHead(401); res.end(); return true; }
    void admin(path, method, req, res, rooms);
    return true;
  }
  return false;
}

async function admin(path: string, method: string, req: IncomingMessage, res: ServerResponse, rooms: Map<string, GameRoom>) {
  try {
    if (path === "/admin/rooms" && method === "GET") {
      return json(res, 200, { clients: clientsNow(), tick: tickWindow(), rooms: [...roomsNow()].map(roomSummary) });
    }
    if (method !== "POST") return json(res, 405, { error: "POST required" });
    const b = await readBody(req);
    if (path === "/admin/kick") {
      const r = rooms.get(String(b.room ?? "").toUpperCase());
      if (!r) return json(res, 404, { error: "no such room" });
      const key = String(b.player ?? "");
      const p = r.players.get(key) ?? [...r.players.values()].find((q) => q.name === key);
      if (!p) return json(res, 404, { error: "no such player" });
      kickPlayer(r, p, String(b.reason ?? "Removed by an administrator").slice(0, 80));
      return json(res, 200, { ok: true });
    }
    if (path === "/admin/notice") {
      const text = String(b.text ?? "").slice(0, 160).trim();
      if (!text) return json(res, 400, { error: "text required" });
      const only = b.room ? rooms.get(String(b.room).toUpperCase()) : null;
      if (b.room && !only) return json(res, 404, { error: "no such room" });
      let n = 0;
      for (const r of only ? [only] : rooms.values()) { r.broadcastNotice(text); n++; }
      return json(res, 200, { ok: true, rooms: n });
    }
    json(res, 404, { error: "unknown admin route" });
  } catch (err) {
    json(res, 500, { error: "internal" });
    // eslint-disable-next-line no-console
    console.error("admin error", err);
  }
}
