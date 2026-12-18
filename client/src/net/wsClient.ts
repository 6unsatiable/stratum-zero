import { KEEPALIVE_MS, type ClientMsg, type ServerMsg } from "@stratum/shared";

export function connect(onMsg: (m: ServerMsg) => void = () => {}) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${location.host}/ws`);
  const send = (m: ClientMsg) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m));
  let timer: number | undefined;
  ws.onopen = () => { timer = window.setInterval(() => send({ t: "ping_keepalive", ts: Date.now() }), KEEPALIVE_MS); };
  ws.onmessage = (e) => onMsg(JSON.parse(e.data as string) as ServerMsg);
  ws.onclose = () => clearInterval(timer);
  return { ws, send };
}
