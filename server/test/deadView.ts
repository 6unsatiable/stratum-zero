import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Dead-miner view: the ONE decided exception to the hallucination leak rule (plan P1c item 12). Three clients, and proves:
 *  - A LIVING non-owner never receives another player's private entities, fake crates or any `unreal` marker (the base rule is unchanged).
 *  - A DOWNED spectator receives them, every one flagged `unreal:true` / `fake:true`, and nothing foreign that is unflagged.
 *  - Haunt (flicker/knock) works only from dead/downed to a living teammate, privately, with a 20 s cooldown and no ids.
 *   npx tsx server/test/deadView.ts      (chained from npm run test:leak -w server)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import { populateFloor } from "../systems/loot.js";
import { CELL_SIZE, generateLevel, isWalkable, ItemMirror, type CharacterConfig, type ClientMsg, type ServerMsg } from "@stratum/shared";

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const PORT = 19000 + Math.floor(Math.random() * 900);
const HTTP = `http://127.0.0.1:${PORT}`;
const CHAR: CharacterConfig = {
  bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc",
  outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic",
};
const ROOM = "DEADVIEW";

let server: ChildProcess | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// kill + wait for the server to exit before we do: exiting first closes its stdout pipe and its shutdown log lines then die with "write EPIPE"
const fail = (msg: string): never => {
  console.error("FAIL: " + msg);
  const done = () => process.exit(1);
  if (server && server.exitCode === null) { server.once("exit", done); server.kill(); setTimeout(done, 3000); } else done();
  return undefined as never;
};
const check = (cond: unknown, msg: string) => { if (!cond) fail(msg); else console.log("  ok  " + msg); };

class Bot {
  ws!: WebSocket;
  id = "";
  raw: string[] = [];
  mirror = new ItemMirror();
  snap: Snap | null = null;
  fx: Array<{ kind: string; text?: string; pos?: number[]; at?: number[] }> = [];
  results: Array<{ outcome: string; targetPos: number[] }> = [];
  audio = 0;
  seq = 0;
  seed = -1; floor = 1;
  constructor(readonly name: string) {}
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on("message", (d) => {
        const txt = d.toString();
        this.raw.push(txt);
        const m = JSON.parse(txt) as ServerMsg;
        if (m.t === "joined") this.id = m.id;
        else if (m.t === "floor_init") { this.mirror.reset(); this.seed = m.seed; this.floor = m.floor; }
        else if (m.t === "snapshot") { m.items = this.mirror.apply(m); this.snap = m; }
        else if (m.t === "fx") this.fx.push({ kind: m.kind, text: m.text, pos: m.pos, at: this.snap ? [this.snap.self.pos[0], this.snap.self.pos[2]] : undefined });
        else if (m.t === "reality_result") this.results.push({ outcome: m.outcome, targetPos: m.targetPos });
        else if (m.t === "hallucination_audio") this.audio++;
      });
      this.ws.on("error", reject);
      this.ws.on("open", () => {
        this.send({ t: "join", roomCode: ROOM, name: this.name, character: CHAR });
        const t = setInterval(() => { if (this.id) { clearInterval(t); resolve(); } }, 20);
        setTimeout(() => { clearInterval(t); reject(new Error("join timeout")); }, 4000);
      });
    });
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  /** Keep the server fed with idle input so the player is "present" and not moving. */
  idle(yaw = 0) { this.send({ t: "input", seq: ++this.seq, dt: 0.05, move: [0, 0], yaw, pitch: 0, headlamp: true, crouch: false, sprint: false }); }
  rawText() { return this.raw.join("\n"); }
}

async function api(cmd: string, params: Record<string, string | number>): Promise<Json> {
  const q = new URLSearchParams({ room: ROOM, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  const r = await fetch(`${HTTP}/__test/${cmd}?${q}`);
  return r.json();
}

async function poll(cond: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return true; await sleep(25); }
  return cond();
}
async function waitFor(cond: () => boolean, ms: number, what: string) {
  if (!(await poll(cond, ms))) fail("timeout waiting for " + what);
}

async function main() {
  server = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), STRATUM_PACING_FAST: "1", DATA_DIR: mkdtempSync(join(tmpdir(), "sz-dead-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");
  const a = new Bot("Alice"), b = new Bot("Bob"), c = new Bot("Cass");
  await a.connect(); await b.connect(); await c.connect();
  a.send({ t: "start" });
  await waitFor(() => !!a.snap && !!b.snap && !!c.snap, 4000, "snapshots");
  const keep = setInterval(() => { a.idle(); b.idle(); c.idle(); }, 50);
  await api("enemies", { clear: 1 });
  await api("lucidity", { player: a.id, value: 20, pin: 1 }); // the owner is the one seeing things (fake crates are culled at >= 70)
  for (const p of [b, c]) await api("lucidity", { player: p.id, value: 100, pin: 1 });
  const pa = (await api("state", {})).players.find((p: Json) => p.id === a.id);
  const aShadow = await api("spawn", { owner: a.id, arch: "shadow_tall", x: pa.x + 3, z: pa.z, inert: 1 });
  const aCrate = await api("fakecrate", { owner: a.id, x: pa.x + 1, z: pa.z + 1 });
  const cOwn = await api("spawn", { owner: c.id, arch: "eye_cluster", x: pa.x + 3, z: pa.z + 2, inert: 1 });
  await waitFor(() => a.snap!.entities.some((e) => e.id === aShadow.id), 3000, "A sees its shadow");
  await waitFor(() => c.snap!.entities.some((e) => e.id === cOwn.id), 3000, "C sees its own hallucination");

  console.log("Living viewers");
  await sleep(500);
  check(!b.snap!.entities.some((e) => e.id === aShadow.id) && !b.snap!.items.some((i) => i.id === aCrate.id), "living B does not see A's hallucination or fake crate");
  check(!c.snap!.entities.some((e) => e.id === aShadow.id) && !c.snap!.items.some((i) => i.id === aCrate.id), "living C does not see them either (the exception is for dead/downed only)");
  check(c.snap!.entities.find((e) => e.id === cOwn.id)?.unreal === undefined, "a living owner's own hallucination is not marked unreal");
  c.send({ t: "haunt", kind: "flicker", targetId: b.id });
  await sleep(600);
  check(!b.fx.some((f) => f.kind === "haunt_flicker"), "a LIVING player cannot haunt");

  console.log("Downed spectator");
  await api("hp", { player: c.id, value: 0 });
  await waitFor(() => c.snap!.self.state !== "alive", 3000, "C downed");
  await waitFor(() => c.snap!.entities.some((e) => e.id === aShadow.id) && c.snap!.items.some((i) => i.id === aCrate.id), 3000, "downed C sees A's private world");
  const seen = c.snap!.entities.find((e) => e.id === aShadow.id)!;
  check(seen.scope === "private" && seen.unreal === true, "A's hallucination reaches the downed spectator marked unreal");
  check(c.snap!.items.find((i) => i.id === aCrate.id)?.fake === true, "A's fake crate reaches the downed spectator flagged fake");
  check(c.snap!.entities.find((e) => e.id === cOwn.id)?.unreal === undefined, "the spectator's own hallucination is not marked unreal");
  await sleep(500);
  check(c.snap!.entities.filter((e) => e.scope === "private" && e.id !== cOwn.id && e.unreal !== true).length === 0, "every foreign private entity the spectator receives is flagged unreal");
  check(!b.snap!.entities.some((e) => e.id === aShadow.id) && !b.snap!.items.some((i) => i.id === aCrate.id), "living B still sees none of it");
  check(!a.snap!.entities.some((e) => e.unreal), "the owner's stream never carries unreal");
  check(!a.rawText().includes('"unreal"') && !b.rawText().includes('"unreal"'), "no living player's raw frames ever contain unreal");
  check(!b.rawText().includes(`"${aShadow.id}"`) && !b.rawText().includes(`"${aCrate.id}"`), "B's raw frames never contain A's private ids");

  console.log("Haunt");
  c.send({ t: "haunt", kind: "flicker", targetId: b.id });
  await waitFor(() => b.fx.some((f) => f.kind === "haunt_flicker"), 3000, "B receives haunt_flicker");
  check(!a.fx.some((f) => f.kind === "haunt_flicker"), "haunt is private to its target");
  check(b.fx.filter((f) => f.kind === "haunt_flicker").every((f) => !f.pos && !f.text), "haunt_flicker carries no position or id");
  c.send({ t: "haunt", kind: "knock", targetId: b.id });
  await sleep(700);
  check(!b.fx.some((f) => f.kind === "haunt_knock"), "a second haunt inside the 20 s cooldown is dropped");
  b.send({ t: "haunt", kind: "knock", targetId: a.id });
  await sleep(700);
  check(!a.fx.some((f) => f.kind === "haunt_knock"), "living players cannot haunt each other");

  clearInterval(keep);
  console.log("PASS (dead-miner view)");
  a.ws.close(); b.ws.close(); c.ws.close();
  await new Promise<void>((res) => { server!.once("exit", () => res()); server!.kill(); setTimeout(res, 3000); });
  process.exit(0);
}

main().catch((e) => fail(String(e?.stack ?? e)));
