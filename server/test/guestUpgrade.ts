import "./seed.js"; // prints the seed + rerun command on failure
/**
 * Guest-account upgrade (server half): a guest profile is remembered by its join token and adopted on register.
 * Run: tsx test/guestUpgrade.ts
 */
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { UPGRADES } from "@stratum/shared";
import { AccountStore } from "../accounts/store";
import { AccountService, setAccountService, GUEST_CASH_CAP } from "../accounts/service";
import { createAccountsHandler, DEFAULT_LIMITS, type Limits } from "../accounts/http";
import type { Player } from "../rooms/state";

let failures = 0;
const ok = (c: unknown, msg: string) => { if (!c) { failures++; console.error(`FAIL: ${msg}`); } else console.log(`ok   ${msg}`); };

const dir = mkdtempSync(join(tmpdir(), "stratum-guest-"));
const store = new AccountStore(dir, 20);
const svc = new AccountService(store);
setAccountService(svc);

function serve(limits: Limits): Promise<{ srv: Server; base: string }> {
  const h = createAccountsHandler(() => svc, limits);
  return new Promise((res) => {
    const srv = createServer((req, r) => { if (!h(req, r)) { r.writeHead(404); r.end(); } });
    srv.listen(0, "127.0.0.1", () => res({ srv, base: `http://127.0.0.1:${(srv.address() as AddressInfo).port}` }));
  });
}
async function api(base: string, path: string, body?: unknown) {
  const r = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, any> };
}

const CHAR = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" } as const;
/** Minimal stand-in for a joined guest: `bind` only touches these fields. */
function guestPlayer(): Player {
  return { id: "p1", name: "guest", accountId: "", character: { ...CHAR }, meta: undefined as never, upgrades: {} } as unknown as Player;
}
const uname = (p: string) => `${p}${randomUUID().replace(/-/g, "").slice(0, 8)}`;
const UPGRADE_ID = UPGRADES[0]!.id;

async function main() {
  const { srv, base } = await serve({ ...DEFAULT_LIMITS, registerMax: 1000, apiMax: 10_000 });

  // 1. a guest earns cash, then registers with its join token: the new account inherits the profile
  const token = `guest-${randomUUID()}`;
  const p = guestPlayer();
  svc.bind(p, undefined, token);
  p.meta.cash = 1234;
  p.meta.upgrades[UPGRADE_ID] = 1;
  const u1 = uname("g");
  const r1 = await api(base, "/api/register", { username: u1, password: "password123", guestKey: token });
  ok(r1.status === 200 && r1.json.profile.cash === 1234, `register adopts guest cash (${r1.json.profile?.cash})`);
  ok(r1.json.profile.upgrades[UPGRADE_ID] === 1, "register adopts guest upgrades");
  ok(!!r1.json.profile.character, "register adopts guest character");
  ok(store.findByName(u1)!.meta.cash === 1234, "adopted cash is persisted on the account");

  // 2. the key is one-shot: reusing it yields a normal empty account
  const u2 = uname("g");
  const r2 = await api(base, "/api/register", { username: u2, password: "password123", guestKey: token });
  ok(r2.status === 200 && r2.json.profile.cash === 0, "guest key cannot be reused (empty account)");

  // 3. a bogus key yields a normal empty account
  const u3 = uname("g");
  const r3 = await api(base, "/api/register", { username: u3, password: "password123", guestKey: "not-a-real-key" });
  ok(r3.status === 200 && r3.json.profile.cash === 0, "bogus guest key gives an empty account");

  // 4. no key at all still works (unchanged contract)
  const u4 = uname("g");
  const r4 = await api(base, "/api/register", { username: u4, password: "password123" });
  ok(r4.status === 200 && r4.json.profile.cash === 0, "register without guestKey unchanged");

  // 5. guest cash is clamped on adoption
  const token2 = `guest-${randomUUID()}`;
  const p2 = guestPlayer();
  svc.bind(p2, undefined, token2);
  p2.meta.cash = 999_999;
  const u5 = uname("g");
  const r5 = await api(base, "/api/register", { username: u5, password: "password123", guestKey: token2 });
  ok(r5.status === 200 && r5.json.profile.cash === GUEST_CASH_CAP, `guest cash clamped to ${GUEST_CASH_CAP} (${r5.json.profile?.cash})`);

  // 6. a failed register (username taken) does not consume the guest key
  const token3 = `guest-${randomUUID()}`;
  const p3 = guestPlayer();
  svc.bind(p3, undefined, token3);
  p3.meta.cash = 777;
  const taken = await api(base, "/api/register", { username: u1, password: "password123", guestKey: token3 });
  ok(taken.status === 409, "duplicate username rejected");
  const u6 = uname("g");
  const r6 = await api(base, "/api/register", { username: u6, password: "password123", guestKey: token3 });
  ok(r6.status === 200 && r6.json.profile.cash === 777, "guest key survives a failed register");

  // 7. a returning guest (same browser id, new join token) keeps cash and purchases, across a server restart
  const id = randomUUID().replace(/-/g, "");
  const join = (s: AccountService) => { const q = guestPlayer(); s.bind(q, undefined, `guest-${randomUUID()}`, s.guestWallet(id)); return q; };
  const a1 = join(svc);
  a1.meta.cash = 4000;
  ok(svc.buyUpgrade(a1.meta, UPGRADE_ID) === "ok", "guest buys");
  const left = a1.meta.cash;
  const a2 = join(svc);
  ok(a2.meta.cash === left && a2.upgrades[UPGRADE_ID] === 1, "next room has the purchase and the cash");
  await store.flush();
  const reloaded = new AccountStore(dir);
  const again = new AccountService(reloaded).guestWallet(id)!;
  ok(again.cash === left && again.upgrades[UPGRADE_ID] === 1, "guest wallet survives a restart");
  reloaded.close();
  const got = await api(base, "/api/guest", { guestId: id });
  ok(got.status === 200 && got.json.profile === undefined && got.json.cash === left, "hub can read the wallet");
  const bought = await api(base, "/api/buy", { id: UPGRADE_ID, guestId: id });
  ok(bought.status === 200 && bought.json.upgrades[UPGRADE_ID] === 2, "guest buys outside a room");
  ok((await api(base, "/api/guest", { guestId: "x" })).status === 400, "junk guest id refused");

  // 8. signing up moves the wallet to the account: the guest copy is gone
  const r8 = await api(base, "/api/register", { username: uname("g"), password: "password123", guestId: id });
  ok(r8.status === 200 && r8.json.profile.upgrades[UPGRADE_ID] === 2, "sign-up from the hub adopts the wallet");
  ok(svc.guestWallet(id)!.cash === 0, "wallet cannot be adopted twice");

  srv.close();
  store.close();
  rmSync(dir, { recursive: true, force: true });
  if (failures) { console.error(`\n${failures} FAILED`); process.exit(1); }
  console.log("\nPASS guestUpgrade");
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
