import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { GameRoom } from "./rooms/GameRoom";

const PORT = Number(process.env.PORT ?? 8080);
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN;

const http = createServer((req, res) => {
  if (req.url === "/health") { res.writeHead(200, { "content-type": "text/plain" }); res.end("ok"); return; }
  res.writeHead(404); res.end();
});

const wss = new WebSocketServer({
  server: http,
  path: "/ws",
  verifyClient: ({ origin }: { origin?: string }) => !ALLOWED_ORIGIN || !origin || origin === ALLOWED_ORIGIN,
});
const rooms = new Map<string, GameRoom>();
wss.on("connection", (ws) => {
  const code = "LOBBY";
  let room = rooms.get(code);
  if (!room) rooms.set(code, (room = new GameRoom(code)));
  room.add(ws);
});

http.listen(PORT, () => console.log(`stratum-zero server on :${PORT}`));
