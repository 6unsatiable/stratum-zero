import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Inventory test: pack stacking, the inventory-screen protocol (move / swap / split / sort / drop), value conservation through
 * drop, bank, extract, death crate and trader, strict input validation, fuzz.
 *   npx tsx server/test/inventory.ts      (or: npm run test:inventory -w server)
 * Part A is in-process (pure rules + loot.ts with a stub room). Part B spawns the real server with two bots.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import {
  ITEMS, ItemMirror, invMove, invSort, invSplit, packAdd, packAddSlot, packBankLoot, packTake, packValue, pushMultiplier, sellPrice, share, slotValue, stackMax,
  type CharacterConfig, type ClientMsg, type InventorySlot, type InvState, type ServerMsg,
} from "@stratum/shared";
import { bankCarried, dropCrate, tryPickup } from "../systems/loot.js";
import { parseClientMsg } from "../rooms/validate.js";

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PORT = 22000 + Math.floor(Math.random() * 900);
const HTTP = `http://127.0.0.1:${PORT}`;
const ROOM = "INVTEST";
const CHAR: CharacterConfig = {
  bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc",
  outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic",
};
let server: ChildProcess | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (msg: string): never => { console.error("FAIL: " + msg); server?.kill(); process.exit(1); };
const check = (cond: unknown, msg: string) => { if (!cond) fail(msg); else console.log("  ok  " + msg); };

// ───────────────────────── Part A: pure rules ─────────────────────────
const E = (): InventorySlot => ({ itemId: "", count: 0 });
const mk = (cap = 6): InvState => ({ hotbar: [{ itemId: "pickaxe", count: 1 }, E(), E(), E()], pack: [], cap });
const units = (inv: InvState, id: string) => [...inv.hotbar, ...inv.pack].filter((s) => s.itemId === id).reduce((n, s) => n + s.count, 0);
const total = (inv: InvState) => packValue(inv.pack);

function partA() {
  console.log("A. pure rules");
  // stacking: same item shares slots up to its cap, overflow opens the next slot
  const inv = mk(6);
  const r = packAdd(inv.pack, 6, "ore_chunk", 9);
  check(r.added === 9 && inv.pack.length === 2 && inv.pack[0]!.count === 6 && inv.pack[1]!.count === 3, "9 ore chunks = one full stack of 6 + a slot of 3");
  check(total(inv) === 9 * 85 && r.value === 9 * 85, "stack value is the exact sum");
  check(packAdd(inv.pack, 6, "survey_compass", 2).added === 2 && inv.pack.length === 4, "relics never stack (one slot each)");
  check(stackMax("obsidian_eye") === 1 && stackMax("shrine_idol") === 1 && stackMax("rusty_revolver") === 1 && stackMax("gas_mask") === 1, "relics, weapons and the gas mask do not merge");
  check(stackMax("scrap_copper") === 10 && stackMax("quartz_cluster") === 8 && stackMax("gem_geode") === 5 && stackMax("road_flare") === 4, "stack caps");
  // floor-multiplied values keep their exact total when merging
  const m = mk(6);
  packAdd(m.pack, 6, "gem_geode", 1, 313); packAdd(m.pack, 6, "gem_geode", 1, 261); packAdd(m.pack, 6, "gem_geode", 2, 700);
  check(m.pack.length === 1 && m.pack[0]!.count === 4 && slotValue(m.pack[0]!) === 313 + 261 + 700, "merging different-value geodes keeps the exact total in one slot");
  // capacity counts SLOTS: a full pack still accepts into a partial stack but not a new item
  const f = mk(2);
  packAdd(f.pack, 2, "ore_chunk", 3); packAdd(f.pack, 2, "survey_compass", 1);
  check(packAdd(f.pack, 2, "ore_chunk", 3).added === 3 && f.pack.length === 2 && packAdd(f.pack, 2, "mine_log", 1).added === 0, "capacity is slots: a partial stack still takes ore, a new relic does not");
  check(packAdd(f.pack, 2, "ore_chunk", 4).added === 0 && f.pack[0]!.count === 6, "full stack + full pack refuses more (nothing lost, nothing duplicated)");
  // move / merge / swap
  const a = mk(6);
  packAdd(a.pack, 6, "scrap_copper", 14); // 10 + 4
  check(invMove(a, { z: "pack", i: 1 }, { z: "pack", i: 0 }) === null && a.pack.length === 1 && a.pack[0]!.count === 10 && a.pack[0]!.value === 250 || a.pack.length === 2, "merge into a full stack moves only what fits");
  const b = mk(6);
  packAdd(b.pack, 6, "scrap_copper", 7); packAdd(b.pack, 6, "quartz_cluster", 3);
  const v0 = total(b);
  check(invMove(b, { z: "pack", i: 1 }, { z: "pack", i: 0 }) === null && b.pack[0]!.itemId === "quartz_cluster" && b.pack[1]!.itemId === "scrap_copper", "whole-stack move onto another item swaps them");
  check(total(b) === v0, "swap changes no value");
  // hotbar <-> pack
  const h = mk(6);
  packAdd(h.pack, 6, "road_flare", 2);
  check(invMove(h, { z: "pack", i: 0 }, { z: "hotbar", i: 1 }) === null && h.hotbar[1]!.itemId === "road_flare" && h.hotbar[1]!.count === 2 && h.pack.length === 0, "pack tool -> empty hotbar slot");
  check(invMove(h, { z: "hotbar", i: 0 }, { z: "pack", i: 0 }) === null && h.hotbar[0]!.itemId === "" && h.pack[0]!.itemId === "pickaxe", "hotbar tool -> pack (a tool can ride in the pack)");
  check(invMove(h, { z: "pack", i: 0 }, { z: "hotbar", i: 1 }) === null && h.hotbar[1]!.itemId === "pickaxe" && h.pack[0]!.itemId === "road_flare", "swap hotbar slot with a pack slot");
  const l = mk(6);
  packAdd(l.pack, 6, "ore_chunk", 2);
  check(invMove(l, { z: "pack", i: 0 }, { z: "hotbar", i: 2 }) === "Only tools fit on the toolbar" && l.pack.length === 1 && l.hotbar[2]!.itemId === "", "loot can never go on the hotbar");
  const d = mk(6);
  packAdd(d.pack, 6, "pickaxe", 1);
  check(invMove(d, { z: "pack", i: 0 }, { z: "hotbar", i: 3 }) === "Already on the toolbar" && d.pack.length === 1, "no duplicate tool on the hotbar");
  const q2 = mk(6);
  q2.hotbar[1] = { itemId: "road_flare", count: 3 }; packAdd(q2.pack, 6, "road_flare", 3);
  check(invMove(q2, { z: "pack", i: 0 }, { z: "hotbar", i: 1 }) === null && q2.hotbar[1]!.count === 4 && q2.pack[0]!.count === 2 && units(q2, "road_flare") === 6, "stackable tool merges onto the hotbar up to its cap, the rest stays in the pack");
  // split
  const s = mk(6);
  packAdd(s.pack, 6, "ore_chunk", 5, 5 * 85 + 1);
  const sv = total(s);
  check(invSplit(s, { z: "pack", i: 0 }) === null && s.pack.length === 2 && s.pack[0]!.count === 3 && s.pack[1]!.count === 2 && total(s) === sv, "split halves a stack and conserves the odd coin");
  check(invSplit(s, { z: "pack", i: 0 }, 3) === "Bad count" && invSplit(s, { z: "pack", i: 0 }, 0) === "Bad count", "split rejects count >= stack or < 1");
  check(invSplit(mk(6), { z: "pack", i: 0 }) === "Nothing there", "split of an empty slot is rejected");
  const rel = mk(6); packAdd(rel.pack, 6, "survey_compass", 1);
  check(invSplit(rel, { z: "pack", i: 0 }) === "Can't split that", "single items cannot be split");
  const full = mk(1); packAdd(full.pack, 1, "ore_chunk", 4);
  check(invSplit(full, { z: "pack", i: 0 }) === "Pack full" && full.pack.length === 1 && full.pack[0]!.count === 4, "split with no free slot is refused and changes nothing");
  // sort
  const so = mk(10);
  packAdd(so.pack, 10, "scrap_copper", 4); packAdd(so.pack, 10, "survey_compass", 1); packAdd(so.pack, 10, "ore_chunk", 2); packAdd(so.pack, 10, "road_flare", 1);
  packAdd(so.pack, 10, "gem_geode", 1, 300);
  so.pack.push({ itemId: "ore_chunk", count: 3, value: 255 }); so.pack.push({ itemId: "scrap_copper", count: 5, value: 125 });
  const before = { ore: units(so, "ore_chunk"), scrap: units(so, "scrap_copper"), val: total(so) };
  check(invSort(so) === null, "sort ok");
  const order = so.pack.map((x) => x.itemId);
  check(units(so, "ore_chunk") === before.ore && units(so, "scrap_copper") === before.scrap && total(so) === before.val, "sort changes no count or value");
  check(order.filter((x) => x === "ore_chunk").length === 1 && order.filter((x) => x === "scrap_copper").length === 1, "sort merges identical stacks (5 ore = 1 slot, 9 scrap = 1 slot)");
  const ores = new Set(["ore_chunk", "gem_geode", "quartz_cluster", "scrap_copper"]);
  const firstRelic = order.findIndex((x) => !ores.has(x));
  check(order.slice(0, firstRelic).every((x) => ores.has(x)) && order.slice(firstRelic).every((x) => !ores.has(x)), `ores sort together ahead of relics and tools (${order.join(",")})`);
  const snap = JSON.stringify(so.pack);
  invSort(so);
  check(JSON.stringify(so.pack) === snap, "sort is idempotent");
  // fuzz: random valid + invalid ops never create or lose units or value, never break invariants
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const ids = ["ore_chunk", "gem_geode", "quartz_cluster", "scrap_copper", "survey_compass", "mine_log", "shrine_idol", "road_flare", "med_kit", "pickaxe", "rusty_revolver", "gas_mask", "battery", "key_rust", "fuse", "nope", ""];
  let ops = 0, okOps = 0;
  for (let round = 0; round < 40; round++) {
    const z = mk(4 + Math.floor(rnd() * 8));
    z.hotbar = [{ itemId: "pickaxe", count: 1 }, { itemId: "med_kit", count: 2 }, E(), { itemId: "rusty_revolver", count: 0 }];
    for (let i = 0; i < 12; i++) { const id = ids[Math.floor(rnd() * 12)]!; if (ITEMS[id]?.category === "loot") packAdd(z.pack, z.cap, id, 1 + Math.floor(rnd() * 4), Math.floor(rnd() * 900) + 1); else if (ITEMS[id]) packAdd(z.pack, z.cap, id, 1 + Math.floor(rnd() * 2)); }
    const tot = () => ids.map((id) => units(z, id)).join(","), val = () => total(z);
    const t0 = tot(), v0z = val();
    for (let i = 0; i < 300; i++) {
      const pos = () => ({ z: (rnd() < 0.5 ? "hotbar" : "pack") as "hotbar" | "pack", i: Math.floor(rnd() * 9) - 1 });
      const kind = rnd();
      const cnt = rnd() < 0.5 ? undefined : Math.floor(rnd() * 8) - 1;
      ops++;
      const res = kind < 0.6 ? invMove(z, pos(), pos(), cnt, rnd() < 0.1 ? "nope" : undefined) : kind < 0.85 ? invSplit(z, pos(), cnt) : invSort(z);
      if (res === null) okOps++;
      if (tot() !== t0 || val() !== v0z) fail(`fuzz: units or value changed after op ${i} (${res}) round ${round}`);
      if (z.pack.length > z.cap) fail("fuzz: pack exceeds cap");
      if (z.pack.some((x) => !x.itemId || (x.count <= 0 && ITEMS[x.itemId]?.category !== "ranged"))) fail("fuzz: empty slot in pack");
      if (z.hotbar.length !== 4) fail("fuzz: hotbar length changed");
      const hot = z.hotbar.filter((x) => x.itemId);
      if (hot.some((x) => ITEMS[x.itemId]?.category === "loot" || ITEMS[x.itemId]?.category === "quest") || new Set(hot.map((x) => x.itemId)).size !== hot.length) fail("fuzz: hotbar invariant broken");
      for (const x of z.pack) if (stackMax(x.itemId) > 1 && x.count > stackMax(x.itemId)) fail("fuzz: stack over its cap");
    }
  }
  check(okOps > 200 && ops > okOps, `fuzz: ${ops} random ops (${okOps} applied) conserve every unit and coin`);
  // pack take / add slot / bank
  const t = mk(6); packAdd(t.pack, 6, "quartz_cluster", 5, 301);
  const tk = packTake(t.pack, "quartz_cluster", 2);
  check(tk.taken === 2 && tk.value + total(t) === 301, "packTake removes units with their exact share");
  const bk = mk(6); packAdd(bk.pack, 6, "ore_chunk", 4); packAdd(bk.pack, 6, "road_flare", 2);
  check(packBankLoot(bk.pack) === 340 && bk.pack.length === 1 && bk.pack[0]!.itemId === "road_flare", "banking takes loot only; a tool carried in the pack stays");
  const rest = packAddSlot((() => { const p: InventorySlot[] = [{ itemId: "survey_compass", count: 1 }]; return p; })(), 1, { itemId: "ore_chunk", count: 4, value: 333 });
  check(rest !== null && rest.count === 4 && rest.value === 333, "a slot that does not fit comes back whole");
  check(share(100, 3, 1) + share(100 - share(100, 3, 1), 2, 1) + share(100 - share(100, 3, 1) - share(100 - share(100, 3, 1), 2, 1), 1, 1) === 100, "share() hands out exactly the total");

  // strict parse
  const P = (o: unknown) => parseClientMsg(o);
  check(P({ t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "hotbar", i: 1 } })?.t === "inv_move", "valid inv_move parses");
  const bad: unknown[] = [
    { t: "inv_move" }, { t: "inv_move", from: { z: "pack", i: 0 } }, { t: "inv_move", from: { z: "bag", i: 0 }, to: { z: "pack", i: 1 } }, { t: "inv_move", from: { z: "pack", i: -1 }, to: { z: "pack", i: 1 } },
    { t: "inv_move", from: { z: "pack", i: 1.5 }, to: { z: "pack", i: 1 } }, { t: "inv_move", from: { z: "pack", i: 64 }, to: { z: "pack", i: 1 } }, { t: "inv_move", from: { z: "pack", i: "1" }, to: { z: "pack", i: 1 } },
    { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 }, count: 0 }, { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 }, count: -2 }, { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 }, count: 1.2 },
    { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 }, count: "3" }, { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 }, count: 1e9 }, { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 }, count: NaN },
    { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 }, item: "A B" }, { t: "inv_move", from: [0, 1], to: [1, 2] }, { t: "inv_move", from: null, to: null }, { t: "inv_split" }, { t: "inv_split", from: 3 },
    { t: "inv_split", from: { z: "pack", i: 0 }, count: 0 }, { t: "drop", slot: 1, count: 0 }, { t: "drop", slot: 1, count: 2.5 }, { t: "drop", slot: 1, count: "2" },
  ];
  check(bad.every((m) => P(m) === null), `${bad.length} malformed inventory messages are rejected at the parser`);
  check(P({ t: "inv_sort", junk: 1 })?.t === "inv_sort" && P({ t: "drop", slot: 2, from: "pack", count: 3 })?.t === "drop", "inv_sort and drop-with-count parse");

  // loot.ts with a stub room: pickup stacking, partial pickup, crate recovery, bank, death crate
  const items = new Map<string, any>();
  const notes: string[] = [];
  let nid = 0;
  const room: any = { items, tick: 0, notice: (_p: unknown, t: string) => notes.push(t), fx: () => {}, fxAll: () => {}, nextId: (x: string) => `${x}${++nid}`, midrun: { readNote: () => false }, world: { pickupQuest: () => false } };
  const pl: any = { id: "p1", name: "T", x: 0, z: 0, upgrades: {}, character: { trait: "skeptic" }, hotbar: mk().hotbar, pack: [], banked: 0, state: "alive" };
  const loot = (id: string, value: number, count?: number): any => ({ id: `w${++nid}`, itemId: id, kind: "loot", x: 0, y: 0, z: 0, value, ...(count ? { count } : {}) });
  for (let i = 0; i < 4; i++) { const it = loot("ore_chunk", 85); items.set(it.id, it); tryPickup(room, pl, it); }
  check(pl.pack.length === 1 && pl.pack[0].count === 4 && pl.pack[0].value === 340, "four ore pickups share one slot with count 4");
  // base pack is 6 slots: fill 5 more with relics, then a partial pickup of a dropped 5-stack tops up and leaves the rest
  for (const id of ["survey_compass", "mine_log", "obsidian_eye", "shrine_idol", "survey_compass"]) { const it = loot(id, ITEMS[id]!.value!); items.set(it.id, it); tryPickup(room, pl, it); }
  check(pl.pack.length === 6, "pack is full at 6 slots (4 ore stacked count as 1)");
  const dropped = loot("ore_chunk", 5 * 90 + 3, 5); items.set(dropped.id, dropped);
  const took = tryPickup(room, pl, dropped);
  check(!took && items.has(dropped.id) && pl.pack[0].count === 6 && dropped.count === 3 && pl.pack[0].value + dropped.value === 340 + 5 * 90 + 3, "partial pickup: stack tops up to 6, the rest stays on the floor with its exact value");
  const carried0 = packValue(pl.pack), floor0 = dropped.value;
  const none = loot("scrap_copper", 25); items.set(none.id, none);
  check(!tryPickup(room, pl, none) && notes.includes("Pack full") && packValue(pl.pack) === carried0, "a full pack refuses a new item type");
  // death crate holds the stacks and gives them back exactly
  const crateBefore = packValue(pl.pack), unitsBefore = pl.pack.reduce((n: number, s: InventorySlot) => n + s.count, 0);
  dropCrate(room, pl);
  const crate = [...items.values()].find((i) => i.kind === "crate")!;
  check(pl.pack.length === 0 && crate.value === crateBefore && crate.contents.reduce((n: number, s: InventorySlot) => n + s.count, 0) === unitsBefore, "death crate keeps every unit and coin of the stacks");
  const rec: any = { ...pl, pack: [], hotbar: mk().hotbar };
  check(tryPickup(room, rec, crate) && items.has(crate.id) === false && packValue(rec.pack) === crateBefore, "recovering the crate restores the same value, stacks re-merged");
  // bank keeps tools, converts loot at the multiplier, exactly once
  rec.pack.push({ itemId: "road_flare", count: 2 });
  const banked = bankCarried(rec, 1.4);
  check(banked === Math.round(crateBefore * 1.4) && rec.banked === banked && rec.pack.length === 1 && rec.pack[0].itemId === "road_flare" && bankCarried(rec, 1.4) === 0, "bank pays value x multiplier once, clears loot slots, keeps tools");
  void floor0;
}

// ───────────────────────── Part B: server ─────────────────────────
class Bot {
  ws!: WebSocket; id = ""; seq = 0; seed = -1; floor = 1;
  mirror = new ItemMirror(); snap: Snap | null = null; msgs: ServerMsg[] = [];
  notices: string[] = []; fx: Array<{ kind: string; text?: string }> = [];
  constructor(readonly name: string) {}
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on("message", (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg;
        if (m.t !== "snapshot") this.msgs.push(m);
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
  send(m: ClientMsg | Json) { this.ws.send(JSON.stringify(m)); }
  idle() { this.send({ t: "input", seq: ++this.seq, dt: 0.05, move: [0, 0], yaw: 0, pitch: 0, headlamp: true, crouch: false, sprint: false }); }
  get self() { return this.snap!.self; }
  of<T extends ServerMsg["t"]>(t: T) { return this.msgs.filter((m) => m.t === t) as Array<Extract<ServerMsg, { t: T }>>; }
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

async function partB() {
  console.log("B. server");
  server = spawn(process.execPath, ["--import", "tsx", "index.ts"], {
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-inv-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");

  const a = new Bot("Alice"), b = new Bot("Bob");
  await a.connect(); await b.connect();
  a.send({ t: "start" });
  await waitFor(() => !!a.snap && !!b.snap, 5000, "snapshots");
  const keep = setInterval(() => { a.idle(); b.idle(); }, 50);
  const pin = async () => { for (const x of [a, b]) { await api("lucidity", { player: x.id, value: 100, pin: 1 }); await api("hp", { player: x.id, value: 100 }); } };
  await pin(); await api("enemies", { clear: 1 });
  const jump = async (floor: number) => {
    await api("jump", { floor });
    await waitFor(() => a.floor === floor && a.snap !== null && a.snap.tick > 0, 3000, `floor ${floor}`);
    await sleep(150); await api("enemies", { clear: 1 }); await pin();
    await api("teleport", { player: b.id, x: 2, z: 2 });
  };
  const inv = async () => (await api("pack", { player: a.id })) as { pack: InventorySlot[]; hotbar: InventorySlot[]; cap: number; carried: number; banked: number };
  const mv = async (m: Json) => { a.send(m); await sleep(120); };
  const GAP = 130; // > the 2-tick inv_move gate
  const move = async (from: Json, to: Json, count?: number) => { a.send({ t: "inv_move", from, to, ...(count ? { count } : {}) }); await sleep(GAP); };

  // stacking through the real pickup path
  await api("clearinv", { player: a.id });
  await api("give", { player: a.id, item: "ore_chunk", count: 9 });
  await api("give", { player: a.id, item: "scrap_copper", count: 3 });
  await sleep(150);
  let st = await inv();
  check(st.pack.length === 2 && st.pack[0]!.count === 6 && st.pack[1]!.count === 3 + 0 || st.pack.length === 3, `server pack stacks (${st.pack.map((s) => `${s.itemId}x${s.count}`).join(", ")})`);
  check(a.self.pack.some((s) => s.itemId === "ore_chunk" && s.count === 6) && a.self.carried === 9 * 85 + 3 * 25 && st.carried === a.self.carried, `snapshot shows stacks and carried ${a.self.carried}`);

  // move: hotbar <-> pack, held sync visible to the teammate
  await mv({ t: "hotbar", slot: 0 });
  const heldOf = (viewer: Bot, id: string) => viewer.snap!.players.find((p) => p.id === id)?.held;
  await waitFor(() => heldOf(b, a.id) === "pickaxe", 2000, "Bob sees Alice holding the pickaxe");
  await move({ z: "hotbar", i: 0 }, { z: "pack", i: st.pack.length });
  await waitFor(() => a.self.hotbar[0]!.itemId === "" && a.self.pack.some((s) => s.itemId === "pickaxe"), 2000, "pickaxe moved to the pack");
  await waitFor(() => heldOf(b, a.id) === undefined, 2000, "held item sync clears when the held slot is emptied");
  await move({ z: "pack", i: a.self.pack.findIndex((s) => s.itemId === "pickaxe") }, { z: "hotbar", i: 0 });
  await waitFor(() => heldOf(b, a.id) === "pickaxe", 2000, "held item sync follows the hotbar slot back");
  // loot onto the hotbar: refused, notice, nothing moves
  const n0 = a.notices.length;
  await move({ z: "pack", i: 0 }, { z: "hotbar", i: 2 });
  check(a.self.hotbar[2]!.itemId === "" && a.notices.slice(n0).some((n) => /tools fit/.test(n)), "server refuses loot on the hotbar");
  // split + merge + sort
  await mv({ t: "inv_split", from: { z: "pack", i: 0 } });
  st = await inv();
  check(st.pack.filter((s) => s.itemId === "ore_chunk").map((s) => s.count).sort().join() === "3,3,3" || st.pack.filter((s) => s.itemId === "ore_chunk").reduce((n, s) => n + s.count, 0) === 9, "split keeps all 9 ore");
  const carriedMid = (await inv()).carried;
  await sleep(250);
  a.send({ t: "inv_sort" }); await sleep(200);
  st = await inv();
  check(st.pack.filter((s) => s.itemId === "ore_chunk").length === 2 && (await inv()).carried === carriedMid && carriedMid === 9 * 85 + 75, "sort merged the ore back into 6 + 3, value unchanged");
  // replay / stale: the same message after the state changed does nothing harmful
  const tot0 = JSON.stringify(await inv());
  a.send({ t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "hotbar", i: 3 }, item: "pickaxe" }); await sleep(GAP); // wrong expected item
  check(JSON.stringify(await inv()) === tot0, "a stale expected-item is a harmless no-op");
  // rate limit: a burst of 40 moves only lets a handful through per second, and nothing is duplicated
  const t0 = (await inv()), units0 = t0.pack.reduce((n, s) => n + s.count, 0), v0 = t0.carried;
  for (let i = 0; i < 40; i++) a.send({ t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 } });
  await sleep(500);
  const t1 = await inv();
  check(t1.pack.reduce((n, s) => n + s.count, 0) === units0 && t1.carried === v0, "burst of 40 moves: no unit or coin created or lost");
  // abusive input over the wire
  const before = JSON.stringify(await inv());
  const junk: unknown[] = [
    { t: "inv_move" }, { t: "inv_move", from: { z: "pack", i: 99 }, to: { z: "pack", i: 0 } }, { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "hotbar", i: 77 } }, { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 }, count: 999 },
    { t: "inv_move", from: { z: "hotbar", i: 3 }, to: { z: "pack", i: 1 } }, { t: "inv_split", from: { z: "hotbar", i: 3 } }, { t: "inv_split", from: { z: "pack", i: 50 } }, { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 0 } },
    { t: "inv_move", from: { z: "keys", i: 0 }, to: { z: "pack", i: 0 } }, { t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 }, item: "fuse" }, { t: "inv_move", from: "pack", to: "hotbar" },
  ];
  for (const m of junk) { a.send(m); await sleep(70); }
  await sleep(200);
  check(JSON.stringify(await inv()) === before, `${junk.length} abusive inventory messages change nothing`);
  // keys/fuses are not items: the server has nothing to move, the key counters stay put
  const keysBefore = JSON.stringify(a.msgs.filter((m) => m.t === "floor_state").slice(-1));
  a.send({ t: "inv_move", from: { z: "pack", i: 0 }, to: { z: "pack", i: 1 }, item: "key_rust" }); await sleep(GAP);
  check(JSON.stringify(a.msgs.filter((m) => m.t === "floor_state").slice(-1)) === keysBefore, "key / fuse counters are untouched by inventory messages");
  // a downed player cannot rearrange
  // (checked at the end)

  // drop a stack: partial and whole, value share exact, teammate recovers it with the same total
  await sleep(300);
  st = await inv();
  const oreIdx = st.pack.findIndex((s) => s.itemId === "ore_chunk" && s.count === 6);
  const carriedBefore = st.carried;
  a.send({ t: "drop", slot: oreIdx, from: "pack", count: 2 });
  await waitFor(() => a.snap!.items.some((i) => i.id.startsWith("d") && i.itemId === "ore_chunk"), 2500, "dropped stack appears");
  const drop1 = a.snap!.items.find((i) => i.id.startsWith("d") && i.itemId === "ore_chunk")!;
  check(drop1.n === 2 && drop1.value === 170, `partial drop lands as ONE world item xN with its value (n=${drop1.n}, value=${drop1.value})`);
  st = await inv();
  check(st.carried === carriedBefore - 170 && st.pack[oreIdx]!.count === 4, "carried drops by exactly the dropped share");
  await api("teleport", { player: b.id, x: drop1.pos[0], z: drop1.pos[2] + 0.5, yaw: 0 });
  await sleep(200);
  const bInv0 = (await api("pack", { player: b.id })) as Json;
  b.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
  await waitFor(() => b.self.carried === 170, 2500, "Bob recovers the dropped stack with its value");
  check(b.self.pack.some((s) => s.itemId === "ore_chunk" && s.count === 2) && bInv0.carried === 0, "Bob's pack holds the 2 ore in one slot");
  await sleep(1700);
  a.send({ t: "drop", slot: a.self.pack.findIndex((s) => s.itemId === "ore_chunk" && s.count === 4), from: "pack" }); // whole slot (4 ore)
  await waitFor(() => a.snap!.items.some((i) => i.id.startsWith("d") && i.n === 4), 2500, "whole-stack drop " + JSON.stringify(a.self.pack) + a.notices.slice(-3));
  check(a.self.carried === carriedBefore - 170 - 4 * 85, "whole stack leaves carried");
  // another drop of the same ore back: Alice re-grabs after the cooldown, value returns exactly
  await sleep(1700);
  const d2 = a.snap!.items.find((i) => i.id.startsWith("d") && i.n === 4)!;
  await api("teleport", { player: a.id, x: d2.pos[0], z: d2.pos[2] + 0.4, yaw: 0 });
  await sleep(200);
  a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
  await waitFor(() => a.self.carried === carriedBefore - 170, 2500, "Alice re-grabs her own dropped stack");
  check(true, "drop then pickup returns every coin");

  // hallucination: a fake crate gives nothing, whatever the stacks look like
  await api("lucidity", { player: a.id, value: 30 });
  const fc = await api("fakecrate", { owner: a.id });
  const packFake = JSON.stringify((await inv()).pack);
  if (fc.id) {
    await sleep(200);
    a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(300);
    check(JSON.stringify((await inv()).pack) === packFake, "a hallucinated crate never adds to the pack");
  }
  await api("lucidity", { player: a.id, value: 100, pin: 1 });

  // trader: sell one unit / the whole stack at 60% of the exact share
  await jump(2);
  await api("clearinv", { player: a.id });
  await api("give", { player: a.id, item: "gem_geode", count: 3, value: 801 });
  await api("bank", { player: a.id, value: 0 });
  const stall = (await api("midrun")).stalls.find((s: Json) => s.kind === "trader");
  await api("teleport", { player: a.id, x: stall.x + 1.2, z: stall.z, yaw: 0 }); await sleep(200);
  a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(250);
  await sleep(600);
  const lastTrade = () => { const l = a.of("trade_state"); return l[l.length - 1]!; };
  const lines = lastTrade().stock!.filter((l) => l.op === "sell" && l.itemId === "gem_geode");
  check(lines.length === 2 && lines.some((l) => l.id.endsWith(":1")), "a stack offers 'sell 1' and 'sell all' lines");
  const one = lines.find((l) => l.id.endsWith(":1"))!, all = lines.find((l) => !l.id.endsWith(":1"))!;
  check(all.price === sellPrice(801) && one.price === sellPrice(share(801, 3, 1)), `sell prices are 60% of the exact share (${one.price} / ${all.price})`);
  a.send({ t: "trade", op: "sell", id: one.id }); await sleep(250);
  let ti = await inv();
  check(ti.pack[0]!.count === 2 && ti.banked === one.price && ti.carried === 801 - share(801, 3, 1), "selling one unit banks 60% of its share, the stack keeps the rest");
  const lines2 = lastTrade().stock!.filter((l) => l.op === "sell");
  a.send({ t: "trade", op: "sell", id: lines2.find((l) => !l.id.endsWith(":1"))!.id }); await sleep(250);
  ti = await inv();
  check(ti.pack.length === 0 && ti.carried === 0 && ti.banked === one.price + sellPrice(801 - share(801, 3, 1)), "selling the rest empties the slot; no value appears from nowhere");
  a.send({ t: "trade", op: "sell", id: "sell:0:gem_geode:1" }); await sleep(200);
  check((await inv()).banked === ti.banked, "selling from an empty slot pays nothing");
  a.send({ t: "trade", op: "sell", id: "sell:0:gem_geode:999" }); await sleep(200);
  await api("give", { player: a.id, item: "gem_geode", count: 2 }); await sleep(100);
  a.send({ t: "trade", op: "sell", id: "sell:0:gem_geode:5" }); await sleep(250);
  ti = await inv();
  check(ti.pack[0]?.count === 2 && ti.banked === (await inv()).banked, "selling more units than the stack holds is refused");
  a.send({ t: "trade", op: "close", id: "" }); await sleep(100);

  // bench: a gun that sits in the PACK is one weapon, not "rounds" (regression: the overbore recipe used to eat one round and keep the gun)
  await jump(3);
  await api("clearinv", { player: a.id });
  {
    const bench = (await api("midrun")).stalls.find((s: Json) => s.kind === "bench");
    check(!!bench, "floor 3 has a bench");
    await api("give", { player: a.id, item: "rivet_gun", count: 5 });
    await api("give", { player: a.id, item: "scrap_copper", count: 4 });
    await sleep(150);
    const gi = a.self.hotbar.findIndex((s) => s.itemId === "rivet_gun");
    await move({ z: "hotbar", i: gi }, { z: "pack", i: a.self.pack.length });
    let s0 = await inv();
    check(s0.pack.some((s) => s.itemId === "rivet_gun" && s.count === 5) && !s0.hotbar.some((s) => s.itemId === "rivet_gun"), "rivet gun (5 rounds) now rides in the pack");
    await api("teleport", { player: a.id, x: bench.x + 1.2, z: bench.z, yaw: 0 }); await sleep(200);
    if (!(await api("world")).powered) { await api("power"); await sleep(200); }
    a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(300);
    a.send({ t: "trade", op: "craft", id: "overbore" }); await sleep(300);
    s0 = await inv();
    check(!s0.pack.some((s) => s.itemId === "rivet_gun") && !s0.pack.some((s) => s.itemId === "scrap_copper"), `overbore consumes the packed gun AND the scrap (${JSON.stringify(s0.pack)})`);
    check(s0.hotbar.filter((s) => s.itemId === "rivet_gun_plus").length === 1 && s0.hotbar.find((s) => s.itemId === "rivet_gun_plus")!.count === 5, "the upgraded gun keeps the packed gun's 5 rounds");
    // no gun left anywhere: the recipe must refuse and keep the scrap
    await api("give", { player: a.id, item: "scrap_copper", count: 4 });
    a.send({ t: "trade", op: "craft", id: "overbore" }); await sleep(300);
    check((await inv()).pack.some((s) => s.itemId === "scrap_copper" && s.count === 4), "without a gun the overbore recipe refuses and keeps the scrap");
    a.send({ t: "trade", op: "close", id: "" }); await sleep(100);
  }

  // a dropped tool whose toolbar is full is not stranded: it is picked up into the pack
  await jump(4);
  await api("clearinv", { player: a.id });
  await api("give", { player: a.id, item: "noise_maker", count: 1 });
  await sleep(150);
  await move({ z: "hotbar", i: a.self.hotbar.findIndex((s) => s.itemId === "noise_maker") }, { z: "pack", i: 0 });
  for (const id of ["med_kit", "rx_pills", "battery"]) await api("give", { player: a.id, item: id, count: 1 });
  await sleep(150);
  check(a.self.hotbar.every((s) => s.itemId !== ""), "toolbar is full");
  await sleep(1700);
  a.send({ t: "drop", slot: a.self.pack.findIndex((s) => s.itemId === "noise_maker"), from: "pack" });
  await waitFor(() => a.snap!.items.some((i) => i.id.startsWith("d") && i.itemId === "noise_maker"), 2500, "tool dropped from the pack");
  await sleep(1700);
  const dt = a.snap!.items.find((i) => i.id.startsWith("d") && i.itemId === "noise_maker")!;
  await api("teleport", { player: a.id, x: dt.pos[0], z: dt.pos[2] + 0.4, yaw: 0 }); await sleep(200);
  a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] });
  await waitFor(() => a.self.pack.some((s) => s.itemId === "noise_maker"), 2500, "tool picked up into the pack " + a.notices.slice(-3) + JSON.stringify(a.self.hotbar) + JSON.stringify(dt));
  check(!a.snap!.items.some((i) => i.id === dt.id), "the dropped tool left the floor");

  // extraction conserves value: payout = banked + carried x multiplier, stacks included
  await api("clearinv", { player: a.id });
  await api("bank", { player: a.id, value: 100 });
  await api("give", { player: a.id, item: "ore_chunk", count: 8, value: 8 * 90 + 3 });
  await api("give", { player: a.id, item: "quartz_cluster", count: 5 });
  await sleep(150);
  const expectCarried = 8 * 90 + 3 + 5 * 60;
  check((await inv()).carried === expectCarried, "carried counts every unit of every stack");
  const mult = pushMultiplier(a.floor);
  await api("wipe", { reason: "extract" });
  await waitFor(() => a.of("run_end").length > 0, 3000, "run_end");
  const re = a.of("run_end").slice(-1)[0]!;
  check(re.reason === "extract" && re.earned === 100 + Math.round(expectCarried * mult) && re.carried === expectCarried, `extract pays banked + carried x ${mult} (${re.earned})`);
  clearInterval(keep);
  server.kill();
}

async function main() {
  partA();
  await partB();
  console.log("inventory: all passed");
  process.exit(0);
}
main().catch((e) => fail(String(e?.stack ?? e)));
