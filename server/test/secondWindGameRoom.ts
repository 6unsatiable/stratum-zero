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
  LAST_STAND_LAMP_CAP,
  LAST_STAND_MAX_SCARS,
  LAST_STAND_NOISE_RADIUS_M,
  LOOT_MULT_CAP,
  SOLO_SECOND_WIND_HP_FRAC,
  SOLO_SECOND_WIND_LUCIDITY_MIN,
  applyCards,
  canTriggerSoloSecondWind,
  lastStandLootDropFrac,
  lastStandMaxHpMult,
  tuningFor,
} from "@stratum/shared";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AccountService } from "../accounts/service";
import { AccountStore, sanitizeLastStandScars, sanitizeSecondWindFloor } from "../accounts/store";
import { carriedValue, createPlayer, resetPlayerForRun } from "../rooms/state";
import { GameRoom } from "../rooms/GameRoom";
import { dropLootFracCrate } from "../systems/loot";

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
    pause: { on: false },
    tuning: { playerHp: 0 },
    items: new Map(),
    noises: [],
    nextId: (k: string) => `${k}_1`,
    emitNoise: () => {},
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
  assert.equal(notices.length, 2, "Expected Wren line + LAST STAND cost toast");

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
  const store = new AccountStore(dir);
  try {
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
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

// 6. Section J: Last Stand stakes (crate value conservation, Scar stacking/sanitise/resume, max 2, pause guard, noise & lamp)
{
  assert.equal(canTriggerSoloSecondWind({ isSolo: true, usedThisFloor: false, wasAlive: true, hpAfterHit: 0, paused: true }), false, "cannot trigger while paused");
  assert.equal(canTriggerSoloSecondWind({ isSolo: true, usedThisFloor: false, wasAlive: true, hpAfterHit: 0, scars: LAST_STAND_MAX_SCARS }), false, "3rd stand impossible");
  assert.equal(lastStandLootDropFrac(0), 0.5);
  assert.equal(lastStandLootDropFrac(1), 0.75);
  assert.equal(lastStandMaxHpMult(0), 1);
  assert.equal(lastStandMaxHpMult(1), 0.85);
  assert.ok(lastStandMaxHpMult(2) < 0.85 && lastStandMaxHpMult(2) >= 0.5);

  assert.equal(sanitizeLastStandScars(undefined), 0);
  assert.equal(sanitizeLastStandScars(null), 0);
  assert.equal(sanitizeLastStandScars(-2), 0);
  assert.equal(sanitizeLastStandScars(1.5), 0);
  assert.equal(sanitizeLastStandScars("2"), 0);
  assert.equal(sanitizeLastStandScars(NaN), 0);
  assert.equal(sanitizeLastStandScars(99), 2);
  assert.equal(sanitizeLastStandScars(1), 1);

  // Real GameRoom Last Stand: loot crate conserves value, noise pulse alerts, lamp drops to 25%, Scar persists & reduces maxHp
  const sent: string[] = [];
  const ws = { readyState: 1, OPEN: 1, send: (raw: string) => { sent.push(raw); } };
  const room = new GameRoom("LSTEST");
  const solo = room.join(ws as never, { roomCode: "LSTEST", name: "Miner", character: DEFAULT_CHARACTER });
  assert.ok(solo);
  room.handleMessage(solo, { t: "start", mode: "normal" });
  solo.pack = [{ itemId: "scrap_copper", count: 4, value: 100 }];
  solo.lamp = 1;
  solo.lucidity = 10;
  const maxHpBefore = solo.maxHp;
  const beforeVal = carriedValue(solo);
  assert.equal(beforeVal, 100);

  // 1st lethal hit -> Last Stand (Scar I)
  room.damagePlayer(solo, solo.hp + 50, solo.x, solo.z);
  assert.equal(solo.state, "alive");
  assert.equal(solo.lastStandScars, 1);
  assert.equal(solo.lamp, LAST_STAND_LAMP_CAP);
  assert.ok(solo.maxHp < maxHpBefore, "Scar I must reduce maxHp");
  assert.ok(solo.lucidity >= SOLO_SECOND_WIND_LUCIDITY_MIN);
  const crates = [...room.items.values()].filter((it) => it.kind === "crate");
  assert.equal(crates.length, 1, "Half loot crate must spawn");
  assert.equal((crates[0]!.value ?? 0) + carriedValue(solo), beforeVal, "Crate + remaining loot must strictly conserve value");
  assert.ok(room.noises.some((n) => n.kind === "last_stand" && n.radius === LAST_STAND_NOISE_RADIUS_M), "Loud Last Stand noise pulse must alert hostiles");
  assert.ok(sent.some((raw) => raw.includes("LAST STAND:") && raw.includes("Scar I")), "HUD cost toast must explain stakes");

  // Direct crate split helper sanity with odd/indivisible loot
  const pSplit = createPlayer({ name: "S", character: DEFAULT_CHARACTER, token: "ts", ws: null as never, upgrades: {} });
  pSplit.pack = [{ itemId: "scrap_copper", count: 1, value: 75 }];
  const dv = dropLootFracCrate(room, pSplit, 0.5);
  assert.equal(dv + carriedValue(pSplit), 75, "Single-slot split must conserve exact value");

  // 2nd stand on next floor -> Scar II (75% drop), then 3rd stand on floor 3 MUST down
  room.testJumpToFloor(2);
  solo.invulnUntilTick = 0;
  room.damagePlayer(solo, solo.hp + 50, solo.x, solo.z);
  assert.equal(solo.state, "alive");
  assert.equal(solo.lastStandScars, 2);

  room.testJumpToFloor(3);
  solo.invulnUntilTick = 0;
  room.damagePlayer(solo, solo.hp + 50, solo.x, solo.z);
  assert.equal(solo.state, "down", "3rd stand must be impossible at MAX_SCARS");
  room.dispose();
}

console.log("secondWindGameRoom tests ok");
