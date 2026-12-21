/**
 * Regressions from the 2026-12-21 bug sweep: the join must carry the Scares setting, a kicked player cannot rejoin with a made-up
 * token, a reload mid-run gets the chalk wall and an open Dread Card draft back, and bleeding never finishes off a downed miner.
 */
import { testEnv } from "./seed.js";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";
import { DEFAULT_CHARACTER, type ClientMsg, type ServerMsg } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { createPlayer } from "../rooms/state";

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
  sent.length = 0;
  room.join({ close() {} }, { roomCode: "TSWEEP", name: "Ann", character: DEFAULT_CHARACTER, token: a.token });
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

roomChecks();
await serverChecks();
console.log("bugsweep regressions ok");
process.exit(0);
