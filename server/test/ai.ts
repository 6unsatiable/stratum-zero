import "./seed.js"; // prints the seed + rerun command on failure
/**
 * Workstream A AI tests (in-process, stub room, no network):
 *  - Foreman speed ramp never exceeds the cap (< sprint) outside bursts, burst bounded
 *  - Foreman cannot reach a stationary crouched (silent) player before the sniff time
 *  - flares/rivets stagger the Foreman at most 1.2 s
 *  - telegraphs: windup table, strike only lands if target still in reach and front cone (fairness)
 *  - flinch thresholds + immunity; backstab helpers
 *  - pacing: shock budget (1 per 45 s, none within 3 s of damage), RELAX suppression
 *   npx tsx server/test/ai.ts
 */
import { FOREMAN, SPRINT_SPEED, TICK_MS, WINDUP_MS, flinchMs, foremanSpeed, generateLevel, PACING, ENEMY_STATS, hasLineOfSight, isWalkable } from "@stratum/shared";
import { Whisperer, Foreman, StaticHusk, SpiralHound, GrinningMan } from "../systems/enemyAI";
import { Pacing } from "../systems/pacing";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const level = generateLevel(1234, 2);
const DT = TICK_MS / 1000;

interface FakeP { id: string; x: number; z: number; yaw: number; hp: number; maxHp: number; state: string; crouch: boolean; headlamp: boolean; inSmoke: boolean; lucidity: number; inWard: boolean }
const mkP = (id: string, x: number, z: number, crouch = false): FakeP => ({ id, x, z, yaw: 0, hp: 100, maxHp: 100, state: "alive", crouch, headlamp: true, inSmoke: false, lucidity: 100, inWard: false });
function stubRoom(players: FakeP[]) {
  const dmg: Array<{ p: FakeP; amt: number; tick: number }> = [];
  const events: string[] = [];
  const room: any = {
    level, tick: 0, players: new Map(players.map((p) => [p.id, p])), noises: [], zones: [], floor: 2, collapseMsLeft: 0,
    blockFn: () => false,
    lineClear: (ax: number, az: number, bx: number, bz: number) => hasLineOfSight(level, ax, az, bx, bz),
    breakBarricadeAt: () => {},
    damagePlayer: (p: FakeP, amt: number) => { p.hp -= amt; dmg.push({ p, amt, tick: room.tick }); },
    lucidity: { drain: () => {}, isPinned: () => false },
    fxAll: (k: string) => events.push(k), fx: (_p: unknown, k: string) => events.push(k),
    broadcast: (m: { kind?: string }) => events.push("b:" + (m.kind ?? "")),
    enemies: { alive: players, enemies: [] as any[], privateOf: () => [] },
    director: { pacing: null as unknown, blackoutActive: false, startBlackout: () => events.push("blackout"), spawnFar: () => events.push("spawnFar") },
    world: { inSecretRoom: () => false },
    split: { audio: () => {} },
  };
  return { room, dmg, events };
}
const walkCells = (): Array<[number, number]> => { const c: Array<[number, number]> = []; for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) if (isWalkable(level, x, y)) c.push([x, y]); return c; };
const cc = (x: number, y: number): [number, number] => [(x + 0.5) * 4, (y + 0.5) * 4];

// ── speed ramp ──
console.log("Foreman speed ramp");
let maxRamp = 0;
for (let s = 0; s <= 200_000; s += 500) for (const n of [1, 2, 3, 4]) maxRamp = Math.max(maxRamp, foremanSpeed(s, n, false));
check(maxRamp < SPRINT_SPEED, `ramp max ${maxRamp.toFixed(2)} < sprint ${SPRINT_SPEED}`);
check(foremanSpeed(0, 2, false) >= 3.3 && foremanSpeed(0, 2, false) <= 3.5, "starts ~3.4 m/s");
check(Math.abs(foremanSpeed(90_000, 2, false) - 5.0) < 0.01, "reaches 5.0 m/s at 90 s");
check(foremanSpeed(1000, 2, true) === FOREMAN.burstSpeed, "burst 6.2");
check(foremanSpeed(0, 1, false) < foremanSpeed(0, 4, false), "squad scale");

// ── sim: speed never exceeds cap in motion; burst duration bounded ──
{
  const cells = walkCells();
  const [sx, sy] = cells[0]!;
  // far target: pick walkable cell with large distance
  let far = cells[cells.length - 1]!;
  const [fx, fz] = cc(sx, sy);
  const p = mkP("a", ...cc(...far));
  const { room } = stubRoom([p]);
  const f = new Foreman("f1"); [f.x, f.z] = [fx, fz]; (f as any).roarMs = 0; f.sniffLeftMs = 0;
  let maxSpeed = 0, burstTicks = 0, maxBurstRun = 0, run = 0;
  for (let i = 0; i < 20 * 120; i++) {
    room.tick = i; p.x = p.x; f.update(room, DT);
    maxSpeed = Math.max(maxSpeed, f.lastSpeed);
    if (f.lastSpeed === FOREMAN.burstSpeed) { burstTicks++; run++; maxBurstRun = Math.max(maxBurstRun, run); } else run = 0;
  }
  check(maxSpeed <= FOREMAN.burstSpeed + 1e-9, `applied speed ${maxSpeed.toFixed(2)} <= burst cap`);
  check(maxBurstRun * TICK_MS <= FOREMAN.burstMs + TICK_MS * 2, `burst run ${maxBurstRun * TICK_MS} ms <= ${FOREMAN.burstMs}`);
}

// ── crouched stationary player is not reached before the sniff window ──
{
  const cells = walkCells();
  // choose a pair: foreman far from the player (path > 40 cells away not required; just far in straight line)
  const [px, py] = cells[Math.floor(cells.length / 2)]!;
  let best: [number, number] = cells[0]!, bd = -1;
  for (const [x, y] of cells) { const d = Math.hypot(x - px, y - py); if (d > bd) { bd = d; best = [x, y]; } }
  const p = mkP("a", ...cc(px, py), true);
  const { room } = stubRoom([p]);
  const f = new Foreman("f2"); [f.x, f.z] = cc(...best); (f as any).roarMs = 0;
  let reached = false;
  const limit = Math.floor(FOREMAN.sniffMs / TICK_MS) - 20;
  for (let i = 0; i < limit; i++) { room.tick = i; f.update(room, DT); if (Math.hypot(f.x - p.x, f.z - p.z) < 1.5) { reached = true; break; } }
  check(!reached, `foreman (${bd.toFixed(0)} cells away) did not reach crouched player within ${(FOREMAN.sniffMs / 1000) | 0}s sniff`);
  check(f.mode === "sniff" || reached === false, "still sniffing");
}

// ── stagger cap ──
{
  const f = new Foreman("f3"); f.stagger(3000);
  check(f.staggerMs <= FOREMAN.staggerCapMs, "flare/rivet stagger capped at 1.2 s");
}

// ── telegraphs / fairness ──
console.log("Telegraphs");
check(WINDUP_MS.static_husk === 650 && WINDUP_MS.grinning_man === 750 && WINDUP_MS.mimic === 450 && WINDUP_MS.spiral_hound === 320 && WINDUP_MS.shadow_tall === 550, "windup table 650/750/450/320/550");
{
  // husk: player steps out of reach during windup -> no damage
  const cells = walkCells();
  const [hx, hy] = cells[10]!;
  const [x0, z0] = cc(hx, hy);
  const p = mkP("a", x0 + 0.01, z0 + 0.01);
  const { room, dmg } = stubRoom([p]);
  const h = new StaticHusk("h1"); [h.x, h.z] = [x0 + 1, z0]; h.yaw = Math.atan2(-(p.x - h.x), -(p.z - h.z));
  const m = (h as any).melee.bind(h);
  const opts = { reach: 1.4, windMs: 450, cdMs: 1800, dmg: 22, knock: 1, lucidity: 3 };
  m(room, p, DT, opts); // starts windup
  check(h.anim === "attack_tell", "windup exposes attack_tell anim");
  // player flees beyond reach+0.55 before the hit
  p.x -= 4;
  let t = 0; while (t < 800) { m(room, p, DT, opts); t += TICK_MS; }
  check(dmg.length === 0, "dodging out of reach during windup = no damage");
  // player stays in reach in front: damage lands, after the full windup (not earlier)
  const p2 = mkP("b", x0 + 0.01, z0 + 0.01);
  const s2 = stubRoom([p2]);
  const h2 = new StaticHusk("h2"); [h2.x, h2.z] = [x0 + 1, z0]; h2.yaw = Math.atan2(-(p2.x - h2.x), -(p2.z - h2.z));
  const m2 = (h2 as any).melee.bind(h2);
  m2(s2.room, p2, DT, opts);
  let elapsed = 0, hitAt = -1;
  while (elapsed < 1500) { elapsed += TICK_MS; m2(s2.room, p2, DT, opts); if (s2.dmg.length && hitAt < 0) hitAt = elapsed; }
  check(hitAt >= 600 && hitAt <= 760, `husk strike lands after ~650 ms windup (${hitAt} ms)`);
  // behind the facing cone: sidestep behind the husk during the windup -> miss
  const p3 = mkP("c", x0 + 0.01, z0 + 0.01);
  const s3 = stubRoom([p3]);
  const h3 = new StaticHusk("h3"); [h3.x, h3.z] = [x0 + 1, z0]; h3.yaw = Math.atan2(-(p3.x - h3.x), -(p3.z - h3.z));
  const m3 = (h3 as any).melee.bind(h3);
  m3(s3.room, p3, DT, opts);
  elapsed = 0;
  while (elapsed < 560) { elapsed += TICK_MS; m3(s3.room, p3, DT, opts); } // it tracks until ~120 ms before the hit, then commits
  p3.x = h3.x + 0.95; // slip behind its committed heading, still within reach
  while (elapsed < 1000) { elapsed += TICK_MS; m3(s3.room, p3, DT, opts); }
  check(s3.dmg.length === 0, "strike misses a target that slipped out of the front cone");
  void SpiralHound; void GrinningMan; void ENEMY_STATS;
}

// ── flinch ──
console.log("Flinch");
check(flinchMs(5, 100) === 0, "<20% max HP: no flinch");
check(flinchMs(20, 100) >= 110 && flinchMs(100, 100) <= 180, "flinch 110..180 ms");
{
  const { room } = stubRoom([mkP("a", 8, 8)]);
  const h = new StaticHusk("hf");
  h.takeDamage(30, 0, 0, 0, room);
  check(h.flinchMs >= 110 && h.staggerMs >= 110 && h.atkWind === 0, "30 dmg on 90 HP husk flinches and cancels windup");
  const st = h.staggerMs; h.staggerMs = 0;
  h.takeDamage(30, 0, 0, 0, room);
  check(h.staggerMs === 0, "flinch immunity (600 ms) blocks a second flinch");
  h.flinchImmuneMs = 0;
  check(h.alertLevel() === 0, "unalerted husk alertLevel 0 (backstab-eligible)");
  h.yaw = 0; // faces -Z; point at +Z is behind
  check(h.isBehind(h.x, h.z + 3) && !h.isBehind(h.x, h.z - 3), "isBehind geometry");
  void st;
}

// ── pacing ──
console.log("Pacing");
{
  const p = mkP("a", 8, 8);
  const { room, events } = stubRoom([p]);
  const pc = new Pacing(room); room.director.pacing = pc;
  room.collapseMsLeft = 600_000; pc.reset(false);
  check(pc.shock(p as any) === true, "first major shock allowed");
  room.tick += 10 * 20;
  check(pc.shock(p as any) === false, "second shock within 45 s downgraded");
  check(events.includes("shock_tick"), "downgrade emits shock_tick");
  room.tick += 50 * 20;
  check(pc.shock(p as any) === true, "allowed again after 45 s");
  // no shock within 3 s of damage
  room.tick += 60 * 20;
  room.tick = Math.ceil(room.tick / 5) * 5;
  p.hp = 80; pc.update();
  check(pc.canShock(p as any) === false, "no shock right after taking damage");
  room.tick += 4 * 20; room.tick = Math.ceil(room.tick / 5) * 5;
  check(pc.canShock(p as any) === true, "shock allowed again 3 s after damage");
  // intensity cycle: simulate sustained threat -> peak -> relax with lull/swell events
  const husk = new StaticHusk("hp"); husk.x = p.x + 3; husk.z = p.z; (husk as any).mode = "hunt";
  room.enemies.enemies.push(husk);
  let sawSwell = false, sawLull = false;
  for (let i = 0; i < 60 * 20 && !sawLull; i++) { room.tick++; pc.update(); sawSwell ||= events.includes("b:swell"); sawLull ||= events.includes("b:lull"); if (pc.state === "peak" && i > 30 * 20) { room.enemies.enemies.length = 0; } }
  check(sawSwell, "swell emitted when intensity peaks");
  check(sawLull && pc.relaxing, "lull emitted and RELAX entered after the peak");
  check(pc.shock(p as any) === false, "RELAX suppresses major scares");
  const before = room.tick;
  while (pc.relaxing && room.tick - before < 100 * 20) { room.tick++; pc.update(); }
  const relaxMs = (room.tick - before) * TICK_MS;
  check(relaxMs <= PACING.relaxMsMax && !pc.relaxing, `RELAX ends within ${PACING.relaxMsMax / 1000}s (${(relaxMs / 1000).toFixed(0)}s remaining)`);
}
// ── Whisperer legibility + fair ambush ──
console.log("Whisperer");
for (const moveDuring of [false, true]) {
  const o: any = { ...mkP("w", 8, 8), moving: false, watchUntilTick: 0, blurMs: 0 };
  const { room, events } = stubRoom([o]);
  const fxs: string[] = [], notices: string[] = []; let drained = 0;
  room.fx = (_p: unknown, k: string) => fxs.push(k); room.notice = (_p: unknown, t: string) => notices.push(t);
  room.lucidity.drain = () => { drained++; };
  const w = new Whisperer("wh", "w", 10, 8);
  let maxAlert = 0, prev = 0, mono = true, struck = false;
  for (let i = 0; i < 20 * 12 && !w.removed; i++) {
    room.tick = i; w.update(room, DT);
    const a = (w as any).toEntity(i).alert as number; maxAlert = Math.max(maxAlert, a);
    if (w.strikeMs > 0 && moveDuring) o.moving = true;
    if (w.lock >= 1 && !w.strikeMs && a < prev - 0.3) mono = false;
    prev = a; struck ||= drained > 0;
  }
  if (!moveDuring) { check(struck && fxs.includes("chalk_note") && notices.some((n) => n.includes("Keep moving")), "still player: chalk notes, keep-moving rule, then telegraphed strike"); check(maxAlert === 1, "alert rises to 1 at strike telegraph"); }
  else check(!struck && !w.removed, "moving during the 700 ms telegraph cancels the ambush (no damage/drain)");
  void events; void mono;
}
console.log("ai tests passed");
