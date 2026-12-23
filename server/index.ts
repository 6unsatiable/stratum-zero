import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { GameRoom } from "./rooms/GameRoom";
import { parseClientMsg } from "./rooms/validate";
import type { Player } from "./rooms/state";
import { handleTestRequest } from "./rooms/testHooks";
import { logger, patchConsole } from "./ops/log";
import { attachSource, counters, startSampler } from "./ops/metrics";
import { handleOpsRequest } from "./ops/http";
import { startWatchdog } from "./ops/watchdog";
import { startUpdateNotice } from "./ops/updateNotice";
import { installGracefulShutdown, installProcessGuards, registerShutdownFlush } from "./ops/lifecycle";
import { flushDefaultStore, getStore } from "./accounts/store";
import { getVersion } from "./ops/version";
import { isKicked, setPlayerIp, setPublic } from "./social/rooms";
import { handleStatsRequest, initRunStats, runStats } from "./ops/runStats";

patchConsole();
installProcessGuards();
import { handleAccountsRequest, clientIp } from "./accounts/http";

const PORT = Number(process.env.PORT ?? 8080);
/** Comma-separated list of allowed browser origins (the PUBLIC origin, as the browser sends it, also behind a proxy). */
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGIN ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
/** Set TRUST_PROXY=1 behind nginx/Zoraxy/Cloudflare so per-IP limits use X-Forwarded-For. */
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
/** Per-IP socket cap; 0 = off. Defaults on only with TRUST_PROXY=1 (otherwise every client of a proxy looks like one IP). */
const MAX_CONN_PER_IP = Number(process.env.MAX_CONN_PER_IP ?? (TRUST_PROXY ? 16 : 0));
const ipCounts = new Map<string, number>();
const MAX_ROOMS = 200;
const MAX_CONNECTIONS = 800;
const MSGS_PER_SEC = 200;

const TEST_MODE = process.env.STRATUM_TEST === "1";
if (!TEST_MODE) initRunStats();

const http = createServer((req, res) => {
  if (TEST_MODE && handleTestRequest(rooms, req, res)) return;
  if (handleStatsRequest(req, res)) return;
  if (handleOpsRequest(req, res, rooms)) return;
  if (handleAccountsRequest(req, res)) return;
  res.writeHead(404); res.end();
});

const wss = new WebSocketServer({
  server: http,
  path: "/ws",
  maxPayload: 16 * 1024,
  verifyClient: ({ origin }: { origin?: string }) => !ALLOWED_ORIGINS.length || !origin || ALLOWED_ORIGINS.includes(origin),
});

/** Room registry keyed by uppercase room code. */
const rooms = new Map<string, GameRoom>();

function getOrCreateRoom(code: string): GameRoom | null {
  let room = rooms.get(code);
  if (room) return room;
  if (rooms.size >= MAX_ROOMS) return null;
  room = new GameRoom(code);
  room.onEmpty = () => { if (rooms.get(code) === room) rooms.delete(code); };
  rooms.set(code, room);
  return room;
}

wss.on("connection", (ws: WebSocket, req) => {
  counters.connections++;
  if (wss.clients.size > MAX_CONNECTIONS) { counters.rejections++; ws.close(1013, "Server busy"); return; }
  // same resolver as the HTTP API: X-Real-IP / the LAST X-Forwarded-For hop (set by our own proxy). The FIRST XFF entry is client-supplied and spoofable.
  const ip = clientIp(req);
  if (MAX_CONN_PER_IP > 0) {
    const n = (ipCounts.get(ip) ?? 0) + 1;
    if (n > MAX_CONN_PER_IP) { ws.close(1013, "Too many connections"); return; }
    ipCounts.set(ip, n);
    ws.once("close", () => { const c = (ipCounts.get(ip) ?? 1) - 1; if (c <= 0) ipCounts.delete(ip); else ipCounts.set(ip, c); });
  }
  let room: GameRoom | null = null;
  let player: Player | null = null;
  let windowStart = Date.now(), windowCount = 0, strikes = 0;

  const joinTimer = setTimeout(() => { if (!player) ws.close(1008, "join timeout"); }, 10_000);

  ws.on("message", (raw, isBinary) => {
    if (isBinary) return;
    // Rate limit: drop excess, disconnect on sustained abuse.
    const now = Date.now();
    if (now - windowStart >= 1000) {
      strikes = windowCount > MSGS_PER_SEC ? strikes + 1 : Math.max(0, strikes - 1);
      windowStart = now; windowCount = 0;
      if (strikes >= 5) { ws.close(1008, "rate limit"); return; }
    }
    if (++windowCount > MSGS_PER_SEC) { counters.rateLimited++; return; }

    let parsed: unknown;
    try { parsed = JSON.parse(raw.toString()); } catch { return; }
    const msg = parseClientMsg(parsed);
    if (!msg) return;

    if (!player) {
      if (msg.t === "ping_keepalive") { ws.send(JSON.stringify({ t: "pong_keepalive", ts: msg.ts })); return; }
      if (msg.t !== "join") return;
      const r = getOrCreateRoom(msg.roomCode);
      if (!r) { ws.close(1013, "Server busy"); return; }
      if (isKicked(r, ip) && ![...r.players.values()].some((q) => q.token === msg.token)) { ws.send(JSON.stringify({ t: "notice", text: "You were removed from this room" })); ws.close(1008, "removed"); return; }
      const fresh = r.players.size === 0;
      let p: Player | null = null;
      try { p = r.join(ws, { roomCode: msg.roomCode, name: msg.name, character: msg.character, token: msg.token, sessionToken: msg.sessionToken, guestId: msg.guestId, newbie: msg.newbie, scare: msg.scare, device: msg.device, auto: msg.auto, visit: msg.visit, via: msg.via }); }
      catch (err) { // tell the client why (1008 = it will not retry-loop into a generic "connection lost") instead of a bare 1011
        counters.handlerErrors++; logger.error("join failed", { room: msg.roomCode, err });
        try { ws.send(JSON.stringify({ t: "notice", text: "Could not join: server error. Try again in a moment." })); } catch { /* ignore */ }
        ws.close(1008, "join failed"); return;
      }
      if (!p) return;
      setPlayerIp(p, ip);
      if (fresh && msg.public) setPublic(r, true);
      room = r; player = p;
      clearTimeout(joinTimer);
      return;
    }
    try { room?.handleMessage(player, msg); }
    catch (err) { // never drop the socket for a handler exception: log with context (account id hashed), tell the client, keep the connection
      counters.handlerErrors++;
      logger.error("handler error", { room: room?.code, msgType: msg.t, acct: player.accountId ? createHash("sha256").update(player.accountId).digest("hex").slice(0, 8) : "guest", err });
      try { ws.send(JSON.stringify({ t: "notice", text: msg.t === "start" ? "Could not start the run: server error. Try again." : "Server error handling that action." })); } catch { /* ignore */ }
    }
  });

  ws.on("close", (code) => {
    clearTimeout(joinTimer);
    if (!room || !player) return;
    // 4001 = the player deliberately left (Leave Room / Abandon): free the slot now instead of holding it for the 30s grace
    runStats.dropped(player, code);
    if (code === 4001) room.handleLeave(player, ws); else room.handleDisconnect(player, ws);
  });
  ws.on("error", () => { /* socket errors are followed by close */ });
});

attachSource({ rooms: () => rooms.values(), clients: () => wss.clients.size });
const stopTimers = [startSampler(), startWatchdog((r) => { if (rooms.get(r.code) === r) rooms.delete(r.code); }), startUpdateNotice(() => rooms.values())];
registerShutdownFlush("accounts", flushDefaultStore);
// deploy/smoke-test.sh creates throwaway "smoke_*" accounts; drop them once they are 10 minutes old.
const smokeSweep = setInterval(() => { try { getStore().pruneSmokeAccounts(); } catch { /* store not ready */ } }, 300_000);
smokeSweep.unref();
installGracefulShutdown({ http, wss, rooms: () => rooms.values(), stopTimers });

http.listen(PORT, () => logger.info(`stratum-zero server on :${PORT}`, { port: PORT, ...getVersion() }));
