import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Headless integration test. Launches the server (unless BOT_URL is set), connects 2 clients, joins a room,
 * starts a run, walks to loot, picks it up, reconnects a client by token, and prints PASS.
 *   npx tsx server/test/bot.ts      (or: npm test -w server)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import { ItemMirror, generateLevel, isBlockerKind, worldToCell, type ClientMsg, type ServerMsg, type CharacterConfig, type Level } from "@stratum/shared";
import { cellCenter, findPath } from "../systems/pathing";

type Snap = Extract<ServerMsg, { t: "snapshot" }>;

const PORT = 18000 + Math.floor(Math.random() * 1000);
const WS_URL = process.env.BOT_URL ?? `ws://127.0.0.1:${PORT}/ws`;
const CHAR: CharacterConfig = {
  bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc",
  outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic",
};

let server: ChildProcess | null = null;
const fail = (msg: string): never => { console.error("FAIL: " + msg); server?.kill(); process.exit(1); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Bot {
  ws!: WebSocket;
  id = ""; token = "";
  hostId = "";
  lobbyPlayers = 0;
  snap: Snap | null = null;
  mirror = new ItemMirror();
  floorInit: Extract<ServerMsg, { t: "floor_init" }> | null = null;
  fxKinds: string[] = [];
  notices: string[] = [];
  pong = false;
  seq = 0;
  constructor(readonly name: string) {}

  connect(token?: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(WS_URL);
      this.ws.on("message", (raw) => this.onMsg(JSON.parse(raw.toString()) as ServerMsg));
      this.ws.on("error", reject);
      this.ws.on("open", () => {
        this.send({ t: "join", roomCode: "bottest", name: this.name, character: CHAR, token });
        const t = setInterval(() => { if (this.id) { clearInterval(t); resolve(); } }, 20);
        setTimeout(() => { clearInterval(t); reject(new Error("join timeout")); }, 4000);
      });
    });
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  onMsg(m: ServerMsg) {
    switch (m.t) {
      case "joined": this.id = m.id; this.token = m.token; this.hostId = m.hostId; break;
      case "lobby": this.hostId = m.hostId; this.lobbyPlayers = m.players.length; break;
      case "floor_init": this.floorInit = m; this.mirror.reset(); break;
      case "snapshot": m.items = this.mirror.apply(m); this.snap = m; break;
      case "fx": this.fxKinds.push(m.kind); break;
      case "notice": this.notices.push(m.text); break;
      case "pong_keepalive": this.pong = true; break;
      default: break;
    }
  }
  input(move: [number, number], yaw: number, sprint = false) {
    this.send({ t: "input", seq: ++this.seq, dt: 0.05, move, yaw, pitch: 0, headlamp: true, crouch: false, sprint });
  }
}

async function waitFor(cond: () => boolean, ms: number, what: string) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return; await sleep(25); }
  fail("timeout waiting for " + what);
}

async function startServer() {
  if (process.env.BOT_URL) return;
  server = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, ...testEnv(), PORT: String(PORT), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-bot-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");
}

async function main() {
  await startServer();

  // Health check
  const health = await fetch(WS_URL.replace(/^ws/, "http").replace(/\/ws$/, "/health"));
  if ((await health.json() as { status?: string }).status !== "ok") fail("/health");

  const a = new Bot("Alice"), b = new Bot("Bob");
  await a.connect();
  await b.connect();
  if (a.hostId !== a.id) fail("first joiner should be host");
  await waitFor(() => a.lobbyPlayers === 2 && b.lobbyPlayers === 2, 2000, "lobby with 2 players");

  // Malformed input must not crash the server; keepalive still answered afterwards.
  a.ws.send("not json{{{");
  a.ws.send(JSON.stringify({ t: "input", seq: "x", dt: 1e9, move: [Infinity, NaN], yaw: "a" }));
  a.ws.send(JSON.stringify({ t: "action", kind: "nonsense" }));
  a.send({ t: "ping_keepalive", ts: 42 });
  await waitFor(() => a.pong, 2000, "pong keepalive");

  // Non-host cannot start.
  b.send({ t: "start" });
  await sleep(150);
  if (b.floorInit) fail("non-host start must be rejected");

  a.send({ t: "start" });
  await waitFor(() => !!a.floorInit && !!b.floorInit && !!a.snap && !!b.snap, 3000, "floor_init + snapshots");
  const fi = a.floorInit!;
  const level: Level = generateLevel(fi.seed, fi.floor);
  if (level.w !== fi.gridW) fail("client/server level mismatch");
  const s0 = a.snap!.self;
  if (s0.hotbar[0]?.itemId !== "pickaxe") fail("starting hotbar should have pickaxe");
  if (s0.hotbar[1]?.itemId) fail("guest should have no upgrade extras (server owns upgrades)");
  if (a.snap!.players.length !== 1) fail("expected 1 other player in snapshot");

  // Walk to nearest reachable loot using A* over the shared level.
  const barricadeCells = () => new Set((a.snap!.items.filter((i) => isBlockerKind(i.kind))).map((i) => { const [cx, cy] = worldToCell(i.pos[0], i.pos[2]); return cy * level.w + cx; }));
  const startPos = [...s0.pos] as [number, number, number];
  let moved = false;
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline && a.snap!.self.pack.length === 0) {
    const self = a.snap!.self;
    const blocked = barricadeCells();
    const [cx, cy] = worldToCell(self.pos[0], self.pos[2]);
    let best: { id: string; x: number; z: number; len: number; path: Array<[number, number]> } | null = null;
    for (const it of a.snap!.items) {
      if (it.kind !== "loot") continue;
      const [ix, iy] = worldToCell(it.pos[0], it.pos[2]);
      const path = findPath(level, cx, cy, ix, iy, (x, y) => blocked.has(y * level.w + x));
      if (path.length && (!best || path.length < best.len)) best = { id: it.id, x: it.pos[0], z: it.pos[2], len: path.length, path };
    }
    if (!best) fail("no reachable loot found");
    const target = best!;
    const dist = Math.hypot(target.x - self.pos[0], target.z - self.pos[2]);
    if (dist < 1.6) {
      a.input([0, 0], 0);
      a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
    } else {
      const wp = target.path.length > 1 ? target.path[1]! : target.path[0]!;
      let [wx, wz] = cellCenter(wp[0], wp[1]);
      if (target.path.length <= 2) { wx = target.x; wz = target.z; }
      const dx = wx - self.pos[0], dz = wz - self.pos[2];
      a.input([0, 1], Math.atan2(-dx, -dz));
    }
    await sleep(50);
    if (Math.hypot(a.snap!.self.pos[0] - startPos[0], a.snap!.self.pos[2] - startPos[2]) > 1) moved = true;
  }
  if (!moved) fail("player never moved");
  if (a.snap!.self.pack.length === 0) fail("never picked up loot");
  if (a.snap!.self.carried <= 0) fail("carried value should be > 0");
  if (!a.fxKinds.includes("pickup")) fail("no pickup fx");
  if (a.snap!.ackSeq <= 0) fail("ackSeq not advancing");

  // Combat smoke test: swing the pickaxe, use pills.
  a.send({ t: "action", kind: "primary", slot: 0, dir: [0, 0, -1] });
  a.send({ t: "action", kind: "use", slot: 1, dir: [0, 0, -1] });
  await waitFor(() => a.fxKinds.includes("swing"), 2000, "swing fx");

  // Reconnect Bob with his token within grace: same id restored.
  const bobId = b.id, bobToken = b.token;
  b.ws.close();
  await sleep(300);
  const b2 = new Bot("Bob");
  await b2.connect(bobToken);
  if (b2.id !== bobId) fail("reconnect should restore slot/id");
  await waitFor(() => !!b2.snap && !!b2.floorInit, 3000, "post-reconnect floor_init + snapshot");

  console.log(`PASS (floor ${fi.floor}, carried=${a.snap!.self.carried}, pack=${a.snap!.self.pack.map((s) => s.itemId).join(",")})`);
  a.ws.close(); b2.ws.close();
  // wait for the server to finish its graceful shutdown so its last log lines do not hit a closed pipe
  await new Promise<void>((res) => { server!.once("exit", () => res()); server!.kill(); setTimeout(res, 3000); });
  process.exit(0);
}

main().catch((e) => fail(String(e?.stack ?? e)));
