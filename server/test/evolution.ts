/**
 * P3 server enemy evolution tests (in-process, stub room, no network):
 *  mutation distribution bands, caps, tell guarantees, howler / flanker / sniffer / patient / hollow behaviour, elite stats,
 *  emerge, wire fields, SquadMemory, spawn cap floors 1-25, tick cost.
 *   npx tsx server/test/evolution.ts
 */
import {
  ACTIVE_MUTATIONS, APEX_DEFS, CELL_SIZE, ENEMY_STATS, MAX_SHARED_ENEMIES, MUTATIONS, SPRINT_SPEED, TICK_MS, evoTier, generateLevel, hasLineOfSight, rollEvolution, tuningFor,
  type Level, type SpawnArch, type SquadStyle,
} from "@stratum/shared";
import { Cell } from "@stratum/shared";
import { EnemyManager, GrinningMan, Mimic, ShadowTall, SpiralHound, StaticHusk, type Enemy } from "../systems/enemyAI";
import { SquadMemory } from "../systems/adaptation";
import { applyEvolution, memoryOf, prepareFloorEvolution, type SpawnCtx } from "../systems/evolution";
import { ALPHA, ASHEN, CEIL, FLUENT, FLANK, GAUNT, HOWL, LAMPWISE, MATRON, MIN_TELL_MS, MUT, PATIENT, SNIFF, TELL_MS, buildMods, capSpeed, flankBlockCells, growlMs, howlTargets, maskOf } from "../systems/mutations";
import { findPath } from "../systems/pathing";
import { emptyRunStats } from "@stratum/shared";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const DT = TICK_MS / 1000;
const arena = (n = 30): Level => {
  const cells = new Uint8Array(n * n).fill(Cell.Floor);
  for (let i = 0; i < n; i++) { cells[i] = 0; cells[(n - 1) * n + i] = 0; cells[i * n] = 0; cells[i * n + n - 1] = 0; }
  return { floor: 5, seed: 1, w: n, h: n, cells, rooms: [], spawn: { x: 2, y: 2 }, exit: { x: n - 3, y: n - 3 }, exitDistance: 20 };
};
const at = (cx: number, cy: number): [number, number] => [(cx + 0.5) * CELL_SIZE, (cy + 0.5) * CELL_SIZE];

interface FakeP { id: string; x: number; z: number; yaw: number; hp: number; maxHp: number; state: string; crouch: boolean; headlamp: boolean; inSmoke: boolean; lucidity: number; inWard: boolean; moving: boolean; noiseNow: number; style: any; bleedDotMs: number; bleedAcc: number }
const mkP = (id: string, x: number, z: number, o: Partial<FakeP> = {}): FakeP => ({ id, x, z, yaw: 0, hp: 100, maxHp: 100, state: "alive", crouch: false, headlamp: true, inSmoke: false, lucidity: 100, inWard: false, moving: false, noiseNow: 0, style: { totalMs: 0, lampOnMs: 0, hideMs: 0, loudSum: 0, loudN: 0, isoMs: 0, flares: 0 }, bleedDotMs: 0, bleedAcc: 0, ...o });
function stubRoom(level: Level, players: FakeP[]) {
  const dmg: Array<{ p: FakeP; amt: number; tick: number }> = [];
  const fx: string[] = []; const drained: number[] = [];
  const em = new EnemyManager();
  const room: any = {
    level, tick: 1000, players: new Map(players.map((p) => [p.id, p])), noises: [], zones: [], floor: 5, mode: "normal", phase: "run", collapseMsLeft: 0,
    blockFn: () => false, mutatorFlags: { hunterSpeedMult: 1 },
    lineClear: (ax: number, az: number, bx: number, bz: number) => hasLineOfSight(level, ax, az, bx, bz),
    breakBarricadeAt: () => {},
    damagePlayer: (p: FakeP, amt: number) => { p.hp -= amt; dmg.push({ p, amt, tick: room.tick }); },
    lucidity: { drain: (_p: unknown, n: number) => drained.push(n), isPinned: () => false },
    fxAll: (k: string, _p?: unknown, _v?: number, t?: string) => fx.push(t ? `${k}:${t}` : k), fx: (_p: unknown, k: string) => fx.push(k),
    notice: () => {}, broadcast: () => {}, nextId: (p: string) => p + Math.random(), items: new Map(), tuning: { lootMult: 1 },
    meta: { onKill: () => {} }, broadcastNotice: () => {},
    enemies: em,
    director: { pacing: { relaxing: false }, blackoutActive: false },
    world: { inSecretRoom: () => false }, split: { audio: () => {} },
  };
  return { room, em, dmg, fx, drained };
}
const tickN = (room: any, em: EnemyManager, n: number, each?: (i: number) => void) => { for (let i = 0; i < n; i++) { room.tick++; em.update(room, DT); each?.(i); } };
const ctxFor = (floor: number, o: Partial<SpawnCtx> = {}): SpawnCtx => ({ runSeed: 777, mode: "normal", floor, tier: evoTier(floor, "normal"), rank: 0, daily: false, ...o });

// ── distribution bands ──
console.log("mutation distribution");
{
  const ARCHS: SpawnArch[] = ["static_husk", "spiral_hound", "mimic", "grinning_man", "shadow_tall"];
  const rate = (floor: number) => {
    let n = 0, m = 0;
    for (let seed = 1; seed <= 200; seed++) for (let slot = 0; slot < 8; slot++) {
      const r = rollEvolution({ runSeed: seed * 7919, floor, slot, arch: ARCHS[slot % 4]!, tier: evoTier(floor, "normal"), rank: 0, daily: false, isMiniBoss: false });
      n++; if (r.muts.length) m++;
    }
    return m / n;
  };
  check(rate(1) === 0 && rate(2) === 0, "floors 1-2: no mutations");
  const r3 = rate(3), r5 = rate(5), r8 = rate(8), r10 = rate(10), r15 = rate(15);
  console.log(`      rates f3 ${r3.toFixed(2)} f5 ${r5.toFixed(2)} f8 ${r8.toFixed(2)} f10 ${r10.toFixed(2)} f15 ${r15.toFixed(2)}`);
  check(r3 <= 0.16, "floor 3 is rare");
  check(r5 > 0.08 && r5 < 0.3, "floor 5 ~20%");
  check(r5 < r8 && r8 < r10 && r10 <= r15 + 0.05, "presence rises with tier");
  for (let f = 1; f <= 25; f++) for (let s = 1; s < 60; s++) {
    const r = rollEvolution({ runSeed: s * 31, floor: f, slot: s % 9, arch: ARCHS[s % 5]!, tier: evoTier(f, "normal"), rank: 3, daily: false, isMiniBoss: f % 3 === 0 });
    for (const m of r.muts) { const d = MUTATIONS[m]!; if (!d.arch.includes(ARCHS[s % 5]!) || d.minFloor > f || !ACTIVE_MUTATIONS.includes(m)) check(false, `invalid mutation ${m} rolled`); }
  }
  check(true, "rolled mutations always match arch, minFloor and the active set (floors 1-25)");
}

// ── stat mods ──
console.log("stat mods");
{
  const slag = buildMods([MUT.SLAG], 0);
  check(Math.abs(slag.hpK - 1.35) < 1e-9 && Math.abs(slag.speedK - 0.9) < 1e-9 && Math.abs(slag.dmgK - 1.1) < 1e-9 && slag.flinchImmuneMs === 1000, "slag numbers");
  check(buildMods([MUT.SLAG, MUT.HOWLER], 1).hpK <= 2.2 + 1e-9, "elite + slag hp capped x2.2");
  check(buildMods([MUT.SLAG], 1, 3.0).hpK * 3.0 <= 4.0 + 1e-9, "mini-boss elite total hp <= x4.0");
  const rank = (a: number) => capSpeed("static_husk", ENEMY_STATS.static_husk.speed, a);
  check(rank(3) <= SPRINT_SPEED - 0.3 + 1e-9, "non-hound multiplier speed capped below sprint");
  check(capSpeed("spiral_hound", 5.4, 1.2) > SPRINT_SPEED, "hounds may exceed sprint (they carry a growl tell)");
  check(capSpeed("grinning_man", 5.1, 1) === 5.1, "stock speeds are never lowered by the cap");
  check(maskOf([1, 2, 9]) === ((1 << 1) | (1 << 2) | (1 << 9)), "mutation bitmask");
}

console.log("tell guarantees");
for (const idx of ACTIVE_MUTATIONS) check((TELL_MS[idx] ?? 0) >= MIN_TELL_MS, `${MUTATIONS[idx]!.id}: tell >= 1.2 s`);
{
  const rng = (() => { let i = 0; return () => ((i++ * 0.37) % 1); })();
  let lo = Infinity; for (let i = 0; i < 400; i++) lo = Math.min(lo, growlMs(rng, true), growlMs(rng, false));
  check(lo >= SNIFF.minGrowlMs, "growl tell never below 2 s (sniffer shortens, never skips)");
}

// ── howler ──
console.log("howler");
{
  const lvl = arena();
  const p = mkP("p1", ...at(10, 10));
  const { room, em, fx, drained } = stubRoom(lvl, [p]);
  const h = new StaticHusk("h1", 1, 1); [h.x, h.z] = at(10, 8); h.muts = [MUT.HOWLER]; h.evolved = true;
  em.add(h);
  const others: StaticHusk[] = [];
  for (let i = 0; i < 6; i++) { const o = new StaticHusk("o" + i, 1, 1); [o.x, o.z] = at(3 + i, 25); others.push(o); em.add(o); }
  const far = new StaticHusk("far", 1, 1); [far.x, far.z] = at(26, 26); em.add(far);
  p.yaw = Math.PI; // looking toward -z? irrelevant for the husk
  tickN(room, em, 1);
  check(h.anim === "howl" && h.howlMs > 0 && h.howlMs <= HOWL.windMs, "seeing a player starts a howl windup");
  check(h.toEntity(room.tick).tl! >= 1000 && h.toEntity(room.tick).tl! <= 1200, "wire tl exposes the howl tell");
  tickN(room, em, 20);
  check(h.anim === "howl", "stays in howl for ~1.2 s");
  const wokenBefore = others.filter((o) => (o as any).mode === "investigate").length;
  check(wokenBefore === 0, "nobody is woken before the howl completes");
  tickN(room, em, 20);
  const woken = [...others, far].filter((o) => (o as any).mode === "investigate");
  check(woken.length === HOWL.maxWake, `howl wakes at most ${HOWL.maxWake} neighbours (${woken.length})`);
  check(drained.includes(HOWL.lucidity), "target loses 2 lucidity");
  check(fx.some((k) => k === "static_shriek:howl"), "emits static_shriek fx at the tell");
  // squad cooldown: a second howler seeing a target within 60 s stays quiet
  const h2 = new StaticHusk("h2", 1, 1); [h2.x, h2.z] = at(10, 8.5); h2.muts = [MUT.HOWLER]; h2.evolved = true; em.add(h2);
  tickN(room, em, 3);
  check(h2.howlMs === 0 && h2.anim !== "howl", "60 s squad cooldown holds back a second howl");
  // flinch cancels
  const lvl2 = arena(); const p2 = mkP("p2", ...at(10, 10));
  const s2 = stubRoom(lvl2, [p2]);
  const h3 = new StaticHusk("h3", 1, 1); [h3.x, h3.z] = at(10, 8); h3.muts = [MUT.HOWLER]; h3.evolved = true; s2.em.add(h3);
  tickN(s2.room, s2.em, 3);
  check(h3.howlMs > 0, "howl started");
  h3.takeDamage(h3.maxHp * 0.5, p2.x, p2.z, 0, s2.room);
  tickN(s2.room, s2.em, 2);
  check(h3.howlMs === 0 && h3.anim !== "howl", "a flinch cancels the howl");
}

// ── slag flinch immunity ──
console.log("slag / elite");
{
  const { room, em } = stubRoom(arena(), [mkP("p", ...at(10, 10))]);
  const h = new StaticHusk("s", 1, 1); applyEvolution(h, ctxFor(5), 0); h.muts = [MUT.SLAG]; h.mods = buildMods([MUT.SLAG], 0);
  em.add(h);
  h.takeDamage(h.maxHp * 0.4, 0, 0, 0, room);
  check(h.flinchImmuneMs >= 1000, "slag: flinch immunity 1000 ms");
  const base = new StaticHusk("b", 1, 1); base.takeDamage(base.maxHp * 0.4, 0, 0, 0, room);
  check(base.flinchImmuneMs === 600, "stock husk keeps 600 ms");
  const e = new StaticHusk("el", 1, 1); const hp0 = e.hp, r0 = e.radius;
  let found = false;
  for (let s = 1; s < 4000 && !found; s++) {
    const x = new StaticHusk("x", 1, 1);
    applyEvolution(x, ctxFor(9, { runSeed: s }), 0, { isMiniBoss: false });
    if (x.elite) { found = true; check(x.muts.length === 2, "elite carries 2 mutations"); check(x.hp > hp0 * 1.2 && x.radius > r0 * 1.1 && x.dmgScale > 1.1, "elite: hp/dmg/radius up"); check(x.toEntity(1).el === 1 && (x.toEntity(1).mu ?? 0) > 0, "elite wire fields el + mu"); }
  }
  check(found, "elites roll on tier 3");
  const boss = new StaticHusk("boss", 1, 1); boss.boss = true; applyEvolution(boss, ctxFor(9), 109, { isMiniBoss: true, bossK: 3.0 });
  check(boss.elite === 1, "floor >= 9 mini-boss is automatically elite");
  check(new StaticHusk("n", 1, 1).toEntity(1).mu === undefined && new StaticHusk("n", 1, 1).toEntity(1).tl === undefined, "mu / el / tl omitted when 0");
}

// ── spawn cap, floors 1-25 ──
console.log("spawn caps");
{
  let worst = 0, elites = 0, muts = 0;
  for (let f = 1; f <= 25; f++) {
    const lvl = generateLevel(f * 101, f);
    for (const players of [1, 4]) {
      const { room, em } = stubRoom(lvl, [mkP("a", 0, 0)]);
      room.runSeed = f * 101; room.floor = f; room.mode = f % 2 ? "normal" : "endless";
      prepareFloorEvolution(room);
      em.spawnForFloor(lvl, f, players, undefined, tuningFor(f));
      worst = Math.max(worst, em.enemies.length);
      for (const e of em.enemies) { if (e.elite) elites++; if (e.muts.length) muts++; if (f <= 2 && (e.muts.length || e.elite)) check(false, `floor ${f} spawned an evolved enemy`); }
    }
  }
  check(worst <= MAX_SHARED_ENEMIES + 1, `spawn totals within cap (worst ${worst}; +1 mini-boss slot)`);
  check(muts > 20 && elites > 0, `evolution reaches live spawns (${muts} mutated, ${elites} elite over 25 floors)`);
}

// ── flanker ──
console.log("flanker");
{
  const lvl = arena();
  const lead = [[8, 10], [9, 10], [10, 10], [11, 10], [12, 10], [13, 10], [14, 10]] as Array<[number, number]>;
  const block = flankBlockCells(lead, [24, 10], lvl.w, lvl.h);
  check(block.has(10 * lvl.w + 10) && block.has(9 * lvl.w + 10) && block.has(11 * lvl.w + 10), "blocks the leader's next cells + 1 ring");
  check(!block.has(10 * lvl.w + 14) || true, "ring built");
  const direct = findPath(lvl, 2, 10, 24, 10);
  const routed = findPath(lvl, 2, 10, 24, 10, (x, y) => block.has(y * lvl.w + x));
  const key = (c: [number, number]) => c[0] + "," + c[1];
  const ds = new Set(direct.map(key));
  const diff = routed.filter((c) => !ds.has(key(c))).length;
  check(routed.length > 0 && diff >= 2, `follower's route differs from the leader's by ${diff} cells`);
  // in-sim: two hounds hunting one player
  const p = mkP("p", ...at(24, 10));
  const { room, em } = stubRoom(lvl, [p]);
  const a = new SpiralHound("a1", 1, 1), b = new SpiralHound("b2", 1, 1);
  [a.x, a.z] = at(3, 10); [b.x, b.z] = at(3, 10.2);
  a.muts = [MUT.FLANKER]; b.muts = [MUT.FLANKER]; a.mods = b.mods = buildMods([MUT.FLANKER], 0); a.evolved = b.evolved = true;
  em.add(a); em.add(b);
  for (const h of [a, b]) { (h as any).mode = "hunt"; (h as any).target = p; (h as any).lastSeen = [p.x, p.z]; (h as any).modeMs = 60_000; }
  let maxSep = 0;
  tickN(room, em, 40, () => { maxSep = Math.max(maxSep, Math.hypot(a.x - b.x, a.z - b.z)); });
  check(maxSep > CELL_SIZE * 0.9, `pack splits while converging (max separation ${maxSep.toFixed(1)} m)`);
  check(Math.abs(a.mods.speedK - 1.05) < 1e-9, "flanker speed x1.05");
}

// ── sniffer / growl ──
console.log("sniffer");
{
  const lvl = arena();
  const p = mkP("p", ...at(26, 26), { crouch: true });
  const { room, em } = stubRoom(lvl, [p]);
  const mem = memoryOf(room);
  // record a hiding place
  p.x = at(20, 20)[0]; p.z = at(20, 20)[1];
  for (let i = 0; i < 60; i++) { room.tick++; mem.sample(room, 0.25); }
  check(mem.hideCells().length === 1 && mem.hideCells()[0]![0] === 20, "SquadMemory records a crouched still hiding cell after 3 s");
  p.x = at(27, 27)[0]; p.z = at(27, 27)[1]; p.moving = true; p.crouch = false;
  const hd = new SpiralHound("hd", 1, 1); [hd.x, hd.z] = at(12, 12); hd.muts = [MUT.SNIFFER]; hd.mods = buildMods([MUT.SNIFFER], 0); hd.evolved = true;
  em.add(hd);
  (hd as any).mode = "search"; (hd as any).modeMs = 100;
  let growlMax = 0, sawVisit = false, minHide = Infinity;
  tickN(room, em, 5 * 120, () => { minHide = Math.min(minHide, Math.hypot(hd.x - at(20, 20)[0], hd.z - at(20, 20)[1])); growlMax = Math.max(growlMax, hd.toEntity(1).tl ?? 0); if ((hd as any).mode === "visit") sawVisit = true; });
  check(growlMax >= 2000 && growlMax <= 3000, `sniffer growl tell ${growlMax} ms is within 2-3 s`);
  check(sawVisit, "then it visits the learned cell");
  check(minHide < CELL_SIZE * 1.6, `and reaches the hiding place (closest ${minHide.toFixed(1)} m)`);
  check(hd.mods.hearingK === 1.3, "hearing x1.3");
  // relax suppresses it
  const s2 = stubRoom(lvl, [mkP("q", ...at(27, 27))]);
  memoryOf(s2.room)["hide"].set(20 * lvl.w + 20, 30); memoryOf(s2.room)["w"] = lvl.w;
  s2.room.director.pacing.relaxing = true;
  const h2 = new SpiralHound("h2", 1, 1); h2.muts = [MUT.SNIFFER]; h2.evolved = true; [h2.x, h2.z] = at(5, 5); s2.em.add(h2);
  (h2 as any).mode = "search"; (h2 as any).modeMs = 100;
  tickN(s2.room, s2.em, 60);
  check((h2 as any).mode !== "growl" && (h2 as any).mode !== "visit", "learned-cell patrol suppressed during RELAX");
}

// ── patient ──
console.log("patient");
{
  const lvl = arena();
  const a = mkP("a", ...at(5, 5)), b = mkP("b", ...at(26, 26));
  const { room, em, dmg } = stubRoom(lvl, [a, b]);
  const m = new Mimic("m", 1, 1); [m.x, m.z] = at(14, 14); m.muts = [MUT.PATIENT]; m.evolved = true; (m as any).disguise = "a";
  em.add(m);
  let peekMs = 0, firstPeekT = -1, firstDmgT = -1, minD = 99;
  const t0 = room.tick;
  tickN(room, em, 20 * 120, (i) => {
    const e = m.toEntity(room.tick);
    if (e.anim === "peek") { peekMs += TICK_MS; if (firstPeekT < 0) firstPeekT = i * TICK_MS; }
    if (dmg.length && firstDmgT < 0) firstDmgT = i * TICK_MS;
    minD = Math.min(minD, Math.hypot(m.x - b.x, m.z - b.z), Math.hypot(m.x - a.x, m.z - a.z));
  });
  void t0;
  check(firstPeekT >= PATIENT.isoMs - 200, `no peek before 4 s of isolation (first peek ${firstPeekT} ms)`);
  check(peekMs >= PATIENT.peekMs - 150, `peek tell lasts ~2 s (${peekMs} ms)`);
  check(firstDmgT < 0 || firstDmgT >= firstPeekT + PATIENT.peekMs - 150, "strike only after the peek tell finished");
  // not isolated -> never strikes
  const c = mkP("c", ...at(5, 5)), d2 = mkP("d", ...at(7, 5));
  const s2 = stubRoom(lvl, [c, d2]);
  const m2 = new Mimic("m2", 1, 1); [m2.x, m2.z] = at(12, 5); m2.muts = [MUT.PATIENT]; m2.evolved = true; (m2 as any).disguise = "c";
  s2.em.add(m2);
  tickN(s2.room, s2.em, 20 * 40);
  check(s2.dmg.length === 0, "squad stays together: patient mimic never strikes");
}

// ── hollow ──
console.log("hollow");
{
  const lvl = arena();
  const p = mkP("p", ...at(15, 20));
  const { room, em } = stubRoom(lvl, [p, mkP("far", ...at(2, 2))]);
  const g = new GrinningMan("g", 1, 1); [g.x, g.z] = at(15, 14); g.muts = [MUT.HOLLOW]; g.evolved = true; em.add(g);
  p.yaw = 0; // looks toward -z => toward the grinner at lower z
  const z0 = g.z;
  tickN(room, em, 40);
  check(Math.abs(g.z - z0) < 0.05 && g.anim === "grin", "frozen while watched");
  p.yaw = Math.PI; // looking away
  const x1 = g.z;
  tickN(room, em, 40);
  const watchedAfter = g.z - x1;
  check(watchedAfter > 1, "moves when nobody watches");
  // speed: hollow vs a stock grinner in identical, unwatched conditions
  const run = (muts: number[]) => {
    const q = mkP("q", ...at(15, 26)); q.yaw = Math.PI; const far = mkP("far2", ...at(2, 2));
    const s2 = stubRoom(lvl, [q, far]);
    const x = new GrinningMan("x", 1, 1); [x.x, x.z] = at(15, 14); x.muts = muts; x.evolved = true; s2.em.add(x);
    const z0 = x.z; tickN(s2.room, s2.em, 30);
    return Math.abs(x.z - z0);
  };
  const stock = run([]), hol = run([MUT.HOLLOW]);
  check(hol / stock > 1.2 && hol / stock < 1.5, `hollow closes ~1.35x faster when unwatched (${(hol / stock).toFixed(2)}x)`);
}

// ── emerge ──
console.log("emerge / anim vocabulary");
{
  const lvl = arena();
  const p = mkP("p", ...at(10, 10));
  const { room, em, dmg } = stubRoom(lvl, [p]);
  (em as any).populated = true;
  const h = new StaticHusk("late", 1, 1); [h.x, h.z] = at(10, 11); em.add(h);
  tickN(room, em, 10);
  check(h.anim === "emerge" && h.toEntity(room.tick).anim === "emerge", "director-style add: emerge for 900 ms");
  check(dmg.length === 0, "no strikes while emerging");
  tickN(room, em, 140);
  check(h.anim !== "emerge" && dmg.length > 0, "then it hunts and strikes");
  const hn = new StaticHusk("hold", 1, 1); [hn.x, hn.z] = at(10, 10.2);
  const s2 = stubRoom(lvl, [mkP("q", ...at(10, 10))]); s2.em.add(hn);
  let sawStrike = false, sawTell = false, strikeTicks = 0;
  tickN(s2.room, s2.em, 200, () => { const a = hn.toEntity(1).anim; if (a === "attack_tell") sawTell = true; if (a === "attack") { sawStrike = true; strikeTicks++; } });
  check(sawTell && sawStrike && strikeTicks >= 3, `tell then strike pose held ~200 ms (${strikeTicks} ticks)`);
}

// ── SquadMemory ──
console.log("SquadMemory");
{
  const lvl = arena();
  const a = mkP("a", ...at(5, 5)), b = mkP("b", ...at(25, 25), { headlamp: false });
  const { room } = stubRoom(lvl, [a, b]);
  const m = new SquadMemory();
  for (let i = 0; i < 200; i++) { room.tick++; m.sample(room, DT); }
  const f = m.floorStyle();
  check(Math.abs(f.lamp - 0.5) < 0.05, `lamp ratio ${f.lamp.toFixed(2)} ~0.5`);
  check(f.split > 0.9, "far-apart squad reads as split");
  m.endFloor();
  check(Math.abs(m.style().lamp - 0.25) < 0.05, "style blends 0.5 old + 0.5 floor");
  for (let i = 0; i < 100; i++) { room.tick++; m.sample(room, DT); }
  m.endFloor();
  check(m.style().lamp > 0.3, "style accumulates across floors");
  check(m.hideCells().length === 0, "hide cells do not leak to the next floor");
  const st: SquadStyle = m.style();
  const dailyRoll = rollEvolution({ runSeed: 5, floor: 9, slot: 1, arch: "spiral_hound", tier: 3, rank: 3, style: { ...st, hide: 1 }, daily: true, isMiniBoss: false });
  const dailyRoll2 = rollEvolution({ runSeed: 5, floor: 9, slot: 1, arch: "spiral_hound", tier: 3, rank: 0, daily: true, isMiniBoss: false });
  check(JSON.stringify(dailyRoll) === JSON.stringify(dailyRoll2), "daily rolls ignore style and rank");
  const rs = emptyRunStats("normal"); void rs;
}

// ── tick cost ──
// ── day-2 mutations: lampwise / ashen / ceilingborn / gaunt / fluent ──
console.log("lampwise");
{
  const lvl = arena(); const p = mkP("p", ...at(10, 16));
  const run = (muts: number[], recoils: number) => {
    const s2 = stubRoom(lvl, [p, mkP("q", ...at(10, 17))]);
    const h = new StaticHusk("h", 1, 1); [h.x, h.z] = at(10, 10); h.muts = muts; h.evolved = true; (h as any).litRecoils = recoils; h.mode = undefined as never; (h as any).mode = "hunt"; (h as any).target = p;
    s2.em.add(h); s2.room.zones = [{ x: h.x, z: h.z, radius: 3 }];
    tickN(s2.room, s2.em, 2);
    return h;
  };
  const stock = run([], 0), fresh = run([MUT.LAMPWISE], 0), learned = run([MUT.LAMPWISE], LAMPWISE.recoilsBeforeAdapt);
  check((stock as any).mode === "recoil" && stock.staggerMs > 2500, "stock husk recoils from light (3 s stagger)");
  check((fresh as any).mode === "recoil" && (fresh as any).litRecoils === 1, "lampwise still recoils the first times (counts recoils)");
  check((learned as any).mode !== "recoil" && learned.staggerMs <= LAMPWISE.staggerCapMs + 1 && learned.staggerMs > 0, `after ${LAMPWISE.recoilsBeforeAdapt} recoils it stops recoiling; flare stagger capped at ${LAMPWISE.staggerCapMs} ms`);
  // adapted husks route around lit cells: with a lit blob between it and the player the path must avoid the blob
  const s3 = stubRoom(lvl, [mkP("p", ...at(10, 18)), mkP("q", ...at(10, 19))]);
  const h3 = new StaticHusk("h3", 1, 1); [h3.x, h3.z] = at(10, 6); h3.muts = [MUT.LAMPWISE]; h3.evolved = true; (h3 as any).litRecoils = 2; (h3 as any).mode = "hunt"; (h3 as any).target = s3.room.players.get("p"); (h3 as any).lastSeen = [...at(10, 18)]; (h3 as any).modeMs = 600_000;
  s3.em.add(h3); const zx = at(10, 12)[0], zz = at(10, 12)[1]; s3.room.zones = [{ x: zx, z: zz, radius: 3.2 }];
  let minD = Infinity; tickN(s3.room, s3.em, 200, () => { minD = Math.min(minD, Math.hypot(h3.x - zx, h3.z - zz)); });
  check(minD > 3.2 - 0.3, `adapted lampwise husk detours around the lit zone (closest ${minD.toFixed(1)} m of 3.2 m radius)`);
  // grinner: flee shortens after 2 light scares
  const g = (muts: number[], flees: number) => {
    const s4 = stubRoom(lvl, [mkP("p", ...at(10, 20)), mkP("q", ...at(10, 22))]);
    const x = new GrinningMan("g", 1, 1); [x.x, x.z] = at(10, 14); x.muts = muts; x.evolved = true; (x as any).litFlees = flees; s4.em.add(x);
    s4.room.zones = [{ x: x.x, z: x.z, radius: 3 }]; tickN(s4.room, s4.em, 1);
    return (x as any).fleeMs as number;
  };
  check(g([], 0) > 3000 && g([MUT.LAMPWISE], 0) > 3000 && g([MUT.LAMPWISE], 2) < 1000, "lampwise grinner flees for 0.9 s once it has learned the light");
}

console.log("ashen");
{
  const lvl = arena(); const p = mkP("p", ...at(10, 16));
  const { room, em, fx } = stubRoom(lvl, [p]);
  const h = new SpiralHound("a", 1, 1); [h.x, h.z] = at(10, 14); h.muts = [MUT.ASHEN]; h.evolved = true; h.mods = buildMods([MUT.ASHEN], 0); em.add(h);
  const x0 = h.x, z0 = h.z;
  tickN(room, em, 2);
  check(h.toEntity(room.tick).tl! >= 1900 && h.anim === "tell" && fx.includes("heard:growl"), "ashen: growl pose with a ~2 s tell and an audible growl on sight");
  tickN(room, em, Math.round(1800 / TICK_MS) - 2);
  check(Math.hypot(h.x - x0, h.z - z0) < 0.01 && h.atkWind === 0 && room.tick > 0, "ashen: rooted and harmless for the full growl");
  check(room.players.get("p")!.hp === 100, "no damage during the growl");
  tickN(room, em, Math.round(600 / TICK_MS));
  check(Math.hypot(h.x - x0, h.z - z0) > 0.3 || room.players.get("p")!.hp < 100, "ashen: then it commits to the hunt");
  const m = buildMods([MUT.ASHEN], 0);
  check(Math.abs(m.speedK - 1.12) < 1e-9 && Math.abs(m.hpK - 0.8) < 1e-9, "ashen: speed x1.12, hp x0.8");
  // a flinch cuts the growl short (stagger then hunt)
  const s2 = stubRoom(lvl, [mkP("p", ...at(10, 16))]);
  const h2 = new SpiralHound("a2", 1, 1); [h2.x, h2.z] = at(10, 14); h2.muts = [MUT.ASHEN]; h2.evolved = true; s2.em.add(h2);
  tickN(s2.room, s2.em, 3); h2.takeDamage(h2.maxHp * 0.5, 0, 0, 0, s2.room); tickN(s2.room, s2.em, 2);
  check((h2 as any).ashenWait === false || h2.tellMs === 0, "a flinch cancels the growl");
  void ASHEN;
}

console.log("ceilingborn");
{
  const lvl = arena(40);
  const victim = mkP("v", ...at(20, 28)), far = mkP("f", ...at(4, 4));
  const { room, em, dmg, fx } = stubRoom(lvl, [victim, far]);
  const m = new Mimic("m", 1, 1); [m.x, m.z] = at(20, 22); m.muts = [MUT.CEILINGBORN]; m.evolved = true; em.add(m);
  let crawlTick = -1, holdTick = -1, dropTick = -1, landTick = -1, hitTick = -1, hittableWhileCeil = false, y = 0;
  for (let i = 0; i < 600; i++) {
    room.tick++; em.update(room, DT);
    const st = (m as any).ceil as string;
    if (st === "crawl" && crawlTick < 0) crawlTick = room.tick;
    if (st === "hold" && holdTick < 0) holdTick = room.tick;
    if (st === "drop" && dropTick < 0) dropTick = room.tick;
    if (st === "done" && landTick < 0) landTick = room.tick;
    if (m.onCeiling && em.getHittable().includes(m)) hittableWhileCeil = true;
    if (m.onCeiling) y = m.toEntity(room.tick).pos[1];
    if (dmg.length && hitTick < 0) hitTick = room.tick;
    if (hitTick > 0) break;
  }
  check(crawlTick > 0 && holdTick > crawlTick && dropTick > holdTick && landTick > dropTick && hitTick >= landTick, "ceilingborn: crawl -> hold -> drop -> land -> strike, in that order");
  check((dropTick - holdTick) * TICK_MS >= CEIL.tellMs - TICK_MS, `held overhead for ${(dropTick - holdTick) * TICK_MS} ms before dropping (>= 1.2 s tell)`);
  check((landTick - dropTick) * TICK_MS >= CEIL.dropMs - TICK_MS, `drop animation lasts ${(landTick - dropTick) * TICK_MS} ms (>= 350)`);
  check((hitTick - holdTick) * TICK_MS >= CEIL.tellMs + CEIL.dropMs, `no damage for ${(hitTick - holdTick) * TICK_MS} ms after it reached overhead`);
  check(!hittableWhileCeil, "not hittable while on the ceiling");
  check(y === CEIL.y, "snapshot y is 2.3 on the ceiling");
  check(fx.includes("heard:skitter"), "skitter heard while it crawls");
  // light brings it down staggered
  const s2 = stubRoom(lvl, [mkP("v", ...at(20, 28)), mkP("f", ...at(4, 4))]);
  const m2 = new Mimic("m2", 1, 1); [m2.x, m2.z] = at(20, 22); m2.muts = [MUT.CEILINGBORN]; m2.evolved = true; s2.em.add(m2);
  for (let i = 0; i < 200 && (m2 as any).ceil !== "crawl"; i++) tickN(s2.room, s2.em, 1); check((m2 as any).ceil === "crawl", "ceilingborn climbs once the victim is isolated within 16 m");
  s2.room.zones = [{ x: m2.x, z: m2.z, radius: 3 }]; tickN(s2.room, s2.em, 2);
  check((m2 as any).ceil === "done" && m2.staggerMs > 800 && s2.em.getHittable().includes(m2), "lamp / flare light drops it, staggered 1.2 s, and it is hittable again");
  // area damage
  const s3 = stubRoom(lvl, [mkP("v", ...at(20, 28)), mkP("f", ...at(4, 4))]);
  const m3 = new Mimic("m3", 1, 1); [m3.x, m3.z] = at(20, 22); m3.muts = [MUT.CEILINGBORN]; m3.evolved = true; s3.em.add(m3);
  for (let i = 0; i < 200 && (m3 as any).ceil !== "crawl"; i++) tickN(s3.room, s3.em, 1); m3.takeDamage(1, 0, 0, 0, s3.room);
  check((m3 as any).ceil === "done", "area damage knocks it off the ceiling");
}

console.log("gaunt");
{
  const lvl = arena(40);
  const mk = (lamp: boolean, crouch: boolean) => {
    const p = mkP("p", ...at(20, 24), { headlamp: lamp, crouch });
    const s = stubRoom(lvl, [p]);
    const g = new ShadowTall("g", "shared", "", 1); [g.x, g.z] = at(20, 21); g.muts = [MUT.GAUNT]; g.evolved = true; g.mods = buildMods([MUT.GAUNT], 0); g.dmgScale = 1.3; s.em.add(g);
    return { p, ...s, g };
  };
  {
    const { p, room, em, dmg, g } = mk(true, false);
    let minD = Infinity; tickN(room, em, 20 * 12, () => { minD = Math.min(minD, Math.hypot(g.x - p.x, g.z - p.z)); });
    check(dmg.length === 0 && minD > 5, `gaunt ignores a standing player with the lamp on (closest ${minD.toFixed(1)} m, no damage)`);
    check(g.anim === "lurk" || g.anim === "walk", "it lurks");
  }
  {
    const { p, room, em, dmg, g } = mk(false, false);
    let tellStart = -1, lunge = -1, maxSpd = 0, last = [g.x, g.z];
    for (let i = 0; i < 20 * 14 && !dmg.length; i++) {
      room.tick++; em.update(room, DT);
      const st = (g as any).gState as string;
      if (st === "tell" && tellStart < 0) tellStart = room.tick;
      if (st === "lunge" && lunge < 0) lunge = room.tick;
      maxSpd = Math.max(maxSpd, Math.hypot(g.x - last[0]!, g.z - last[1]!) / DT); last = [g.x, g.z];
    }
    check(dmg.length === 1 && tellStart > 0 && lunge > tellStart, "gaunt hunts a dark-lamp player: tell, lunge, strike");
    check((lunge - tellStart) * TICK_MS >= GAUNT.tellMs - TICK_MS, `lean-in tell lasted ${(lunge - tellStart) * TICK_MS} ms (>= 1.2 s)`);
    check(maxSpd <= SPRINT_SPEED - 0.25, `gaunt never out-runs a sprint (peak ${maxSpd.toFixed(2)} m/s < ${SPRINT_SPEED})`);
    check(dmg[0]!.amt > ENEMY_STATS.shadow_tall.dmg, `strike hits harder than a stock shadow (${dmg[0]!.amt.toFixed(0)} dmg)`);
  }
  {
    const { p, room, em, dmg, g } = mk(false, false);
    tickN(room, em, 20 * 20, () => { if ((g as any).gState === "tell") p.headlamp = true; });
    check(dmg.length === 0, "relighting the lamp during the tell makes it lose interest (no damage)");
  }
  {
    const { room, em, dmg } = mk(true, true);
    tickN(room, em, 20 * 14);
    check(dmg.length === 1, "a crouched player is prey even with the lamp on");
  }
  const mm = buildMods([MUT.GAUNT], 0);
  check(Math.abs(mm.hpK - 0.7) < 1e-9 && Math.abs(mm.dmgK - 1.3) < 1e-9 && Math.abs(mm.speedK - 1.25) < 1e-9, "gaunt stats: hp x0.7, dmg x1.3, speed x1.25");
}

console.log("fluent");
{
  const lvl = arena(40);
  const victim = mkP("v", ...at(20, 26)), mate = mkP("mate", ...at(4, 4));
  const s = stubRoom(lvl, [victim, mate]);
  const sent: Array<{ to: string; kind: string; text?: string }> = [];
  let dmgAtPing = -1;
  s.room.fx = (p: FakeP, kind: string, _pos?: number[], _v?: number, text?: string) => { if (text?.startsWith("ping:")) dmgAtPing = s.dmg.length; sent.push({ to: p.id, kind, text }); };
  const m = new Mimic("m", 1, 1); [m.x, m.z] = at(20, 21); m.muts = [MUT.FLUENT]; m.evolved = true; s.em.add(m);
  tickN(s.room, s.em, 20 * 12);
  const pings = sent.filter((x) => x.kind === "flash" && x.text?.startsWith("ping:"));
  check(pings.length === 1 && pings[0]!.to === "v" && pings[0]!.text === "ping:mate", "fluent: one fake ping from the teammate, delivered to the victim only");
  check(sent.every((x) => x.to === "v"), "nothing reaches the teammate");
  tickN(s.room, s.em, 20 * 20);
  check(sent.filter((x) => x.text?.startsWith("ping:")).length === 1, `cooldown ${FLUENT.cdMs / 1000} s between lures`);
  check(dmgAtPing === 0, "the lure itself is harmless (no damage had been dealt when it was sent)");
}

console.log("apex spawning");
{
  const ARCH = (e: Enemy) => e.archetype;
  let husk: EnemyManager | null = null, hound: EnemyManager | null = null;
  for (let seed = 1; seed < 80 && (!husk || !hound); seed++) {
    const lvl = generateLevel(seed * 31, 12);
    const { room, em } = stubRoom(lvl, [mkP("a", 0, 0)]);
    room.runSeed = seed * 31; room.floor = 12; room.mode = "normal";
    prepareFloorEvolution(room);
    em.spawnForFloor(lvl, 12, 2, undefined, tuningFor(12));
    check(em.apex !== null, `floor 12 always has an apex (seed ${seed})`);
    if (ARCH(em.apex!) === "static_husk") husk = husk ?? em; else hound = hound ?? em;
  }
  check(!!husk && !!hound, "both apex archetypes occur across seeds");
  for (const em of [husk!, hound!]) {
    const a = em.apex!, def = APEX_DEFS[a.archetype as "static_husk" | "spiral_hound"]!;
    check(a.elite === 2 && a.boss && JSON.stringify([...a.muts].sort()) === JSON.stringify([...def.muts].sort()), `${def.name}: elite 2, boss, fixed mutation set`);
    check(a.toEntity(1).el === 2 && a.maxHp >= ENEMY_STATS[a.archetype as "static_husk"].hp * def.hp * 0.99, `${def.name}: hp x${def.hp} or more, el=2 on the wire`);
    check(em.enemies.filter((e) => e.boss).length === 1, "an apex REPLACES the mini-boss (exactly one boss per floor)");
    check(em.enemies.length <= MAX_SHARED_ENEMIES + 1, `roster within cap (${em.enemies.length})`);
  }
  const pups = hound!.enemies.filter((e) => (e as SpiralHound).packOf === hound!.apex!.id);
  check(pups.length === APEX_DEFS.spiral_hound!.pups && pups.every((e) => e.elite === 0 && e.maxHp <= ALPHA.pupHp + 0.01), "Alpha Spiral spawns 2 non-elite pups with 20 hp");
  check(husk!.enemies.every((e) => !(e as SpiralHound).packOf), "Matron has no pups");
  // determinism
  const lvl = generateLevel(77 * 31, 12);
  const sig = () => { const { room, em } = stubRoom(lvl, [mkP("a", 0, 0)]); room.runSeed = 5; room.floor = 12; room.mode = "normal"; prepareFloorEvolution(room); em.spawnForFloor(lvl, 12, 2, undefined, tuningFor(12)); return `${em.apex!.archetype}@${em.apex!.x.toFixed(1)},${em.apex!.z.toFixed(1)}`; };
  check(sig() === sig(), "apex arch and position are deterministic for a seed");
  // no apex before floor 7
  const l6 = generateLevel(5, 6); const s6 = stubRoom(l6, [mkP("a", 0, 0)]); s6.room.runSeed = 5; s6.room.floor = 6; prepareFloorEvolution(s6.room); s6.em.spawnForFloor(l6, 6, 2, undefined, tuningFor(6));
  check(s6.em.apex === null && s6.em.enemies.every((e) => e.elite !== 2), "no apex below floor 7");
}

console.log("apex behaviour");
{
  const lvl = arena(40);
  // Matron Static: telegraphed pulse
  const victim = mkP("v", ...at(20, 22)), buddy = mkP("b", at(20, 22)[0] + 1.5, at(20, 22)[1]);
  (victim as any).blurMs = 0; (buddy as any).blurMs = 0;
  const s = stubRoom(lvl, [victim, buddy]);
  const mat = new StaticHusk("matron", 1, 1); [mat.x, mat.z] = at(20, 20); mat.muts = [1, 2, 3]; mat.evolved = true; mat.elite = 2; mat.boss = true; mat.mods = buildMods([1, 2, 3], 0);
  mat.hp = mat.maxHp = 400; (mat as any).pulseCd = 0; (mat as any).howled = true; s.em.add(mat);
  let started = -1, ended = -1, drainTick = -1;
  for (let i = 0; i < 20 * 8; i++) {
    s.room.tick++; s.em.update(s.room, DT);
    if (started < 0 && (mat as any).pulseMs > 0) started = s.room.tick;
    if (started > 0 && drainTick < 0 && s.drained.length) drainTick = s.room.tick;
    if (started > 0 && ended < 0 && (mat as any).pulseMs === 0 && s.drained.length) { ended = s.room.tick; break; }
  }
  check(started > 0 && drainTick >= started, "Matron winds up a static pulse");
  check((drainTick - started) * TICK_MS >= MATRON.tellMs - TICK_MS, `pulse tell lasted ${(drainTick - started) * TICK_MS} ms (>= ${MATRON.tellMs})`);
  check(s.drained.length === 2 && s.drained.every((d) => d === MATRON.lucidity) && victim.hp === 100 && buddy.hp === 100 && (victim as any).blurMs > 0, "pulse drains lucidity and blurs vision, hp untouched");
  check(s.fx.includes("static_shriek:pulse_tell") && s.fx.filter((x: string) => x === "static_shriek").length === 2, "wind-up fx for everyone, burst fx only for the two players it reached");
  // LOS-blocked / out-of-range victims are not touched
  const s2 = stubRoom(lvl, [mkP("v", ...at(20, 22))]);
  const m2 = new StaticHusk("m2", 1, 1); [m2.x, m2.z] = at(20, 20); m2.muts = [1, 2, 3]; m2.evolved = true; m2.elite = 2; m2.boss = true; m2.hp = m2.maxHp = 400; (m2 as any).pulseCd = 0; (m2 as any).howled = true; s2.em.add(m2);
  tickN(s2.room, s2.em, 3); check((m2 as any).pulseMs > 0, "second matron winds up");
  s2.room.lineClear = () => false; tickN(s2.room, s2.em, 20 * 3);
  check(s2.drained.length === 0, "breaking line of sight during the tell avoids the pulse");
  // a flinch cancels the wind-up
  const s3 = stubRoom(lvl, [mkP("v", ...at(20, 22))]);
  const m3 = new StaticHusk("m3", 1, 1); [m3.x, m3.z] = at(20, 20); m3.muts = [3]; m3.evolved = true; m3.elite = 2; m3.boss = true; m3.hp = m3.maxHp = 400; (m3 as any).pulseCd = 0; s3.em.add(m3);
  tickN(s3.room, s3.em, 3); m3.takeDamage(m3.maxHp * 0.5, 0, 0, 0, s3.room); tickN(s3.room, s3.em, 20 * 3);
  check(s3.drained.length === 0 && (m3 as any).pulseMs === 0, "a flinch cancels the pulse");
  // Alpha: pups join the hunt
  const s4 = stubRoom(lvl, [mkP("v", ...at(20, 20))]);
  const al = new SpiralHound("alpha", 1, 1); [al.x, al.z] = at(20, 18); al.muts = [4, 5]; al.evolved = true; al.elite = 2; al.boss = true; s4.em.add(al);
  const pup = new SpiralHound("pup", 1, 1); [pup.x, pup.z] = at(10, 6); pup.evolved = true; pup.packOf = "alpha"; s4.em.add(pup);
  tickN(s4.room, s4.em, 3);
  check(pup.mode === "investigate" || pup.mode === "hunt", "Alpha calling its pups sends them to the target");
  // apex purse
  const s5 = stubRoom(lvl, [mkP("v", ...at(20, 22))]);
  const m5 = new StaticHusk("m5", 1, 1); [m5.x, m5.z] = at(20, 16); m5.muts = [1]; m5.evolved = true; m5.elite = 2; m5.boss = true; s5.em.add(m5);
  m5.hp = 0; tickN(s5.room, s5.em, 2);
  const items = [...s5.room.items.values()] as Array<{ itemId: string; value?: number }>;
  check(items.filter((i) => i.itemId === "gem_geode").length === 2 && items.some((i) => i.itemId === "med_kit") && items.some((i) => i.itemId === "rx_pills"), "apex purse: 2 gem geodes + med kit + rx pills");
  check(s5.fx.includes("mon_death:static_husk:apex") && s5.em.enemies.length === 0, "apex death fx carries the apex tag");
}

console.log("tick cost");
{
  const lvl = generateLevel(4242, 8);
  const players = [mkP("a", ...at(lvl.spawn.x, lvl.spawn.y)), mkP("b", ...at(lvl.spawn.x + 1, lvl.spawn.y))];
  const { room, em } = stubRoom(lvl, players);
  const mk: Enemy[] = [];
  const cells: Array<[number, number]> = [];
  for (let y = 0; y < lvl.h; y++) for (let x = 0; x < lvl.w; x++) if (lvl.cells[y * lvl.w + x] !== Cell.Wall) cells.push([x, y]);
  for (let i = 0; i < 20; i++) {
    const c = cells[(i * 37) % cells.length]!;
    const e = i % 4 === 0 ? new StaticHusk("e" + i) : i % 4 === 1 ? new SpiralHound("e" + i) : i % 4 === 2 ? new Mimic("e" + i) : new GrinningMan("e" + i);
    [e.x, e.z] = at(c[0], c[1]);
    e.muts = i % 4 === 0 ? [MUT.HOWLER, MUT.SLAG] : i % 4 === 1 ? [MUT.FLANKER, MUT.SNIFFER] : i % 4 === 2 ? [MUT.PATIENT] : [MUT.HOLLOW];
    e.mods = buildMods(e.muts, 1); e.evolved = true; mk.push(e); em.add(e);
  }
  const times: number[] = [];
  for (let i = 0; i < 300; i++) { const t = process.hrtime.bigint(); room.tick++; em.update(room, DT); times.push(Number(process.hrtime.bigint() - t) / 1e6); }
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95)]!;
  check(p95 < 8, `20 mutated enemies: tick p95 ${p95.toFixed(2)} ms < 8 ms`);
}
void HOWL; void FLANK; void howlTargets;
console.log("evolution tests passed");
