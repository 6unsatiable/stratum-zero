import "./seed.js"; // prints the seed + rerun command on failure
/**
 * Accounts test (in-process): register / login / key-login / rate limit / persistence / server-validated purchases / run resume.
 * Run: npm run test:accounts -w server
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { ServerMsg } from "@stratum/shared";
import { AccountStore } from "../accounts/store";
import { AccountService, setAccountService } from "../accounts/service";
import { createAccountsHandler, DEFAULT_LIMITS, type Limits } from "../accounts/http";
import { checkpointAll } from "../accounts/roomHooks";
import { GameRoom } from "../rooms/GameRoom";
import { parseClientMsg } from "../rooms/validate";

let failures = 0;
const ok = (c: unknown, msg: string) => { if (!c) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`ok   ${msg}`); };

const dir = mkdtempSync(join(tmpdir(), "stratum-acct-"));
let store = new AccountStore(dir, 20);
let svc = new AccountService(store);
setAccountService(svc);

function serve(limits: Limits): Promise<{ srv: Server; base: string }> {
  const h = createAccountsHandler(() => svc, limits);
  return new Promise((res) => {
    const srv = createServer((req, r) => { if (!h(req, r)) { r.writeHead(404); r.end(); } });
    srv.listen(0, "127.0.0.1", () => res({ srv, base: `http://127.0.0.1:${(srv.address() as AddressInfo).port}` }));
  });
}
async function api(base: string, path: string, body?: unknown, token?: string) {
  const r = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, any> };
}

class FakeWs {
  readyState = 1; OPEN = 1; msgs: ServerMsg[] = [];
  send(s: string) { this.msgs.push(JSON.parse(s)); }
  close() { this.readyState = 3; }
  terminate() { this.readyState = 3; }
  last<T extends ServerMsg["t"]>(t: T) { return [...this.msgs].reverse().find((m) => m.t === t) as Extract<ServerMsg, { t: T }> | undefined; }
}
const CHAR = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" } as const;
function joinRoom(room: GameRoom, name: string, sessionToken?: string) {
  const ws = new FakeWs();
  const p = room.join(ws as never, { roomCode: room.code, name, character: { ...CHAR }, sessionToken });
  return { ws, p };
}

async function main() {
  const { srv, base } = await serve({ ...DEFAULT_LIMITS, authMax: 1000, registerMax: 1000, apiMax: 10000 });

  // ── register / login ──
  const r1 = await api(base, "/api/register", { username: "Alice" });
  ok(r1.status === 200 && /^sz-.{30,}/.test(r1.json.accountKey) && r1.json.sessionToken, "register without password returns account key + session");
  ok((await api(base, "/api/register", { username: "alice", password: "longenough1" })).status === 409, "username unique case-insensitively");
  ok((await api(base, "/api/register", { username: "x!" })).status === 400, "invalid username rejected");
  ok((await api(base, "/api/register", { username: "Shorty", password: "abc" })).status === 400, "short password rejected");
  const r2 = await api(base, "/api/register", { username: "Bob", password: "correct horse" });
  ok(r2.status === 200 && !!r2.json.accountKey, "register with password also returns account key");
  ok((await api(base, "/api/login", { username: "bob", password: "correct horse" })).status === 200, "password login (case-insens username)");
  const bad = await api(base, "/api/login", { username: "Bob", password: "wrong" });
  const unknown = await api(base, "/api/login", { username: "Nobody", password: "wrong" });
  ok(bad.status === 401 && bad.json.error === unknown.json.error, "wrong password / unknown user give identical generic error");
  ok((await api(base, "/api/login", { username: "Alice", password: "anything" })).status === 401, "key-only account cannot password-login");
  const kl = await api(base, "/api/key-login", { key: r1.json.accountKey });
  ok(kl.status === 200 && kl.json.username === "Alice", "key login");
  ok((await api(base, "/api/key-login", { key: "sz-nope" })).status === 401, "bad key rejected");
  const me = await api(base, "/api/me", undefined, kl.json.sessionToken);
  ok(me.status === 200 && me.json.cash === 0 && me.json.hasRunSave === false, "GET /api/me with bearer");
  ok((await api(base, "/api/me")).status === 401, "/api/me without token rejected");
  await api(base, "/api/logout", {}, kl.json.sessionToken);
  ok((await api(base, "/api/me", undefined, kl.json.sessionToken)).status === 401, "logout invalidates session");
  const raw = JSON.stringify([...(store as any).sessions.keys()]);
  ok(!raw.includes(r1.json.sessionToken), "session tokens are hashed at rest");
  srv.close();

  // ── rate limit ──
  const lim = await serve({ ...DEFAULT_LIMITS, authMax: 3, authWindowMs: 60_000 });
  const codes: number[] = [];
  for (let i = 0; i < 5; i++) codes.push((await api(lim.base, "/api/login", { username: "Bob", password: "nope" })).status);
  ok(codes.slice(0, 3).every((c) => c === 401) && codes[3] === 429, `login rate limited per IP (${codes.join(",")})`);
  lim.srv.close();

  // ── persistence ──
  await store.flush();
  store.close();
  store = new AccountStore(dir, 20); svc = new AccountService(store); setAccountService(svc);
  ok(!!store.findByName("ALICE") && !!store.sessionAccount(r1.json.sessionToken), "accounts + sessions survive store reload");
  ok((await svc.login("Bob", "correct horse")).ok, "password still verifies after reload");

  // ── server-validated purchase + character ──
  const alice = store.findByName("Alice")!;
  alice.meta.cash = 500;
  const room = new GameRoom("ACCT1");
  const A = joinRoom(room, "Alice", r1.json.sessionToken);
  ok(!!A.p && A.ws.last("profile")?.cash === 500, "profile sent on join with server cash");
  ok(!joinRoom(room, "Alice2", r1.json.sessionToken).p, "same account cannot join the room twice");
  const forged = parseClientMsg({ t: "join", roomCode: "X", name: "n", character: CHAR, upgrades: { backpack: 2 }, sessionToken: "abc" });
  ok(!!forged && !("upgrades" in forged), "join ignores client-supplied upgrades");
  room.handleMessage(A.p!, { t: "buy_upgrade", id: "backpack" });
  ok(alice.meta.upgrades.backpack === 1 && alice.meta.cash === 200 && A.p!.upgrades.backpack === 1, "buy_upgrade deducts cost and applies level");
  room.handleMessage(A.p!, { t: "buy_upgrade", id: "backpack" });
  ok(alice.meta.upgrades.backpack === 1 && alice.meta.cash === 200, "buy_upgrade rejected when too poor");
  room.handleMessage(A.p!, { t: "buy_upgrade", id: "nonsense" });
  room.handleMessage(A.p!, { t: "set_character", character: { ...CHAR, helmet: 3 } });
  ok(alice.meta.character?.helmet === 0, "locked cosmetics are refused server-side");
  const G = joinRoom(room, "Guest");
  room.handleMessage(G.p!, { t: "buy_upgrade", id: "headlamp" });
  ok(G.p!.meta.upgrades.headlamp === 0 && G.ws.last("profile")?.cash === 0, "guest has throwaway profile and cannot buy");
  ok((await api((await serveOnce()).base, "/api/buy", { id: "boots" }, r1.json.sessionToken)).status === 400, "HTTP buy validated (too poor)");
  alice.meta.cash = 1000;
  const h = await serveOnce();
  const buy = await api(h.base, "/api/buy", { id: "boots" }, r1.json.sessionToken);
  ok(buy.status === 200 && buy.json.upgrades.boots === 1 && buy.json.cash === 750, "HTTP buy deducts server-side");
  h.srv.close();

  // ── resume restores inventory ──
  const host = A.p!;
  room.handleMessage(host, { t: "start" });
  ok(room.phase === "run" && !!room.runId, "run started with runId");
  host.pack = [{ itemId: "quartz", count: 1 }, { itemId: "relic", count: 1 }];
  host.hotbar[1] = { itemId: "med_kit", count: 2 };
  host.banked = 77; host.hp = 61; host.lucidity = 42;
  room.floor = 3; room.runSeed = 123456;
  room.collapseMsLeft = Math.round(room.collapseTotalMs * 0.2); // mid-floor: 80% of the collapse timer already spent
  checkpointAll(room);
  const runId = room.runId;
  room.handleDisconnect(host, A.ws as never);
  ok(!!alice.run && alice.run.floor === 3 && alice.run.pack.length === 2, "run checkpointed on disconnect");
  room.dispose();
  await store.flush(); store.close();
  store = new AccountStore(dir, 20); svc = new AccountService(store); setAccountService(svc);
  const alice2 = store.findByName("Alice")!;
  ok(alice2.run?.runId === runId, "run save persisted across reload");

  const room2 = new GameRoom("ACCT2");
  const A2 = joinRoom(room2, "Alice", r1.json.sessionToken);
  ok(A2.ws.last("profile")?.hasRunSave === true && A2.ws.last("profile")?.resumeFloor === 3, "profile advertises resumable run (floor 3)");
  const G2 = joinRoom(room2, "Guest2");
  room2.handleMessage(A2.p!, { t: "start", resume: true });
  ok(room2.floor === 3 && room2.runSeed === 123456 && room2.runId === runId, "resume starts at saved floor/seed");
  ok(A2.p!.pack.map((s) => s.itemId).join() === "quartz,relic" && A2.p!.hotbar[1]?.itemId === "med_kit" && A2.p!.banked === 77, "resume restores saved inventory + banked");
  ok(A2.p!.hp === 61 && Math.round(A2.p!.lucidity) === 42, "resume restores hp/lucidity");
  const frac2 = room2.collapseMsLeft / room2.collapseTotalMs;
  ok(frac2 > 0.17 && frac2 < 0.21, `resume keeps the collapse timer (${Math.round(frac2 * 100)}% left, not a fresh 100%): leaving and returning is no free reset`);
  ok(G2.p!.pack.length === 0 && G2.p!.hp === 100, "players without a matching save get a fresh loadout");
  ok(A2.p!.upgrades.backpack === 1, "upgrades come from server profile after resume");

  // wipe/extract: credit cash, clear run save
  A2.p!.pack = [{ itemId: "quartz", count: 1 }];
  const cashBefore = alice2.meta.cash;
  (room2 as any).endRun("extract");
  const end = A2.ws.last("run_end");
  ok(!!end && end.earned >= 77 && alice2.meta.cash === cashBefore + end.earned + (end.rewards?.cash ?? 0), `run_end earned (${end?.earned}) credited server-side`);
  ok(!alice2.run && A2.ws.last("profile")?.hasRunSave === false, "extract clears run save");
  ok(G2.p!.meta.cash === (G2.ws.last("run_end")?.earned ?? -1), "guest earnings credited to throwaway profile only");

  // wipe: banked comes home plus a quarter of what was still carried
  {
    const rw = new GameRoom("ACCTW");
    const W = joinRoom(rw, "GuestW");
    rw.handleMessage(W.p!, { t: "start" });
    W.p!.banked = 40; W.p!.pack = [{ itemId: "quartz_cluster", count: 2 }]; // 2 x 60 = 120 carried
    (rw as any).endRun("wipe");
    const we = W.ws.last("run_end");
    ok(we?.salvaged === 30 && we.earned === 70 && W.p!.meta.cash === 70, `wipe pays banked 40 + a quarter of 120 carried (earned ${we?.earned})`);
    (rw as any).stop?.();
  }

  // career persistence: the run is folded into the account's profile server-side and sent in `profile`
  const prof = A2.ws.last("profile");
  ok(alice2.meta.profile.runs === 1 && alice2.meta.profile.extractions === 1 && alice2.meta.profile.totalEarned === end!.earned, "run stats persisted to the account career (applyRunResult)");
  ok(prof?.career?.runs === 1 && prof.career.bestFloor === 3, "profile message carries the persisted career");
  ok(!!end?.achievements?.includes("home_safe") && alice2.meta.profile.achievements.includes("home_safe"), "run_end lists the achievement and the account stores it");
  ok(G2.ws.last("profile")?.career === undefined && G2.p!.meta.profile.runs === 0, "guests get no persisted career");
  room2.handleMessage(A2.p!, { t: "journal_sync", journal: { logs: ["log_a"], ach: { c_first_descent: 5 }, progress: { c_naturalist: 2 }, seen: {} } });
  room2.handleMessage(G2.p!, { t: "journal_sync", journal: { logs: ["log_a"], ach: {}, progress: {}, seen: {} } });
  ok(alice2.meta.journal.logs[0] === "log_a" && alice2.meta.journal.ach.c_first_descent === 5 && G2.p!.meta.journal.logs.length === 0, "journal blob persisted for accounts only");
  const bogus = parseClientMsg({ t: "journal_sync", journal: { logs: ["../../x", "ok_id"], ach: { evil: 1, c_ok: 1 }, progress: { a: "NaN" }, seen: { shadow_tall: { count: 3, first: 1, floor: 2 } } } });
  ok(bogus?.t === "journal_sync" && bogus.journal.logs.join() === "ok_id" && !("evil" in bogus.journal.ach) && bogus.journal.seen.shadow_tall?.count === 3, "journal_sync is shape-validated");
  await store.flush(); store.close();
  store = new AccountStore(dir, 20); svc = new AccountService(store); setAccountService(svc);
  ok(store.findByName("Alice")!.meta.profile.runs === 1 && store.findByName("Alice")!.meta.journal.logs[0] === "log_a", "career + journal survive a server restart");
  const alice3 = store.findByName("Alice")!;

  // dead player revives at 25hp
  for (const q of [...room2.players.values()]) room2.removePlayer(q); // the account's seat is only free once it left room2
  room2.dispose();
  alice3.run = { runId: "r", runSeed: 9, floor: 2, hp: 0, lucidity: 10, hotbar: [], pack: [], banked: 0, carried: 0, savedAt: 0 };
  const room3 = new GameRoom("ACCT3");
  const A3 = joinRoom(room3, "Alice", r1.json.sessionToken);
  room3.handleMessage(A3.p!, { t: "start", resume: true });
  ok(A3.p!.hp === 25 && A3.p!.state === "alive", "dead player revives at 25 hp on resume");
  room3.dispose();

  // daily descent board: deepest floor per account, only for that day, public names and depth only
  svc.recordDaily(A3.p!, "2026-12-21", 4);
  svc.recordDaily(A3.p!, "2026-12-21", 2);
  ok((A3.p!.meta.dailyBest as { floor?: number } | undefined)?.floor === 4, "daily best keeps the deepest floor");
  ok(svc.dailyBoard("2026-12-21")[0]?.floor === 4 && svc.dailyBoard("2026-12-22").length === 0, "daily board lists today only");
  svc.recordDaily(A3.p!, "2026-12-22", 1);
  ok((A3.p!.meta.dailyBest as { id?: string } | undefined)?.id === "2026-12-22", "a new day replaces the old entry");

  // store resilience: valid-JSON non-object main file falls back to .bak; corrupt sessions/guests/upgrades/checkpoints never crash startup
  store.close();
  const bakDir = mkdtempSync(join(tmpdir(), "sz-bak-"));
  const acctFile = join(bakDir, "accounts.json");
  const goodStore = new AccountStore(bakDir, 20);
  const saved = goodStore.create("Survivor", null, "khash1")!;
  goodStore.flushSync();
  goodStore.close();
  copyFileSync(acctFile, `${acctFile}.bak`);
  writeFileSync(acctFile, "null");
  const recovered = new AccountStore(bakDir, 20);
  ok(recovered.findByName("Survivor")?.id === saved.id, "non-object accounts.json ('null') recovers from accounts.json.bak");
  recovered.close();
  for (const bad of ["{}", JSON.stringify({ version: 1, accounts: [] })]) {
    writeFileSync(acctFile, bad);
    const r = new AccountStore(bakDir, 20);
    r.create(`Later${bad.length}`, null, `khash${bad.length}`);
    await r.flush();
    r.close();
    ok(!!r.findByName("Survivor") && readFileSync(`${acctFile}.bak`, "utf8").includes("Survivor"), `damaged file ${bad} recovers and leaves the good .bak alone`);
    copyFileSync(`${acctFile}.bak`, acctFile);
  }
  writeFileSync(acctFile, JSON.stringify({
    version: 1,
    accounts: {
      [saved.id]: {
        ...saved,
        meta: { cash: 50, upgrades: [], profile: [], journal: null },
        run: { runId: "bad", runSeed: "oops", floor: -1, hp: 50, lucidity: 50, hotbar: [], pack: [], banked: 0, carried: 0, savedAt: 0 },
      },
      broken: null,
    },
    sessions: { bad1: null, bad2: { exp: "never" } },
    guests: { badg: null },
  }));
  const repaired = new AccountStore(bakDir, 20);
  const surv = repaired.findByName("Survivor");
  ok(!!surv && !Array.isArray(surv.meta.upgrades) && surv.run === undefined && surv.meta.cash === 50, "corrupt sessions/guests/upgrades/checkpoints repaired without crashing startup");
  repaired.close();
  rmSync(bakDir, { recursive: true, force: true });

  rmSync(dir, { recursive: true, force: true });
  if (failures) { console.error(`\n${failures} FAILED`); process.exit(1); }
  console.log("\nPASS accounts");
  process.exit(0);
}

async function serveOnce() { return serve({ ...DEFAULT_LIMITS, authMax: 1000, registerMax: 1000, apiMax: 10000 }); }

main().catch((e) => { console.error(e); process.exit(1); });
