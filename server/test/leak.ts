import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Split-reality leak test. Boots the server with STRATUM_TEST=1, connects two clients and proves:
 *  - Player B's raw WebSocket frames never contain A's private entity ids, fake crate ids or hallucination audio.
 *  - Fake crates only carry `fake:true` while the owner's pocket watch is active; opening one shrieks, costs 12 lucidity.
 *  - Reality check: teammate with lucidity >= 50 dissolves (+8 to owner); < 50 spreads a copy into the verifier's stream.
 *  - A lone non-owner check reveals nothing about the hidden entity's position.
 *   npx tsx server/test/leak.ts      (or: npm run test:leak -w server)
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
const ROOM = "LEAKTEST";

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
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), STRATUM_PACING_FAST: "1", DATA_DIR: mkdtempSync(join(tmpdir(), "sz-leak-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");

  const a = new Bot("Alice"), b = new Bot("Bob");
  await a.connect(); await b.connect();
  a.send({ t: "start" });
  await waitFor(() => !!a.snap && !!b.snap, 4000, "snapshots");
  const keep = setInterval(() => { a.idle(); b.idle(); }, 50);

  console.log(`  info run seed ${a.seed} (reproduce with STRATUM_SEED=${a.seed})`);
  // Rays and hallucination spots must be unobstructed on every seed: find 3 stacked open cells (no door/crack/barricade) and stand both players in the first,
  // so the target (3.2m ahead) and the 2m of floor behind it all lie in open corridor/room space.
  {
    const lv = generateLevel(a.seed, a.floor);
    const blocked = new Set<number>([...populateFloor(lv, a.seed, a.floor).barricades.map((x) => x.cy * lv.w + x.cx), ...(lv.features?.doors ?? []).map((d) => d.cy * lv.w + d.cx), ...(lv.features?.secrets ?? []).map((d) => d.cy * lv.w + d.cx)]);
    const open = (x: number, y: number) => isWalkable(lv, x, y) && !blocked.has(y * lv.w + x);
    let spot: [number, number] | null = null, bestD = Infinity;
    for (let y = 0; y + 2 < lv.h; y++) for (let x = 0; x < lv.w; x++) {
      if (!open(x, y) || !open(x, y + 1) || !open(x, y + 2)) continue;
      const d = Math.hypot(x - lv.spawn.x, y - lv.spawn.y);
      if (d < bestD) { bestD = d; spot = [x, y]; }
    }
    if (!spot) fail("no open 3-cell column on the floor");
    const [sx, sy] = spot!;
    await api("teleport", { player: a.id, x: sx * CELL_SIZE + 1.5, z: sy * CELL_SIZE + 0.9, yaw: 0 });
    await api("teleport", { player: b.id, x: sx * CELL_SIZE + 2.5, z: sy * CELL_SIZE + 0.9, yaw: 0 });
    await sleep(150);
  }
  let st = await api("state", {});
  const pa = st.players.find((p: Json) => p.id === a.id), pb = st.players.find((p: Json) => p.id === b.id);
  const cx = (pa.x + pb.x) / 2, cz = (pa.z + pb.z) / 2 + 3.2; // 3.2m ahead of both, with >2m of open floor behind it (so the ray end differs from the entity)
  const dirTo = (p: Json, x: number, z: number): [number, number, number] => { const l = Math.hypot(x - p.x, z - p.z); return [(x - p.x) / l, 0, (z - p.z) / l]; };

  // ───────── Phase 1: forced private world for A, B pinned clear ─────────
  console.log("Phase 1: forced hallucinations on A");
  await api("lucidity", { player: a.id, value: 20, pin: 1 });
  await api("lucidity", { player: b.id, value: 100, pin: 1 });
  const aIds = new Set<string>();
  const shadow = await api("spawn", { owner: a.id, arch: "shadow_tall", x: cx, z: cz, inert: 1 });
  const eye = await api("spawn", { owner: a.id, arch: "eye_cluster", x: cx + 2.5, z: cz, inert: 1 });
  const whisp = await api("spawn", { owner: a.id, arch: "whisperer", x: cx - 2.5, z: cz, inert: 1 });
  const crate = await api("fakecrate", { owner: a.id, x: pa.x + 0.8, z: pa.z + 0.8 });
  for (const j of [shadow, eye, whisp, crate]) { check(typeof j.id === "string", "test hook produced an id"); aIds.add(j.id); }
  await api("audio", { owner: a.id });

  const t0 = (await api("state", {})).tick as number;
  await waitFor(() => a.snap!.entities.length >= 3 && a.snap!.items.some((i) => i.id === crate.id), 3000, "A sees private world");
  check(a.snap!.entities.some((e) => e.id === shadow.id && e.scope === "private"), "A sees its private shadow");
  const crateView = a.snap!.items.find((i) => i.id === crate.id)!;
  check(crateView.kind === "crate" && crateView.fake === undefined, "fake crate looks identical to a real one (no fake flag without watch)");
  await api("watch", { player: a.id, ticks: 60 });
  await waitFor(() => a.snap!.items.find((i) => i.id === crate.id)?.fake === true, 2000, "fake flag while watch active");
  console.log("  ok  fake:true is sent only while the pocket watch is active");
  await waitFor(() => a.audio > 0, 2000, "A receives hallucination audio");
  check(a.audio > 0, "A received hallucination_audio");

  // Run hundreds of ticks.
  await waitFor(() => (a.snap!.tick - t0) >= 160, 20000, "160 ticks");
  check(b.snap!.entities.every((e) => e.scope === "shared") && !b.snap!.items.some((i) => i.id === crate.id), "B's snapshots contain none of A's hallucinations");
  check(b.audio === 0, "B received zero hallucination_audio");

  // Open the fake crate: shriek, -12 lucidity, vanishes.
  const before = (await api("state", {})).players.find((p: Json) => p.id === a.id).lucidity as number;
  a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
  // generous + re-sending: under a loaded shared machine the first interact can land before the server has ticked the fake into reach
  for (let i = 0; i < 10 && !a.fx.some((f) => f.kind === "static_shriek"); i++) {
    if (i > 0 && (await api("state", {})).fakes[a.id]?.includes(crate.id)) a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
    await poll(() => a.fx.some((f) => f.kind === "static_shriek"), 1500);
  }
  check(a.fx.some((f) => f.kind === "static_shriek"), "static_shriek fx received after opening the fake crate");
  st = await api("state", {});
  const after = st.players.find((p: Json) => p.id === a.id).lucidity as number;
  check(Math.abs(before - after - 12) < 0.01, `opening a fake crate costs 12 lucidity (${before} -> ${after})`);
  check(!st.fakes[a.id].includes(crate.id), "fake crate vanished");
  check(!b.fx.some((f) => f.kind === "static_shriek"), "B did not hear the shriek fx");

  // ───────── Phase 2: natural psychosis on A ─────────
  console.log("Phase 2: natural hallucinations (A at 10 lucidity, unpinned)");
  await api("lucidity", { player: a.id, value: 10, pin: 0 });
  const tStart = (await api("state", {})).tick as number;
  let sawHud = false;
  const endTick = tStart + 440;
  while ((a.snap?.tick ?? 0) < endTick) {
    // natural shared enemies are irrelevant to this phase and (on some seeds) would down/kill a player, ending the run: keep both safe
    await api("enemies", { clear: 1 }); await api("hp", { player: a.id, value: 100 }); await api("hp", { player: b.id, value: 100 });
    st = await api("state", {});
    for (const e of st.priv[a.id] ?? []) aIds.add(e.id);
    for (const f of st.fakes[a.id] ?? []) aIds.add(f);
    if (a.snap?.hudOverride?.breathingWallIntensity) sawHud = true;
    await sleep(250);
    if (st.players.find((p: Json) => p.id === a.id).lucidity > 25) await api("lucidity", { player: a.id, value: 10, pin: 0 });
  }
  check(sawHud, "A received hudOverride (breathing walls) in psychosis");
  console.log(`  info A's private ids observed: ${aIds.size - 4}`);
  check(!b.snap!.hudOverride, "B received no hudOverride");

  // ───────── Phase 3: reality check ─────────
  console.log("Phase 3: reality check");
  await api("lucidity", { player: a.id, value: 20, pin: 1 });
  await api("lucidity", { player: b.id, value: 80, pin: 1 });
  await api("clear", {});
  await api("enemies", { clear: 1 }); // natural shared enemies must not interfere with (or down) the players during the ray checks
  await api("hp", { player: a.id, value: 100 });
  await api("hp", { player: b.id, value: 100 });
  await sleep(100);
  st = await api("state", {});
  const pa2 = st.players.find((p: Json) => p.id === a.id), pb2 = st.players.find((p: Json) => p.id === b.id);

  // 3a. B alone checks A's hidden entity: nothing revealed.
  const s1 = await api("spawn", { owner: a.id, arch: "shadow_tall", x: cx, z: cz, inert: 1 });
  aIds.add(s1.id);
  const nRes = b.results.length;
  b.send({ t: "action", kind: "reality_check", slot: 0, dir: dirTo(pb2, cx, cz) });
  await waitFor(() => b.results.length > nRes, 2000, "B reality_result");
  const r0 = b.results[b.results.length - 1]!;
  check(r0.outcome === "real", "lone non-owner check reports 'real'");
  check(Math.hypot(r0.targetPos[0]! - cx, r0.targetPos[2]! - cz) > 0.5, "...and reveals nothing about the hidden entity's position");
  await sleep(4300); // let that mark expire

  // 3b. A then B within 4s, B lucidity 80 -> dissolved.
  const lucBefore = (await api("state", {})).players.find((p: Json) => p.id === a.id).lucidity as number;
  const nA = a.results.length, nB = b.results.length;
  a.send({ t: "action", kind: "reality_check", slot: 0, dir: dirTo(pa2, cx, cz) });
  await waitFor(() => a.results.length > nA, 2000, "A reality_result");
  check(a.results[a.results.length - 1]!.outcome === "real", "owner's lone check is inconclusive ('real')");
  await sleep(300);
  b.send({ t: "action", kind: "reality_check", slot: 0, dir: dirTo(pb2, cx, cz) });
  await waitFor(() => b.results.length > nB && a.results.length > nA + 1, 2000, "dissolve results");
  check(b.results[b.results.length - 1]!.outcome === "dissolved", "teammate (lucidity>=50) dissolves the hallucination");
  check(a.results[a.results.length - 1]!.outcome === "dissolved", "owner also receives 'dissolved'");
  // Truth Dividend (A8): Grounded is a private cue to the people in the check, carries no position, and a lone/unproven check pays nothing
  await waitFor(() => a.fx.some((f) => f.kind === "grounded") && b.fx.some((f) => f.kind === "grounded"), 2000, "grounded fx");
  check(a.fx.filter((f) => f.kind === "grounded").length === 1 && b.fx.filter((f) => f.kind === "grounded").length === 1, "A8: owner and verifier each get exactly one grounded fx");
  check([...a.fx, ...b.fx].filter((f) => f.kind === "grounded").every((f) => !f.pos && !f.text), "A8: grounded carries no position, id or text");
  check(![...a.fx, ...b.fx].some((f) => f.kind === "verified"), "A8: a dissolved private fake never produces a squad-wide verified mark");
  st = await api("state", {});
  const lucAfter = st.players.find((p: Json) => p.id === a.id).lucidity as number;
  check(Math.abs(lucAfter - lucBefore - 8) < 0.01, `owner restored +8 lucidity (${lucBefore} -> ${lucAfter})`);
  check(!(st.priv[a.id] ?? []).some((e: Json) => e.id === s1.id), "hallucination removed from A's stream");
  await sleep(700);

  // 3c. B shaky (<50) verifies -> spread copy in B's own stream.
  await api("lucidity", { player: b.id, value: 47, pin: 1 }); // < 50 verifies shakily, but >= 45 so passive contagion (random) cannot pre-infect B
  const s2 = await api("spawn", { owner: a.id, arch: "eye_cluster", x: cx, z: cz, inert: 1 });
  aIds.add(s2.id);
  const nA2 = a.results.length, nB2 = b.results.length;
  a.send({ t: "action", kind: "reality_check", slot: 0, dir: dirTo(pa2, cx, cz) });
  await waitFor(() => a.results.length > nA2, 2000, "A check 2");
  await sleep(300);
  b.send({ t: "action", kind: "reality_check", slot: 0, dir: dirTo(pb2, cx, cz) });
  await waitFor(() => b.results.length > nB2, 2000, "B spread result");
  check(b.results[b.results.length - 1]!.outcome === "spread", "teammate (lucidity<50) triggers 'spread'");
  st = await api("state", {});
  const bPriv: Json[] = st.priv[b.id] ?? [];
  check(bPriv.length === 1 && bPriv[0].archetype === "eye_cluster" && bPriv[0].id !== s2.id, "a copy with a NEW opaque id exists only in B's private stream");
  await waitFor(() => b.snap!.entities.some((e) => e.id === bPriv[0].id && e.scope === "private"), 2000, "B sees its copy");
  const bIds = new Set<string>(bPriv.map((e: Json) => e.id));
  check(!a.snap!.entities.some((e) => bIds.has(e.id)), "A does not see B's copy");

  // Let everything run a bit longer, then audit raw frames.
  await waitFor(() => (a.snap!.tick - t0) >= 700, 30000, "700 ticks total");
  clearInterval(keep);

  // ───────── Audit raw frames ─────────
  console.log("Audit: raw frames");
  const braw = b.rawText(), araw = a.rawText();
  // Harvest every private id A was ever sent (including hallucinations that came and went between polls).
  for (const r of a.raw) {
    if (!r.startsWith('{"t":"snapshot"')) continue;
    for (const e of (JSON.parse(r) as Snap).entities) if (e.scope === "private") aIds.add(e.id);
  }
  let leaked = 0;
  for (const id of aIds) if (braw.includes(`"${id}"`)) { leaked++; console.error("   B frames contain A id " + id); }
  check(leaked === 0, `B's ${b.raw.length} raw frames contain none of A's ${aIds.size} private/fake ids`);
  let leakedBack = 0;
  for (const id of bIds) if (araw.includes(`"${id}"`)) leakedBack++;
  check(leakedBack === 0, "A's raw frames contain none of B's copy ids");
  check(!braw.includes('"hallucination_audio"'), "B's raw frames contain no hallucination_audio");
  check(!braw.includes('"fake":true') && !braw.includes('"fake_crate"'), "B's raw frames contain no fake-crate markers");
  const bPrivFrames = b.raw.filter((r) => r.includes('"scope":"private"')).length;
  check(bPrivFrames > 0, "B does see its OWN private copy (sanity)");
  check(araw.includes('"fake":true'), "A saw fake:true while its watch was active");

  // Item delta sync keeps the guarantee: deltas are per-viewer, so removals/updates only name ids that viewer was sent.
  const parsedA = a.raw.filter((r) => r.startsWith('{"t":"snapshot"')).map((r) => JSON.parse(r) as Snap);
  const parsedB = b.raw.filter((r) => r.startsWith('{"t":"snapshot"')).map((r) => JSON.parse(r) as Snap);
  check(parsedA.some((m) => m.itemsD?.del?.includes(crate.id)), "the fake crate's removal travelled only as a delta in A's own stream");
  check(parsedB.some((m) => m.itemsFull) && parsedB.filter((m) => m.itemsFull).length >= 2, "B receives periodic full item resyncs");
  check(parsedB.filter((m) => !m.itemsFull).length > parsedB.length * 0.8, "most of B's snapshots are deltas (not full lists)");
  const sentB = new Set<string>();
  let orphanRef = 0;
  for (const m of parsedB) {
    if (m.itemsFull) { sentB.clear(); for (const v of m.items) sentB.add(v.id); continue; }
    for (const v of [...(m.itemsD?.add ?? [])]) sentB.add(v.id);
    for (const v of m.itemsD?.upd ?? []) if (!sentB.has(v.id)) orphanRef++;
    for (const id of m.itemsD?.del ?? []) { if (!sentB.has(id)) orphanRef++; sentB.delete(id); }
  }
  check(orphanRef === 0, "B's deltas only ever update/remove ids B was already sent");

  // ── Workstream A: pacing micro events (shock_tick fx, footsteps/knock audio) are strictly per-owner ──
  console.log("pacing micro events");
  await api("lucidity", { player: a.id, value: 100, pin: 0 });
  await api("lucidity", { player: b.id, value: 100, pin: 0 });
  await api("enemies", { clear: 1 });
  a.fx.length = 0; b.fx.length = 0;
  const rawA0 = a.raw.length, rawB0 = b.raw.length;
  await sleep(14000);
  const tickA = a.fx.filter((f) => f.kind === "shock_tick"), tickB = b.fx.filter((f) => f.kind === "shock_tick");
  check(tickA.length > 0 && tickB.length > 0, `each player got its own micro events (A ${tickA.length}, B ${tickB.length})`);
  // shock_tick carries the owner's own position; it must never be the other player's
  const bad = [...tickA.filter((f) => f.pos && f.at && Math.hypot(f.pos[0]! - f.at[0]!, f.pos[2]! - f.at[1]!) > 3), ...tickB.filter((f) => f.pos && f.at && Math.hypot(f.pos[0]! - f.at[0]!, f.pos[2]! - f.at[1]!) > 3)];
  check(bad.length === 0, "every shock_tick is anchored on its own recipient");
  // Whisperer cues (chalk_note fx, keep-moving notice) are owner-only
  await api("clear", {});
  await api("lucidity", { player: a.id, value: 20, pin: 1 }); // pinned: no automatic culling of the forced whisperer
  const wh = await api("spawn", { owner: a.id, arch: "whisperer", x: (await api("state", {})).players.find((p: Json) => p.id === a.id).x + 0.4, z: (await api("state", {})).players.find((p: Json) => p.id === a.id).z });
  a.fx.length = 0; b.fx.length = 0;
  await sleep(5000);
  check(a.fx.some((f) => f.kind === "chalk_note"), "owner receives chalk_note fx from its whisperer");
  check(!b.fx.some((f) => f.kind === "chalk_note"), "non-owner never receives chalk_note");
  void wh;
  const audioA = a.raw.slice(rawA0).filter((r) => r.includes('"hallucination_audio"')).length, audioB = b.raw.slice(rawB0).filter((r) => r.includes('"hallucination_audio"')).length;
  check(audioA > 0 && audioB > 0, `micro audio delivered per owner (A ${audioA}, B ${audioB})`);
  // Fix-up: with both players' micro events running, ids/hallucination sets must still not cross (existing id audit re-run on new frames)
  const newIdsA = new Set<string>();
  for (const r of a.raw.slice(rawA0)) { if (!r.startsWith('{"t":"snapshot"')) continue; for (const e of (JSON.parse(r) as Snap).entities) if (e.scope === "private") newIdsA.add(e.id); }
  const rawBNew = b.raw.slice(rawB0).join("\n");
  check([...newIdsA].every((id) => !rawBNew.includes(`"${id}"`)), "no private id from A appears in B's frames during micro events");

  // ── P4 Occupant: whatever happened during the run, the hidden figure never reaches a client before its reveal ──
  console.log("occupant audit");
  for (const bot of [a, b]) {
    let revealed = false, early = 0, seen = 0;
    for (const r of bot.raw) {
      if (r.startsWith('{"t":"fx"') && r.includes('"den_open"')) revealed = true;
      if (!r.startsWith('{"t":"snapshot"') || !r.includes('"occupant"')) continue;
      for (const e of (JSON.parse(r) as Snap).entities) if (e.archetype === "occupant") { seen++; if (!revealed) early++; }
    }
    check(early === 0, `${bot.name}: no occupant entity in any frame before a den_open (${seen} after)`);
    const tells = bot.fx.filter((f) => f.kind === "den_tell"), jolts = bot.fx.filter((f) => f.kind === "jolt");
    check(tells.every((f) => !f.pos || !f.at || Math.hypot(f.pos[0]! - f.at[0]!, f.pos[2]! - f.at[1]!) <= 25), `${bot.name}: den_tell only within 24 m of the recipient (${tells.length})`);
    check(jolts.every((f) => !f.pos || !f.at || Math.hypot(f.pos[0]! - f.at[0]!, f.pos[2]! - f.at[1]!) <= 4.5), `${bot.name}: jolt fx only near the recipient (${jolts.length})`);
  }

  // ── Held hotbar item sync (shared real inventory only; updates on hotbar switch, omitted when empty) ──
  console.log("held item sync");
  {
    const aSlot0 = a.snap!.self.hotbar[0]?.itemId || "";
    check(!!aSlot0, `A starts with an item in slot 0 (${aSlot0})`);
    await waitFor(() => b.snap?.players.find((p) => p.id === a.id)?.held === aSlot0, 2000, "B sees A's slot-0 held item");
    check(b.snap?.players.find((p) => p.id === a.id)?.held === aSlot0, `B snapshot reports A.held=${aSlot0}`);
    const otherSlot = a.snap!.self.hotbar.findIndex((sl, idx) => idx > 0 && sl.itemId && sl.itemId !== aSlot0);
    if (otherSlot >= 0) {
      const want = a.snap!.self.hotbar[otherSlot]!.itemId;
      a.send({ t: "hotbar", slot: otherSlot });
      await waitFor(() => b.snap?.players.find((p) => p.id === a.id)?.held === want, 2000, "B sees A's switched held item");
      check(b.snap?.players.find((p) => p.id === a.id)?.held === want, `B snapshot updates A.held=${want} on hotbar switch`);
    }
    const emptySlot = a.snap!.self.hotbar.findIndex((sl) => !sl.itemId);
    if (emptySlot >= 0) {
      a.send({ t: "hotbar", slot: emptySlot });
      await waitFor(() => b.snap?.players.find((p) => p.id === a.id)?.held === undefined, 2000, "B sees A.held omitted on empty slot");
      check(b.snap?.players.find((p) => p.id === a.id)?.held === undefined, "B snapshot omits A.held on empty slot");
    }
  }

  console.log("PASS (split-reality leak test)");
  a.ws.close(); b.ws.close();
  // wait for the server to finish its graceful shutdown so its last log lines do not hit a closed pipe
  await new Promise<void>((res) => { server!.once("exit", () => res()); server!.kill(); setTimeout(res, 3000); });
  process.exit(0);
}

main().catch((e) => fail(String(e?.stack ?? e)));
