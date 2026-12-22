/**
 * Netcode feel benchmark: what a player feels on a good, average and poor connection.
 * A real server, a TCP proxy that adds delay, jitter and "lost packet" stalls (TCP never drops, it stops and then bursts),
 * and a headless client built from the game's own Prediction and Interpolator.
 *   npx tsx server/test/netfeel.ts            (report)     PROFILE=poor npx tsx server/test/netfeel.ts
 */
import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, connect, type Socket } from "node:net";
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import { generateLevel, ItemMirror, TICK_MS, type CharacterConfig, type ClientMsg, type ServerMsg } from "@stratum/shared";
import { Prediction } from "../../client/src/engine/prediction";
import { Interpolator } from "../../client/src/engine/interpolation";
import { ServerClock } from "../../client/src/engine/serverClock";

const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
interface Profile { name: string; rtt: number; jitter: number; loss: number; stall: number }
const PROFILES: Profile[] = [
  { name: "good", rtt: 40, jitter: 4, loss: 0, stall: 0 },
  { name: "average", rtt: 120, jitter: 25, loss: 0.003, stall: 250 },
  { name: "poor", rtt: 300, jitter: 70, loss: 0.012, stall: 500 },
];
let seedR = 12345;
const rand = () => ((seedR = (seedR * 48271) % 2147483647) / 2147483647);

/** Delaying proxy: order is kept, as TCP keeps it, so a stalled chunk holds everything behind it. */
function proxy(port: number, target: number, p: Profile) {
  const socks: Socket[] = [];
  const pipe = (from: Socket, to: Socket) => {
    let last = 0;
    const q: Array<{ at: number; d: Buffer }> = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => { // one queue and one timer: separate timers can fire out of order, which TCP never does
      timer = null;
      while (q.length && q[0]!.at <= performance.now()) { const c = q.shift()!; if (!to.destroyed) to.write(c.d); }
      if (q.length) timer = setTimeout(flush, Math.max(1, q[0]!.at - performance.now()));
    };
    from.on("data", (d) => {
      const now = performance.now();
      let at = now + p.rtt / 2 + (rand() * 2 - 1) * p.jitter / 2 + (rand() < p.loss ? p.stall * (0.6 + rand()) : 0);
      at = Math.max(at, last); last = at;
      q.push({ at, d });
      if (!timer) timer = setTimeout(flush, Math.max(0, at - now));
    });
    from.on("close", () => setTimeout(() => to.destroy(), p.rtt));
    from.on("error", () => {});
  };
  const srv = createServer((c) => { const s = connect(target, "127.0.0.1"); socks.push(c, s); c.setNoDelay(); s.setNoDelay(); pipe(c, s); pipe(s, c); });
  srv.listen(port);
  return () => { for (const s of socks) s.destroy(); srv.close(); };
}

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
class Client {
  ws!: WebSocket; id = ""; snap: Snap | null = null; pred!: Prediction; seq = 0;
  mirror = new ItemMirror(); exhausted = false; clock = new ServerClock();
  ents = new Interpolator<any>(() => this.clock.now(performance.now()));
  mates = new Interpolator<any>(() => this.clock.now(performance.now()));
  fx: Array<{ at: number; kind: string; text?: string }> = [];
  corrections: number[] = [];
  input = { move: [0, 0] as [number, number], yaw: 0, sprint: false };
  private timer?: ReturnType<typeof setInterval>;
  async join(port: number, room: string, name: string) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.on("message", (d) => this.on(JSON.parse(d.toString()) as ServerMsg));
    await new Promise<void>((res) => this.ws.on("open", () => res()));
    this.send({ t: "join", roomCode: room, name, character: CHAR });
    while (!this.id) await sleep(10);
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  private on(m: ServerMsg) {
    if (m.t === "joined") this.id = m.id;
    else if (m.t === "fx") this.fx.push({ at: performance.now(), kind: m.kind, text: m.text });
    else if (m.t === "floor_init") {
      this.mirror.reset(); this.ents.clear(); this.mates.clear(); this.snap = null;
      const level = generateLevel(m.seed, m.floor);
      this.pred = new Prediction(level, m.spawn[0], m.spawn[2]);
    } else if (m.t === "snapshot") {
      m.items = this.mirror.apply(m); this.snap = m;
      if (m.self.stamina <= 0) this.exhausted = true; else if (m.self.stamina >= 25) this.exhausted = false; // as the game does
      if (!this.pred) return;
      const ox = this.pred.x, oz = this.pred.z;
      this.pred.reconcile(m.ackSeq, m.self.pos);
      const c = Math.hypot(this.pred.x - ox, this.pred.z - oz);
      if (c > 0.05) this.corrections.push(c);
      const t = this.clock.observe(m.tick, performance.now());
      this.ents.delayMs = this.mates.delayMs = this.clock.delayMs;
      this.ents.push(m.entities as any, t); this.mates.push(m.players as any, t);
    }
  }
  /** 20 Hz input, as the game sends it. */
  drive() {
    this.timer = setInterval(() => {
      if (!this.pred) return;
      const stamina = this.snap?.self.stamina ?? 100;
      let sprint = this.input.sprint && !this.exhausted;
      if (sprint && !this.pred.canSprint(stamina)) { sprint = false; this.exhausted = true; }
      const pkt = this.pred.apply({ move: this.input.move, yaw: this.input.yaw, pitch: 0, headlamp: true, crouch: false, sprint }, TICK_MS / 1000);
      this.send({ ...pkt, seen: this.clock.seenTick(performance.now()) });
    }, TICK_MS);
  }
  close() { clearInterval(this.timer); this.ws.close(); }
}

const pct = (a: number[], q: number) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]!; };
const ms = (n: number) => (Number.isNaN(n) ? "  -  " : `${Math.round(n)}ms`);

async function run(p: Profile) {
  seedR = 12345;
  const port = 22000 + Math.floor(Math.random() * 500), pport = port + 600;
  const server: ChildProcess = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname,
    env: { ...process.env, PORT: String(port), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-feel-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((res) => server.stdout!.on("data", (d) => { if (String(d).includes("server on")) res(); }));
  const stop = proxy(pport, port, p);
  const T = async (cmd: string) => (await fetch(`http://127.0.0.1:${port}/__test/${cmd}`)).json() as Promise<any>;
  const me = new Client(), mate = new Client();
  await me.join(pport, "FEEL", "me"); await mate.join(port, "FEEL", "mate");
  me.send({ t: "start" });
  while (!me.snap || !mate.snap) await sleep(50);
  await T("enemies?room=FEEL&clear=1");
  for (const c of [me, mate]) await T(`lucidity?room=FEEL&player=${c.id}&value=100&pin=1`);
  const home: [number, number] = [me.pred.x, me.pred.z];
  me.drive(); mate.drive();
  await sleep(1500);

  // 1. held attack: how many swings the screen shows against how many the server performs
  me.fx.length = 0;
  let shown = 0, next = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < 15_000) {
    if (performance.now() >= next) { shown++; next = performance.now() + 625 + 70; me.send({ t: "action", kind: "primary", slot: 0, dir: [0, 0, -1] }); }
    await sleep(16);
  }
  await sleep(1500);
  const done = me.fx.filter((f) => f.kind === "swing").length;

  // 2. tap to the server's answer (hit reaction / swing)
  const answer: number[] = [];
  for (let i = 0; i < 12; i++) {
    await sleep(900); me.fx.length = 0; const s = performance.now();
    me.send({ t: "action", kind: "primary", slot: 0, dir: [0, 0, -1] });
    while (performance.now() - s < 2000 && !me.fx.some((f) => f.kind === "swing")) await sleep(5);
    const f = me.fx.find((x) => x.kind === "swing"); if (f) answer.push(f.at - s);
  }

  // 3. sprinting back and forth: server corrections of your own position
  me.corrections.length = 0;
  for (let i = 0; i < 24; i++) { me.input = { move: [0, 1], yaw: (i % 2) * Math.PI + 0.3, sprint: true }; await sleep(700); }
  me.input = { move: [0, 0], yaw: 0, sprint: false };
  const corr = [...me.corrections];

  // 4. a teammate walking: how steady it looks (share of frames frozen, or lurching more than twice walking pace)
  await T(`teleport?room=FEEL&player=${mate.id}&x=${home[0]}&z=${home[1]}`);
  let frames = 0, frozen = 0, lurch = 0, prev: number[] | null = null, lastAt = 0, dir = 0;
  const flip = setInterval(() => { dir ^= 1; mate.input = { move: [0, 1], yaw: dir * Math.PI, sprint: false }; }, 900);
  await sleep(1500);
  const s4 = performance.now();
  while (performance.now() - s4 < 14_000) {
    await sleep(16);
    const now = performance.now(), m = me.mates.sample()[0];
    if (!m) { if (prev) { frames++; frozen++; } continue; }
    if (prev) {
      const v = Math.hypot(m.pos[0] - prev[0]!, m.pos[2] - prev[1]!) / ((now - lastAt) / 1000);
      frames++; if (v < 0.3) frozen++; else if (v > 6.4) lurch++;
    }
    prev = [m.pos[0], m.pos[2]]; lastAt = now;
  }
  clearInterval(flip); mate.input = { move: [0, 0], yaw: 0, sprint: false };

  console.log(`${p.name.padEnd(8)} rtt ${p.rtt}  swings lost ${shown - done}/${shown}  tap->server answer p50 ${ms(pct(answer, 0.5))} p90 ${ms(pct(answer, 0.9))}  ` +
    `corrections ${corr.length} (p90 ${corr.length ? pct(corr, 0.9).toFixed(2) : 0}m, max ${corr.length ? Math.max(...corr).toFixed(2) : 0}m)  ` +
    `teammate frozen ${(100 * frozen / frames).toFixed(1)}% lurch ${(100 * lurch / frames).toFixed(1)}%  view delay ${ms(me.ents.delayMs)}`);
  me.close(); mate.close(); stop(); server.kill();
}

for (const p of PROFILES) if (!process.env.PROFILE || process.env.PROFILE === p.name) await run(p);
process.exit(0);
