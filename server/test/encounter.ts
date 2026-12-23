/**
 * Whole encounters in a real room: a monster stops against a miner instead of standing inside them (and so can hit one who holds still),
 * holds at the edge of a bright lamp instead of flickering in and out of it, winds up before it lunges, and will not be walked up to.
 */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, WINDUP_MS, TICK_MS, isWalkable } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { cellCenter } from "../systems/pathing";

function fight(arch: "static_husk" | "lamp_eater" | "shadow_tall" | "grinning_man", apart: number, secs: number) {
  const room = new GameRoom("ENC");
  const p = room.join({ readyState: 1, OPEN: 1, send() {} } as never, { roomCode: "ENC", name: "T", character: DEFAULT_CHARACTER })!;
  room.handleMessage(p, { t: "start", mode: "endless" });
  room.runSeed = 424242; room.testJumpToFloor(6);
  room.barricades.clear(); room.world.doors.clear(); room.world.cracks.clear(); room.world.rubble.clear(); room.enemies.clear();
  const L = room.level;
  let at: [number, number] | null = null;
  for (let y = 1; y < L.h - 1 && !at; y++) for (let x = 1; x < L.w - 4 && !at; x++) if ([0, 1, 2, 3].every((k) => isWalkable(L, x + k, y) && !room.blockFn(x + k, y))) at = cellCenter(x, y);
  [p.x, p.z] = at!;
  const e = room.enemies.make(arch, 1, 1);
  e.x = p.x + apart; e.z = p.z;
  room.enemies.add(e); e.spawnMs = 0; e.seenMs = 1500; room.director.holdsHostile = () => false;
  const frames: Array<{ anim: string; gap: number; hurt: boolean }> = [];
  for (let i = 0; i < (secs * 1000) / TICK_MS; i++) {
    p.headlamp = true; p.lamp = 100; p.hp = p.maxHp = 1e6; p.lucidity = 100;
    p.yaw = Math.atan2(-(e.x - p.x), -(e.z - p.z));
    (room as unknown as { step(): void }).step();
    frames.push({ anim: e.toEntity(room.tick).anim ?? "", gap: Math.hypot(e.x - p.x, e.z - p.z), hurt: p.hp < p.maxHp });
  }
  return frames;
}
const changes = (f: Array<{ anim: string }>) => f.filter((x, i) => i > 0 && x.anim !== f[i - 1]!.anim).length;

const husk = fight("static_husk", 4, 8);
assert.ok(husk.every((f) => f.gap > 0.7), `husk stood inside the miner (${Math.min(...husk.map((f) => f.gap)).toFixed(2)} m)`);
assert.ok(husk.some((f) => f.hurt), "husk reaches a miner who holds still (it slips away after a swing, so one blow is all it owes)");

const eater = fight("lamp_eater", 8, 7);
assert.ok(changes(eater) <= 4, `lamp eater flickered at the edge of the light (${changes(eater)} anim changes)`);

const tall = fight("shadow_tall", 8, 7);
const hit = tall.findIndex((f) => f.hurt);
assert.ok(hit > 0, "stared-at shadow lunges");
assert.ok(tall.slice(0, hit).filter((f) => f.anim === "attack_tell").length * TICK_MS >= WINDUP_MS.shadow_tall! - TICK_MS, "and winds up before it does");

const grin = fight("grinning_man", 1.6, 4);
assert.ok(grin.some((f) => f.anim === "attack_tell"), "watching the grinner does not hold it off at arm's length");
console.log("encounter: ok");
process.exit(0);
