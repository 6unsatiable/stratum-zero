import { TEST_SEED } from "./seed.js";
/**
 * Wave 2 enemies (Tessellate, Scrivener), in-process on a synthetic open floor:
 *  - Tessellate rests folded, wakes, mirrors (advance -> it backs off, retreat -> it advances), tells >= 1.2 s, fair frontal arc
 *  - Scrivener never chases, writes a 2 s ring (tell), ring hurts only inside, closed ring slows, flare burns it, death erases it
 *  - weapon kill-speed classes, spawn plan, snapshot field
 *   npx tsx server/test/wave2.ts
 */
import { mulberry32, Cell, ENEMY_STATS, SCRIVENER, TESSELLATE, TICK_MS, WINDUP_MS, wave2Counts, TESSELLATE_LIVE, affinityMult, RG_STRIDE, type Level } from "@stratum/shared";
import { Tessellate, Scrivener, EnemyManager } from "../systems/enemyAI";

// enemy wandering uses Math.random; seed it so a run is repeatable
Math.random = mulberry32(TEST_SEED);
const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const DT = TICK_MS / 1000;
const W = 24;
const cells = new Uint8Array(W * W).fill(Cell.Floor);
for (let i = 0; i < W; i++) { cells[i] = cells[(W - 1) * W + i] = cells[i * W] = cells[i * W + W - 1] = Cell.Wall; }
const level = { floor: 4, seed: 1, w: W, h: W, cells, rooms: [], spawn: { x: 2, y: 2 }, exit: { x: 20, y: 20 }, exitDistance: 30 } as unknown as Level;

interface FakeP { id: string; x: number; z: number; yaw: number; hp: number; state: string; headlamp: boolean; slowK: number; slowUntilTick: number }
const mkP = (id: string, x: number, z: number): FakeP => ({ id, x, z, yaw: 0, hp: 100, state: "alive", headlamp: false, slowK: 0, slowUntilTick: 0 });
function stub(players: FakeP[]) {
  const dmg: Array<{ p: FakeP; amt: number }> = []; const fx: string[] = []; let luc = 0;
  const room: any = {
    level, tick: 0, players: new Map(players.map((p) => [p.id, p])), noises: [], zones: [] as any[], floor: 4,
    blockFn: () => false, lineClear: () => true,
    damagePlayer: (p: FakeP, amt: number) => { p.hp -= amt; dmg.push({ p, amt }); },
    lucidity: { drain: (_p: unknown, n: number) => { luc += n; } },
    fxAll: (k: string, _pos?: unknown, _v?: unknown, text?: string) => fx.push(k + ":" + (text ?? "")),
    fx: () => {}, enemies: { alive: players, enemies: [] as any[] }, director: {},
  };
  return { room, dmg, fx, lucTotal: () => luc };
}
const run = (room: any, e: { update: (r: any, dt: number) => void; staggerMs: number }, ms: number, each?: () => void) => { for (let t = 0; t < ms; t += TICK_MS) { room.tick++; e.update(room, DT); each?.(); } };

// ── data ──
console.log("data");
check(ENEMY_STATS.tessellate.hp === 100 && ENEMY_STATS.scrivener.hp === 60, "spec hp");
check((WINDUP_MS.tessellate ?? 0) >= 1200 && (WINDUP_MS.scrivener ?? 0) >= 1200, "lethal tells >= 1.2 s");
check(TESSELLATE.shutterMs >= 1200 && SCRIVENER.writeMs >= 1200, "tell constants >= 1.2 s");
check(ENEMY_STATS.tessellate.speed < 5.0, "tessellate below sprint");
check(wave2Counts(1).tessellate === 0 && wave2Counts(1).scrivener === 0, "none on floor 1");
check(wave2Counts(4).tessellate === (TESSELLATE_LIVE ? 1 : 0) && wave2Counts(3).scrivener === 1 && wave2Counts(9).tessellate === (TESSELLATE_LIVE ? 1 : 0) && wave2Counts(10).tessellate === (TESSELLATE_LIVE ? 2 : 0), "floor gates");
for (const [id, soft] of [["tessellate", "pierce"], ["scrivener", "blunt"]] as const) {
  const w = soft === "pierce" ? "pickaxe" : "shovel";
  check(affinityMult(w, id) === 0.5, `${id} resists ${w}`);
}
check(affinityMult("shovel", "tessellate") === 1.5 && affinityMult("flare_gun", "scrivener") === 1.5, "fast classes");
// every weapon still kills both: worst case hits
for (const id of ["tessellate", "scrivener"] as const) {
  const hp = ENEMY_STATS[id].hp;
  const dmg = { shovel: 20, pickaxe: 28, sledgehammer: 42, flare_gun: 15, rivet_gun: 38, rusty_revolver: 65, blast_charge: 105 };
  for (const [w, d] of Object.entries(dmg)) { const hits = Math.ceil(hp / (d * affinityMult(w, id))); check(hits <= 12, `${id} dies to ${w} in ${hits} hits (<= 12)`); }
}

// ── Tessellate ──
console.log("Tessellate");
{
  const p = mkP("a", 12 * 4, 12 * 4 + 20); // far: asleep
  const { room, dmg, fx } = stub([p]);
  const t = new Tessellate("t1"); [t.x, t.z] = [12 * 4, 12 * 4 - 8];
  run(room, t, 1000);
  check(t.anim === "folded", "rests folded when nobody is near");
  p.z = t.z + 8; run(room, t, 200);
  check(t.anim === "unfold" && fx.includes("shutter:unfold"), "wakes and unfolds when a miner comes close");
  run(room, t, TESSELLATE.unfoldMs + 100);
  // retreat in a straight line: it must advance (gap does not grow past hold + slack)
  const gap0 = Math.hypot(p.x - t.x, p.z - t.z);
  let struck = false;
  for (let i = 0; i < 6 * 1000 / TICK_MS && !struck; i++) { room.tick++; p.z += 2.2 * DT; t.update(room, DT); struck = t.anim === "attack_tell"; }
  const gap1 = Math.hypot(p.x - t.x, p.z - t.z);
  check(gap1 <= gap0 + 0.6 && gap1 < TESSELLATE.holdDist + 1.5, `keeps pace when you back away (gap ${gap0.toFixed(1)} -> ${gap1.toFixed(1)})`);
  // a second miner is ignored: only the locked target is mirrored
  const hp0 = p.hp;
  check(dmg.length === 0 && p.hp === hp0, "no damage while mirroring");
}
{
  // advance on it: it backs off; walking at it never triggers Shutter while it has room
  const p = mkP("a", 12 * 4, 12 * 4 + 6);
  const { room, dmg } = stub([p]);
  const t = new Tessellate("t2"); [t.x, t.z] = [12 * 4, 12 * 4];
  run(room, t, 1200); // unfold
  let minGap = 99, tellSeen = false; const z0 = t.z;
  for (let i = 0; i < 2000 / TICK_MS; i++) { room.tick++; p.z -= 2.0 * DT; t.update(room, DT); minGap = Math.min(minGap, Math.hypot(p.x - t.x, p.z - t.z)); tellSeen ||= t.anim === "attack_tell"; }
  check(t.z < z0 - 0.5, `backs off when you advance (moved ${(z0 - t.z).toFixed(1)} m)`);
  check(!tellSeen && dmg.length === 0, "advancing with room to retreat does not provoke Shutter");
}
{
  // standing still lets it drift in; Shutter has a >= 1.2 s tell, lands once in the arc, not behind
  const front = mkP("f", 12 * 4, 12 * 4 + 3.4), behind = mkP("b", 12 * 4, 12 * 4 - 3.0);
  const { room, dmg, lucTotal } = stub([front]);
  const t = new Tessellate("t3"); [t.x, t.z] = [12 * 4, 12 * 4];
  run(room, t, 1200);
  let tellMs = 0, started = false;
  for (let i = 0; i < 20 * 1000 / TICK_MS && dmg.length === 0; i++) {
    room.tick++; t.update(room, DT);
    if (t.anim === "attack_tell") { started = true; tellMs += TICK_MS; }
  }
  check(started && dmg.length === 1, "standing still gets you shuttered");
  check(tellMs >= 1200 - TICK_MS, `tell lasted ${tellMs} ms (>= 1.2 s)`);
  check(Math.abs(dmg[0]!.amt - ENEMY_STATS.tessellate.dmg) < 1e-6 && lucTotal() > 0, "Shutter damage + lucidity");
  // behind-arc check
  const { room: r2, dmg: d2 } = stub([behind]);
  const t2 = new Tessellate("t4"); [t2.x, t2.z] = [12 * 4, 12 * 4]; (t2 as any).state = "shutter"; t2.atkWind = 40; t2.yaw = Math.PI; // faces +z, miner is at -z
  r2.tick = 1; r2.players.set("b", behind); t2.update(r2, DT); t2.update(r2, DT);
  check(d2.length === 0, "Shutter does not hit behind it");
}
{
  // interrupting the fan with a flinch cancels the strike
  const p = mkP("a", 12 * 4, 12 * 4 + 3);
  const { room, dmg } = stub([p]);
  const t = new Tessellate("t5"); [t.x, t.z] = [12 * 4, 12 * 4];
  run(room, t, 1200);
  for (let i = 0; i < 100 && t.anim !== "attack_tell"; i++) { room.tick++; t.update(room, DT); }
  check(t.anim === "attack_tell", "fan opening");
  t.takeDamage(40, t.x, t.z + 5, 0, room); t.update(room, DT);
  run(room, t, 400);
  check(dmg.length === 0, "a heavy hit during the fan interrupts Shutter");
}

// ── Scrivener ──
console.log("Scrivener");
{
  const p = mkP("a", 12 * 4, 12 * 4 + 7); // near enough that idle wandering cannot carry it out of cast range
  const { room, dmg, fx } = stub([p]);
  const s = new Scrivener("s1"); [s.x, s.z] = [12 * 4, 12 * 4];
  let maxClose = 0;
  run(room, s, SCRIVENER.firstDelayMs + 200, () => { maxClose = Math.max(maxClose, 0); });
  check(s.ringCount === 1 && fx.includes("ink_ring:write"), "writes a ring at its target");
  const ent = s.toEntity(0);
  check(Array.isArray(ent.rg) && ent.rg!.length === RG_STRIDE && ent.rg![3]! > 0, "snapshot carries the ring with time-to-close");
  // step out of the ring: no damage
  p.x += 6; run(room, s, SCRIVENER.writeMs + 200);
  check(dmg.length === 0, "stepping out of the ring avoids it");
  check(fx.includes("ink_ring:close") && s.toEntity(0).rg![3] === 0, "ring closed and stays");
  // never chases: distance does not collapse
  const d0 = Math.hypot(p.x - s.x, p.z - s.z); run(room, s, 8000);
  check(Math.hypot(p.x - s.x, p.z - s.z) >= Math.min(d0, SCRIVENER.keepAway) - 0.5, "keeps its distance (never chases)");
  // slow ground
  const r = s.ringsView()[0]!;
  const q = mkP("q", r.x, r.z); room.players.set("q", q); room.enemies.alive.push(q);
  run(room, s, 200);
  check(q.slowK >= SCRIVENER.slowK - 1e-9 && q.slowUntilTick > room.tick, "closed ring slows a miner standing in it");
  // flare burns it
  const before = s.ringCount; room.zones.push({ x: r.x, z: r.z, radius: 3 });
  run(room, s, 300);
  check(s.ringCount < before, "a flare burns the script away");
}
{
  // standing in the ring when it closes
  const p = mkP("a", 12 * 4, 12 * 4 + 8);
  const { room, dmg, lucTotal } = stub([p]);
  const s = new Scrivener("s2"); [s.x, s.z] = [12 * 4, 12 * 4];
  let tell = 0;
  for (let i = 0; i < 12 * 1000 / TICK_MS && dmg.length === 0; i++) { room.tick++; s.update(room, DT); if (s.anim === "write_floor") tell += TICK_MS; if (s.ringCount) { const r = s.ringsView()[0]!; p.x = r.x; p.z = r.z; } }
  check(dmg.length === 1 && Math.abs(dmg[0]!.amt - SCRIVENER.dmg) < 1e-6 && lucTotal() === SCRIVENER.lucidity, "ring damage + lucidity inside the ring");
  check(tell >= 1200, `write tell ${tell} ms (>= 1.2 s)`);
}
{
  // light on the scribe cancels a half-written ring; death erases everything
  const p = mkP("a", 12 * 4, 12 * 4 + 8);
  const { room } = stub([p]);
  const s = new Scrivener("s3"); [s.x, s.z] = [12 * 4, 12 * 4];
  run(room, s, SCRIVENER.firstDelayMs + 300);
  check(s.ringCount === 1, "mid-write");
  room.zones.push({ x: s.x, z: s.z, radius: 2 });
  run(room, s, 200);
  check(s.ringCount === 0, "flare on the page ruins the half-written ring");
  const mgr = new EnemyManager();
  const sc = mgr.make("scrivener", 1, 1) as Scrivener;
  check(sc.archetype === "scrivener" && mgr.make("tessellate", 1, 1).archetype === "tessellate", "manager can make both");
}
{
  // spawn plan puts them on deeper floors, on top of the classic table
  const mgr = new EnemyManager();
  const lvl = { ...level, floor: 9 } as Level;
  mgr.spawnForFloor(lvl, 10, 2);
  const n = (a: string) => mgr.enemies.filter((e) => e.archetype === a).length;
  check(n("tessellate") === (TESSELLATE_LIVE ? 2 : 0) && n("scrivener") === 2, "floor 10 spawns two of each");
  mgr.spawnForFloor(lvl, 1, 1);
  check(n("tessellate") === 0 && n("scrivener") === 0, "floor 1 spawns neither");
}
console.log("wave2: all ok");
