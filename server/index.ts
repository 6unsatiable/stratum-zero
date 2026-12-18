import { createServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { GameRoom } from "./rooms/GameRoom";
import { parseClientMsg } from "./rooms/validate";
import type { Player } from "./rooms/state";
import { handleTestRequest } from "./rooms/testHooks";
import { handleAccountsRequest } from "./accounts/http";

const PORT = Number(process.env.PORT ?? 8080);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN;
const MAX_ROOMS = 200;
const MAX_CONNECTIONS = 800;
const MSGS_PER_SEC = 200;

const TEST_MODE = process.env.STRATUM_TEST === "1";

const http = createServer((req, res) => {
  if (TEST_MODE && handleTestRequest(rooms, req, res)) return;
  if (handleAccountsRequest(req, res)) return;
  if (req.url === "/health") { res.writeHead(200, { "content-type": "text/plain" }); res.end("ok"); return; }
  res.writeHead(404); res.end();
});

const wss = new WebSocketServer({
  server: http,
  path: "/ws",
  maxPayload: 16 * 1024,
  verifyClient: ({ origin }: { origin?: string }) => !ALLOWED_ORIGIN || !origin || origin === ALLOWED_ORIGIN,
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

wss.on("connection", (ws: WebSocket) => {
  if (wss.clients.size > MAX_CONNECTIONS) { ws.close(1013, "Server busy"); return; }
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
    if (++windowCount > MSGS_PER_SEC) return;

    let parsed: unknown;
    try { parsed = JSON.parse(raw.toString()); } catch { return; }
    const msg = parseClientMsg(parsed);
    if (!msg) return;

    if (!player) {
      if (msg.t === "ping_keepalive") { ws.send(JSON.stringify({ t: "pong_keepalive", ts: msg.ts })); return; }
      if (msg.t !== "join") return;
      const r = getOrCreateRoom(msg.roomCode);
      if (!r) { ws.close(1013, "Server busy"); return; }
      const p = r.join(ws, { roomCode: msg.roomCode, name: msg.name, character: msg.character, token: msg.token, sessionToken: msg.sessionToken });
      if (!p) return;
      room = r; player = p;
      clearTimeout(joinTimer);
      return;
    }
    try { room?.handleMessage(player, msg); } catch (err) { console.error("handler error", err); }
  });

  ws.on("close", () => {
    clearTimeout(joinTimer);
    if (room && player) room.handleDisconnect(player, ws);
  });
  ws.on("error", () => { /* socket errors are followed by close */ });
});

http.listen(PORT, () => console.log(`stratum-zero server on :${PORT}`));

function shutdown() {
  for (const r of rooms.values()) r.dispose();
  wss.close();
  http.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
