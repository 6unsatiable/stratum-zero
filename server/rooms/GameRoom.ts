import type { WebSocket } from "ws";
import { TICK_MS, type ClientMsg, type ServerMsg } from "@stratum/shared";

/** Skeleton authoritative room: 20 Hz tick loop, keepalive echo. Expanded in Phase 2. */
export class GameRoom {
  tick = 0;
  private sockets = new Set<WebSocket>();
  private timer: NodeJS.Timeout | null = null;

  constructor(readonly code: string) {}

  add(ws: WebSocket) {
    this.sockets.add(ws);
    ws.on("message", (raw) => {
      let msg: ClientMsg;
      try { msg = JSON.parse(raw.toString()) as ClientMsg; } catch { return; }
      if (msg.t === "ping_keepalive") this.send(ws, { t: "pong_keepalive", ts: msg.ts });
    });
    ws.on("close", () => this.sockets.delete(ws));
    this.timer ??= setInterval(() => { this.tick++; }, TICK_MS);
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
  }

  dispose() { if (this.timer) clearInterval(this.timer); }
}
