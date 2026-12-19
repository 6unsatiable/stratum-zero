import "./seed.js";
/**
 * Security regression tests (in-process): spoofable forwarded IPs, per-message gates, join trait gate, one live seat per account,
 * store backup recovery + flush ordering, per-username login throttle, deploy config sanity.   npm run test:security -w server
 */
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import type { ServerMsg } from "@stratum/shared";
import { AccountStore } from "../accounts/store";
import { AccountService, setAccountService } from "../accounts/service";
import { createAccountsHandler, DEFAULT_LIMITS, clientIp } from "../accounts/http";
import { GameRoom } from "../rooms/GameRoom";

let failures = 0;
const ok = (c: unknown, msg: string) => { if (!c) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`ok   ${msg}`); };

class FakeWs {
  readyState = 1; OPEN = 1; msgs: ServerMsg[] = [];
  send(s: string) { this.msgs.push(JSON.parse(s)); }
  close() { this.readyState = 3; }
  terminate() { this.readyState = 3; }
}
const CHAR = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" } as const;
function joinRoom(room: GameRoom, name: string, sessionToken?: string, trait: string = "skeptic") {
  const ws = new FakeWs();
  const p = room.join(ws as never, { roomCode: room.code, name, character: { ...CHAR, trait } as never, sessionToken });
  return { ws, p };
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), "stratum-sec-"));
  let store = new AccountStore(dir, 20);
  const svc = new AccountService(store);
  setAccountService(svc);

  // ── forwarded-for: only our proxy's (last) hop is trusted, never the client-supplied first entry ──
  process.env.TRUST_PROXY = "1";
  const fake = (h: Record<string, string>) => ({ headers: h, socket: { remoteAddress: "10.0.0.1" } }) as never;
  ok(clientIp(fake({ "x-forwarded-for": "6.6.6.6, 9.9.9.9" })) === "9.9.9.9", "clientIp takes the last X-Forwarded-For hop");
  ok(clientIp(fake({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "6.6.6.6" })) === "1.2.3.4", "clientIp prefers X-Real-IP");
  delete process.env.TRUST_PROXY;
  ok(clientIp(fake({ "x-forwarded-for": "6.6.6.6" })) === "10.0.0.1", "forwarded headers ignored without TRUST_PROXY");
  const idx = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
  ok(!/x-forwarded-for[^\n]*split\(","\)\[0\]/i.test(idx) && idx.includes("clientIp(req)"), "ws handler resolves the IP with clientIp()");
  const ng = readFileSync(new URL("../../deploy/nginx/stratum.conf", import.meta.url), "utf8");
  const wsBlock = /location \/ws \{[^}]*\}/.exec(ng)?.[0] ?? "";
  ok(/proxy_set_header X-Real-IP \$remote_addr/.test(wsBlock) && /proxy_set_header X-Forwarded-For \$remote_addr/.test(wsBlock), "nginx /ws overwrites client forwarding headers");

  // ── join trait gate (shape-only join character must not bypass unlocks) ──
  const room = new GameRoom("SEC1");
  const g = joinRoom(room, "Guest", undefined, "hauler");
  ok(g.p?.character.trait === "skeptic", "guest cannot join with a locked trait (hauler)");
  const r = await svc.register("Newbie", undefined);
  const tok = r.ok ? r.sessionToken : "";
  const a1 = joinRoom(room, "Newbie", tok, "quiet_step");
  ok(a1.p?.character.trait === "skeptic" && store.findByName("Newbie")?.meta.character?.trait === "skeptic", "account cannot join with a locked trait; stored character is clean");
  const free = joinRoom(room, "Free", undefined, "hypervigilant");
  ok(free.p?.character.trait === "hypervigilant", "unlocked trait still allowed");

  // ── one live seat per account across rooms ──
  const room2 = new GameRoom("SEC2");
  const dup = joinRoom(room2, "Newbie2", tok);
  ok(dup.p === null, "same account cannot sit in a second room (resume-dupe guard)");
  room.handleDisconnect(a1.p!, a1.p!.ws as never); // ghost holding the seat
  const take = joinRoom(room2, "Newbie3", tok);
  ok(take.p !== null && !room.players.has(a1.p!.id), "disconnected ghost seat is released for a new room");
  room2.removePlayer(take.p!);
  const again = joinRoom(room, "Newbie4", tok);
  ok(again.p !== null, "seat is free after the player leaves");

  // ── per-message gates ──
  const p = g.p!;
  let flashes = 0;
  const w = g.ws;
  room.phase = "run";
  const before = w.msgs.length;
  for (let i = 0; i < 20; i++) room.handleMessage(p, { t: "action", kind: "ping", slot: -1, dir: [0, 0, -1] });
  flashes = w.msgs.slice(before).filter((m) => m.t === "fx" && m.kind === "flash").length;
  ok(flashes === 1, `ping spam is gated to 1 per cooldown (got ${flashes})`);
  room.phase = "hub";
  const chB = w.msgs.length;
  for (let i = 0; i < 30; i++) room.handleMessage(p, { t: "set_character", character: { ...CHAR } as never });
  ok(w.msgs.slice(chB).filter((m) => m.t === "profile").length === 1, "set_character spam sends one profile per cooldown");
  room.dispose(); room2.dispose();

  // ── drop spam cannot recycle a teammate's dropped loot ──
  const room4 = new GameRoom("SEC4");
  const A = joinRoom(room4, "A").p!, B = joinRoom(room4, "B").p!;
  room4.handleMessage(A, { t: "start" } as never); // host starts: builds a level so drops can raycast
  B.pack = [{ itemId: "scrap_copper", count: 1, value: 10 }];
  room4.handleMessage(B, { t: "drop", slot: 0, from: "pack" });
  const bItem = [...room4.items.values()].find((i) => i.droppedBy === B.id);
  for (let i = 0; i < 40; i++) { A.pack = [{ itemId: "scrap_copper", count: 1, value: 5 }]; A.nextDropTick = 0; room4.handleMessage(A, { t: "drop", slot: 0, from: "pack" }); }
  const aCount = [...room4.items.values()].filter((i) => i.droppedBy === A.id).length;
  ok(!!bItem && room4.items.has(bItem.id) && aCount <= 20, `a dropper only recycles their own drops (A holds ${aCount}, mate's item kept)`);
  room4.dispose();

  // ── store: backup recovery, flush ordering ──
  const dir2 = mkdtempSync(join(tmpdir(), "stratum-sec3-"));
  const s2 = new AccountStore(dir2, 20);
  const acc = s2.create("Keeper", null, "k".repeat(64))!;
  await s2.flush();
  s2.touch(); acc.meta.cash = 77; await s2.flush(); // second write rotates the first good file into .bak
  ok(existsSync(join(dir2, "accounts.json.bak")), "a .bak copy of the last good file is kept");
  s2.close();
  writeFileSync(join(dir2, "accounts.json"), '{"version":1,"accounts":{"x"'); // torn write
  const s3 = new AccountStore(dir2, 20);
  ok(!!s3.findByName("Keeper"), "corrupt accounts.json falls back to .bak instead of failing");
  ok([...(await import("node:fs")).readdirSync(dir2)].some((f) => f.startsWith("accounts.json.corrupt-")), "the corrupt file is preserved for forensics");
  s3.findByName("Keeper")!.meta.cash = 5; s3.touch();
  const inflight = s3.flush(); await Promise.resolve(); await new Promise((r) => setImmediate(r)); s3.findByName("Keeper")!.meta.cash = 9; s3.touch(); s3.flushSync(); await inflight;
  const disk = JSON.parse(readFileSync(join(dir2, "accounts.json"), "utf8"));
  ok(Object.values(disk.accounts as Record<string, { username: string; meta: { cash: number } }>).find((x) => x.username === "Keeper")?.meta.cash === 9, "a sync shutdown flush is never overwritten by an older async write");
  s3.close();
  store.close();

  // ── per-username login throttle (distributed brute force) ──
  store = new AccountStore(mkdtempSync(join(tmpdir(), "stratum-sec2-")), 20);
  const svc2 = new AccountService(store); setAccountService(svc2);
  await svc2.register("Victim", "correct horse battery");
  const h = createAccountsHandler(() => svc2, { ...DEFAULT_LIMITS, authMax: 1000, apiMax: 1000, userMax: 3 });
  const srv = createServer((req, res) => { if (!h(req, res)) { res.writeHead(404); res.end(); } });
  await new Promise<void>((res) => srv.listen(0, "127.0.0.1", res));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const codes: number[] = [];
  for (let i = 0; i < 5; i++) codes.push((await fetch(base + "/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "victim", password: "guess" + i }) })).status);
  ok(codes.slice(0, 3).every((c) => c === 401) && codes[3] === 429, `password attempts per username are capped (${codes.join(",")})`);
  srv.close(); store.close();

  if (failures) { console.error(`${failures} failure(s)`); process.exit(1); }
  console.log("security: all ok");
  process.exit(0);
}
void main();
