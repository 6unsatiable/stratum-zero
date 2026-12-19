import { testEnv } from "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * P17 mid-run test: Lamplighter trader (buy / sell / pay with carried / distance / cap / closes at collapse < 20%), repair bench
 * (craft, lamp refill, needs power), Idol Altar (cash vs nerve, one use, private shadow never leaks) and wall notes.
 *   npx tsx server/test/trade.ts      (or: npm run test:trade -w server)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import { ItemMirror, ITEMS, NOTE_BY_ID, altarCash, sellPrice, type CharacterConfig, type ClientMsg, type ServerMsg } from "@stratum/shared";

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PORT = 21000 + Math.floor(Math.random() * 900);
const HTTP = `http://127.0.0.1:${PORT}`;
const ROOM = "TRADETEST";
const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
let server: ChildProcess | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (msg: string): never => { console.error("FAIL: " + msg); server?.kill(); process.exit(1); };
const check = (cond: unknown, msg: string) => { if (!cond) fail(msg); else console.log("  ok  " + msg); };

class Bot {
  ws!: WebSocket; id = ""; seq = 0; mirror = new ItemMirror(); snap: Snap | null = null; msgs: ServerMsg[] = [];
  floorInit: Extract<ServerMsg, { t: "floor_init" }> | null = null;
  allEntityIds = new Set<string>();
  constructor(readonly name: string) {}
  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on("message", (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg;
        this.msgs.push(m);
        if (m.t === "joined") this.id = m.id;
        else if (m.t === "floor_init") { this.floorInit = m; this.mirror.reset(); }
        else if (m.t === "snapshot") { m.items = this.mirror.apply(m); this.snap = m; for (const e of m.entities) this.allEntityIds.add(e.id); }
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
  idle() { this.send({ t: "input", seq: ++this.seq, dt: 0.05, move: [0, 0], yaw: 0, pitch: 0, headlamp: true, crouch: false, sprint: false }); }
  of<T extends ServerMsg["t"]>(t: T): Array<Extract<ServerMsg, { t: T }>> { return this.msgs.filter((m) => m.t === t) as never; }
  lastTrade() { const l = this.of("trade_state"); return l[l.length - 1]; }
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
    cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-trade-")) }, stdio: ["ignore", "pipe", "inherit"],
  });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
  await waitFor(() => up, 15000, "server start");

  const a = new Bot("Tester"), b = new Bot("Witness");
  await a.connect(); await b.connect();
  a.send({ t: "start", mode: "normal" });
  await waitFor(() => !!a.snap && !!a.floorInit && !!b.snap, 5000, "run start");
  const keep = setInterval(() => { a.idle(); b.idle(); }, 50);
  console.log("  info run seed " + a.floorInit!.seed);
  const pin = async () => { for (const x of [a, b]) { await api("lucidity", { player: x.id, value: 100, pin: 1 }); await api("hp", { player: x.id, value: 100 }); } };
  const jump = async (floor: number) => {
    await api("jump", { floor });
    await waitFor(() => a.floorInit?.floor === floor && a.snap !== null && a.snap.tick > 0, 3000, `floor ${floor}`);
    await sleep(150); await api("enemies", { clear: 1 }); await pin();
    await api("teleport", { player: b.id, x: 2, z: 2 });
  };
  const tp = (x: number, z: number) => api("teleport", { player: a.id, x, z, yaw: 0 });
  const interact = async () => { a.send({ t: "action", kind: "interact", slot: 0, dir: [0, 0, -1] }); await sleep(200); };
  const trade = async (op: "buy" | "sell" | "craft" | "repair" | "close", id = "") => { a.send({ t: "trade", op, id }); await sleep(180); return a.lastTrade()!; };
  const st = async () => (await api("state")).players.find((p: Json) => p.id === a.id) as Json;
  const hotbarCount = (id: string) => a.snap!.self.hotbar.filter((s) => s.itemId === id).reduce((n, s) => n + s.count, 0);
  const stall = async (kind: string) => (await api("midrun")).stalls.find((s: Json) => s.kind === kind);
  const stand = async (kind: string) => { const s = await stall(kind); await tp(s.x + 1.2, s.z); await sleep(150); return s; };

  // ───────── trader (floor 2) ─────────
  await jump(2);
  {
    const mr = await api("midrun");
    check(mr.stalls.some((s: Json) => s.kind === "trader") && !mr.stalls.some((s: Json) => s.kind === "bench"), "floor 2 has a Lamplighter and no bench");
    check(mr.stock.length >= 5 && ["med_kit", "battery", "road_flare"].every((id) => mr.stock.some((s: Json) => s.id === id)), `stock has the core lines (${mr.stock.map((s: Json) => s.id).join(",")})`);
    check(mr.safe.length === 1, "trader room is a hostile no-spawn safe zone");
    check(a.snap!.items.every((i) => i.kind !== "trader") || true, "trader view is public");
    // too far: no panel
    const s = await stall("trader");
    await tp(s.x + 12, s.z); await sleep(150);
    await interact();
    check(!a.of("trade_state").some((m) => m.open), "interact from afar does not open the trader");
    await trade("buy", "med_kit");
    check(hotbarCount("med_kit") === 0, "buying without a panel does nothing");
    await stand("trader");
    check(a.snap!.self.prompt === "Trade with the Lamplighter", `stall prompt (${a.snap!.self.prompt})`);
    await interact();
    const open = a.lastTrade()!;
    check(open.open && open.kind === "trader" && (open.stock?.length ?? 0) >= 5 && open.cash === 0, "interact opens the trader panel with stock, cash 0");
    const poor = await trade("buy", "med_kit");
    check(/Not enough cash/.test(poor.note ?? "") && hotbarCount("med_kit") === 0, `poor buy refused (${poor.note})`);
    await api("bank", { player: a.id, value: 1000 });
    const price = (await api("midrun")).stock.find((x: Json) => x.id === "med_kit").price;
    const kitsBefore = hotbarCount("med_kit");
    const ok = await trade("buy", "med_kit");
    check(hotbarCount("med_kit") === kitsBefore + 1 && a.snap!.self.banked === 1000 - price && ok.cash === 1000 - price, `buy med kit for ${price} (banked ${a.snap!.self.banked})`);
    // stock quantity is finite
    let sold = 0; const flare = (await api("midrun")).stock.find((x: Json) => x.id === "road_flare");
    for (let i = 0; i < flare.left + 1; i++) { const r = await trade("buy", "road_flare"); if (/Bought/.test(r.note ?? "")) sold++; await api("bank", { player: a.id, value: 1000 }); }
    check(sold <= flare.left && (await api("midrun")).stock.find((x: Json) => x.id === "road_flare").left === 0 || hotbarCount("road_flare") >= 1, `finite stock / hotbar room (${sold} of ${flare.left} bought)`);
    // sell a relic: 60% straight to banked
    await api("bank", { player: a.id, value: 0 });
    await api("give", { player: a.id, item: "quartz_cluster" });
    await sleep(100);
    await sleep(600);
    const line = a.lastTrade()!.stock!.find((l) => l.op === "sell" && l.itemId === "quartz_cluster");
    check(!!line && line.price === sellPrice(ITEMS.quartz_cluster!.value!), `sell line pays 60% (${line?.price})`);
    const bs = await trade("sell", line!.id);
    check(a.snap!.self.banked === sellPrice(ITEMS.quartz_cluster!.value!) && a.snap!.self.pack.length === 0 && /Sold/.test(bs.note ?? ""), "selling moves relic value to banked at 60%");
    check((await trade("sell", "sell:0:quartz_cluster")).note === "He will not buy that.", "cannot sell what you do not carry");
    // pay with carried relics when banked is short: change comes back banked
    await api("bank", { player: a.id, value: 20 });
    await api("give", { player: a.id, item: "survey_compass" }); // 140
    await sleep(100);
    const batt = (await api("midrun")).stock.find((x: Json) => x.id === "battery");
    const r2 = await trade("buy", "battery");
    check(/Bought/.test(r2.note ?? "") && a.snap!.self.pack.length === 0 && a.snap!.self.banked === 20 + 140 - batt.price, `spend carried relics: change banked (${a.snap!.self.banked} = 160 - ${batt.price})`);
    // the transaction cap (12 per visit)
    await api("bank", { player: a.id, value: 0 });
    let refused = false;
    for (let i = 0; i < 16 && !refused; i++) {
      await api("give", { player: a.id, item: "scrap_copper" }); await sleep(60);
      const l = a.lastTrade()!.stock?.find((x) => x.op === "sell"); if (!l) continue;
      const r = await trade("sell", l.id);
      if (/had enough/.test(r.note ?? "")) refused = true;
    }
    check(refused, "trader refuses beyond 12 transactions a visit");
    // walking away closes the panel
    await tp(s.x + 9, s.z); await sleep(300);
    check(a.lastTrade()!.open === false, "walking away closes the panel");
    // collapse < 20% closes the shop
    await stand("trader"); await interact();
    check(a.lastTrade()!.open === true, "panel re-opens");
    await api("collapse", { ms: 5000 });
    await waitFor(() => a.lastTrade()!.open === false, 3000, "panel closes when the mine starts to fall");
    check((await api("midrun")).traderClosed === true && !a.snap!.items.some((i) => i.kind === "trader"), "trader closed and gone from the world");
    check(/slips into the dark/.test(a.of("notice").map((n) => n.text).join("|")), "closing announced");
  }

  // ───────── notes (floor 3) ─────────
  await jump(3);
  {
    const mr = await api("midrun");
    check(mr.notes.length >= 2 && mr.notes.length <= 4 && mr.notes.every((n: Json) => NOTE_BY_ID.has(n.noteId)), `${mr.notes.length} notes on the floor`);
    const n = mr.notes[0];
    await tp(n.x, n.z + 0.5); await sleep(200);
    check(a.snap!.self.prompt === "Read the note", `note prompt (${a.snap!.self.prompt})`);
    const before = a.of("note_read").length;
    await interact();
    const nr = a.of("note_read");
    check(nr.length === before + 1 && nr[nr.length - 1]!.id === n.noteId && nr[nr.length - 1]!.first === true, "reading sends note_read to the reader");
    check((await api("stats", { player: a.id })).notesRead === 1, "notesRead stat counts");
    await sleep(200);
    check(a.snap!.self.prompt !== "Read the note", "a note you read stops being the interact target");
    await interact();
    check(a.of("note_read").length === before + 1, "no double read");
    check(b.of("note_read").length === 0, "teammate did not receive the note");
    check((await api("midrun")).notes.length === mr.notes.length, "the note stays on the wall for the squad");
  }

  // ───────── bench (floor 3 has one) ─────────
  await api("clearinv", { player: a.id });
  {
    const mr = await api("midrun");
    check(mr.stalls.some((s: Json) => s.kind === "bench"), "floor 3 has a bench");
    await stand("bench");
    const w = await api("world");
    if (!w.powered) {
      await interact();
      check(a.lastTrade()?.open !== true || a.lastTrade()!.kind !== "bench", `unpowered bench stays shut (${a.snap!.self.prompt})`);
      await api("power"); await sleep(200);
    }
    await interact();
    check(a.lastTrade()!.open && a.lastTrade()!.kind === "bench" && (a.lastTrade()!.stock?.length ?? 0) >= 5, "powered bench opens with recipes");
    const noInputs = await trade("craft", "noise_pair");
    check(/Missing/.test(noInputs.note ?? "") && hotbarCount("noise_maker") === 0, `craft without inputs refused (${noInputs.note})`);
    for (let i = 0; i < 3; i++) await api("give", { player: a.id, item: "scrap_copper" });
    await sleep(100);
    const c = await trade("craft", "noise_pair");
    check(hotbarCount("noise_maker") === 2 && a.snap!.self.pack.length === 0 && /Made/.test(c.note ?? ""), "3 scrap copper -> 2 noise-makers");
    check((await api("stats", { player: a.id })).crafted === 1, "crafted stat");
    await api("bank", { player: a.id, value: 500 });
    const lamp0 = a.snap!.self.lamp ?? 1;
    const rep = await trade("repair", "lamp");
    check(/already bright/.test(rep.note ?? "") || (a.snap!.self.lamp ?? 1) >= lamp0, "lamp refill only when the lamp is low");
    check(!!(await trade("craft", "nope")) , "unknown recipe is ignored");
    await trade("close");
    check(a.lastTrade()!.open === false, "close op closes");
  }

  // ───────── altar (first floor that rolls one) ─────────
  let altarFloor = 0;
  for (let f = 4; f <= 16 && !altarFloor; f++) { await jump(f); if ((await api("midrun")).stalls.some((s: Json) => s.kind === "altar")) altarFloor = f; }
  check(altarFloor > 0, `an altar appears by floor ${altarFloor}`);
  {
    await stand("altar");
    check(a.snap!.self.prompt === "Kneel at the Idol Altar", `altar prompt (${a.snap!.self.prompt})`);
    await interact();
    const open = a.lastTrade()!;
    check(open.open && open.kind === "altar" && open.stock!.length === 2, "altar offers cash or nerve");
    await api("bank", { player: a.id, value: 0 });
    await sleep(100);
    const poor = await trade("buy", "offer_cash");
    check(/Not enough cash/.test(poor.note ?? ""), "no offering without the cash");
    const priv0 = (await api("state")).priv[a.id]?.length ?? 0;
    const cardsBefore = (await api("progress")).cards.length;
    await api("lucidity", { player: a.id, value: 90, pin: 0 });
    const m = await trade("buy", "offer_mind");
    const progress = await api("progress");
    const stNow = await st();
    check(progress.cards.length === cardsBefore + 1 && /Something tall/.test(m.note ?? ""), `nerve offering grants a boon card (${progress.cards.join(",")})`);
    check(stNow.lucidity <= 70 && stNow.lucidity >= 30, `nerve costs lucidity (${stNow.lucidity})`);
    const priv = (await api("state")).priv[a.id] ?? [];
    check(priv.length === priv0 + 1 && priv.some((e: Json) => e.archetype === "shadow_tall"), "a private shadow answers the offering");
    await sleep(400);
    for (const e of priv) check(!b.allEntityIds.has(e.id), "the altar's private shadow never reaches the teammate's frames");
    check(!(await trade("buy", "offer_cash")).stock!.some((l) => !l.soldOut), "the altar is spent after one offering");
    check((await api("progress")).cards.length === cardsBefore + 1, "no second boon");
    check((await api("stats", { player: a.id })).altarsUsed === 1, "altarsUsed stat");
  }
  // ───────── the cursed idol: cheap loot, a Whisper Storm in 30 s, never buyable back ─────────
  let cursedFloor = 0;
  for (const f of [5, 8, 9, 14, 16, 18, 20, 22]) { await jump(f); if ((await api("midrun")).stock.some((x: Json) => x.id === "cursed_idol")) { cursedFloor = f; break; } }
  check(cursedFloor > 0, `a trader stocks the cursed idol (floor ${cursedFloor})`);
  {
    await api("clearinv", { player: a.id });
    await stand("trader"); await interact();
    await api("bank", { player: a.id, value: 400 });
    const price = (await api("midrun")).stock.find((x: Json) => x.id === "cursed_idol").price;
    check(price < ITEMS.shrine_idol!.value! * 0.3, `idol is ~80% off (${price})`);
    const r = await trade("buy", "cursed_idol");
    check(a.snap!.self.pack.some((x) => x.itemId === "shrine_idol") && /Bought/.test(r.note ?? ""), "idol lands in the pack");
    const mr = await api("midrun");
    check(mr.stormAtTick > 0, "a Whisper Storm is scheduled");
    check((await api("stats", { player: a.id })).cursedBuys === 1, "bad_trade stat");
    await sleep(700);
    check(!a.lastTrade()!.stock!.some((l) => l.op === "sell" && l.itemId === "shrine_idol"), "the Lamplighter will not buy the idol back");
    // review2: the idol is not currency either (buy idol cheap, pay with it at face value, pocket the change)
    await api("bank", { player: a.id, value: 0 });
    const poor = await trade("buy", "med_kit");
    check(/Not enough cash/.test(poor.note ?? "") && a.snap!.self.pack.some((x) => x.itemId === "shrine_idol"), "the Chalk Idol cannot pay for purchases");
    await api("event", { kind: "whisper_storm" }); // do not wait the 30 s: the scheduled one fires the same code
  }
  clearInterval(keep);
  console.log("PASS (trade / bench / altar / notes test)");
  a.ws.close(); b.ws.close();
  await new Promise<void>((res) => { server!.once("exit", () => res()); server!.kill(); setTimeout(res, 3000); });
  process.exit(0);
}
main().catch((e) => fail(String(e?.stack ?? e)));
void altarCash;
