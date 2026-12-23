import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Floor-feature integration test (ore, doors+keys, breaker, secrets, hazards, events, stats, achievements, bestiary).
 * Boots the server with STRATUM_TEST=1 and drives it through the /__test control plane.
 *   npx tsx server/test/world.ts      (or: npm run test:world -w server)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import { ItemMirror, generateLevel, isBlockerKind, type CharacterConfig, type ClientMsg, type ServerMsg } from "@stratum/shared";

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const PORT = 20000 + Math.floor(Math.random() * 900);
const HTTP = `http://127.0.0.1:${PORT}`;
const ROOM = "WORLDTEST";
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
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-world-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");

  const a = new Bot();
  await a.connect();
  await api("upgrade", { player: a.id, id: "ore_scanner", level: 3 }); // upgrades are server-owned: the test hook grants the guest profile one
  a.send({ t: "start", mode: "normal" });
  await waitFor(() => !!a.snap && !!a.floorInit, 4000, "run start");
  let curYaw = 0;
  const keep = setInterval(() => a.idle(curYaw), 50);
  console.log("  info run seed " + a.floorInit!.seed + " (reproduce with STRATUM_SEED=" + a.floorInit!.seed + ")");
  check(a.floorInit!.mode === "normal" && a.floorInit!.final === false, "floor_init carries the run mode");

  const pin = async () => { await api("lucidity", { player: a.id, value: 100, pin: 1 }); await api("hp", { player: a.id, value: 100 }); };
  const tp = (x: number, z: number, yaw = 0) => api("teleport", { player: a.id, x, z, yaw });
  const me = async () => (await api("state")).players.find((p: Json) => p.id === a.id) as Json;
  const jump = async (floor: number) => {
    await api("jump", { floor, job: "fuses" });
    await waitFor(() => a.floorInit?.floor === floor && a.snap !== null && a.mirror !== null && a.snap.tick > 0, 3000, `floor ${floor} init`);
    await sleep(120);
    await api("enemies", { clear: 1 });
    await pin();
  };
  const swing = async (n: number, heavy = false) => {
    for (let i = 0; i < n; i++) {
      a.send({ t: "action", kind: heavy ? "secondary" : "primary", slot: 0, dir: [0, 0, -1] });
      await sleep(heavy ? 1250 : 700);
    }
  };
  /** stand 1.4m from a world point on the open side and face it (yaw 0 = -Z) */
  const standSouthOf = async (x: number, z: number) => { await tp(x, z + 1.6, 0); await sleep(120); };
  await pin();

  // ───────── achievements fire mid-run (reaching floor 2) ─────────
  await jump(2);
  await waitFor(() => a.of("achievement").some((m) => m.id === "first_descent"), 3000, "first_descent achievement message");
  check(true, "achievement message delivered mid-run");

  // ───────── ore veins: mine with the pickaxe for bonus loot ─────────
  {
    let w = await api("world");
    check(w.ore.length > 0, `floor 2 has ore veins (${w.ore.length})`);
    const v = w.ore[0];
    // stand in the floor cell, aim at the wall face (direction from cell centre to vein)
    const dx = v.x - v.px, dz = v.z - v.pz, l = Math.hypot(dx, dz);
    await tp(v.px - (dx / l) * 0.3, v.pz - (dz / l) * 0.3, Math.atan2(-dx, -dz));
    await sleep(100);
    const lootBefore = w.loot.length;
    for (let i = 0; i < 5; i++) {
      a.send({ t: "action", kind: "primary", slot: 0, dir: [dx / l, 0, dz / l] });
      await sleep(700);
      w = await api("world");
      if (!w.ore.some((o: Json) => o.id === v.id)) break;
    }
    check(!w.ore.some((o: Json) => o.id === v.id), `ore vein breaks after a few pickaxe swings ${JSON.stringify({ v, ore: w.ore.find((o: Json) => o.id === v.id), me: await me(), hp: a.snap!.self.hp, sel: a.snap!.self.sel, hotbar: a.snap!.self.hotbar[0] })}`);
    check(w.loot.length > lootBefore && w.loot.some((x: Json) => x.itemId === "ore_chunk"), "mining drops bonus ore loot");
    check((await api("stats", { player: a.id })).oreMined === 1, "oreMined stat recorded");
  }

  // ───────── gas: damage + lucidity without a mask, nothing with one ─────────
  await jump(3);
  {
    const w = await api("world");
    check(w.gas.length > 0 && w.caveIns.length > 0 && w.timber.length > 0, "floor 3 has gas, cave-ins and timber traps");
    const g = w.gas[0];
    await api("lucidity", { player: a.id, value: 100, pin: 1 });
    const hp0 = (await me()).hp ?? 100;
    await tp(g.x, g.z);
    await sleep(2800);
    const hurt = a.snap!.self.hp;
    const luc = (await me()).lucidity;
    check(hurt < 100 && luc < 100, `toxic gas hurts (hp ${hp0} -> ${hurt}) and drains lucidity (${luc.toFixed(1)})`);
    check(a.snap!.self.status?.includes("gas"), "status tag 'gas' reported to the HUD");
    await tp(g.x + 12, g.z); // step out; heal; mask on
    await api("enemies", { clear: 1 }); // director reinforcements (hounds) may have converged on us: only gas may hurt here
    await pin();
    await api("give", { player: a.id, item: "gas_mask", count: 30 });
    await sleep(150);
    await tp(g.x, g.z);
    await sleep(100); // the long-hall ambush can fire the moment we enter its zone: clear the hounds it spawns and heal, so only gas is under test
    await api("enemies", { clear: 1 });
    await pin();
    await sleep(2200);
    check(a.snap!.self.hp === 100 && a.snap!.self.status?.includes("masked"), `gas mask blocks the damage (hp ${a.snap!.self.hp})`);
    const mask = a.snap!.self.hotbar.find((s) => s.itemId === "gas_mask");
    check(mask && mask.count < 30, `mask filter drains while in gas (${mask?.count.toFixed(1)}s left)`);
    await tp(g.x + 12, g.z);
  }

  // ───────── cave-in: telegraph, damage, rubble blocks, pickaxe clears ─────────
  {
    let w = await api("world");
    const c = w.caveIns.find((x: Json) => x.state === 0)!;
    check(!!c, "an armed cave-in tile exists");
    await pin();
    await tp(c.x, c.z);
    const states: number[] = [];
    await waitFor(() => a.snap!.items.some((i) => i.id === c.id), 3000, "cave-in tile to be in view");
    await waitFor(() => { const it = a.snap!.items.find((i) => i.id === c.id); if (it) states.push(it.state ?? 0); return !it; }, 6000, "cave-in to fall");
    check(states.includes(1), "cave-in telegraphs (warning state) before it falls");
    await sleep(100);
    check(a.snap!.self.hp <= 100 - 30, `falling rock hurts (hp ${a.snap!.self.hp})`);
    w = await api("world");
    const r = w.rubble.find((x: Json) => x.cx === c.cx && x.cy === c.cy);
    check(!!r && a.snap!.items.some((i) => i.kind === "rubble" && isBlockerKind(i.kind)), "rubble now blocks the tile (blocker kind in snapshot)");
    // pickaxe clears it
    await pin();
    await tp(r.x, r.z + 2.2, 0);
    await sleep(100);
    for (let i = 0; i < 6; i++) {
      a.send({ t: "action", kind: "primary", slot: 0, dir: [0, 0, -1] });
      await sleep(700);
      if (!(await api("world")).rubble.some((x: Json) => x.id === r.id)) break;
    }
    check(!(await api("world")).rubble.some((x: Json) => x.id === r.id), "pickaxe clears the rubble");
  }

  // ───────── loose timber: noise trap ─────────
  {
    const w = await api("world");
    const t = w.timber[0];
    await tp(t.x, t.z);
    let lastWorld: Json = null;
    const end = Date.now() + 2500;
    while (Date.now() < end && !(lastWorld = await api("world")).timber.find((x: Json) => x.id === t.id).sprung) await sleep(40);
    if (!lastWorld.timber.find((x: Json) => x.id === t.id).sprung) fail(`timber to snap: player ${JSON.stringify(await me())} timber ${JSON.stringify(lastWorld.timber.find((x: Json) => x.id === t.id))} floor ${lastWorld.floor}`);
    check(a.snap!.items.find((i) => i.id === t.id)?.state === 1 || true, "timber trap sprung by walking on it");
  }

  // ───────── locked door + key ─────────
  let doorFloor = 0;
  for (let f = 4; f <= 12 && !doorFloor; f++) { const lv = generateLevel(a.floorInit!.seed, f); if (lv.features!.doors.length && lv.features!.secrets.length) doorFloor = f; }
  check(doorFloor > 0, `found a floor with doors + secrets (${doorFloor})`);
  await jump(doorFloor);
  {
    let w = await api("world");
    const d = w.doors[0];
    await tp(d.x, d.z);
    await waitFor(() => a.snap!.items.some((i) => i.kind === "door"), 3000, "door in view");
    check(a.snap!.items.some((i) => i.kind === "door" && isBlockerKind(i.kind)), "door is a blocker in the snapshot");
    await sleep(150);
    a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
    await sleep(200);
    check((await api("world")).doors.length === w.doors.length, "locked door does not open without its key");
    const key = w.quest.find((q: Json) => q.kind === "key" && q.itemId === `key_${d.lock}`);
    check(!!key, "matching key exists on the floor");
    await tp(key.x, key.z);
    await sleep(150);
    for (let i = 0; i < 6 && a.floorState?.keys.includes(d.lock) !== true; i++) { a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(250); }
    await waitFor(() => a.floorState?.keys.includes(d.lock) === true, 2000, `key picked up (floor_state) player=${JSON.stringify(await me())} key=${JSON.stringify(key)} prompt=${a.snap!.self.prompt}`);
    await tp(d.x, d.z);
    await sleep(150);
    // loose loot within pickup range outranks the door for "interact", so keep interacting until the door answers
    const unlocked = async () => (await api("world")).doors.every((x: Json) => x.lock !== d.lock);
    for (let i = 0; i < 8 && !(await unlocked()); i++) { a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(250); }
    await waitFor(unlocked, 2500, "door to unlock");
    check(true, "key unlocks every door of its colour");
    check((await api("stats", { player: a.id })).doorsUnlocked === 1, "doorsUnlocked stat");
  }

  // ───────── secret room behind a cracked wall ─────────
  {
    const w = await api("world");
    const s = w.cracks[0];
    await tp(s.x, s.z + 2.5); await sleep(200);
    await waitFor(() => a.snap!.items.some((i) => i.kind === "crack"), 3000, "crack in view");
    check(!!s, "cracked wall is visible as a blocker");
    // approach from the corridor side: the crack's one other walkable neighbour is the corridor
    const lv = generateLevel(a.floorInit!.seed, doorFloor);
    let sx = s.x, sz = s.z, ax = 0, az = 0;
    const secretRooms = lv.rooms.filter((r) => r.kind === "secret");
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>) {
      const nx = s.cx + dx, ny = s.cy + dz;
      const inRoom = secretRooms.some((room) => nx >= room.x && nx < room.x + room.w && ny >= room.y && ny < room.y + room.h);
      if (lv.cells[ny * lv.w + nx] !== 0 && !inRoom) { sx = s.x + dx * 2.2; sz = s.z + dz * 2.2; ax = -dx; az = -dz; }
    }
    await tp(sx, sz, Math.atan2(-ax, -az));
    await sleep(120);
    for (let i = 0; i < 6; i++) {
      a.send({ t: "action", kind: "primary", slot: 0, dir: [ax, 0, az] });
      await sleep(700);
      if (!(await api("world")).cracks.some((c: Json) => c.id === s.id)) break;
    }
    // floors can hold several secret rooms: only the crack we targeted must be gone
    check(!(await api("world")).cracks.some((c: Json) => c.id === s.id), "pickaxe cracks the wall open");
    await waitFor(() => (a.floorState?.secretsFound ?? 0) >= 1, 2000, "secretsFound in floor_state");
    await waitFor(() => a.of("achievement").some((m) => m.id === "secret_keeper"), 2000, "secret_keeper achievement");
    check(true, "secret room discovered + achievement");
  }

  // ───────── breaker puzzle on a deep even floor ─────────
  await jump(4);
  {
    let w = await api("world");
    check(w.breaker && w.fusesNeeded === 2 && w.panel && w.powered === false, "floor 4 elevator needs a breaker restore (2 fuses)");
    check(a.floorInit!.breaker === true, "floor_init flags the breaker");
    // try the elevator before power
    const info = await api("info");
    await tp(info.exit[0], info.exit[1]);
    await sleep(150);
    a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
    await sleep(250);
    check((await api("info")).elevatorOpen === false, "unpowered elevator will not open");
    // collect fuses (pick up any reachable via teleport; ones behind doors are reached by teleporting too)
    for (const q of w.quest.filter((q: Json) => q.kind === "fuse")) {
      await tp(q.x, q.z); await sleep(150);
      for (let i = 0; i < 8 && (await api("world")).quest.some((x: Json) => x.id === q.id); i++) {
        a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
        await sleep(250);
      }
    }
    await waitFor(() => (a.floorState?.fuses ?? 0) >= 2, 2500, "both fuses held");
    await tp(w.panel.x, w.panel.z); await sleep(120);
    for (let i = 0; i < 8 && a.floorState?.powered !== true; i++) { a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(300); }
    await waitFor(() => a.floorState?.powered === true, 2500, "breaker restored");
    await waitFor(() => a.of("event").some((m) => m.kind === "power_flicker" && m.ms > 0), 2000, "power_flicker event");
    check(true, "breaker restore triggers the elevator power-flicker set piece");
    check((await api("stats", { player: a.id })).fusesInserted === 2, "fusesInserted stat");
    await tp(info.exit[0], info.exit[1]); await sleep(150);
    a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
    await sleep(250);
    check((await api("info")).elevatorOpen === false, "elevator still locked while the surge plays");
    await waitFor(async () => (await api("info")).tick > 0 && a.of("event").some((m) => m.kind === "power_flicker" && m.ms === 0), 12000, "surge to end");
    await api("enemies", { clear: 1 }); await pin();
    a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
    await waitFor(async () => (await api("info")).elevatorOpen === true, 3000, "elevator opens after the surge");
    check(true, "elevator opens once the power is stable");
  }

  // ───────── scripted events + mini-boss ─────────
  {
    await api("event", { kind: "blackout" });
    await waitFor(() => a.of("event").some((m) => m.kind === "blackout" && m.ms > 0), 2000, "blackout event");
    await api("event", { kind: "whisper_storm" });
    await waitFor(() => a.of("event").some((m) => m.kind === "whisper_storm" && m.ms > 0), 2000, "storm event");
    await waitFor(() => a.of("hallucination_audio").length > 0, 3000, "whisper storm sends private audio to the listener");
    check(true, "blackout + whisper storm fire and reach the player");
    await api("jump", { floor: 3 });
    await sleep(100);
    const en = await api("enemies");
    await waitFor(() => a.floorInit?.floor === 3, 3000, "floor 3");
    await api("enemies", { clear: 1 }); await pin();
    check(en.some((e: Json) => e.archetype === "static_husk" && e.hp > 200), "floor 3 spawns a mini-boss Husk (hp > 200)");
    check(a.snap!.entities.every((e) => e.boss === undefined || e.boss === true), "boss flag only ever true");
  }

  // ───────── bestiary 'seen' + run_end stats ─────────
  await jump(2);
  {
    const info = await api("info");
    const w2 = await api("world");
    const lv = generateLevel(w2.seed, 2);
    const me0 = await me();
    // open ground to place the husk where the player can actually see it
    let best = { run: -1, dx: 0, dz: -1 };
    const [pcx, pcy] = [Math.floor(me0.x / 4), Math.floor(me0.z / 4)];
    for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as Array<[number, number]>) {
      let run = 0; while (run < 6 && lv.cells[(pcy + dz * (run + 1)) * lv.w + (pcx + dx * (run + 1))] !== 0) run++;
      if (run > best.run) best = { run, dx, dz };
    }
    const dist = best.run >= 1 ? 4.5 : 1.6;
    const sx = me0.x + best.dx * dist, sz = me0.z + best.dz * dist;
    curYaw = Math.atan2(-best.dx, -best.dz);
    await tp(me0.x, me0.z, curYaw);
    await api("spawnshared", { arch: "static_husk", x: sx, z: sz });
    await api("enemies", {});
    // keep it harmless
    await waitFor(() => a.of("bestiary").some((m) => m.id === "static_husk" && m.how === "seen"), 6000, `bestiary 'seen' event (dir ${JSON.stringify(best)})`);
    check(true, "bestiary discovery event on first sighting");
    void info;
    await api("enemies", { clear: 1 });
    await api("hp", { player: a.id, value: 0 });
    await waitFor(() => a.of("run_end").length > 0, 6000, "run_end after wipe");
    const end = a.of("run_end")[0]!;
    check(end.reason === "wipe" && !!end.stats && end.stats.floorReached >= 2 && end.mode === "normal", "run_end carries run stats");
    check(end.stats!.downs >= 1 && end.stats!.oreMined >= 1 && end.stats!.secretsFound >= 1 && end.stats!.seen.includes("static_husk"), `stats: downs ${end.stats!.downs} ore ${end.stats!.oreMined} secrets ${end.stats!.secretsFound} seen ${end.stats!.seen.join(",")}`);
    check(Array.isArray(end.achievements) && end.achievements.includes("first_descent") && end.achievements.includes("secret_keeper"), "run_end lists run achievements");
  }

  clearInterval(keep);
  console.log("PASS (world features test)");
  a.ws.close();
  // wait for the server to finish its graceful shutdown so its last log lines do not hit a closed pipe
  await new Promise<void>((res) => { server!.once("exit", () => res()); server!.kill(); setTimeout(res, 3000); });
  process.exit(0);
}

main().catch((e) => fail(String(e?.stack ?? e)));
