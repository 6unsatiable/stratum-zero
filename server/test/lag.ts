import "./seed.js";
/** Weak-connection fairness on the real message path: early swings are held (never sped up), hits and dodges get a small capped allowance, walls still count. */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR ??= mkdtempSync(join(tmpdir(), "stratum-lag-"));
import { type CharacterConfig } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { recordTrails, seenSpot, settleStrikes, strike } from "../systems/lag";
import { runQueuedAction } from "../systems/combat";

const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
const sent: string[] = [];
class FakeWs { readyState = 1; OPEN = 1; bufferedAmount = 0; send(s: string) { sent.push(s); } close() { this.readyState = 3; } terminate() { this.readyState = 3; } }
const room = new GameRoom("LAG");
const ws = new FakeWs();
const p = room.join(ws as never, { roomCode: room.code, name: "Bot", character: { ...CHAR } })!;
room.handleMessage(p, { t: "start", mode: "normal" });
room.enemies.enemies.length = 0;
p.hotbar[0] = { itemId: "pickaxe", count: 1 }; p.sel = 0;
const swings = () => sent.filter((s) => s.includes('"kind":"swing"')).length;
const swing = () => room.handleMessage(p, { t: "action", kind: "primary", slot: 0, dir: [0, 0, -1] });

// 1. a swing that lands a few ticks early (jitter) is performed when the cooldown ends, once
swing(); assert.equal(swings(), 1);
const ready = p.nextActionTick;
room.tick = ready - 3; swing(); swing();
assert.equal(swings(), 1, "not before the cooldown");
runQueuedAction(room, p); assert.equal(swings(), 1);
room.tick = ready; runQueuedAction(room, p); runQueuedAction(room, p);
assert.equal(swings(), 2, "held swing performed exactly once");
room.tick += 1; swing(); assert.equal(p.queuedAction, null, "far too early is still ignored");
room.tick = p.nextActionTick - 2; swing(); room.handleMessage(p, { t: "hotbar", slot: 1 }); assert.equal(p.queuedAction, null, "changing hands drops it");
room.handleMessage(p, { t: "hotbar", slot: 0 });

// 2. rewind: only with reported lag, capped, and not across a teleport
const e = { x: p.x, z: p.z - 2, removed: false, scope: "shared" } as never as { x: number; z: number; removed: boolean };
const getHittable = room.enemies.getHittable.bind(room.enemies);
room.enemies.getHittable = () => [e as never];
for (let i = 0; i < 12; i++) { room.tick++; e.z = p.z - 2 - i * 0.1; recordTrails(room); }
p.viewLag = 0; assert.equal(seenSpot(room, p, e as never), null, "no lag, no rewind");
p.viewLag = 4; assert.ok(Math.abs(seenSpot(room, p, e as never)![1] - (e.z + 0.4)) < 1e-9, "four ticks back");
p.viewLag = 20; assert.ok(Math.abs(seenSpot(room, p, e as never)![1] - (e.z + 0.6)) < 1e-9, "never more than 300 ms");
e.z -= 5; assert.equal(seenSpot(room, p, e as never), null, "a teleport is not rewound");
room.enemies.getHittable = getHittable;

// 3. dodge allowance
let landed = 0;
const foe = { x: p.x, z: p.z - 1, removed: false } as never as { x: number; z: number; removed: boolean };
const hit = () => strike(room, foe as never, p, 1.6, () => landed++);
p.viewLag = 2; hit(); assert.equal(landed, 1, "a good connection is struck at once");
p.viewLag = 7; hit(); assert.equal(landed, 1, "held on a slow one");
for (let i = 0; i < 4; i++) { room.tick++; settleStrikes(room); }
assert.equal(landed, 2, "stood still: it lands");
const home = p.z;
p.viewLag = 7; hit(); p.z += 3; for (let i = 0; i < 4; i++) { room.tick++; settleStrikes(room); }
assert.equal(landed, 2, "the dodge that was already on its way counts"); p.z = home;
p.viewLag = 100; hit(); for (let i = 0; i < 4; i++) { room.tick++; settleStrikes(room); }
assert.equal(landed, 3, "the allowance is capped at 200 ms");
p.viewLag = 7; hit(); foe.removed = true; for (let i = 0; i < 4; i++) { room.tick++; settleStrikes(room); }
assert.equal(landed, 3, "a monster that is gone lands nothing");

// 4. a client that is not keeping up is not buried in old snapshots
sent.length = 0; ws.bufferedAmount = 100 * 1024; (room as any).step();
assert.ok(!sent.some((s) => s.startsWith('{"t":"snapshot"')), "backlogged: skipped");
ws.bufferedAmount = 0; (room as any).step();
assert.ok(sent.some((s) => s.startsWith('{"t":"snapshot"')), "drained: resumes");
room.dispose();
console.log("lag fairness ok");
process.exit(0);
