import { TEST_SEED } from "./seed.js";
/**
 * Wave 3 enemies (Tick Heap, The Weight, Shadowcaster) in the real GameRoom (no network).
 *   npx tsx server/test/wave3.ts
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR ??= mkdtempSync(join(tmpdir(), "stratum-wave3-"));
import { mulberry32, ENEMY_STATS, TICK_MS, TICK_HEAP, WEIGHT, SHADOWCASTER, WINDUP_MS, wave3Picks, affinityMult, CELL_SIZE, isWalkable, type CharacterConfig } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { TickHeap, Weight, Shadowcaster, Surveyor } from "../systems/enemyAI";
import type { Player } from "../rooms/state";

// enemy wandering uses Math.random; seed it so a run is repeatable
Math.random = mulberry32(TEST_SEED);
const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const DT = TICK_MS / 1000;
const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
class Ws { readyState = 1; OPEN = 1; send() {} close() {} terminate() {} }

function setup(n: number) {
  const room = new GameRoom("W3");
  const ps: Player[] = [];
  for (let i = 0; i < n; i++) ps.push(room.join(new Ws() as never, { roomCode: room.code, name: "P" + i, character: { ...CHAR } })!);
  room.handleMessage(ps[0]!, { t: "start", mode: "normal" });
  room.testJumpToFloor(6);
  room.enemies.enemies.length = 0; room.zones.length = 0; (room as any).noises.length = 0;
  room.director.graceDamageScale = () => 1;
  // an open 3x3 block of cells to fight in
  const lv = room.level; let at: [number, number] | null = null;
  for (let y = 1; y < lv.h - 1 && !at; y++) for (let x = 1; x < lv.w - 1 && !at; x++) {
    let open = true; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!isWalkable(lv, x + dx, y + dy) || room.blockFn(x + dx, y + dy)) open = false;
    if (open) at = [(x + 0.5) * CELL_SIZE, (y + 0.5) * CELL_SIZE];
  }
  if (!at) throw new Error("no open block");
  for (const p of ps) { [p.x, p.z] = at; p.headlamp = false; p.hp = p.maxHp; }
  const alive = () => { room.enemies.alive = ps.filter((p) => p.state === "alive"); };
  alive();
  const run = (e: { update: (r: GameRoom, dt: number) => void; staggerMs: number }, ms: number, each?: () => void) => { for (let t = 0; t < ms; t += TICK_MS) { (room as any).tick++; alive(); e.staggerMs = Math.max(0, e.staggerMs - TICK_MS); e.update(room, DT); each?.(); } };
  return { room, ps, at, run };
}

console.log("data");
for (const a of ["tick_heap", "weight", "shadowcaster", "surveyor"]) check((WINDUP_MS[a] ?? 0) >= 1200, `${a} tell >= 1.2 s`);
check(WEIGHT.tellMs >= 2000, "weight tell >= 2 s");
check(wave3Picks(4, 1).length === 0 && wave3Picks(5, 1).length === 1 && new Set(wave3Picks(8, 2)).size === 2 && !wave3Picks(5, 2).includes("weight"), "floor gates");
for (const id of ["tick_heap", "weight", "shadowcaster"] as const) for (const [w, d] of Object.entries({ shovel: 20, pickaxe: 28, sledgehammer: 42, flare_gun: 15, rivet_gun: 38, rusty_revolver: 65, blast_charge: 105 })) {
  const hits = Math.ceil(ENEMY_STATS[id].hp / (d * affinityMult(w, id))); if (hits > 14) check(false, `${id} takes ${hits} hits of ${w}`);
}

console.log("Tick Heap");
{
  const { room, ps, at, run } = setup(2); const [a, b] = ps as [Player, Player];
  b.x += 30;
  const t = new TickHeap("t"); [t.x, t.z] = [at[0] + 3, at[1]]; room.enemies.enemies.push(t);
  run(t, 2000);
  check(t.latchedOn === "" , "quiet miners are not found");
  room.emitNoise(a.x, a.z, 10, a.id, "test");
  let reared = 0;
  run(t, 5000, () => { if (t.anim === "attack_tell") reared += TICK_MS; });
  check(reared >= TICK_HEAP.rearMs - TICK_MS && t.latchedOn === a.id, `hears, rears ${reared} ms, latches`);
  const hp = a.hp; run(t, 3000);
  check(a.hp === hp && a.slowK >= TICK_HEAP.slowK - 1e-9, "slows but does not bite at first");
  run(t, 6000);
  check(a.hp < hp, "bites after 6 s");
  t.lastHitBy = a.id; check(!t.takeDamage(10, a.x, a.z, 0, room) && t.latchedOn === a.id, "cannot swing at your own back");
  t.lastHitBy = b.id; t.takeDamage(10, a.x, a.z, 0, room);
  check(t.latchedOn === "", "a teammate's hit knocks it off");
}
console.log("The Weight");
{
  const { room, ps, at, run } = setup(1); const [a] = ps as [Player];
  const w = new Weight("w"); [w.x, w.z] = at; room.enemies.enemies.push(w);
  run(w, TICK_MS * 2);
  check(w.onCeiling && w.anim === "attack_tell", "creaks when a miner stops beneath");
  let ms = TICK_MS * 2; run(w, 3000, () => { if (w.onCeiling) ms += TICK_MS; });
  check(ms >= 2000 && w.pinning === a.id, `tell ${ms} ms then pins`);
  check((a.pinnedUntilTick ?? 0) > (room as any).tick, "victim cannot walk");
  const hp = a.hp; run(w, 7000); check(a.hp === hp, "breath holds for 8 s");
  run(w, 4000); check(a.hp < hp, "then it crushes");
  room.zones.push({ x: a.x, z: a.z, radius: 3 } as never); run(w, TICK_MS * 2);
  check(w.pinning === "" && a.pinnedUntilTick === 0, "a flare rolls it off");
}
{
  const { room, ps, at, run } = setup(2); const [a, b] = ps as [Player, Player];
  b.x += 30;
  const w = new Weight("w"); [w.x, w.z] = at; room.enemies.enemies.push(w);
  run(w, 4000); check(w.pinning === a.id, "pins one of two");
  b.x = a.x; run(w, WEIGHT.liftMs + 200);
  check(w.pinning === "", "a teammate lifts it off");
}
for (const scare of [1, 2] as const) {
  const { room, ps, at, run } = setup(1); const [a] = ps as [Player];
  a.scarePref = scare;
  const w = new Weight("w"); [w.x, w.z] = at; room.enemies.enemies.push(w);
  run(w, 3000);
  const hp = a.hp; run(w, 6500); check(w.pinning === a.id && a.hp === hp, `Scares ${scare}: breath holds as long as on Full`);
}
console.log("Shadowcaster");
{
  const { room, ps, at, run } = setup(1); const [a] = ps as [Player];
  const s = new Shadowcaster("s"); [s.x, s.z] = [at[0] + 4, at[1]]; room.enemies.enemies.push(s);
  let aim = 0, shadows = 0;
  run(s, 2500 + SHADOWCASTER.aimMs, () => { if (s.anim === "aim" && !(a.exposure ?? 0)) aim += TICK_MS; if (s.toEntity(0).sw) shadows++; });
  check(aim >= SHADOWCASTER.aimMs - TICK_MS * 2, `aims ${aim} ms before exposing`);
  check(s.toEntity(0).bm! > 0, "beam length on the wire");
  const hp = a.hp; run(s, SHADOWCASTER.holdMs + 2000);
  check((a.exposure ?? 0) > 0.5, "view washes out");
  check(hp - a.hp === ENEMY_STATS.shadowcaster.dmg, "rushes down the beam and strikes");
  run(s, SHADOWCASTER.cooldownMs + 200);
  s.takeDamage(30, a.x, a.z, 0, room); run(s, TICK_MS);
  check(s.anim === "lens_break" || s.anim === "stagger" || !s.toEntity(0).bm, "a hard hit cracks the lens / ends the beam");
}
console.log("Surveyor");
{
  const { room, ps, at, run } = setup(1); const [a] = ps as [Player];
  const s = new Surveyor("v"); [s.x, s.z] = [at[0] + 4, at[1]]; room.enemies.enemies.push(s);
  let tell = 0, line = false;
  run(s, 4000, () => { if (s.anim === "attack_tell") { tell += TICK_MS; line ||= s.toEntity(0).bm === 6; } });
  check(tell >= 1200 - TICK_MS && line, `lines up, tells ${tell} ms with a chalk line`);
  check(a.maxHp - a.hp === ENEMY_STATS.surveyor.dmg, "thrust hits along the axis");
  a.hp = a.maxHp; run(s, 4000);
  [s.x, s.z] = [at[0], at[1]]; (s as any).state = "tell"; (s as any).stateMs = 50; s.yaw = Math.atan2(-1, 0); a.x = at[0] + 3; a.z = at[1] + 2; a.hp = a.maxHp; run(s, 100);
  check(a.hp === a.maxHp, "stepping off the line avoids it");
  (s as any).state = "walk"; [s.x, s.z] = [at[0], at[1]]; (s as any).axis = 0; a.x = at[0] + 1; a.z = at[1] + 3; run(s, TICK_MS);
  check(s.anim === "align", "changing axis costs an align");
}
console.log("wave3: all ok");
process.exit(0);
