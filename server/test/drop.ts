import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Item-drop integration test: two clients, server-authoritative drop of hotbar tools and pack loot.
 *   npx tsx server/test/drop.ts      (or: npm run test:drop -w server)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import { CELL_SIZE, generateLevel, isWalkable, ItemMirror, type CharacterConfig, type ClientMsg, type ServerMsg } from "@stratum/shared";
import { populateFloor } from "../systems/loot.js";

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PORT = 21000 + Math.floor(Math.random() * 900);
const HTTP = `http://127.0.0.1:${PORT}`;
const ROOM = "DROPTEST";
const CHAR: CharacterConfig = {
  bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc",
  outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic",
};
let server: ChildProcess | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (msg: string): never => { console.error("FAIL: " + msg); server?.kill(); process.exit(1); };
const check = (cond: unknown, msg: string) => { if (!cond) fail(msg); else console.log("  ok  " + msg); };

class Bot {
  ws!: WebSocket; id = ""; seq = 0; seed = -1; floor = 1;
  mirror = new ItemMirror(); snap: Snap | null = null; raw: string[] = [];
  notices: string[] = []; fx: Array<{ kind: string; text?: string }> = [];
  constructor(readonly name: string) {}
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on("message", (d) => {
        const txt = d.toString(); this.raw.push(txt);
        const m = JSON.parse(txt) as ServerMsg;
        if (m.t === "joined") this.id = m.id;
        else if (m.t === "floor_init") { this.mirror.reset(); this.seed = m.seed; this.floor = m.floor; }
        else if (m.t === "snapshot") { m.items = this.mirror.apply(m); this.snap = m; }
        else if (m.t === "notice") this.notices.push(m.text);
        else if (m.t === "fx") this.fx.push({ kind: m.kind, text: m.text });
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
  idle(yaw = 0) { this.send({ t: "input", seq: ++this.seq, dt: 0.05, move: [0, 0], yaw, pitch: 0, headlamp: true, crouch: false, sprint: false }); }
  get self() { return this.snap!.self; }
  held() { return this.self.hotbar.filter((s) => s.itemId).map((s) => s.itemId); }
  dropped() { return this.snap!.items.filter((i) => i.id.startsWith("d")); }
}

async function api(cmd: string, params: Record<string, string | number> = {}): Promise<Json> {
  const q = new URLSearchParams({ room: ROOM, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  return (await fetch(`${HTTP}/__test/${cmd}?${q}`)).json();
}
async function waitFor(cond: () => boolean, ms: number, what: string) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (cond()) return; await sleep(25); }
  fail("timeout waiting for " + what);
}

async function main() {
  server = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-drop-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");

  const a = new Bot("Alice"), b = new Bot("Bob");
  await a.connect(); await b.connect();
  a.send({ t: "start" });
  await waitFor(() => !!a.snap && !!b.snap, 4000, "snapshots");
  const keep = setInterval(() => { a.idle(); b.idle(); }, 50);
  await api("lucidity", { player: a.id, value: 100, pin: 1 }); await api("lucidity", { player: b.id, value: 100, pin: 1 });
  await api("enemies", { clear: 1 });

  // open 3-cell column (no barricade/door/secret) so the toss lands in the open facing -Z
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
    if (!spot) fail("no open 3-cell column");
    const [sx, sy] = spot!;
    await api("teleport", { player: a.id, x: sx * CELL_SIZE + 1.5, z: sy * CELL_SIZE + 2.5, yaw: 0 });
    await api("teleport", { player: b.id, x: sx * CELL_SIZE + 2.5, z: sy * CELL_SIZE + 2.5, yaw: 0 });
    await sleep(200);
  }
  // give B something private-leak-checkable: a private entity owned by A must never reach B
  const priv = await api("spawn", { owner: a.id, arch: "static_husk", inert: 1 });

  // ── hotbar tool drop ──
  await api("give", { player: a.id, item: "rusty_revolver", count: 3 });
  await sleep(150);
  const gunSlot = a.self.hotbar.findIndex((s) => s.itemId === "rusty_revolver");
  check(gunSlot >= 0, "Alice holds a revolver");
  a.send({ t: "drop", slot: gunSlot });
  await waitFor(() => a.dropped().length === 1, 2000, "dropped item appears in Alice's snapshot");
  const d1 = a.dropped()[0]!;
  check(d1.kind === "tool" && d1.itemId === "rusty_revolver", "drop became a normal world tool item with a server id");
  check(!a.held().includes("rusty_revolver"), "slot emptied server-side");
  await waitFor(() => b.dropped().length === 1, 2000, "Bob sees the dropped item via item sync");
  check(b.dropped()[0]!.id === d1.id, "Bob's delta stream carries the same server-owned id");
  check(a.fx.some((f) => f.kind === "drop"), "drop fx broadcast");
  check(a.notices.some((n) => /Dropped/.test(n)), "dropper gets a notice");

  // ── cooldown: dropper can't instantly re-grab it, teammate can ──
  a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
  await sleep(150);
  check(!a.held().includes("rusty_revolver") && a.dropped().length === 1, "dropper pickup is blocked during the cooldown");
  await waitFor(() => !a.self.prompt, 1500, "stale pre-drop snapshot to clear");
  check(!a.self.prompt, "no pickup prompt for the dropper during the cooldown");
  // Bob stands next to the item and takes it at once
  const it = (await api("state")); void it;
  await api("teleport", { player: b.id, x: d1.pos[0], z: d1.pos[2] + 0.6, yaw: 0 });
  await sleep(150);
  b.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
  await waitFor(() => b.held().includes("rusty_revolver"), 2000, "Bob picks up Alice's drop");
  check(b.self.hotbar.find((s) => s.itemId === "rusty_revolver")!.count === 3, "rounds preserved through drop and pickup");
  await waitFor(() => a.dropped().length === 0 && b.dropped().length === 0, 2000, "item removed from both streams");
  check(true, "picked-up drop is deleted for everyone");

  // ── dropper can re-grab after the cooldown ──
  b.send({ t: "drop", slot: b.self.hotbar.findIndex((s) => s.itemId === "rusty_revolver") });
  await waitFor(() => b.dropped().length === 1, 2000, "Bob drops it back");
  const d2 = b.dropped()[0]!;
  await api("teleport", { player: a.id, x: d2.pos[0], z: d2.pos[2] + 0.6, yaw: 0 });
  await sleep(1800);
  a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
  await waitFor(() => a.held().includes("rusty_revolver"), 2000, "Alice picks it up after the cooldown");

  // ── pack loot: value leaves carried, can be recovered by anyone ──
  await api("teleport", { player: a.id, x: d2.pos[0], z: d2.pos[2] + 0.2, yaw: 0 });
  await api("give", { player: a.id, item: "quartz_cluster" });
  await api("give", { player: a.id, item: "ore_chunk" });
  await sleep(150);
  const carried0 = a.self.carried;
  const packLen0 = a.self.pack.length;
  check(carried0 >= 145 && packLen0 >= 2, `Alice carries loot (${carried0})`);
  const oreIdx = a.self.pack.findIndex((s) => s.itemId === "ore_chunk");
  a.send({ t: "drop", slot: oreIdx, from: "pack" });
  await waitFor(() => a.self.pack.length === packLen0 - 1, 2000, "pack shrinks");
  check(a.self.carried === carried0 - 85, `carried value drops by the item's value (${carried0} -> ${a.self.carried}); dropped loot is not counted for bank/extract`);
  await waitFor(() => a.dropped().some((i) => i.kind === "loot" && i.itemId === "ore_chunk" && i.value === 85), 2000, "ore chunk dropped as loot with its value");
  await sleep(1700);
  const carriedAfter = a.self.carried;
  const ore = a.dropped().find((i) => i.itemId === "ore_chunk")!;
  await api("teleport", { player: b.id, x: ore.pos[0], z: ore.pos[2] + 0.5, yaw: 0 });
  await sleep(150);
  const bCarried = b.self.carried;
  b.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
  await waitFor(() => b.self.carried === bCarried + 85, 2000, "Bob recovers the ore: counts for him");
  check(a.self.carried === carriedAfter, "Alice's total is unaffected by Bob's pickup");

  // ── invalid / abusive input ──
  const nBefore = a.dropped().length, packBefore = a.self.pack.length;
  for (const m of [
    { t: "drop", slot: 99 }, { t: "drop", slot: 99, from: "pack" }, { t: "drop", slot: -3 }, { t: "drop", slot: "x" }, { t: "drop", slot: 1.5e9, from: "pack" }, { t: "drop" },
  ]) a.ws.send(JSON.stringify(m));
  const emptySlot = a.self.hotbar.findIndex((s) => !s.itemId);
  await sleep(400);
  a.send({ t: "drop", slot: emptySlot });
  await sleep(300);
  check(a.dropped().length === nBefore && a.self.pack.length === packBefore, "bad slot / empty slot / malformed drops are rejected");
  // rate limit: spam drops of a stack, only the first lands inside the window
  await api("give", { player: a.id, item: "med_kit" }); await api("give", { player: a.id, item: "road_flare" }); await api("give", { player: a.id, item: "rx_pills" });
  await sleep(500);
  const held0 = a.held().length;
  for (let i = 0; i < 4; i++) a.send({ t: "drop", slot: a.self.hotbar.findIndex((s) => s.itemId) });
  await sleep(100);
  check(a.held().length >= held0 - 1, `rate limit stops drop spam (${held0} -> ${a.held().length} items)`);
  await sleep(500);

  // ── no private-entity leakage ──
  const bRaw = b.raw.join("\n");
  check(!!priv.id && !bRaw.includes(`"${priv.id}"`), "Bob's frames never mention Alice's private entity");
  check(!/"droppedBy"|"noPickupUntil"/.test(bRaw), "internal drop bookkeeping never reaches clients");
  check(b.snap!.items.every((i) => !(i as Json).droppedBy && !(i as Json).contents), "no server-only item fields on the wire");

  // ── downed players can't drop ──
  await api("give", { player: a.id, item: "shovel" });
  await sleep(300);
  await api("hp", { player: a.id, value: 0 });
  await waitFor(() => a.self.state !== "alive", 2000, "Alice downed");
  const heldDown = a.held().length, groundDown = a.dropped().length;
  await sleep(400);
  a.send({ t: "drop", slot: a.self.hotbar.findIndex((s) => s.itemId) });
  await sleep(300);
  check(a.held().length === heldDown && a.dropped().length === groundDown, "downed player cannot drop");

  clearInterval(keep);
  console.log("PASS (drop test)");
  a.ws.close(); b.ws.close();
  await new Promise<void>((res) => { server!.once("exit", () => res()); server!.kill(); setTimeout(res, 3000); });
  process.exit(0);
}
main().catch((e) => fail(String(e?.stack ?? e)));
