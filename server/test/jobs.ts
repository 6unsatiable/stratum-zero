import { testEnv } from "./seed.js";
import assert from "node:assert";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import { ItemMirror, isBlockerKind, type CharacterConfig, type ClientMsg, type ServerMsg } from "@stratum/shared";
import { floorJob, setPieceForFloor } from "@stratum/shared";

// which job a floor gets
const seen = new Set<string>();
for (let seed = 1; seed < 200; seed++) {
  assert.equal(floorJob(seed, 1), "fuses");
  for (let f = 2; f <= 14; f++) {
    const job = floorJob(seed, f);
    assert.equal(job, floorJob(seed, f), "deterministic");
    if (setPieceForFloor(f)) assert.equal(job, "fuses");
    else assert.notEqual(job, floorJob(seed, f - 1), `floor ${f} repeats the job above it (seed ${seed})`);
    seen.add(job);
  }
}
assert.equal(seen.size, 3);
console.log("floor jobs ok");

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const PORT = 20000 + Math.floor(Math.random() * 900);
const HTTP = `http://127.0.0.1:${PORT}`;
const ROOM = "JOBSTEST";
const CHAR: CharacterConfig = {
  bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc",
  outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic",
};
let server: ChildProcess | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (msg: string): never => { console.error("FAIL: " + msg); server?.kill(); process.exit(1); };
const check = (cond: unknown, msg: string) => { if (!cond) fail(msg); else console.log("  ok  " + msg); };

class Bot {
  ws!: WebSocket; id = ""; seq = 0;
  mirror = new ItemMirror();
  snap: Snap | null = null;
  msgs: ServerMsg[] = [];
  floorInit: Extract<ServerMsg, { t: "floor_init" }> | null = null;
  floorState: Extract<ServerMsg, { t: "floor_state" }> | null = null;
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on("message", (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg;
        this.msgs.push(m);
        if (m.t === "joined") this.id = m.id;
        else if (m.t === "floor_init") { this.floorInit = m; this.mirror.reset(); }
        else if (m.t === "floor_state") this.floorState = m;
        else if (m.t === "snapshot") { m.items = this.mirror.apply(m); this.snap = m; }
      });
      this.ws.on("error", reject);
      this.ws.on("open", () => {
        this.send({ t: "join", roomCode: ROOM, name: "Tester", character: CHAR });
        const t = setInterval(() => { if (this.id) { clearInterval(t); resolve(); } }, 20);
        setTimeout(() => { clearInterval(t); reject(new Error("join timeout")); }, 4000);
      });
    });
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  idle(yaw = 0) { this.send({ t: "input", seq: ++this.seq, dt: 0.05, move: [0, 0], yaw, pitch: 0, headlamp: true, crouch: false, sprint: false }); }
  of<T extends ServerMsg["t"]>(t: T): Array<Extract<ServerMsg, { t: T }>> { return this.msgs.filter((m) => m.t === t) as never; }
}

async function api(cmd: string, params: Record<string, string | number> = {}): Promise<Json> {
  const q = new URLSearchParams({ room: ROOM, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  return (await fetch(`${HTTP}/__test/${cmd}?${q}`)).json();
}
async function waitFor(cond: () => boolean | Promise<boolean>, ms: number, what: string) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await cond()) return; await sleep(25); }
  fail("timeout waiting for " + what);
}

async function main() {
  server = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-jobs-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");
  const a = new Bot();
  await a.connect();
  a.send({ t: "start", mode: "normal" });
  await waitFor(() => !!a.snap && !!a.floorInit, 4000, "run start");
  const keep = setInterval(() => a.idle(0), 50);
  const tp = (x: number, z: number) => api("teleport", { player: a.id, x, z, yaw: 0 });
  const press = async () => { a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(250); };
  const jump = async (floor: number, job: string) => {
    await api("jump", { floor, job });
    await waitFor(() => a.floorInit?.floor === floor && a.floorState?.job === job, 3000, `floor ${floor} ${job}`);
    await sleep(150);
    await api("enemies", { clear: 1 });
    await api("hp", { player: a.id, value: 100 });
  };
  const core = async () => (await api("world")).quest.find((q: Json) => q.itemId === "power_core");

  // ── generator: started at the panel, only runs while someone is near it ──
  await jump(2, "generator");
  let w = await api("world");
  check(w.fusesNeeded === 0 && !w.powered && !w.quest.some((q: Json) => q.kind === "fuse"), "a generator floor has no fuses and starts dead");
  const pz = w.panel.z + 1.2;
  await tp(w.panel.x, pz); await sleep(150); await press();
  await waitFor(() => a.floorState?.genPct !== undefined, 2000, "generator started");
  await api("enemies", { clear: 1 });
  const ex = (await api("info")).exit as [number, number];
  await tp(ex[0] + 40, ex[1] + 40);
  await waitFor(() => a.floorState?.genStalled === true, 2000, "stalls when untended");
  const at = (await api("gen", { left: 100000 })).genTicks;
  await sleep(500);
  check((await api("gen", { left: 100000 })).genTicks === at, "no progress while nobody is near");
  await api("enemies", { clear: 1 });
  await tp(w.panel.x, pz);
  await api("gen", { left: 10 });
  await waitFor(() => a.floorState?.powered === true, 3000, "generator gives power");

  // ── power core: carried to the panel ──
  await jump(3, "core");
  w = await api("world");
  let c = await core();
  check(w.fusesNeeded === 1 && c && a.floorState?.coreAt, "a core floor has one core, and the guide knows where");
  await tp(c.x, c.z + 0.6); await sleep(150);
  for (let i = 0; i < 4 && (await core()); i++) await press();
  await waitFor(() => a.floorState?.fuses === 1 && !a.floorState.coreAt, 2000, "core carried");
  await api("enemies", { clear: 1 });
  await tp(w.panel.x, w.panel.z + 1.2); await sleep(150); await press();
  await waitFor(() => a.floorState?.powered === true, 3000, "core powers the lift");

  // ── and it falls where its carrier falls ──
  await jump(4, "core");
  c = await core();
  await tp(c.x, c.z + 0.6); await sleep(150);
  for (let i = 0; i < 4 && (await core()); i++) await press();
  await waitFor(() => a.floorState?.fuses === 1, 2000, "core carried again");
  await api("hp", { player: a.id, value: 0 });
  await waitFor(() => a.floorState?.fuses === 0 && !!a.floorState.coreAt, 4000, "core dropped");
  check(!!(await core()), "the dropped core is back in the world");

  clearInterval(keep);
  console.log("PASS (floor jobs)");
  a.ws.close();
  await new Promise<void>((res) => { server!.once("exit", () => res()); server!.kill(); setTimeout(res, 3000); });
  process.exit(0);
}

main().catch((e) => fail(String(e?.stack ?? e)));
