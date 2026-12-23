import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Gameplay-flow integration test: plays full loops through the real WebSocket protocol (STRATUM_TEST=1 hooks only to place the
 * player / clear enemies, never to complete an objective): fuses -> panel -> exit/elevator -> Dread Card draft -> next floor, floors 1..12,
 * bank + extract; an endless run well past floor 12; a two-player squad (draft by vote, downed partner left behind, host leaves).
 *   npx tsx server/test/flow.ts [solo|endless|squad]   (default: squad + endless)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import { ItemMirror, type CharacterConfig, type ClientMsg, type ServerMsg } from "@stratum/shared";

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PORT = 21000 + Math.floor(Math.random() * 900);
const HTTP = `http://127.0.0.1:${PORT}`;
const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
let server: ChildProcess | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const fail = (msg: string) => { fails++; console.error("  FAIL " + msg); };
const check = (cond: unknown, msg: string) => { if (!cond) fail(msg); else console.log("  ok  " + msg); };
const bail = (msg: string): never => { console.error("FATAL: " + msg); server?.kill("SIGKILL"); process.exit(1); };

class Bot {
  ws!: WebSocket; id = ""; seq = 0; yaw = 0; timer: NodeJS.Timeout | null = null;
  mirror = new ItemMirror(); snap: Snap | null = null; msgs: ServerMsg[] = [];
  floorInit: Extract<ServerMsg, { t: "floor_init" }> | null = null; floorState: Extract<ServerMsg, { t: "floor_state" }> | null = null;
  offer: Extract<ServerMsg, { t: "cards_offer" }> | null = null; runEnd: Extract<ServerMsg, { t: "run_end" }> | null = null;
  token = ""; constructor(readonly room: string, readonly name = "Tester", readonly resumeToken = "") {}
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on("message", (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg;
        this.msgs.push(m); if (this.msgs.length > 400) this.msgs.splice(0, 200);
        if (m.t === "joined") { this.id = m.id; this.token = m.token; }
        else if (m.t === "floor_init") { this.floorInit = m; this.mirror.reset(); this.offer = null; }
        else if (m.t === "floor_state") this.floorState = m;
        else if (m.t === "cards_offer") this.offer = m.picked ? null : m;
        // depth C1: the run bots always take the safe shaft (the vote itself is covered in shaftVote.ts / progression.ts)
        else if (m.t === "shaft_offer") { if (!m.picked && !m.votes?.[this.id]) this.send({ t: "shaft_vote", id: "safe" }); }
        else if (m.t === "run_end") this.runEnd = m;
        else if (m.t === "snapshot") { m.items = this.mirror.apply(m); this.snap = m; }
      });
      this.ws.on("error", reject);
      this.ws.on("open", () => {
        this.send({ t: "join", roomCode: this.room, name: this.name, character: CHAR, token: this.resumeToken || undefined });
        const t = setInterval(() => { if (this.id) { clearInterval(t); resolve(); } }, 20);
        setTimeout(() => { clearInterval(t); reject(new Error("join timeout")); }, 4000);
      });
      this.timer = setInterval(() => { if (this.ws.readyState === 1) this.send({ t: "input", seq: ++this.seq, dt: 0.05, move: [0, 0], yaw: this.yaw, pitch: 0, headlamp: true, crouch: false, sprint: false }); }, 50);
    });
  }
  send(m: ClientMsg) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { if (this.timer) clearInterval(this.timer); this.ws.close(); }
}

const api = async (room: string, cmd: string, params: Record<string, string | number> = {}): Promise<Json> =>
  (await fetch(`${HTTP}/__test/${cmd}?${new URLSearchParams({ room, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) })}`)).json();
async function waitFor(cond: () => boolean | Promise<boolean>, ms: number, what: string): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await cond()) return true; await sleep(25); }
  fail("timeout waiting for " + what); if (!/draft or next/.test(what)) bail("cascade stop: " + what); return false;
}

/** Complete the floor's objective with real interactions, teleporting between the spots. Returns the exit prompt seen. */
async function clearObjective(room: string, bots: Bot[], note: (s: string) => void): Promise<void> {
  const lead = bots[0]!;
  const tp = (b: Bot, x: number, z: number, yaw = 0) => api(room, "teleport", { player: b.id, x, z, yaw });
  const press = async (b: Bot) => { b.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(160); };
  const heal = async () => { for (const b of bots) { await api(room, "hp", { player: b.id, value: 100 }); await api(room, "lucidity", { player: b.id, value: 100, pin: 1 }); } await api(room, "enemies", { clear: 1 }); };
  await heal();
  const w = await api(room, "world");
  // 1. fuses
  for (const q of w.quest.filter((i: Json) => i.kind === "fuse")) {
    await tp(lead, q.x, q.z + 0.6); await sleep(120);
    for (let i = 0; i < 4 && (await api(room, "world")).quest.some((x: Json) => x.id === q.id); i++) await press(lead);
  }
  // 2. keys (door rooms may hold fuses; not needed for the objective but exercise)
  for (const q of w.quest.filter((i: Json) => i.kind === "key")) { await tp(lead, q.x, q.z + 0.6); await sleep(120); await press(lead); }
  // 3. panel
  if (w.panel) {
    await heal();
    for (let i = 0; i < w.fusesNeeded + 4; i++) { await tp(lead, w.panel.x, w.panel.z + 1.2); await sleep(120); await press(lead); }
    if (w.job === "generator") { await api(room, "gen", { left: 10 }); await sleep(900); } // the hold itself is covered in jobs.ts
  }
  const w2 = await api(room, "world");
  if (!w2.powered) note(`NOT POWERED after objective: fuses held ${w2.fusesHeld} inserted ${w2.fusesInserted}/${w2.fusesNeeded}; quest left ${JSON.stringify(w2.quest)}`);
}

async function main() {
  server = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-flow-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");
  const modes = process.argv[2] ? [process.argv[2]] : ["squad", "endless"]; // "solo" = the full floors 1-12 campaign loop (slow, ~2 min)
  for (const mode of modes) {

  if (mode === "solo" || mode === "endless") {
    const room = "FLOW" + mode.toUpperCase();
    const a = new Bot(room); await a.connect();
    a.send({ t: "start", mode: mode === "endless" ? "endless" : "normal" });
    await waitFor(() => !!a.snap && !!a.floorInit, 4000, "run start");
    const last = mode === "endless" ? 16 : 12;
    let startAt = 1;
    if (mode === "endless") { await api(room, "jump", { floor: 10 }); startAt = 10; }
    for (let floor = startAt; floor <= last; floor++) {
      await waitFor(() => a.floorInit?.floor === floor && !!a.snap, 5000, `floor ${floor} init`);
      await sleep(150);
      const fi = a.floorInit!;
      const info = await api(room, "info");
      console.log(`-- floor ${floor} biome=${fi.biome} theme=${fi.theme} elevator=${fi.hasElevator} breaker=${fi.breaker} final=${fi.final} collapse=${Math.round(fi.collapseTotalMs / 1000)}s enemies=${info.enemies}`);
      const notes: string[] = [];
      await clearObjective(room, [a], (s) => notes.push(s));
      for (const n of notes) fail(`floor ${floor}: ${n}`);
      const ex = (await api(room, "info")).exit as [number, number];
      await api(room, "teleport", { player: a.id, x: ex[0], z: ex[1], yaw: 0 }); await sleep(250);
      const prompt = a.snap?.self.prompt ?? "";
      console.log(`   exit prompt: "${prompt}"`);
      a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
      await sleep(250);
      if (fi.hasElevator) {
        // surge delay?
        for (let i = 0; i < 70 && !(await api(room, "info")).elevatorOpen; i++) { a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(200); }
        check((await api(room, "info")).elevatorOpen, `floor ${floor}: freight elevator opens after the breaker`);
        if (floor === last && mode === "solo") { await api(room, "give", { player: a.id, item: "gold_watch", count: 2 }).catch(() => 0); a.send({ t: "elevator", choice: "extract" }); break; }
        if (floor === last && mode === "endless") { a.send({ t: "elevator", choice: "extract" }); break; } // (a push first would arm the per-player 200 ms elevator gate and swallow this)
        a.send({ t: "elevator", choice: "push" });
      }
      const ok = await waitFor(() => !!a.offer || a.floorInit?.floor === floor + 1, 3000, `floor ${floor}: draft or next floor`);
      if (ok && a.offer) { a.send({ t: "card_vote", id: a.offer.offers[0]!.id }); }
      await waitFor(() => a.floorInit?.floor === floor + 1, 4000, `floor ${floor + 1} reached`);
    }
    await waitFor(() => !!a.runEnd, 4000, "run_end");
    console.log("run_end", JSON.stringify({ reason: a.runEnd?.reason, floor: a.runEnd?.floor, earned: a.runEnd?.earned, banked: a.runEnd?.banked }));
    a.close();
  }
  if (mode === "squad") {
    const room = "FLOWDUO";
    const a = new Bot(room, "Alpha"); await a.connect();
    const b = new Bot(room, "Bravo"); await b.connect();
    const lobby = () => a.msgs.filter((m) => m.t === "lobby").pop() as Extract<ServerMsg, { t: "lobby" }> | undefined;
    check(lobby()?.players.length === 2, "two miners in the lobby");
    b.send({ t: "start", mode: "normal" }); await sleep(300);
    check(!a.floorInit, "a non-host cannot start the run");
    a.send({ t: "start", mode: "normal" });
    await waitFor(() => !!a.floorInit && !!b.floorInit && !!a.snap && !!b.snap, 4000, "squad run start");
    await clearObjective(room, [a, b], (s) => fail("floor 1: " + s));
    // draft: only the host votes; the squad must not wait forever (deadline), and the vote resolves to a card
    let ex = (await api(room, "info")).exit as [number, number];
    await api(room, "teleport", { player: a.id, x: ex[0], z: ex[1] }); await api(room, "teleport", { player: b.id, x: ex[0] + 1, z: ex[1] });
    await sleep(200);
    a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
    check(a.snap?.self.prompt?.startsWith("Descend") === true, `at the exit with a partner nearby the prompt is the descent, not a handshake ("${a.snap?.self.prompt}")`);
    // a squad-dragging descent needs a confirming second press, and the partner is warned
    await sleep(600);
    const pend = () => b.msgs.filter((m) => m.t === "leave_pending").pop() as Extract<ServerMsg, { t: "leave_pending" }> | undefined;
    check(!a.offer && pend()?.ms === 6000 && pend()?.kind === "descend" && pend()?.by === "Alpha", `first lift press only warns the squad (${JSON.stringify(pend())})`);
    a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
    await waitFor(() => !!a.offer && !!b.offer, 3000, "card draft offered to both miners");
    check(pend()?.ms === 0, "the warning clears once the descent is confirmed");
    // the collapse timer holds still during the 20 s card draft
    const c0 = (await api(room, "info")).collapseMsLeft; await sleep(1200);
    check(Math.abs((await api(room, "info")).collapseMsLeft - c0) < 1, "collapse timer is paused while the card draft is open");
    a.send({ t: "card_vote", id: a.offer!.offers[0]!.id });
    await sleep(500);
    check(a.floorInit?.floor === 1, "the draft waits for the partner's vote (or the deadline)");
    b.send({ t: "card_vote", id: b.offer!.offers[0]!.id });
    await waitFor(() => a.floorInit?.floor === 2 && b.floorInit?.floor === 2, 3000, "both miners reach floor 2 after both voted");
    // floor 2: partner goes down far from the exit; the lift/elevator push must not strand or kill them
    await sleep(200);
    await clearObjective(room, [a, b], (s) => fail("floor 2: " + s));
    await api(room, "hp", { player: b.id, value: 0 });
    await waitFor(() => b.snap?.self.state === "down", 2000, "partner goes down");
    check(a.snap?.players.find((p) => p.id === b.id)?.state === "down", "the survivor sees the partner as down");
    ex = (await api(room, "info")).exit as [number, number];
    await api(room, "teleport", { player: a.id, x: ex[0], z: ex[1] }); await sleep(200);
    for (let i = 0; i < 70 && !(await api(room, "info")).elevatorOpen; i++) { a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(200); }
    a.send({ t: "elevator", choice: "push" });
    await sleep(200);
    check(!a.offer && b.msgs.some((m) => m.t === "leave_pending" && m.kind === "push" && m.ms > 0 && m.away.includes("Bravo")), "PUSH with a squad only arms a warning that names who is left outside");
    await sleep(500);
    a.send({ t: "elevator", choice: "push" });
    await waitFor(() => !!a.offer, 3000, "draft after push");
    a.send({ t: "card_vote", id: a.offer!.offers[0]!.id });
    await sleep(300);
    // downed partner cannot vote? (they may; either way the 20 s deadline resolves it)
    b.send({ t: "card_vote", id: b.offer?.offers[0]?.id ?? "" });
    await waitFor(() => a.floorInit?.floor === 3, 25000, "floor 3 reached with a downed partner");
    await sleep(300);
    check(b.snap?.self.state === "alive" && (b.snap?.self.hp ?? 0) > 0, `the downed partner is back on their feet on the next floor (hp ${b.snap?.self.hp})`);
    // host leaves mid-run: the room keeps running, the partner is not trapped
    a.ws.close(4001); await sleep(400);
    check(b.snap !== null && (b.snap?.tick ?? 0) > 0, "run continues for the partner after the host drops");
    const info = await api(room, "info");
    check(info.players.length === 1, "a deliberate leave frees the slot at once");
    a.timer && clearInterval(a.timer);
    // the host leaves for good (4001 = deliberate leave): their slot frees at once and the host role moves on
    // partner alone dies -> wipe -> recap -> hub -> a second run starts cleanly
    await api(room, "hp", { player: b.id, value: 0 });
    await waitFor(() => !!b.runEnd, 42000, "wipe run_end for the remaining miner");
    check(b.runEnd?.reason === "wipe", "wipe when every connected miner is down");
    b.send({ t: "return_hub" }); await sleep(300);
    const lb = b.msgs.filter((m) => m.t === "lobby").pop() as Extract<ServerMsg, { t: "lobby" }>;
    check(lb.phase === "hub", "return_hub puts the room back in the hub");
    check(lb.hostId === b.id || lb.players.some((p) => p.id === lb.hostId), "the room still has a valid host after the old host left");
    (b as Json).floorInit = null; b.runEnd = null;
    b.send({ t: "start", mode: "normal" });
    await waitFor(() => b.floorInit?.floor === 1 && !!b.snap, 4000, "second run starts on floor 1");
    await sleep(200);
        check((((b as Json).floorInit?.cards as string[] | undefined) ?? []).length === 0 && b.snap!.self.banked === 0 && b.snap!.self.state === "alive", "second run starts clean (no cards, nothing banked, alive)");
    // a dropped connection mid-run: the same token gets the same miner back, with a fresh floor_init and live snapshots (no new slot)
    const idBefore = b.id; b.ws.close(); await sleep(300);
    const b2 = new Bot(room, "Bravo", b.token); await b2.connect();
    await waitFor(() => !!b2.floorInit && !!b2.snap, 3000, "reconnect gets floor_init + snapshot");
    check(b2.id === idBefore && b2.floorInit?.floor === 1 && b2.snap?.self.state === "alive", "reconnect by token restores the same miner mid-run");
    check((await api(room, "info")).players.length === 1, "reconnect did not take a second slot");
    b.close(); b2.close();
  }
  }
  server.kill("SIGKILL");
  console.log(fails ? `${fails} FAILURES` : "flow ok");
  process.exit(fails ? 1 : 0);
}
main().catch((e) => bail(String(e?.stack ?? e)));
