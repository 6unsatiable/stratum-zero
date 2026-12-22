import "./seed.js";
/** The sledgehammer's charged swing on the real message path: lands after the wind-up, is broken by a hit or a slot change, then recovers. */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR ??= mkdtempSync(join(tmpdir(), "stratum-sledge-"));
import { SLEDGE_CHARGE, TICK_MS, type CharacterConfig } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";

const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
class FakeWs { readyState = 1; OPEN = 1; send() { /* sink */ } close() { this.readyState = 3; } terminate() { this.readyState = 3; } }

const room = new GameRoom("SLEDGE");
const p = room.join(new FakeWs() as never, { roomCode: room.code, name: "Bot", character: { ...CHAR } })!;
room.handleMessage(p, { t: "start", mode: "normal" });
room.enemies.enemies.length = 0;
p.hotbar[0] = { itemId: "pickaxe", count: 1 }; p.hotbar[1] = { itemId: "sledgehammer", count: 1 }; p.sel = 1;
const heavy = () => room.handleMessage(p, { t: "action", kind: "secondary", slot: 1, dir: [0, 0, -1] });
const run = (ms: number) => { for (let i = 0; i < Math.ceil(ms / TICK_MS); i++) (room as any).step(); };

heavy();
assert.equal(p.channel?.kind, "charge", "winds up instead of hitting at once");
const readyIn = (p.nextActionTick - room.tick) * TICK_MS;
assert.ok(readyIn >= SLEDGE_CHARGE.windupMs + SLEDGE_CHARGE.recoverMs, "the whole cycle is paid for up front");
run(SLEDGE_CHARGE.windupMs + TICK_MS);
assert.equal(p.channel, null, "the blow landed");
assert.ok((p.nextActionTick - room.tick) * TICK_MS >= SLEDGE_CHARGE.recoverMs - 2 * TICK_MS, "still recovering after the blow");

run(SLEDGE_CHARGE.recoverMs);
heavy();
p.invulnUntilTick = 0;
room.damagePlayer(p, 5, p.x + 1, p.z);
assert.equal(p.channel, null, "a hit breaks the wind-up");

run(3000);
heavy();
room.handleMessage(p, { t: "hotbar", slot: 0 });
assert.equal(p.channel, null, "changing hands drops it");
room.dispose();
console.log("sledge charge ok");
process.exit(0);
