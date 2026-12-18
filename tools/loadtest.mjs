#!/usr/bin/env node
/**
 * Load test: N bots spread across rooms (4 per room), each sends 20Hz input; reports server tick time (from /metrics),
 * snapshot bandwidth per bot, and event-loop lag.
 *   node tools/loadtest.mjs [--bots 40] [--secs 20] [--url ws://127.0.0.1:8080/ws] [--spawn]
 * --spawn starts a local server (tsx server/index.ts) on a random port. Needs the `ws` package (npm ci).
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { WebSocket } = createRequire(join(root, "server/package.json"))("ws");

const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i < 0 ? d : (process.argv[i + 1]?.startsWith("--") || process.argv[i + 1] === undefined ? true : process.argv[i + 1]); };
const BOTS = Number(arg("bots", 40)), SECS = Number(arg("secs", 20));
let url = String(arg("url", "ws://127.0.0.1:8080/ws"));
let child = null;
if (arg("spawn", false)) {
  const port = 20000 + Math.floor(Math.random() * 2000);
  url = `ws://127.0.0.1:${port}/ws`;
  child = spawn(process.execPath, ["--import", "tsx", "index.ts"], { cwd: join(root, "server"), env: { ...process.env, PORT: String(port), LOG_LEVEL: "warn" }, stdio: ["ignore", "ignore", "inherit"] });
}
const http = url.replace(/^ws/, "http").replace(/\/ws$/, "");
const CHAR = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const metric = (txt, name) => Number(new RegExp(`^${name}(?:\\{[^}]*\\})? ([0-9.eE+-]+)$`, "m").exec(txt)?.[1] ?? NaN);

for (let i = 0; i < 100; i++) { try { if ((await fetch(http + "/health")).ok) break; } catch { /* wait */ } await sleep(100); }

const stats = { snaps: 0, bytes: 0, conns: 0, fails: 0, runs: 0 };
const bots = [];
const tag = Math.random().toString(36).slice(2, 6).toUpperCase();
function makeBot(i) {
  const room = `LT${tag}${Math.floor(i / 4)}`, host = i % 4 === 0;
  const ws = new WebSocket(url);
  const b = { ws, id: "", snaps: 0, seq: 0, yaw: Math.random() * 6, t: null };
  ws.on("open", () => ws.send(JSON.stringify({ t: "join", roomCode: room, name: `bot${i}`, character: CHAR, upgrades: {} })));
  ws.on("message", (raw) => {
    const s = raw.toString(); stats.bytes += s.length;
    const m = JSON.parse(s);
    if (m.t === "joined") { b.id = m.id; stats.conns++; }
    else if (m.t === "snapshot") { stats.snaps++; b.snaps++; }
    else if (m.t === "floor_init" && !b.t) {
      b.t = setInterval(() => {
        if (ws.readyState !== 1) return;
        b.yaw += 0.05;
        ws.send(JSON.stringify({ t: "input", seq: ++b.seq, dt: 0.05, move: [Math.sin(b.seq / 40), 1], yaw: b.yaw, pitch: 0, headlamp: true, crouch: false, sprint: b.seq % 200 < 60 }));
        if (b.seq % 30 === 0) ws.send(JSON.stringify({ t: "action", kind: "primary", slot: 0, dir: [Math.sin(b.yaw), 0, -Math.cos(b.yaw)] }));
      }, 50);
    }
  });
  ws.on("error", () => { stats.fails++; });
  b.host = host; b.room = room;
  return b;
}
for (let i = 0; i < BOTS; i++) { bots.push(makeBot(i)); if (i % 8 === 7) await sleep(50); }
await sleep(1500);
for (const b of bots) if (b.host && b.ws.readyState === 1) b.ws.send(JSON.stringify({ t: "start" }));
console.log(`${BOTS} bots, ${Math.ceil(BOTS / 4)} rooms on ${url}; measuring ${SECS}s...`);
await sleep(3000); // let floors generate
const b0 = stats.bytes, s0 = stats.snaps, t0 = Date.now();
const samples = [];
const end = Date.now() + SECS * 1000;
while (Date.now() < end) {
  await sleep(1000);
  try { const t = await (await fetch(http + "/metrics")).text(); samples.push({ avg: metric(t, "stratum_tick_ms_avg"), max: metric(t, "stratum_tick_ms_max"), lag: metric(t, "stratum_event_loop_lag_ms"), rss: metric(t, "stratum_memory_rss_bytes"), rooms: metric(t, "stratum_rooms_in_run") }); } catch { /* ignore */ }
}
const dt = (Date.now() - t0) / 1000;
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const last = samples.at(-1) ?? {};
const result = {
  bots: BOTS, roomsInRun: last.rooms, connected: stats.conns, socketErrors: stats.fails,
  snapshotsPerBotPerSec: +((stats.snaps - s0) / dt / BOTS).toFixed(1),
  kbPerBotPerSec: +((stats.bytes - b0) / dt / BOTS / 1024).toFixed(1),
  tickMsAvg: +mean(samples.map((s) => s.avg)).toFixed(3), tickMsWorst: +Math.max(...samples.map((s) => s.max)).toFixed(2),
  eventLoopLagMsMax: +Math.max(...samples.map((s) => s.lag)).toFixed(1), rssMB: Math.round((last.rss ?? 0) / 1048576),
};
console.log(JSON.stringify(result, null, 2));
const budget = 50;
const ok = result.tickMsAvg < budget * 0.5 && result.tickMsWorst < budget && result.snapshotsPerBotPerSec > 15;
console.log(ok ? "RESULT: OK (within 50ms tick budget)" : "RESULT: OVER BUDGET");
for (const b of bots) { clearInterval(b.t); try { b.ws.close(); } catch { /* ignore */ } }
child?.kill();
process.exit(ok ? 0 : 2);
