import { cellCenter } from "../systems/pathing";
import "./seed.js";
/**
 * Wave 1 enemy tests (plan v3): Lamp Eater and Hollow Miner, in-process with a stub room.
 *   npx tsx server/test/wave1.ts
 */
import { TICK_MS, WINDUP_MS, LAMP_EATER, HOLLOW_MINER, generateLevel, hasLineOfSight, isWalkable, weaponClassOf, affinityMult } from "@stratum/shared";
import { LampEater, HollowMiner } from "../systems/enemyAI";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const level = generateLevel(1234, 2);
const DT = TICK_MS / 1000;
interface P { id: string; x: number; z: number; yaw: number; hp: number; maxHp: number; state: string; crouch: boolean; headlamp: boolean; lampLow: boolean; lampDim: number; snuffUntilTick: number; inSmoke: boolean; lucidity: number; inWard: boolean }
const mkP = (id: string, x: number, z: number, o: Partial<P> = {}): P => ({ id, x, z, yaw: 0, hp: 100, maxHp: 100, state: "alive", crouch: false, headlamp: true, lampLow: false, lampDim: 0, snuffUntilTick: 0, inSmoke: false, lucidity: 100, inWard: false, ...o });
function stub(players: P[]) {
  const dmg: Array<{ amt: number; tick: number }> = [];
  const fxs: string[] = [];
  const room: any = {
    level, tick: 0, players: new Map(players.map((p) => [p.id, p])), noises: [], zones: [] as any[], floor: 4,
    blockFn: () => false,
    lineClear: (ax: number, az: number, bx: number, bz: number) => hasLineOfSight(level, ax, az, bx, bz),
    damagePlayer: (p: P, amt: number) => { p.hp -= amt; dmg.push({ amt, tick: room.tick }); },
    lucidity: { drain: () => {} }, fxAll: (k: string) => fxs.push(k), fx: (_p: unknown, k: string) => fxs.push(k),
    enemies: { alive: players, enemies: [] as any[] },
    director: { graceDamageScale: () => 1 },
  };
  return { room, dmg, fxs };
}
const step = (room: any, e: { update(r: any, dt: number): void }, n: number, per?: () => void) => { for (let i = 0; i < n; i++) { room.tick++; for (const p of room.enemies.alive) p.lampDim = 0; per?.(); e.update(room, DT); } };

// a column of three open cells: eater at the top (smaller z), player below, looking -Z at it
let col: [number, number] | null = null;
for (let y = 3; y < level.h && !col; y++) for (let x = 0; x < level.w && !col; x++) if (isWalkable(level, x, y) && isWalkable(level, x, y - 1) && isWalkable(level, x, y - 2) && isWalkable(level, x, y - 3)) col = [x, y];
check(!!col, "found an open corridor column");
const cell = (x: number, y: number): [number, number] => [(x + 0.5) * 4, (y + 0.5) * 4];

console.log("shared tables");
check(WINDUP_MS.lamp_eater! >= 1200 && WINDUP_MS.hollow_miner! >= 1200, "both lethal attacks keep a tell of at least 1.2 s");
check(LAMP_EATER.tellMs === 1500 && HOLLOW_MINER.unmaskMs === 1200, "tell lengths match the plan");
check(affinityMult("pickaxe", "lamp_eater") > affinityMult("flare_gun", "lamp_eater"), "Lamp Eater: pierce fast, fire slow");
check(weaponClassOf("pickaxe") === "pierce" && affinityMult("shovel", "hollow_miner") === 1 && affinityMult("revolver", "hollow_miner") === 1, "Hollow Miner has no affinity");

console.log("Lamp Eater");
{
  const [cx, cy] = col!;
  const [ex, ez] = cell(cx, cy - 1), [px, pz] = cell(cx, cy);
  // bright lamp facing it: it backs off slowly and never bites
  const p = mkP("a", px, pz); const { room, dmg } = stub([p]);
  const e = new LampEater("e1"); [e.x, e.z] = cell(cx, cy - 1); // 4 m in front of the lamp: inside its reach
  const start = Math.hypot(e.x - p.x, e.z - p.z);
  let maxSpeed = 0, px0 = e.x, pz0 = e.z;
  step(room, e, 120, () => { if (e.anim === "recoil_light") maxSpeed = Math.max(maxSpeed, Math.hypot(e.x - px0, e.z - pz0) / DT); px0 = e.x; pz0 = e.z; });
  check(Math.hypot(e.x - p.x, e.z - p.z) >= start - 0.3, "recoils from a bright lamp (does not close in)");
  check(maxSpeed > 0, "it did recoil");
  check(maxSpeed <= LAMP_EATER.lightSpeed + 0.2, `light speed capped (${maxSpeed.toFixed(2)} <= ${LAMP_EATER.lightSpeed})`);
  check(dmg.length === 0 && p.snuffUntilTick === 0, "no bite or snuff against a bright lamp");
  check(p.lampDim > 0, "its aura dims the lamp");

  // low lamp: it closes in, tells for >= 1.5 s, then snuffs and bites once
  const q = mkP("b", px, pz, { lampLow: true }); const r2 = stub([q]);
  const f = new LampEater("e2"); [f.x, f.z] = cell(cx, cy - 2);
  let tellTicks = 0, tellStartTick = -1, sawSnuff = false;
  for (let i = 0; i < 40 * 20 && !sawSnuff; i++) {
    r2.room.tick++; q.lampDim = 0; f.update(r2.room, DT);
    if (f.tellMs > 0 && f.anim === "inhale") { if (tellStartTick < 0) tellStartTick = r2.room.tick; tellTicks++; }
    if (q.snuffUntilTick > 0) sawSnuff = true;
  }
  check(sawSnuff, "snuffs a low lamp");
  check(tellTicks * TICK_MS >= LAMP_EATER.tellMs - 2 * TICK_MS, `tell lasted ${tellTicks * TICK_MS} ms before the snuff`);
  check(r2.dmg.length === 1 && r2.dmg[0]!.amt === LAMP_EATER.bite, "one bite of 18, only after the tell");
  check(r2.dmg[0]!.tick - tellStartTick >= (LAMP_EATER.tellMs / TICK_MS) - 2, "bite lands after the full tell");
  check(q.snuffUntilTick - r2.room.tick >= (LAMP_EATER.snuffMs / TICK_MS) - 2, "lamp stays out about 4 s");
  // flare bubble keeps it out too
  const s = mkP("c", px, pz, { lampLow: true }); const r3 = stub([s]);
  r3.room.zones.push({ x: ex, z: ez, radius: 4 });
  const g = new LampEater("e3"); [g.x, g.z] = [ex, ez]; step(r3.room, g, 60);
  check(g.anim === "recoil_light" && r3.dmg.length === 0, "will not enter a flare bubble");
}

console.log("Hollow Miner");
{
  const [cx, cy] = col!;
  const [ax, az] = cell(cx, cy), [bx, bz] = cell(cx, cy - 2);
  const a = mkP("a", ax, az), b = mkP("b", bx, bz);
  const solo = stub([a]); const m0 = new HollowMiner("h0"); [m0.x, m0.z] = cell(cx, cy - 1); m0.update(solo.room, DT);
  check(m0.removed, "multiplayer only: gone when alone");
  const { room, dmg } = stub([a, b]);
  const m = new HollowMiner("h1"); [m.x, m.z] = cell(cx, cy - 1);
  (m as any).stalkMs = 0; // ready to unmask
  let wound = 0, struck = -1, firstWind = -1;
  for (let i = 0; i < 20 * 6 && struck < 0; i++) {
    room.tick++; m.update(room, DT);
    if (m.tellMs > 0) { wound++; if (firstWind < 0) firstWind = room.tick; }
    if (dmg.length) struck = room.tick;
  }
  check(wound * TICK_MS >= HOLLOW_MINER.unmaskMs - 2 * TICK_MS, `unmask tell ${wound * TICK_MS} ms`);
  check(dmg.length === 1 && dmg[0]!.amt === HOLLOW_MINER.dmg, "one strike of 26");
  check((struck - firstWind) * TICK_MS >= HOLLOW_MINER.unmaskMs - 2 * TICK_MS, "no damage during the tell");
  const e1 = m.toEntity(room.tick);
  check(e1.disguise === undefined, "unmasked: no disguise on the wire");
  step(room, m, 20 * 9);
  const e2 = m.toEntity(room.tick);
  check(typeof e2.disguise === "string" && room.players.has(e2.disguise), "flees, then returns disguised as a real squad-mate");
}
{
  const a = mkP("a", ...cell(col![0], col![1])), b = mkP("b", ...cell(col![0], col![1] - 2));
  const { room } = stub([a, b]); const m = new HollowMiner("h2"); [m.x, m.z] = cell(col![0], col![1] - 1); m.update(room, DT);
  check(typeof m.toEntity(room.tick).disguise === "string", "starts disguised");
  m.takeDamage(5, a.x, a.z, 0, room);
  check(m.toEntity(room.tick).disguise === undefined, "a hit on the disguise breaks it");
}
{
  const { EnemyManager } = await import("../systems/enemyAI");
  {
    let seen = 0, total = 0;
    for (let k = 1; k <= 20; k++) {
      const l = generateLevel(k * 101, 2), m = new EnemyManager(); m.spawnForFloor(l, 2, 1);
      for (const e of m.enemies) { total++; if (hasLineOfSight(l, ...cellCenter(l.spawn.x, l.spawn.y), e.x, e.z)) seen++; }
    }
    check(total > 0 && seen === 0, `floor 2 opens with nothing in view of the lift (${seen} of ${total})`);
  }
  const count = (floor: number, players: number, arch: string) => { const m = new EnemyManager(); m.spawnForFloor(generateLevel(424242, floor), floor, players); return m.enemies.filter((e) => e.archetype === arch).length; };
  check(count(2, 4, "lamp_eater") === 0 && count(3, 1, "lamp_eater") === 1, "Lamp Eater spawns from floor 3, solo too");
  check(count(4, 1, "hollow_miner") === 0 && count(4, 2, "hollow_miner") === 1, "Hollow Miner spawns from floor 4 for squads of 2+");
}
console.log("wave1 ok");
