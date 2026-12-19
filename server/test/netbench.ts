import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Snapshot bandwidth benchmark: item delta sync vs the legacy full-list-every-tick mode (STRATUM_FULL_ITEMS=1).
 * Squad of 2 on floor 5 (lots of floor content), idle + a few moves, measures bytes/s per client.
 *   npx tsx server/test/netbench.ts        (or: npm run bench -w server)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import { ItemMirror, type CharacterConfig, type ClientMsg, type ServerMsg } from "@stratum/shared";

const CHAR: CharacterConfig = {
  bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc",
  outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic",
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DURATION_MS = Number(process.env.BENCH_MS ?? 8000);

async function run(full: boolean): Promise<{ bytesPerSec: number; itemBytesPerSec: number; snaps: number; items: number }> {
  const port = 21000 + Math.floor(Math.random() * 900);
  const server: ChildProcess = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname,
    env: { ...process.env, PORT: String(port), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-bench-")), STRATUM_FULL_ITEMS: full ? "1" : "0" }, stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((res) => server.stdout!.on("data", (d) => { if (String(d).includes("server on")) res(); }));
  const room = "BENCH";
  const bots = [0, 1].map(() => ({ ws: null as unknown as WebSocket, id: "", bytes: 0, itemBytes: 0, snaps: 0, items: 0, seq: 0, mirror: new ItemMirror(), measuring: false }));
  await Promise.all(bots.map((b, i) => new Promise<void>((res) => {
    b.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    b.ws.on("message", (d) => {
      const txt = d.toString(), m = JSON.parse(txt) as ServerMsg;
      if (m.t === "joined") b.id = m.id;
      if (m.t === "floor_init") b.mirror.reset();
      if (m.t === "snapshot") {
        const items = b.mirror.apply(m);
        if (b.measuring) {
          b.bytes += txt.length; b.snaps++; b.items += items.length;
          b.itemBytes += JSON.stringify({ items: m.items, itemsFull: m.itemsFull, itemsD: m.itemsD }).length;
        }
      }
    });
    b.ws.on("open", () => { b.ws.send(JSON.stringify({ t: "join", roomCode: room, name: "B" + i, character: CHAR } satisfies ClientMsg)); const t = setInterval(() => { if (b.id) { clearInterval(t); res(); } }, 20); });
  })));
  for (const b of bots) b.ws.send(JSON.stringify({ t: "start" } satisfies ClientMsg)); // only the host one counts
  await sleep(400);
  await fetch(`http://127.0.0.1:${port}/__test/jump?room=${room}&floor=5`);
  await fetch(`http://127.0.0.1:${port}/__test/enemies?room=${room}&clear=1`);
  for (const b of bots) await fetch(`http://127.0.0.1:${port}/__test/lucidity?room=${room}&player=${b.id}&value=100&pin=1`);
  await sleep(500);
  for (const b of bots) b.measuring = true;
  const t0 = Date.now();
  let yaw = 0;
  const drive = setInterval(() => {
    yaw += 0.05;
    for (const b of bots) b.ws.send(JSON.stringify({ t: "input", seq: ++b.seq, dt: 0.05, move: [0, 0.4], yaw, pitch: 0, headlamp: true, crouch: false, sprint: false } satisfies ClientMsg));
  }, 50);
  await sleep(DURATION_MS);
  clearInterval(drive);
  const secs = (Date.now() - t0) / 1000;
  const sum = (k: "bytes" | "itemBytes" | "snaps" | "items") => bots.reduce((a, b) => a + b[k], 0);
  for (const b of bots) b.ws.close();
  server.kill();
  return { bytesPerSec: sum("bytes") / bots.length / secs, itemBytesPerSec: sum("itemBytes") / bots.length / secs, snaps: sum("snaps") / bots.length / secs, items: sum("items") / Math.max(1, sum("snaps")) };
}

const before = process.env.ONLY === "delta" ? { bytesPerSec: 1, itemBytesPerSec: 1, snaps: 0, items: 0 } : await run(true);
const after = await run(false);
const fmt = (n: number) => (n / 1024).toFixed(1) + " KB/s";
console.log(`full item list every tick : ${fmt(before.bytesPerSec)} per client (items alone ${fmt(before.itemBytesPerSec)}, ${before.items.toFixed(0)} items/view, ${before.snaps.toFixed(1)} snaps/s)`);
console.log(`delta + periodic resync   : ${fmt(after.bytesPerSec)} per client (items alone ${fmt(after.itemBytesPerSec)}, ${after.items.toFixed(0)} items/view, ${after.snaps.toFixed(1)} snaps/s)`);
console.log(`snapshot bytes -${(100 * (1 - after.bytesPerSec / before.bytesPerSec)).toFixed(0)}%, item bytes -${(100 * (1 - after.itemBytesPerSec / before.itemBytesPerSec)).toFixed(0)}%`);
if (!(after.bytesPerSec < before.bytesPerSec * 0.8)) { console.error("FAIL: delta sync should cut snapshot bytes by at least 20%"); process.exit(1); }
console.log("PASS (net bench)");
process.exit(0);
