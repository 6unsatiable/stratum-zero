/**
 * SOUL B1 persistence & corruption-safety tests.
 * Proves:
 *  - corrupt / old account JSON never throws or drops a player
 *  - malformed, non-finite, and expired (>14d) echoes are stripped
 *  - Last Pack value is strictly capped at ECHO_MAX_VALUE (180)
 *  - guests never persist echoes and profile omits echoes for guests
 *  - account echoes survive store reload
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CHARACTER, ECHO_MAX_VALUE, ECHO_TTL_MS } from "@stratum/shared";
import { AccountService } from "../accounts/service";
import { AccountStore, MAX_STORED_ECHOES, sanitizeEchoes } from "../accounts/store";
import { createPlayer } from "../rooms/state";

const now = Date.now();

// 1. Direct sanitizer corruption tests
assert.deepEqual(sanitizeEchoes(null, now), []);
assert.deepEqual(sanitizeEchoes("bad", now), []);
assert.deepEqual(sanitizeEchoes(123, now), []);
const cleaned = sanitizeEchoes([
  null,
  42,
  { id: "", name: "Wren", floor: 1, cause: "fall", ts: now },
  { id: "bad-floor", name: "Wren", floor: Number.NaN, cause: "fall", ts: now },
  { id: "bad-ts", name: "Wren", floor: 2, cause: "fall", ts: -5 },
  { id: "expired", name: "Wren", floor: 2, cause: "fall", ts: now - ECHO_TTL_MS - 1000 },
  { id: "valid-capped", name: "Wren", floor: 3, cause: "crawler", ts: now - 1000, value: 9999, topItem: "gold_bar" },
], now);
assert.equal(cleaned.length, 1);
assert.equal(cleaned[0]!.id, "valid-capped");
assert.equal(cleaned[0]!.value, ECHO_MAX_VALUE);

// Max cap (24)
const many = Array.from({ length: 40 }, (_, i) => ({
  id: `e${i}`, name: "Wren", floor: 1, cause: "shaft", ts: now - i * 100,
}));
assert.equal(sanitizeEchoes(many, now).length, MAX_STORED_ECHOES);

// 2. Round-trip persistence + guest isolation + reload corruption repair
const dir = mkdtempSync(join(tmpdir(), "sz-echo-test-"));
try {
  const store1 = new AccountStore(dir);
  const svc1 = new AccountService(store1);
  const reg = await svc1.register("WrenEcho", "StratumPass123!");
  assert.equal(reg.ok, true);

  const guest = createPlayer({ name: "GuestMiner", character: DEFAULT_CHARACTER, token: "t1", ws: null as never, upgrades: {} });
  assert.equal(svc1.recordEcho(guest, { id: "g-e1", name: "GuestMiner", floor: 2, cause: "gas", ts: now, value: 99 }, now), null);
  assert.equal(svc1.profileOf(guest.meta, undefined).echoes, undefined);

  const acc = store1.findByName("WrenEcho")!;
  const p = createPlayer({ name: "WrenEcho", character: DEFAULT_CHARACTER, token: "t2", ws: null as never, upgrades: {} });
  p.accountId = acc.id;
  p.meta = acc.meta;
  const saved = svc1.recordEcho(p, { id: "a-e1", name: "WrenEcho", floor: 4, cause: "crawler", ts: now, value: 500, topItem: "relic" }, now);
  assert.ok(saved);
  assert.equal(saved.value, ECHO_MAX_VALUE);
  store1.flushSync();

  // Inject corrupt entries directly into the persisted JSON file
  const dbPath = join(dir, "accounts.json");
  const raw = JSON.parse(readFileSync(dbPath, "utf8"));
  const firstAcc = Object.values(raw.accounts as Record<string, { meta: { echoes: unknown[] } }>)[0]!;
  firstAcc.meta.echoes.push({ broken: true }, "oops", { id: "old", name: "Old", floor: 1, cause: "gas", ts: now - ECHO_TTL_MS - 5000 });
  writeFileSync(dbPath, JSON.stringify(raw));

  // Reload — must repair cleanly without dropping account or valid echo
  const store2 = new AccountStore(dir);
  const svc2 = new AccountService(store2);
  const reloaded = store2.findByName("WrenEcho");
  assert.ok(reloaded, "account must survive corrupt echo entries");
  const prof = svc2.profile(reloaded!);
  assert.ok(Array.isArray(prof.echoes));
  assert.equal(prof.echoes!.length, 1);
  assert.equal(prof.echoes![0]!.id, "a-e1");
  assert.equal(prof.echoes![0]!.value, ECHO_MAX_VALUE);
  console.log("echoPersistence tests ok");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
