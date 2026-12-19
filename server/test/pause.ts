import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Room pause: unit rules on a fake clock (limits, deadlines, pauser leaving, wall-clock shift) + a real server with 1-3 WS clients
 * (whole-room freeze, resume countdown, chat while frozen, reconnect while frozen, reject paths, auto-resume, solo).
 *   npx tsx server/test/pause.ts      (or: npm run test:pause -w server)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import type { CharacterConfig, ClientMsg, ServerMsg } from "@stratum/shared";
import { RoomPause, PAUSE_AUTO_MS, PAUSE_COUNTDOWN_MS, PAUSE_GAP_MS, PAUSE_PER_FLOOR } from "../systems/roomPause.js";
import { parseClientMsg } from "../rooms/validate.js";

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PORT = 22000 + Math.floor(Math.random() * 900);
const HTTP = `http://127.0.0.1:${PORT}`;
const CHAR: CharacterConfig = {
  bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc",
  outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic",
};
// spawned-server tuning (honoured only with STRATUM_TEST=1): short gap / auto-resume / countdown so the run stays quick
const T_GAP = 1200, T_AUTO = 4000, T_CD = 400;
let server: ChildProcess | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (msg: string): never => { console.error("FAIL: " + msg); server?.kill(); process.exit(1); };
const check = (cond: unknown, msg: string) => { if (!cond) fail(msg); else console.log("  ok  " + msg); };
async function waitFor(cond: () => boolean, ms: number, what: string) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return; await sleep(20); }
  fail("timeout waiting for " + what);
}

// ───────────────────────── 1. rules on a fake clock (real defaults: 3/floor, 20 s gap, 120 s auto-resume, 3 s countdown) ─────────────────────────
function unit() {
  check(PAUSE_PER_FLOOR === 3 && PAUSE_GAP_MS === 20_000 && PAUSE_AUTO_MS === 120_000 && PAUSE_COUNTDOWN_MS === 3000, "default limits: 3 per floor, 20 s spacing, 120 s auto-resume, 3 s countdown");
  let t = 1_000_000;
  const sent: Array<{ to: string; msg: Json }> = [];
  const mk = (id: string, state = "alive") => ({ id, name: id.toUpperCase(), state, connected: true });
  const room: Json = {
    phase: "run", players: new Map(), resyncs: 0,
    broadcast(m: Json) { sent.push({ to: "*", msg: m }); }, notice(p: Json, text: string) { sent.push({ to: p.id, msg: { t: "notice", text } }); },
    send(p: Json, m: Json) { sent.push({ to: p.id, msg: m }); }, resyncClock() { this.resyncs++; },
  };
  const a = mk("a"), b = mk("b"), dead = mk("d", "dead"), down = mk("n", "down");
  for (const p of [a, b, dead, down]) room.players.set(p.id, p);
  const rp = new RoomPause(room, () => t);
  const notices = () => sent.filter((s) => s.msg.t === "notice").map((s) => s.msg.text as string);
  const last = () => sent.filter((s) => s.msg.t === "paused").at(-1)!.msg;
  const adv = (ms: number) => { t += ms; rp.update(); };
  const hd = (p: Json, on: boolean) => { adv(200); rp.handle(p, on); };

  hd(dead as Json, true); hd(down as Json, true);
  check(!rp.on && notices().length === 2, "downed / dead players cannot pause (and are told)");
  room.phase = "hub"; hd(a as Json, true); check(!rp.on, "no pause outside a run"); room.phase = "run";

  const g0 = rp.gameNow(), w0 = t;
  hd(a as Json, true);
  check(rp.on && last().on && last().by === "A" && last().left === 2 && last().until === PAUSE_AUTO_MS, "pause broadcasts who paused, pauses left and the auto-resume time");
  const frozenAt = rp.gameNow();
  adv(5000);
  check(rp.gameNow() === frozenAt, "game clock stands still while paused (wall-clock deadlines do not burn)");
  hd(b as Json, false);
  check(rp.on && last().cd === PAUSE_COUNTDOWN_MS, "any other player can ask to resume: 3 s countdown, world still frozen");
  adv(PAUSE_COUNTDOWN_MS - 1); check(rp.on, "still frozen one ms before the countdown ends");
  adv(1); check(!rp.on && !last().on, "countdown over: resumed");
  check(room.resyncs === 1, "room clock re-synced (no catch-up burst)");
  const shifted = rp.gameNow() - g0, wall = t - w0;
  check(wall - shifted === 5200 + PAUSE_COUNTDOWN_MS, `game clock excludes exactly the paused time (${wall} wall ms, ${shifted} game ms)`);

  adv(PAUSE_GAP_MS - 300); // a's pause ended 'now'; wait just under the gap
  hd(a as Json, true);
  check(!rp.on && notices().at(-1)!.includes("again in"), "20 s spacing between one player's pauses");
  adv(300);
  hd(a as Json, true); check(rp.on, "pause allowed again after the spacing");
  hd(a as Json, false); adv(PAUSE_COUNTDOWN_MS);
  adv(PAUSE_GAP_MS); hd(a as Json, true); check(rp.on, "third pause of the floor allowed");
  hd(a as Json, false); adv(PAUSE_COUNTDOWN_MS); adv(PAUSE_GAP_MS);
  hd(a as Json, true); check(!rp.on && notices().at(-1)!.includes("limit"), "4th pause on one floor is refused");
  hd(b as Json, true); check(rp.on && last().left === 2, "limits are per player: b still has all 3");
  hd(b as Json, false); adv(PAUSE_COUNTDOWN_MS);
  rp.onFloorStart(); adv(PAUSE_GAP_MS);
  hd(a as Json, true); check(rp.on && last().left === 2, "a new floor resets the per-floor budget");
  const tStart = t;

  // pause then pausing again during the countdown cancels the countdown (same pause, no extra use)
  hd(b as Json, false); check(rp.resuming, "resume countdown running");
  adv(200); hd(b as Json, true); check(rp.resuming, "a squad-mate cannot cancel someone else's resume countdown (no cancel/resume stall loop)");
  hd(a as Json, true); check(rp.on && !rp.resuming && last().cd === undefined, "the pauser pausing again during the countdown cancels it");

  // auto-resume at 120 s of one pause
  adv(tStart + PAUSE_AUTO_MS - 1 - t); check(rp.on && !rp.resuming, "no auto-resume before 120 s");
  adv(1); check(rp.resuming, "120 s: auto-resume starts the countdown (world still frozen)");
  hd(a as Json, true); check(rp.resuming, "an auto-resume countdown cannot be cancelled");
  adv(PAUSE_COUNTDOWN_MS); check(!rp.on, "auto-resume completes after the countdown");

  // the pauser's cancel is one-shot per pause
  adv(PAUSE_GAP_MS);
  hd(a as Json, true); hd(b as Json, false); hd(a as Json, true); hd(b as Json, false); adv(200); hd(a as Json, true);
  check(rp.resuming, "the pauser can cancel only once per pause");
  adv(PAUSE_COUNTDOWN_MS); check(!rp.on, "(released)");

  // pauser leaves / drops
  adv(PAUSE_GAP_MS);
  hd(b as Json, true); check(rp.on, "b pauses");
  b.connected = false; rp.onGone(b as Json); check(rp.resuming, "pauser disconnecting starts the resume countdown");
  adv(PAUSE_COUNTDOWN_MS); check(!rp.on, "...and the room is released");
  b.connected = true; adv(PAUSE_GAP_MS);
  hd(a as Json, true); a.connected = false; b.connected = false; dead.connected = false; down.connected = false; rp.onGone(a as Json);
  check(rp.on && !rp.resuming, "nobody left connected: the world stays frozen (a backgrounded phone must not return to a live mine)");
  a.connected = true; rp.sendTo(a as Json); check(sent.at(-1)!.to === "a" && sent.at(-1)!.msg.t === "paused" && sent.at(-1)!.msg.on === true, "the returning player is handed the pause state");
  b.connected = true; hd(b as Json, false); adv(PAUSE_COUNTDOWN_MS); check(!rp.on, "and can resume it");
  adv(PAUSE_GAP_MS); hd(a as Json, true); a.connected = false; b.connected = false; rp.onGone(a as Json); adv(PAUSE_AUTO_MS); check(!rp.on, "co-op: with everybody gone the auto-resume still releases the pause");
  a.connected = true; b.connected = true;

  // solo: unlimited, no spacing, never auto-resumes
  room.players.clear(); room.players.set(a.id, a);
  const s0 = sent.length; void s0;
  for (let i = 0; i < 6; i++) { adv(200); hd(a as Json, true); if (!rp.on) fail("solo pause refused #" + i); hd(a as Json, false); adv(PAUSE_COUNTDOWN_MS); }
  check(!rp.on, "solo: six quick pauses in a row, none refused");
  adv(200); hd(a as Json, true); adv(PAUSE_AUTO_MS * 3); check(rp.on && last().until === 0, "solo: never auto-resumes");
  rp.forceOff(); check(!rp.on, "forceOff (run end) releases the pause");

  // protocol validation
  check(JSON.stringify(parseClientMsg({ t: "pause", on: true })) === '{"t":"pause","on":true}' && parseClientMsg({ t: "pause", on: "yes" }) === null && parseClientMsg({ t: "pause" }) === null, "pause message validated (boolean only)");
}

// ───────────────────────── 2. real server ─────────────────────────
class Bot {
  ws!: WebSocket; id = ""; token = ""; seq = 0; snaps = 0; lastSnapTick = 0;
  paused: Array<Extract<ServerMsg, { t: "paused" }>> = []; chats: string[] = []; notices: string[] = []; flashes: string[] = []; closed = 0; floorInits = 0;
  constructor(readonly name: string, readonly room: string) {}
  connect(token = ""): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on("message", (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg;
        if (m.t === "joined") { this.id = m.id; this.token = m.token; }
        else if (m.t === "snapshot") { this.snaps++; this.lastSnapTick = m.tick; }
        else if (m.t === "paused") this.paused.push(m);
        else if (m.t === "chat") this.chats.push(m.text);
        else if (m.t === "notice") this.notices.push(m.text);
        else if (m.t === "fx" && m.text) this.flashes.push(m.text);
        else if (m.t === "floor_init") this.floorInits++;
      });
      this.ws.on("close", (c) => { this.closed = c; });
      this.ws.on("error", reject);
      this.ws.on("open", () => {
        this.send({ t: "join", roomCode: this.room, name: this.name, character: CHAR, token: token || undefined });
        const t = setInterval(() => { if (this.id) { clearInterval(t); resolve(); } }, 20);
        setTimeout(() => { clearInterval(t); reject(new Error("join timeout")); }, 4000);
      });
    });
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
  idle() { this.send({ t: "input", seq: ++this.seq, dt: 0.05, move: [0, 0], yaw: 0, pitch: 0, headlamp: true, crouch: false, sprint: false }); }
  get on(): boolean | undefined { return this.paused.at(-1)?.on; }
  get lastPaused() { return this.paused.at(-1); }
}

const api = async (room: string, cmd: string, params: Record<string, string | number> = {}): Promise<Json> =>
  (await fetch(`${HTTP}/__test/${cmd}?${new URLSearchParams({ room, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) })}`)).json();

async function startServer() {
  server = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname,
    env: { ...process.env, PORT: String(PORT), ...testEnv(), STRATUM_PAUSE_GAP_MS: String(T_GAP), STRATUM_PAUSE_AUTO_MS: String(T_AUTO), STRATUM_PAUSE_CD_MS: String(T_CD), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-pause-")) },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");
}

async function coop() {
  const R = "PAUSECO";
  const a = new Bot("Alice", R), b = new Bot("Bob", R), c = new Bot("Cara", R);
  const stray = new Bot("Stray", R);
  await a.connect(); await b.connect(); await c.connect();
  // a socket that never joined cannot pause the room (non-member)
  const raw = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  await new Promise((r) => raw.on("open", r));
  raw.send(JSON.stringify({ t: "pause", on: true }));
  a.send({ t: "start" });
  await waitFor(() => a.snaps > 2 && b.snaps > 2 && c.snaps > 2, 5000, "snapshots");
  raw.close();
  const keep = setInterval(() => { for (const x of [a, b, c]) if (x.ws.readyState === 1) x.idle(); }, 50);
  check(a.on === undefined, "a socket that never joined cannot pause the room");
  // a hunter near the squad so there is something that moves and a lamp / lucidity / collapse that drain
  await api(R, "jump", { floor: 2 }); await sleep(600); // floor 1 holds hostiles dormant for new accounts (grace window)
  const info0 = await api(R, "info");
  await api(R, "enemies", { clear: 1 });
  const me = info0.players[0];
  for (const dz of [0.5, 3, -3]) await api(R, "spawnshared", { arch: "static_husk", x: me.x + 2.5, z: me.z + dz });
  await sleep(300);
  const e1 = await api(R, "enemies"), e2 = await (async () => { await sleep(1500); return api(R, "enemies"); })();
  const moved = e1.length > 0 && e1.some((x: Json, i: number) => Math.hypot(x.x - e2[i].x, x.z - e2[i].z) > 0.01);
  if (!moved) console.log(JSON.stringify([e1, e2, me]));
  check(moved, "(control) the enemy moves while the room runs");
  await api(R, "verify", { player: a.id });
  await api(R, "hp", { player: c.id, value: 100 });

  // ── Alice pauses: everyone is told, the world stops ──
  a.send({ t: "pause", on: true });
  await waitFor(() => a.on === true && b.on === true && c.on === true, 2000, "paused broadcast to all three");
  check(b.lastPaused!.by === "Alice" && b.lastPaused!.byId === a.id && b.lastPaused!.left === 2 && b.lastPaused!.until > 0 && b.lastPaused!.until <= T_AUTO, "broadcast names the pauser, pauses left and the auto-resume time");
  await sleep(150);
  const s0 = { a: a.snaps, b: b.snaps, c: c.snaps };
  const i0 = await api(R, "info"), en0 = await api(R, "enemies");
  b.idle(); b.send({ t: "input", seq: ++b.seq, dt: 0.05, move: [0, -1], yaw: 0, pitch: 0, headlamp: true, crouch: false, sprint: true });
  b.send({ t: "action", kind: "ping", slot: 0, dir: [0, 0, -1] }); b.send({ t: "drop", slot: 0 }); b.send({ t: "hotbar", slot: 2 });
  c.send({ t: "chat", text: "still here" });
  await waitFor(() => a.chats.includes("still here") && b.chats.includes("still here"), 2000, "chat is delivered while frozen");
  await sleep(900); // ~18 ticks' worth of wall time (with the auto-resume still far away)
  const i1 = await api(R, "info"), en1 = await api(R, "enemies");
  check(i1.paused === true && i1.tick === i0.tick, `tick counter frozen (${i0.tick} -> ${i1.tick})`);
  check(i1.collapseMsLeft === i0.collapseMsLeft, "collapse timer / floor time frozen");
  check(JSON.stringify(en1) === JSON.stringify(en0) && en0.length > 0, "enemy positions and hp frozen");
  check(JSON.stringify(i1.players) === JSON.stringify(i0.players), "players frozen: positions, hp, lamp battery, lucidity, bleed-out, clasp ring (queued sprint input did not move Bob)");
  check(i1.players.find((p: Json) => p.id === a.id).verifiedLeft === i0.players.find((p: Json) => p.id === a.id).verifiedLeft && i0.players.find((p: Json) => p.id === a.id).verifiedLeft > 59_000, "wall-clock deadline (clasp ring) did not burn while paused");
  check(a.snaps === s0.a && b.snaps === s0.b && c.snaps === s0.c, "no snapshots sent while frozen (nothing to reveal)");
  check(!b.flashes.some((f) => f.startsWith("ping:")), "pings are ignored while frozen");

  // ── Bob (not the pauser) resumes: countdown with the world still frozen, then it runs ──
  b.send({ t: "pause", on: false });
  await waitFor(() => a.lastPaused?.cd !== undefined, 1500, "countdown broadcast");
  check(a.lastPaused!.on === true && a.lastPaused!.cd! > 0 && a.lastPaused!.cd! <= T_CD, "any player can resume; countdown starts with the world still paused");
  const iCd = await api(R, "info"); check(iCd.tick === i0.tick, "frozen during the countdown");
  await waitFor(() => a.on === false && b.on === false && c.on === false, 2500, "resume broadcast");
  await waitFor(() => a.snaps > s0.a + 1, 2000, "snapshots flow again");
  const i2 = await api(R, "info");
  check(i2.tick > i0.tick && i2.collapseMsLeft < i0.collapseMsLeft, "simulation continues from where it stopped");
  check(i2.tick - i0.tick < 40, `no catch-up burst after the pause (${i2.tick - i0.tick} ticks)`);
  check(i2.players.find((p: Json) => p.id === a.id).verifiedLeft > 58_000, "clasp ring still has ~its full time after the pause");

  // ── limits (spawned server uses a 1.2 s gap) ──
  a.send({ t: "pause", on: true }); await sleep(100);
  check(a.notices.some((n) => /again in/.test(n)), "pausing again inside the spacing window is refused with a notice");
  await sleep(T_GAP);
  a.send({ t: "pause", on: true });
  await waitFor(() => a.lastPaused!.on === true && a.lastPaused!.left === 1, 2000, "2nd pause");
  a.send({ t: "pause", on: false }); await waitFor(() => a.on === false, 2500, "resume 2");
  await sleep(T_GAP + 100); a.send({ t: "pause", on: true });
  await waitFor(() => a.lastPaused!.on === true && a.lastPaused!.left === 0, 2000, "3rd pause");
  a.send({ t: "pause", on: false }); await waitFor(() => a.on === false, 2500, "resume 3");
  await sleep(T_GAP + 100); a.send({ t: "pause", on: true }); await sleep(250);
  check(a.on === false && a.notices.some((n) => /limit/.test(n)), "4th pause on one floor refused (3 per player per floor)");
  c.send({ t: "pause", on: true }); await waitFor(() => c.on === true && c.lastPaused!.byId === c.id, 2000, "Cara can still pause (limits are per player)");
  c.send({ t: "pause", on: false }); await waitFor(() => c.on === false, 2500, "resume (Cara)");
  await api(R, "jump", { floor: 3 }); await sleep(600);
  await sleep(T_GAP);
  a.send({ t: "pause", on: true }); await waitFor(() => a.on === true && a.lastPaused!.left === 2, 2000, "new floor: budget reset");

  // ── a downed / dead player cannot pause, but can resume ──
  b.send({ t: "pause", on: false }); await waitFor(() => b.on === false, 2500, "resume after floor change");
  await api(R, "hp", { player: c.id, value: 0 }); await sleep(250);
  const st = (await api(R, "info")).players.find((p: Json) => p.id === c.id).state;
  check(st !== "alive", "(setup) Cara is down/dead: " + st);
  c.send({ t: "pause", on: true }); await sleep(250);
  check(b.on === false && c.notices.some((n) => /can't pause/.test(n)), "downed / dead player cannot pause");
  await sleep(T_GAP);
  b.send({ t: "pause", on: true }); await waitFor(() => c.on === true, 2000, "Bob pauses");
  c.send({ t: "pause", on: false }); await waitFor(() => a.lastPaused?.cd !== undefined && c.on === false || b.on === false, 2500, "a downed player can resume the room");

  // ── pauser disconnect auto-resumes ──
  await sleep(T_GAP + 200);
  b.send({ t: "pause", on: true }); await waitFor(() => a.on === true && a.lastPaused!.byId === b.id, 2000, "Bob pauses (2nd)");
  b.ws.close(); // dropped connection
  await waitFor(() => a.on === false, 2500, "pauser disconnect releases the room");
  check((await api(R, "info")).paused === false, "room running again after the pauser dropped");
  await b.connect(b.token); // reconnect inside the grace (token)

  // ── reconnect while frozen gets the pause state and a frozen snapshot ──
  await sleep(T_GAP + 200);
  a.send({ t: "pause", on: true }); await waitFor(() => a.on === true && b.on === true, 2000, "paused again");
  const aTok = c.token; c.ws.close(); await sleep(150);
  const c2 = new Bot("Cara", R); await c2.connect(aTok);
  await waitFor(() => c2.on === true && c2.snaps >= 1, 2000, "reconnecting player is told the room is paused and gets a snapshot");
  check(c2.lastPaused!.by === "Alice", "reconnect: overlay data included");
  // auto-resume after 120 s (here 3 s)
  const tAuto = Date.now();
  await waitFor(() => a.on === false, T_AUTO + 2500, "auto-resume");
  check(Date.now() - tAuto >= T_AUTO - 1300 && a.paused.some((m) => m.on && m.cd !== undefined), "auto-resume after the pause timeout, via the countdown");
  clearInterval(keep);
  for (const x of [a, b, c2, stray]) { try { x.ws?.close(); } catch { /* ignore */ } }
}

async function solo() {
  const R = "PAUSESOLO";
  const s = new Bot("Solo", R); await s.connect();
  s.send({ t: "start" });
  await waitFor(() => s.snaps > 2, 5000, "solo snapshots");
  const keep = setInterval(() => s.idle(), 50);
  for (let i = 0; i < 5; i++) {
    s.send({ t: "pause", on: true });
    await waitFor(() => s.on === true, 1500, `solo pause #${i + 1}`);
    s.send({ t: "pause", on: false });
    await waitFor(() => s.on === false, 2500, `solo resume #${i + 1}`);
    await sleep(160);
  }
  check(true, "solo: 5 pauses in a row (no co-op limits)");
  s.send({ t: "pause", on: true }); await waitFor(() => s.on === true, 1500, "solo pause");
  await sleep(100);
  const i0 = await api(R, "info");
  await sleep(T_AUTO + T_CD + 800);
  const i1 = await api(R, "info");
  check(i1.paused === true && s.on === true && i1.tick === i0.tick && i1.collapseMsLeft === i0.collapseMsLeft, "solo pause really freezes the server and never auto-resumes");
  s.send({ t: "pause", on: false });
  await waitFor(() => s.on === false, 2500, "solo resume");
  await sleep(300);
  check((await api(R, "info")).tick > i0.tick, "solo simulation continues after the resume");
  clearInterval(keep); s.ws.close();
}

async function main() {
  unit();
  await startServer();
  await coop();
  await solo();
  console.log("pause: all checks passed");
  server?.kill(); process.exit(0);
}
main().catch((e) => fail(String(e?.stack ?? e)));
