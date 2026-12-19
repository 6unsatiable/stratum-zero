import { testEnv } from "./seed.js";
/**
 * Server tick cost with 4 players + full enemy table + Foreman chase + pacing. Prints avg/max step ms (budget 50 ms @ 20 Hz).
 *   npx tsx server/test/aibench.ts
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";
import type { CharacterConfig } from "@stratum/shared";

const PORT = 21000 + Math.floor(Math.random() * 900), ROOM = "AIBENCH";
const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, ["--import", "tsx", "index.ts"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-bench-")) }, stdio: ["ignore", "pipe", "inherit"] });
let up = false; server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
const api = async (cmd: string, q: Record<string, string | number> = {}) => (await fetch(`http://127.0.0.1:${PORT}/__test/${cmd}?` + new URLSearchParams({ room: ROOM, ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)])) }))).json() as Promise<any>;
for (let i = 0; i < 150 && !up; i++) await sleep(100);
const socks: WebSocket[] = [];
for (let i = 0; i < 4; i++) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`); socks.push(ws);
  let seq = 0, id = "";
  ws.on("message", (d) => { const m = JSON.parse(d.toString()); if (m.t === "joined") id = m.id; });
  await new Promise<void>((r) => ws.on("open", () => { ws.send(JSON.stringify({ t: "join", roomCode: ROOM, name: "B" + i, character: CHAR })); r(); }));
  setInterval(() => ws.send(JSON.stringify({ t: "input", seq: ++seq, dt: 0.05, move: [0, (seq % 80) < 40 ? 1 : 0], yaw: (seq % 200) / 30, pitch: 0, headlamp: true, crouch: false, sprint: i % 2 === 0 })), 50);
  void id;
}
await sleep(500);
socks[0]!.send(JSON.stringify({ t: "start" }));
await sleep(1500);
await api("collapse", { ms: 1 });
await sleep(30_000);
const info = await api("info");
console.log("tick timing (4 players, Foreman active, 30 s): avg " + Number(info.stepAvgMs).toFixed(2) + " ms, max " + Number(info.stepMaxMs).toFixed(2) + " ms (budget 50)");
server.kill(); process.exit(0);
