import { testEnv } from "./seed.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Start-run robustness: signed-in accounts holding OLD-format or odd persisted data (pre-profile 0.3 saves, pre-rank 0.4 careers,
 * 0.5/0.6 saves, very high rank, missing optional fields, saved run checkpoints in every vintage) join over a real WebSocket and
 * start solo and squad runs (plus Resume). Every scenario must keep its socket open, receive a floor_init, survive a 2 s soak with
 * no tick error / room quarantine, and a stale client's bare `start` (no optional fields) must work the same.
 *   npx tsx server/test/startrun.ts      (npm run test:startrun -w server)
 */
import { spawn, type ChildProcess } from "node:child_process";
import { WebSocket } from "ws";
import type { CharacterConfig, ClientMsg, ServerMsg } from "@stratum/shared";
import { sha256 } from "../accounts/store";

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const PORT = 22000 + Math.floor(Math.random() * 900);
const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
let server: ChildProcess | null = null;
let serverErr = "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (c: unknown, m: string) => { if (!c) { failures++; console.error("FAIL: " + m); } else console.log("  ok  " + m); };

// ───────────── persisted-data fixtures (shapes taken from git history of server/accounts/store.ts + shared/achievements.ts) ─────────────
const profile03 = (): Json => ({ runs: 2, extractions: 0, wipes: 2, bestFloor: 3, bestEndlessFloor: 0, totalEarned: 100, totalKills: 4, totalDissolved: 0, totalOre: 0, totalSecrets: 0, deaths: 2, achievements: [], bestiary: {}, dailyBest: {} }); // before maxTier/xp/rank
const profile05 = (runs: number, extra: Json = {}): Json => ({ ...profile03(), runs, extractions: Math.floor(runs / 2), maxTier: 1, totalContracts: 3, totalClasps: 1, cardsTaken: { gl_scav: 2 }, xp: runs * 250, ...extra });
const hotbarOld = [{ itemId: "pickaxe", count: 1 }, { itemId: "pills", count: 2 }, { itemId: "no_such_item_from_0_3", count: 5 }];
const run03 = (): Json => ({ runId: "r03", runSeed: 12345, floor: 2, hp: 80, lucidity: 70, hotbar: hotbarOld, pack: [{ itemId: "scrap", count: 3 }], banked: 40, carried: 10, savedAt: 1 }); // no mode/cards/tier/mutators/collapseLeft
const run06 = (over: Json = {}): Json => ({ ...run03(), runId: "r06", floor: 4, mode: "normal", cards: ["gl_scav", "not_a_card"], tier: 2, mutators: ["glass_lamp", "not_a_mutator", "swarm"], collapseLeft: 0.42, ...over });
const SPEC: Array<{ name: string; meta: Json; run?: Json; wantResume?: boolean }> = [
  { name: "v0.3 bare meta (no profile, no journal, no loadout)", meta: { cash: 300, upgrades: {}, character: null, stash: [] } },
  { name: "v0.3 with run save lacking mode/cards/tier", meta: { cash: 300, upgrades: { lamp: 1 }, character: null, stash: [] }, run: run03(), wantResume: true },
  { name: "v0.4 profile (no xp/rank), 8 runs", meta: { cash: 50, upgrades: {}, character: { ...CHAR, trait: undefined }, stash: [], profile: profile03(), journal: { logs: [], ach: {}, progress: {}, seen: {} } } },
  { name: "v0.5 veteran: 40 runs, journal without notes", meta: { cash: 9999, upgrades: { lamp: 3, cosmetics: 1 }, character: { ...CHAR }, stash: [], profile: profile05(40), journal: { logs: ["a"], ach: { c_x: 1 }, progress: {}, seen: { husk: { count: 2, first: 1, floor: 1 } } } } },
  { name: "v0.6 rank 25 + loadout + run save w/ unknown cards/mutators", meta: { cash: 1, upgrades: {}, character: { ...CHAR }, stash: [], profile: profile05(120, { xp: 400_000, maxTier: 3, mutatorWins: { swarm: 2 }, weeklyBest: { "2026-W01": 100 } }), journal: { logs: [], notes: ["n1"], ach: {}, progress: {}, seen: {} }, loadout: { perks: ["ghost_perk", "x"], startItem: "bogus" } }, run: run06(), wantResume: true },
  { name: "xp 1e9 (max rank), zero runs", meta: { cash: 1e9, upgrades: {}, character: { ...CHAR }, stash: [], profile: profile05(0, { xp: 1e9, runs: 0 }), journal: { logs: [], ach: {}, progress: {}, seen: {} } } },
  { name: "profile missing bestiary/dailyBest/achievements + NaN xp", meta: { cash: 0, upgrades: {}, character: { ...CHAR }, stash: [], profile: { runs: 5, extractions: 1, xp: null }, journal: {} } },
  { name: "run save: daily mode, floor 60, empty inventory, hp 0, collapseLeft 0", meta: { cash: 0, upgrades: {}, character: { ...CHAR }, stash: [], profile: profile05(10) }, run: run06({ mode: "daily", dailyId: "2026-01-01", floor: 60, hp: 0, lucidity: -5, hotbar: [], pack: [], collapseLeft: 0, tier: 9, mutators: [] }), wantResume: true },
  { name: "run save: pack/hotbar > capacity and bad counts", meta: { cash: 0, upgrades: {}, character: { ...CHAR }, stash: [], profile: profile05(10) }, run: run06({ hotbar: Array.from({ length: 12 }, (_, i) => ({ itemId: i % 2 ? "scrap" : "pickaxe", count: 999 })), pack: Array.from({ length: 30 }, () => ({ itemId: "scrap", count: 1 })), mode: "endless", floor: 1 }), wantResume: true },
  { name: "creator config partial / junk fields", meta: { cash: 0, upgrades: {}, character: { bodyBuild: 2, trait: "ghost_whisperer" }, stash: [], profile: profile05(4), journal: { logs: [] } } },
];

const mkAccount = (i: number, s: (typeof SPEC)[number]): Json => ({ id: `acc${i}`, username: `old_user_${i}`, passHash: null, keyHash: sha256(`key${i}`), meta: s.meta, ...(s.run ? { run: s.run } : {}), createdAt: 1 });
const tokenOf = (i: number) => `tok-${i}-${"x".repeat(30)}`;

class Bot {
  ws!: WebSocket; id = ""; msgs: ServerMsg[] = []; seq = 0; closed: { code: number; reason: string } | null = null; keep: NodeJS.Timeout | null = null;
  constructor(readonly room: string) {}
  connect(name: string, sessionToken?: string, extra: Partial<ClientMsg> = {}): Promise<void> {
    return new Promise((resolve) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      this.ws.on("message", (d) => { const m = JSON.parse(d.toString()) as ServerMsg; this.msgs.push(m); if (m.t === "joined") this.id = m.id; });
      this.ws.on("close", (code, reason) => { this.closed = { code, reason: String(reason) }; if (this.keep) clearInterval(this.keep); resolve(); });
      this.ws.on("error", () => { /* followed by close */ });
      this.ws.on("open", () => {
        this.send({ t: "join", roomCode: this.room, name, character: CHAR, sessionToken, ...extra } as ClientMsg);
        const t = setInterval(() => { if (this.id || this.closed) { clearInterval(t); resolve(); } }, 20);
        this.keep = setInterval(() => this.idle(), 50);
      });
    });
  }
  send(m: ClientMsg | Json) { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  idle() { if (this.id) this.send({ t: "input", seq: ++this.seq, dt: 0.05, move: [0, 0], yaw: 0, pitch: 0, headlamp: true, crouch: false, sprint: false }); }
  of<T extends ServerMsg["t"]>(t: T): Array<Extract<ServerMsg, { t: T }>> { return this.msgs.filter((m) => m.t === t) as never; }
  async waitFor(c: () => boolean, ms: number) { const end = Date.now() + ms; while (Date.now() < end) { if (c()) return true; if (this.closed) return false; await sleep(25); } return c(); }
  stop() { if (this.keep) clearInterval(this.keep); try { this.ws.close(4001); } catch { /* ignore */ } }
}

let roomN = 0;
/** join as account (or guest) -> send `start` -> expect floor_init, socket open, soak with no server tick errors. */
async function scenario(label: string, o: { accountIdx?: number; start: Json; squad?: boolean; expectResume?: boolean; newbie?: boolean }) {
  const room = `SR${String(++roomN).padStart(4, "0")}`;
  const host = new Bot(room);
  await host.connect(`H${roomN}`, o.accountIdx !== undefined ? tokenOf(o.accountIdx) : undefined, o.newbie ? { newbie: true } : {});
  check(!!host.id && !host.closed, `${label}: joined (${host.closed ? `closed ${host.closed.code} ${host.closed.reason}` : "open"})`);
  if (!host.id) return;
  const mate = o.squad ? new Bot(room) : null;
  if (mate) { await mate.connect(`M${roomN}`); check(!!mate.id, `${label}: squadmate joined`); }
  const errBefore = serverErr.length;
  host.send({ t: "start", ...o.start });
  const got = await host.waitFor(() => host.of("floor_init").length > 0, 5000);
  check(got && !host.closed, `${label}: floor_init arrived, socket open${host.closed ? ` (closed ${host.closed.code} ${host.closed.reason})` : ""}${got ? "" : "; msgs=" + [...new Set(host.msgs.map((m) => m.t === "notice" ? "notice:" + m.text : m.t))].join(",")}`);
  if (o.expectResume && got) check(host.of("floor_init")[0]!.floor >= 1, `${label}: resumed floor ${host.of("floor_init")[0]!.floor}`);
  if (mate && got) check(await mate.waitFor(() => mate.of("floor_init").length > 0, 3000), `${label}: squadmate got floor_init`);
  await sleep(2200); // soak: a room failing every tick is quarantined (sockets closed 1011) after ~2 s
  check(!host.closed && (!mate || !mate.closed), `${label}: sockets still open after soak${host.closed ? ` (closed ${host.closed.code} ${host.closed.reason})` : ""}`);
  check(!host.of("notice").some((n) => /internal error/i.test(n.text)), `${label}: no 'internal error' notice`);
  const errs = serverErr.slice(errBefore);
  check(!/tick error|handler error|join failed|TypeError|RangeError/.test(errs), `${label}: no server errors logged${errs ? " -> " + errs.split("\n").slice(0, 3).join(" | ").slice(0, 300) : ""}`);
  host.stop(); mate?.stop();
  await sleep(80);
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), "sz-startrun-"));
  const accounts: Record<string, Json> = {}, sessions: Record<string, Json> = {};
  SPEC.forEach((s, i) => { accounts[`acc${i}`] = mkAccount(i, s); sessions[sha256(tokenOf(i))] = { accountId: `acc${i}`, exp: Date.now() + 86_400_000 }; });
  // hostile neighbours: records an old/buggy version could have left behind. They must never take other accounts' sign-in down.
  accounts.junk1 = { id: "junk1", username: "junk_nometa", passHash: null, keyHash: sha256("junk1"), createdAt: 1 };
  accounts.junk2 = { id: "junk2", keyHash: sha256("junk2"), meta: { cash: 1 }, createdAt: 1 };
  accounts.junk3 = null;
  writeFileSync(join(dir, "accounts.json"), JSON.stringify({ version: 1, accounts, sessions }));

  server = spawn(process.execPath, ["--import", "tsx", "index.ts"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), DATA_DIR: dir }, stdio: ["ignore", "pipe", "pipe"] });
  let up = false;
  server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; serverErr += String(d); });
  server.stderr!.on("data", (d) => { serverErr += String(d); });
  const end = Date.now() + 20000; while (!up && Date.now() < end) await sleep(50);
  if (!up) { console.error("FAIL: server did not start"); server.kill(); process.exit(1); }

  // stale client: a bare `start` (no mode/tier/mutators/weekly) and a join without the newer optional fields
  await scenario("guest solo, stale bare start", { start: {} });
  await scenario("guest squad, stale bare start", { start: {}, squad: true });
  await scenario("guest newbie flag", { start: { mode: "normal" }, newbie: true });
  await scenario("guest daily", { start: { mode: "daily" } });
  await scenario("guest weekly", { start: { mode: "daily", weekly: true } });
  await scenario("guest tier 3 + mutators (clamped)", { start: { mode: "normal", tier: 3, mutators: ["glass_lamp", "swarm", "long_dark", "x"] } });
  for (let i = 0; i < SPEC.length; i++) {
    const s = SPEC[i]!;
    await scenario(`[${s.name}] bare start`, { accountIdx: i, start: {} });
    await scenario(`[${s.name}] tier3+mutators solo`, { accountIdx: i, start: { mode: "normal", tier: 3, mutators: ["glass_lamp", "swarm", "long_dark"] } });
    await scenario(`[${s.name}] squad endless`, { accountIdx: i, start: { mode: "endless", tier: 1 }, squad: true });
    await scenario(`[${s.name}] daily + weekly`, { accountIdx: i, start: { mode: "daily", weekly: true } });
    if (s.wantResume) await scenario(`[${s.name}] RESUME`, { accountIdx: i, start: { resume: true }, expectResume: true, squad: i % 2 === 0 });
  }
  server.kill();
  if (failures) { console.error(`\n${failures} failure(s)`); process.exit(1); }
  console.log("\nstartrun: all ok");
}
main().catch((e) => { console.error(e); server?.kill(); process.exit(1); });
