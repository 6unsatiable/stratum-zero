/**
 * Regressions from the 2026-12-21 bug sweep: the join must carry the Scares setting, a kicked player cannot rejoin with a made-up
 * token, a reload mid-run gets the chalk wall and an open Dread Card draft back, and bleeding never finishes off a downed miner.
 */
import { testEnv } from "./seed.js";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";
import { DEFAULT_CHARACTER, mutatorFlagsFor, type ClientMsg, type ServerMsg } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { shaftById } from "../systems/shaft";
import { createPlayer, packCapFor, resetPlayerForRun, startingHotbar } from "../rooms/state";
import { Whisperer, Foreman, ShadowTall } from "../systems/enemyAI";
import { accounts } from "../accounts/service";
import { checkpointOne } from "../accounts/roomHooks";
import { handleAction, startHandRevive, updateStatus } from "../systems/combat";
import { tryPickup } from "../systems/loot";
import { tickMutators } from "../systems/mutatorRuntime";
import { settleStrikes, strike } from "../systems/lag";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sz-sweep-"));

const PORT = 18000 + Math.floor(Math.random() * 900);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function roomChecks() {
  const room = new GameRoom("TSWEEP") as any;
  const sent: Array<{ to: string; msg: any }> = [];
  room.send = (p: { id: string }, msg: unknown) => { sent.push({ to: p.id, msg }); };
  room.broadcast = (msg: unknown) => { sent.push({ to: "*", msg }); };
  const mk = (name: string) => {
    const p = createPlayer({ name, character: DEFAULT_CHARACTER, token: name, ws: null as never, upgrades: {} });
    p.connected = true; room.players.set(p.id, p);
    return p;
  };
  const a = mk("Ann"), b = mk("Bo");
  room.hostId = a.id;
  room.handleMessage(a, { t: "start" });
  assert.equal(room.phase, "run");

  // reload mid-run: chalk wall and the open draft come back
  room.chalk.place(b.id, b.x, b.z, room.tick, "danger", b.x, b.z, 0);
  room.advance();
  assert.ok(room.draft, "a draft is open");
  room.shaftDraft = { votes: new Map(), deadlineTick: room.tick + 100 };
  sent.length = 0;
  room.join({ close() {} }, { roomCode: "TSWEEP", name: "Ann", character: DEFAULT_CHARACTER, token: a.token });
  assert.ok(sent.some((s) => s.to === a.id && s.msg.t === "shaft_offer"), "open shaft vote re-sent on reconnect");
  room.shaftDraft = null;
  const mine = sent.filter((s) => s.to === a.id).map((s) => s.msg);
  assert.equal(mine.find((m) => m.t === "chalk_state")?.marks.length, 1, "chalk marks re-sent on reconnect");
  assert.ok(mine.some((m) => m.t === "cards_offer"), "open card draft re-sent on reconnect");

  // bleed + knocked down in the same tick: the bleed must not turn a down into a death
  room.draft = null;
  a.bleedDotMs = 5000; a.bleedAcc = 0.99; a.hp = 3; a.invulnUntilTick = 0;
  room.enemies.alive = [a, b];
  room.damagePlayer(a, 50, a.x + 1, a.z);
  assert.equal(a.state, "down");
  room.enemies.tickBleed(room, 0.05);
  assert.equal(a.state, "down", "a downed miner is not killed by their own bleed");
  room.reviveDowned(a, 30, b);
  assert.equal(a.bleedDotMs, 0, "the bleed does not resume after a revive");
  room.dispose();
}

/** Loot lives in exactly one place: the team's floor (deliberate leave) or the leaver's run save (lost connection). */
async function lootChecks() {
  let n = 0;
  const run = async (mates: number) => {
    const room = new GameRoom(`TLOOT${++n}`) as any;
    room.send = () => {}; room.broadcast = () => {};
    const made: any[] = [];
    for (let i = 0; i <= mates; i++) {
      const p = createPlayer({ name: `L${n}_${i}`, character: DEFAULT_CHARACTER, token: `l${n}_${i}`, ws: null as never, upgrades: {} });
      const r = await accounts().register(`loot${n}_${i}`, "");
      assert.ok(r.ok);
      const acct = accounts().store.findByName(`loot${n}_${i}`)!;
      p.accountId = acct.id; p.meta = acct.meta; p.connected = true; room.players.set(p.id, p); made.push(p);
    }
    room.hostId = made[0].id;
    room.handleMessage(made[0], { t: "start" });
    const who = made[0];
    who.pack = [{ itemId: "gem_geode", count: 1, value: 100 }];
    checkpointOne(room, who);
    const crates = () => [...room.items.values()].filter((i: any) => i.kind === "crate" && i.ownerHint === who.name);
    const saved = () => (accounts().runOf(who)?.pack ?? []).reduce((a, s) => a + (s.value ?? 0), 0);
    const echoes = () => (who.meta.echoes ?? []).length;
    return { room, who, crates, saved, echoes };
  };

  let t = await run(1); // chooses to leave a team
  t.room.handleLeave(t.who, null);
  assert.equal(t.crates().length, 1, "leave: the team keeps the pack");
  assert.equal(t.saved(), 0, "leave: it goes from the leaver's save");
  assert.equal(t.echoes(), 0, "leave: no memorial copy either");
  t.room.dispose();

  t = await run(1); // loses connection and the grace runs out
  t.room.handleDisconnect(t.who, null);
  t.room.removePlayer(t.who);
  assert.equal(t.crates().length, 0, "lost: nothing drops for the team");
  assert.equal(t.saved(), 100, "lost: the save keeps the loot");
  assert.equal(t.echoes(), 0, "lost: no memorial copy either");
  t.room.dispose();

  const d = await run(0); // resuming a run keeps the shaft the squad chose
  d.room.shaft = shaftById(d.room.runSeed, 2, "deep"); d.room.floor = 2;
  checkpointOne(d.room, d.who);
  assert.equal(accounts().runOf(d.who)?.shaft, "deep", "the save remembers the deep shaft");
  d.room.phase = "hub"; d.room.shaft = null; d.room.tick += 20; // past the start rate limit
  d.room.handleMessage(d.who, { t: "start", resume: true });
  assert.equal(d.room.shaft?.id, "deep", "resume restores it");
  d.room.dispose();

  t = await run(0); // solo abandon: there is no team to receive it
  t.room.handleLeave(t.who, null);
  assert.equal(t.saved(), 100, "solo leave: the save keeps the loot");
  assert.equal(t.echoes(), 0, "solo leave: no memorial copy");
  t.room.dispose();

  t = await run(1); // dying is saved at once, so a restart cannot bring the pack back
  t.room.killPlayer(t.who);
  assert.equal(t.saved(), 0, "death: the save no longer holds the dropped pack");
  t.room.dispose();

  t = await run(1); // pulling the plug while down does not dodge the death
  t.room.damagePlayer(t.who, 999, t.who.x + 1, t.who.z);
  t.room.handleDisconnect(t.who, null);
  t.room.removePlayer(t.who);
  assert.equal(t.crates().length, 1, "down then gone: the pack drops");
  assert.equal(t.saved(), 0, "down then gone: and leaves the save");
  t.room.dispose();
}

class Bot {
  ws!: WebSocket; id = ""; token = ""; closed = 0; lobby: Extract<ServerMsg, { t: "lobby" }> | null = null;
  async join(extra: Partial<Extract<ClientMsg, { t: "join" }>> = {}) {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    this.ws.on("message", (raw) => {
      const m = JSON.parse(raw.toString()) as ServerMsg;
      if (m.t === "joined") { this.id = m.id; this.token = m.token; }
      else if (m.t === "lobby") this.lobby = m;
    });
    this.ws.on("close", (c) => { this.closed = c; });
    await new Promise((res, rej) => { this.ws.on("open", res); this.ws.on("error", rej); });
    this.send({ t: "join", roomCode: "SWEEP", name: "Bot", character: DEFAULT_CHARACTER, ...extra });
    for (let i = 0; i < 200 && !this.id && !this.closed; i++) await sleep(15);
  }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }
}

async function serverChecks() {
  const server = spawn(process.execPath, ["--import", "tsx", new URL("../index.ts", import.meta.url).pathname], { env: { ...process.env, ...testEnv(), PORT: String(PORT), STRATUM_TEST: "1" }, stdio: "ignore" });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${PORT}/health`); break; } catch { await sleep(100); } }
    const host = new Bot(); await host.join({ scare: 2 });
    const state = await (await fetch(`http://127.0.0.1:${PORT}/__test/state?room=SWEEP`)).json() as { players: Array<{ scarePref: number }> };
    assert.equal(state.players[0]!.scarePref, 2, "Scares: Off is honoured from the join");

    const guest = new Bot(); await guest.join();
    host.send({ t: "kick", id: guest.id });
    for (let i = 0; i < 100 && !guest.closed; i++) await sleep(15);
    const back = new Bot(); await back.join({ token: "made-up" });
    assert.equal(back.id, "", "a kicked player cannot rejoin with a made-up token");
  } finally { server.kill(); }
}

/** A new client (lobby -> new run, or a page reload) numbers its movement inputs from 1 again: they must still move the miner. */
function inputSeqChecks() {
  const room = new GameRoom("TSEQ") as any;
  room.send = () => {}; room.broadcast = () => {};
  const p = createPlayer({ name: "Ann", character: DEFAULT_CHARACTER, token: "seq", ws: null as never, upgrades: {} });
  p.connected = true; room.players.set(p.id, p); room.hostId = p.id;
  const walks = (from: number, label: string) => {
    let moved = false;
    for (const [i, yaw] of [0, Math.PI / 2, Math.PI, -Math.PI / 2].entries()) { // any one direction may face a wall
      const x = p.x, z = p.z;
      room.handleMessage(p, { t: "input", seq: from + i, dt: 0.05, move: [0, 1], yaw, pitch: 0, headlamp: true, crouch: false, sprint: false });
      room.step();
      moved ||= Math.hypot(p.x - x, p.z - z) > 0.01;
    }
    assert.ok(moved, label);
  };
  room.handleMessage(p, { t: "start" });
  walks(5000, "first run");
  room.testEnd("wipe"); room.handleMessage(p, { t: "return_hub" });
  room.tick += 100;
  room.handleMessage(p, { t: "start" });
  assert.equal(room.phase, "run");
  walks(1, "second run in the same room: inputs counted from 1 again");
  walks(9000, "later in the second run");
  room.join({ close() {} }, { roomCode: "TSEQ", name: "Ann", character: DEFAULT_CHARACTER, token: p.token });
  walks(1, "after a reload mid-run");
  room.dispose();
}

/** Clearing fallen cave-in rubble must mark floor_state dirty (so clients drop the mesh), and cave-ins must emit hit/shatter fx on monsters. */
function rubbleAndCaveInChecks() {
  const room = new GameRoom("TRUB") as any;
  const fx: Array<{ kind: string; val?: number }> = [];
  room.send = () => {};
  room.broadcast = (m: any) => { if (m?.t === "fx") fx.push({ kind: m.kind, val: m.value }); };
  const p = createPlayer({ name: "Ann", character: DEFAULT_CHARACTER, token: "rub", ws: null as never, upgrades: {} });
  p.connected = true; room.players.set(p.id, p); room.hostId = p.id;
  room.handleMessage(p, { t: "start" });
  room.testJumpToFloor(3);
  const c = room.world.caveIns[0];
  assert.ok(c, "floor 3 has a cave-in hazard");
  const cx = (c.h.cx + 0.5) * 4, cz = (c.h.cy + 0.5) * 4;
  // Arm & drop the cave-in on a low-HP enemy
  const mob = room.enemies.make("static_husk", 1, 1);
  mob.x = cx; mob.z = cz; mob.hp = 30;
  room.enemies.enemies.push(mob);
  c.state = 1; c.fallTick = room.tick;
  fx.length = 0;
  room.world.update();
  assert.ok(fx.some((e) => e.kind === "hit" && e.val === 40), "cave-in emits hit fx on enemy");
  assert.ok(fx.some((e) => e.kind === "shatter"), "cave-in emits shatter fx when it kills an enemy");
  assert.ok(room.world.rubble.size > 0, "cave-in leaves rubble");
  // Reset dirty flag (as if floor_state was just sent), then blast the rubble clear
  room.world.dirty = false;
  room.world.blastAt(p, cx, cz, 4);
  assert.equal(room.world.rubble.size, 0, "rubble cleared");
  assert.equal(room.world.dirty, true, "clearRubble marks floor_state dirty so clients remove the rubble mesh");
  room.dispose();
}

/** Gas ticks must emit exactly one hurt fx (tagged "gas", not double-emitted), and finishing off a downed miner preserves cause. */
function gasAndDownedCauseChecks() {
  const room = new GameRoom("TGAS") as any;
  const hurts: Array<{ val?: number; text?: string }> = [];
  const notices: string[] = [];
  room.send = (_p: any, m: any) => { if (m?.t === "fx" && m.kind === "hurt") hurts.push({ val: m.value, text: m.text }); };
  room.broadcast = (m: any) => { if (m?.t === "notice") notices.push(m.text); };
  const p = createPlayer({ name: "Ann", character: DEFAULT_CHARACTER, token: "gas", ws: null as never, upgrades: {} });
  const mate = createPlayer({ name: "Bo", character: DEFAULT_CHARACTER, token: "gas2", ws: null as never, upgrades: {} });
  p.connected = true; mate.connected = true;
  room.players.set(p.id, p); room.players.set(mate.id, mate); room.hostId = p.id;
  room.handleMessage(p, { t: "start" });
  room.testJumpToFloor(3);
  const g = room.world.gas[0];
  assert.ok(g, "floor 3 has a gas hazard");
  p.x = (g.cx + 0.5) * 4; p.z = (g.cy + 0.5) * 4;
  p.gasAcc = 1.49; p.invulnUntilTick = 0;
  room.enemies.alive = [p, mate];
  hurts.length = 0;
  room.world.update();
  assert.equal(hurts.length, 1, "gas tick emits exactly one hurt fx (no duplicate)");
  assert.equal(hurts[0]!.text, "gas", "gas hurt fx is tagged 'gas' for DoT client feedback");

  // finishing off a downed player preserves the real cause on killPlayer instead of falling back to "the shaft"
  let killedCause: string | undefined;
  const origKill = room.killPlayer.bind(room);
  room.killPlayer = (q: any, cause?: string) => { killedCause = cause; origKill(q, cause); };
  p.state = "down"; p.invulnUntilTick = 0;
  room.damagePlayer(p, 20, p.x, p.z, 0, "cave_in");
  assert.equal(p.state, "dead");
  assert.equal(killedCause, "cave_in", "downed killPlayer preserves damage cause");
  room.dispose();
}

function mutatorRuntimeEnforcementChecks() {
  // 1. fragile + Solo Second Wind keeps startHpMult instead of jumping maxHp back up
  {
    const room = new GameRoom("TFRAG") as any;
    const p = createPlayer({ name: "Frag", character: DEFAULT_CHARACTER, token: "f1", ws: null as never, upgrades: {} });
    p.connected = true; p.accountId = "acct_f1"; p.meta.profile.xp = 1_000_000;
    room.players.set(p.id, p); room.hostId = p.id;
    room.handleMessage(p, { t: "start", mutators: ["fragile"] });
    tickMutators(room, 0.05);
    assert.equal(p.maxHp, 70, "fragile starts solo player at 70 maxHp");
    p.invulnUntilTick = 0;
    room.damagePlayer(p, 999, p.x, p.z);
    assert.equal(p.state, "alive", "solo Second Wind still triggers under fragile");
    assert.equal(p.maxHp, Math.round(85 * 0.7), "Second Wind under fragile keeps 0.7 startHpMult (not 85)");
    room.dispose();
  }

  // 2. no_second_chances blocks Solo Second Wind, hand revive, medkit revive, and reviveDowned
  {
    const room = new GameRoom("TNOSC") as any;
    const p = createPlayer({ name: "Solo", character: DEFAULT_CHARACTER, token: "ns1", ws: null as never, upgrades: {} });
    p.connected = true; p.accountId = "acct_ns1"; p.meta.profile.xp = 1_000_000;
    room.players.set(p.id, p); room.hostId = p.id;
    room.handleMessage(p, { t: "start", mutators: ["no_second_chances"] });
    p.invulnUntilTick = 0;
    room.damagePlayer(p, 999, p.x, p.z);
    assert.equal(p.state, "down", "no_second_chances disables Solo Second Wind");
    const mate = createPlayer({ name: "Mate", character: DEFAULT_CHARACTER, token: "ns2", ws: null as never, upgrades: {} });
    mate.connected = true; mate.state = "alive"; mate.x = p.x + 1; mate.z = p.z;
    mate.hotbar[1] = { itemId: "med_kit", count: 1 }; mate.hp = 50;
    room.players.set(mate.id, mate);
    assert.equal(startHandRevive(room, mate, p), false, "no_second_chances blocks hand revive");
    handleAction(room, mate, { kind: "use", slot: 1, dir: [0, 0, -1] });
    assert.equal(mate.channel?.targetId, mate.id, "med kit under no_second_chances heals self instead of reviving downed mate");
    room.reviveDowned(p, 30, mate);
    assert.equal(p.state, "down", "reviveDowned is blocked under no_second_chances");
    room.dispose();
  }

  // 3. one_pick enforces meleeDmgMult (1.3x) and refuses a second melee weapon
  {
    const room = new GameRoom("T1PCK") as any;
    const p = createPlayer({ name: "Pick", character: DEFAULT_CHARACTER, token: "op1", ws: null as never, upgrades: {} });
    p.connected = true; p.accountId = "acct_op1"; p.meta.profile.xp = 1_000_000;
    room.players.set(p.id, p); room.hostId = p.id;
    room.handleMessage(p, { t: "start", mutators: ["one_pick"] });
    const sledge = { id: "t_sl", itemId: "sledgehammer", kind: "tool" as const, x: p.x, y: 0.35, z: p.z, count: 1 };
    room.items.set(sledge.id, sledge);
    assert.equal(tryPickup(room, p, sledge), false, "one_pick refuses picking up a second melee weapon");
    assert.ok(room.items.has(sledge.id), "refused melee weapon stays on the floor");
    const e = room.enemies.make("static_husk", 1, 1);
    e.x = p.x; e.z = p.z - 1.2; e.hp = e.maxHp = 200;
    room.enemies.add(e);
    const hpBefore = e.hp;
    p.nextActionTick = 0;
    handleAction(room, p, { kind: "primary", slot: 0, dir: [0, 0, -1] });
    const dealt = hpBefore - e.hp;
    assert.ok(dealt > 34, `one_pick pickaxe hits 30% harder (expected > 34, got ${dealt})`);
    room.dispose();
  }

  // 4. heavy_sleeper applies pillsMult (1.5x lucidity restore on rx_pills)
  {
    const room = new GameRoom("TSLP") as any;
    const p = createPlayer({ name: "Slp", character: DEFAULT_CHARACTER, token: "hs1", ws: null as never, upgrades: {} });
    p.connected = true; p.accountId = "acct_hs1"; p.meta.profile.xp = 1_000_000;
    room.players.set(p.id, p); room.hostId = p.id;
    room.handleMessage(p, { t: "start", mutators: ["heavy_sleeper"] });
    p.lucidity = 20; p.pillsMs = 10_000;
    updateStatus(room, p, 10);
    assert.ok(Math.abs(p.lucidity - (20 + 35 * 1.5)) < 0.01, `heavy_sleeper pills restore 1.5x lucidity (got ${p.lucidity})`);
    room.dispose();
  }

  // 5. cramped trims hotbar to 3 slots, clamps hotbar selection, and reduces packCap by 2
  {
    const room = new GameRoom("TCRMP") as any;
    const p = createPlayer({ name: "Cramp", character: DEFAULT_CHARACTER, token: "cr1", ws: null as never, upgrades: {} });
    p.connected = true; p.accountId = "acct_cr1"; p.meta.profile.xp = 1_000_000;
    room.players.set(p.id, p); room.hostId = p.id;
    p.upgrades = { kit_slots: 3, grounding_kit: 2 };
    const owed = startingHotbar(p).map((s) => s.itemId).filter(Boolean);
    assert.equal(owed.length, 4, "the full starting kit fills all four slots");
    room.handleMessage(p, { t: "start", mutators: ["cramped"] });
    assert.equal(p.hotbar.length, 3, "cramped trims hotbar to 3 slots");
    assert.deepEqual([...p.hotbar, ...p.pack].map((s: { itemId: string }) => s.itemId), owed, "the fourth item rides in the pack, nothing is lost");
    room.handleMessage(p, { t: "hotbar", slot: 3 });
    assert.equal(p.sel, 2, "cramped clamps hotbar selection to slot 2");
    assert.equal(packCapFor(p, room.mutatorFlags.packCapDelta), packCapFor(p) - 2, "cramped reduces pack capacity by 2");
    room.dispose();
  }
}

function bleedDebuffForemanScareChecks() {
  const room = new GameRoom("TBDFS") as any;
  const hurts: Array<{ value: number; text?: string }> = [];
  const origFx = room.fx.bind(room);
  room.fx = (p: any, kind: string, pos: any, value = 0, text?: string) => {
    if (kind === "hurt") hurts.push({ value, text });
    return origFx(p, kind, pos, value, text);
  };
  const p = createPlayer({ name: "Ann", character: DEFAULT_CHARACTER, token: "bdfs1", ws: null as never, upgrades: {} });
  const mate = createPlayer({ name: "Bo", character: DEFAULT_CHARACTER, token: "bdfs2", ws: null as never, upgrades: {} });
  p.connected = true; mate.connected = true;
  room.players.set(p.id, p); room.players.set(mate.id, mate); room.hostId = p.id;
  room.handleMessage(p, { t: "start" });

  // 1. tickBleed skips during card draft and invuln, and emits a single tagged "bleed" hurt fx on lethal tick
  p.bleedDotMs = 5000; p.bleedAcc = 0.99; p.hp = 2; p.invulnUntilTick = 0;
  room.draft = { offers: ["a"], votes: new Map(), deadlineTick: room.tick + 100 };
  hurts.length = 0;
  room.enemies.update(room, 0.05);
  assert.equal(p.hp, 2, "bleed does not tick during card draft");
  assert.equal(hurts.length, 0, "no hurt fx during card draft");
  room.draft = null;
  p.invulnUntilTick = room.tick + 50;
  room.enemies.update(room, 0.05);
  assert.equal(p.hp, 2, "bleed does not tick during invulnerability");
  p.invulnUntilTick = 0;
  room.enemies.update(room, 0.05);
  assert.equal(p.state, "down", "lethal bleed downs player");
  assert.equal(hurts.length, 1, "lethal bleed emits exactly one hurt fx (no duplicate)");
  assert.equal(hurts[0]!.text, "bleed", "lethal bleed hurt fx stays tagged 'bleed'");

  // 2. Floor swap and run reset clear transient debuffs
  p.state = "alive"; p.hp = 80;
  p.bleedDotMs = 4000; p.bleedAcc = 0.5; p.snuffUntilTick = room.tick + 100; p.pinnedUntilTick = room.tick + 100;
  p.exposedUntilTick = room.tick + 100; p.exposure = 0.8; p.slowUntilTick = room.tick + 100; p.slowK = 0.4; p.blurMs = 1500; p.lampDim = 0.6;
  room.testJumpToFloor(2);
  assert.equal(p.bleedDotMs, 0, "startFloor clears bleedDotMs");
  assert.equal(p.snuffUntilTick, 0, "startFloor clears snuffUntilTick");
  assert.equal(p.pinnedUntilTick, 0, "startFloor clears pinnedUntilTick");
  assert.equal(p.exposedUntilTick, 0, "startFloor clears exposedUntilTick");
  assert.equal(p.slowUntilTick, 0, "startFloor clears slowUntilTick");
  assert.equal(p.blurMs, 0, "startFloor clears blurMs");
  p.snuffUntilTick = 999; p.pinnedUntilTick = 999; p.exposedUntilTick = 999; p.exposure = 0.9; p.lampDim = 0.5;
  resetPlayerForRun(p);
  assert.equal(p.snuffUntilTick, 0, "resetPlayerForRun clears snuffUntilTick");
  assert.equal(p.pinnedUntilTick, 0, "resetPlayerForRun clears pinnedUntilTick");
  assert.equal(p.exposedUntilTick, 0, "resetPlayerForRun clears exposedUntilTick");

  // 3. Foreman cannot swing through solid walls
  const f = new Foreman("f_wall");
  f.x = p.x + 1.0; f.z = p.z; (f as any).roarMs = 0; (f as any).hitCooldownMs = 0;
  const origLineClear = room.lineClear.bind(room);
  room.lineClear = () => false;
  const hpBefore = p.hp;
  f.update(room, 0.05);
  assert.equal((f as any).windMs, 0, "Foreman does not start windup through a solid wall");
  (f as any).windMs = 10;
  f.update(room, 0.05);
  assert.equal(p.hp, hpBefore, "Foreman does not land swing through a solid wall");
  room.lineClear = origLineClear;

  // 4. Mid-run Scares Off fades active private hallucinations immediately
  p.scarePref = 0;
  const sh = new ShadowTall("sh_priv", "private", p.id);
  sh.x = p.x + 4; sh.z = p.z;
  room.enemies.enemies.push(sh);
  p.nextPrefsTick = 0;
  room.handleMessage(p, { t: "prefs", scare: 2 });
  assert.equal(sh.removed, true, "active private hallucination fades immediately when owner switches Scares Off");
  const later = new ShadowTall("sh_later", "private", p.id);
  later.x = p.x + 4; later.z = p.z;
  room.enemies.enemies.push(later);
  later.update(room, 0.05);
  assert.equal(later.removed, false, "low lucidity can still form hallucinations for a player already on Scares Off");

  // at the moment it would lunge, an Off player's shadow fades without striking; scares on still lunges
  for (const [pref, gone] of [[2, true], [1, false], [0, false]] as const) {
    p.scarePref = pref; p.headlamp = true; p.blurMs = 0;
    const angry = new ShadowTall(`sh_angry${pref}`, "private", p.id);
    angry.x = p.x + 4; angry.z = p.z; angry.anger = 1.2;
    room.enemies.enemies.push(angry);
    angry.update(room, 0.05);
    assert.equal(angry.removed, gone, `scares ${pref}: fades instead of lunging only when Off`);
    assert.equal(p.blurMs, 0, "no phantom strike");
  }

  // whisperer ambush: Off gets no shriek or blur, but the same drain
  const drains: number[] = [];
  const origFx2 = room.fx, origDrain = room.lucidity.drain;
  for (const pref of [0, 2] as const) {
    p.scarePref = pref; p.blurMs = 0; p.moving = false;
    const shrieks: string[] = [];
    let drained = 0;
    room.fx = (_p: unknown, kind: string) => { if (kind === "static_shriek" || kind === "shatter") shrieks.push(kind); };
    room.lucidity.drain = (_p: unknown, n: number) => { drained += n; };
    const w = new Whisperer(`wh${pref}`, p.id, p.x + 2, p.z);
    room.enemies.enemies.push(w);
    for (let i = 0; i < 200 && !w.removed; i++) w.update(room, 0.05);
    assert.equal(w.removed, true, "whisperer ambushes a player who stands still");
    assert.equal(shrieks.length === 0, pref === 2, `scares ${pref}: shriek only with scares on`);
    assert.equal(p.blurMs > 0, pref === 0, `scares ${pref}: blur only with scares on`);
    drains.push(drained);
  }
  assert.deepEqual(drains, [14, 14], "standing still costs the same either way");
  room.fx = origFx2; room.lucidity.drain = origDrain;

  room.dispose();
}

function lagAndLampDraftChecks() {
  const room = new GameRoom("TLAG") as any;
  room.send = () => {}; room.broadcast = () => {};
  const p = createPlayer({ name: "M", character: DEFAULT_CHARACTER, token: "tl", ws: null as never, upgrades: {} });
  p.connected = true;
  p.viewLag = 7; // earns lag-comp grace ticks
  room.players.set(p.id, p); room.hostId = p.id;
  room.handleMessage(p, { t: "start" });

  // 1) settleStrikes does not land a delayed hit from an enemy killed mid-tick (hp <= 0, not yet removed)
  let landed = 0;
  const deadEnemy: any = { x: p.x, z: p.z, removed: false, killable: true, hp: 10 };
  strike(room, deadEnemy, p, 3, () => { landed++; });
  deadEnemy.hp = 0;
  room.tick += 5;
  settleStrikes(room);
  assert.equal(landed, 0, "settleStrikes skips enemy killed mid-tick before removal");

  // 2) settleStrikes does not land during an active card draft
  const liveEnemy: any = { x: p.x, z: p.z, removed: false, killable: true, hp: 50 };
  strike(room, liveEnemy, p, 3, () => { landed++; });
  room.draft = { offers: ["a"], votes: new Map(), deadlineTick: room.tick + 100 };
  room.tick += 5;
  settleStrikes(room);
  assert.equal(landed, 0, "settleStrikes does not land while card draft is open");

  // 3) Headlamp battery does not drain while frozen in a card draft
  p.headlamp = true; p.lamp = 0.8; p.groundedUntilTick = 0;
  room.step();
  assert.equal(p.lamp, 0.8, "headlamp does not drain during card draft");
  room.draft = null;
  room.step();
  assert.ok(p.lamp < 0.8, "headlamp drains normally during active run ticks");

  // 4) Crafting overbore (rivet_gun -> rivet_gun_plus) preserves fitted workbench mod
  room.world.powered = true;
  p.hotbar = [{ itemId: "rivet_gun", count: 5 }, { itemId: "", count: 0 }, { itemId: "", count: 0 }, { itemId: "", count: 0 }];
  p.pack = [{ itemId: "scrap_copper", count: 4 }];
  p.mods = { rivet_gun: "muffled" };
  const craftRes = (room.midrun as any).benchOp(p, { kind: "bench", x: p.x, z: p.z, cx: 0, cy: 0, id: "b" }, { t: "trade", op: "craft", id: "overbore" });
  assert.ok(typeof craftRes === "string" && craftRes.includes("Overbored Rivet Gun"), `overbore crafted (${craftRes})`);
  assert.equal(p.mods.rivet_gun_plus, "muffled", "overbore carries fitted mod from rivet_gun to rivet_gun_plus");

  room.dispose();
}

roomChecks();
inputSeqChecks();
rubbleAndCaveInChecks();
gasAndDownedCauseChecks();
mutatorRuntimeEnforcementChecks();
bleedDebuffForemanScareChecks();
lagAndLampDraftChecks();
await lootChecks();
await serverChecks();
console.log("bugsweep regressions ok");
process.exit(0);
