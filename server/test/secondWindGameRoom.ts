/**
 * Gate test for live Solo Second-Wind rules & lootMult cap.
 * Proves:
 *  - triggers once on lethal hit for a solo connected player (35% HP, lucidity >= 35, bleed/status cleared, invuln set)
 *  - second lethal hit on the same floor downs the player
 *  - same-floor resume does NOT re-arm (secondWindUsedFloor === floor)
 *  - next floor automatically re-arms (secondWindUsedFloor !== floor + 1)
 *  - 2 connected non-dead players do NOT trigger Second Wind
 *  - applyCards strictly caps lootMult at LOOT_MULT_CAP (4.5)
 */
import assert from "node:assert/strict";
import {
  DEFAULT_CHARACTER,
  LOOT_MULT_CAP,
  SOLO_SECOND_WIND_HP_FRAC,
  SOLO_SECOND_WIND_LUCIDITY_MIN,
  applyCards,
  canTriggerSoloSecondWind,
  tuningFor,
} from "@stratum/shared";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AccountService } from "../accounts/service";
import { AccountStore, sanitizeSecondWindFloor } from "../accounts/store";
import { createPlayer, resetPlayerForRun } from "../rooms/state";
import { GameRoom } from "../rooms/GameRoom";

function makeSoloHarness() {
  const p = createPlayer({ name: "Wren", character: DEFAULT_CHARACTER, token: "t1", ws: null as never, upgrades: {} });
  p.connected = true;
  p.state = "alive";
  p.hp = 50;
  p.maxHp = 100;
  p.lucidity = 12;
  p.bleedDotMs = 4000;
  p.status = ["gas"];
  const fxCalls: string[] = [];
  const notices: string[] = [];
  const fake: any = {
    phase: "run",
    floor: 2,
    tick: 100,
    level: { w: 4, h: 4, cells: new Uint8Array(16) },
    players: new Map([[p.id, p]]),
    fx: (_pl: unknown, kind: string) => fxCalls.push(kind),
    fxAll: (kind: string) => fxCalls.push(kind),
    notice: (_pl: unknown, text: string) => notices.push(text),
    broadcastNotice: (text: string) => notices.push(text),
  };
  fake.downPlayer = (GameRoom.prototype as any).downPlayer.bind(fake);
  fake.damagePlayer = (GameRoom.prototype as any).damagePlayer.bind(fake);
  fake.markSecondWindUsed = (GameRoom.prototype as any).markSecondWindUsed.bind(fake);
  return { fake, p, fxCalls, notices };
}

// 1. Triggers once on lethal hit: restores 35% HP, lucidity >= 35, clears bleed & status, sets invuln
{
  const { fake, p, fxCalls, notices } = makeSoloHarness();
  fake.damagePlayer(p, 999, 0, 0);
  assert.equal(p.state, "alive");
  assert.equal(p.hp, Math.round(p.maxHp * SOLO_SECOND_WIND_HP_FRAC));
  assert.ok(p.lucidity >= SOLO_SECOND_WIND_LUCIDITY_MIN);
  assert.equal(p.bleedDotMs, 0);
  assert.equal(p.status.length, 0);
  assert.ok((p.invulnUntilTick ?? 0) > fake.tick);
  assert.equal(p.secondWindUsedFloor, 2);
  assert.ok(fxCalls.includes("revive"));
  assert.ok(notices.length === 1);

  // Invuln blocks immediate follow-up hit
  fake.damagePlayer(p, 999, 0, 0);
  assert.equal(p.state, "alive");

  // After invuln expires on the SAME floor, second lethal hit downs the player
  fake.tick = (p.invulnUntilTick ?? 0) + 5;
  fake.damagePlayer(p, 999, 0, 0);
  assert.equal(p.state, "down");

  // Resuming the SAME floor does NOT re-arm (secondWindUsedFloor still === 2)
  assert.equal(
    canTriggerSoloSecondWind({ isSolo: true, usedThisFloor: p.secondWindUsedFloor === 2, wasAlive: true, hpAfterHit: 0 }),
    false
  );

  // Advancing to floor 3 automatically re-arms
  fake.floor = 3;
  p.state = "alive";
  p.hp = 20;
  fake.damagePlayer(p, 999, 0, 0);
  assert.equal(p.state, "alive");
  assert.equal(p.secondWindUsedFloor, 3);
}

// 2. Two connected non-dead players do NOT trigger Second Wind
{
  const { fake, p } = makeSoloHarness();
  const p2 = createPlayer({ name: "Dana", character: DEFAULT_CHARACTER, token: "t2", ws: null as never, upgrades: {} });
  p2.connected = true;
  p2.state = "alive";
  fake.players.set(p2.id, p2);
  fake.damagePlayer(p, 999, 0, 0);
  assert.equal(p.state, "down");
}

// 3. Test kill hook helper (markSecondWindUsed) forces real down
{
  const { fake, p } = makeSoloHarness();
  fake.markSecondWindUsed(p);
  fake.damagePlayer(p, p.hp + 1, p.x, p.z);
  assert.equal(p.state, "down");
}

// 4. lootMult cap <= 4.5 even with stacking high-greed Dread Cards
{
  const stacked = applyCards(tuningFor(12), [
    "red_tally",
    "gilded_dark",
    "hollow_choir",
    "grinning_ledger",
    "short_fuse",
    "pack_trail",
    "deep_pockets",
    "dead_pump",
    "heavy_haul",
    "borrowed_face",
  ]);
  assert.ok(stacked.lootMult <= LOOT_MULT_CAP, `Expected lootMult <= ${LOOT_MULT_CAP}, got ${stacked.lootMult}`);
  assert.equal(LOOT_MULT_CAP, 4.5);

  // Endless floor 40 base + cards + mutators MUST also be capped at LOOT_MULT_CAP
  const endless = tuningFor(40, ["red_tally", "gilded_dark"], 3, ["pay_day", "no_second_chances"]);
  assert.ok(endless.lootMult <= LOOT_MULT_CAP, `Expected endless lootMult <= ${LOOT_MULT_CAP}, got ${endless.lootMult}`);
}

// 5. Real abandon -> resume persistence + malformed save sanitisation
{
  assert.equal(sanitizeSecondWindFloor(undefined), undefined);
  assert.equal(sanitizeSecondWindFloor(null), undefined);
  assert.equal(sanitizeSecondWindFloor(-3), undefined);
  assert.equal(sanitizeSecondWindFloor(0), undefined);
  assert.equal(sanitizeSecondWindFloor(1000), undefined);
  assert.equal(sanitizeSecondWindFloor(2.5), undefined);
  assert.equal(sanitizeSecondWindFloor("3"), undefined);
  assert.equal(sanitizeSecondWindFloor(4), 4);

  const dir = mkdtempSync(join(tmpdir(), "sz-sw-resume-"));
  try {
    const store = new AccountStore(dir);
    const svc = new AccountService(store);
    const reg = await svc.register("WrenSW", "StratumPass123!");
    assert.equal(reg.ok, true);
    const acc = store.findByName("WrenSW")!;
    const p = createPlayer({ name: "WrenSW", character: DEFAULT_CHARACTER, token: "tsw", ws: null as never, upgrades: {} });
    p.accountId = acc.id;
    p.meta = acc.meta;
    p.secondWindUsedFloor = 3;
    svc.checkpoint(p, "run-sw-1", 4242, 3, 50);

    // Simulate abandon -> resume (resetPlayerForRun zeroes in-memory, restore brings it back)
    resetPlayerForRun(p);
    assert.equal(p.secondWindUsedFloor, 0);
    assert.equal(svc.restore(p, "run-sw-1"), true);
    assert.equal(p.secondWindUsedFloor, 3);

    // Malformed persisted value must not throw and falls back to 0
    acc.run!.secondWindUsedFloor = -99 as number;
    assert.equal(svc.restore(p, "run-sw-1"), true);
    assert.equal(p.secondWindUsedFloor, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log("secondWindGameRoom tests ok");
