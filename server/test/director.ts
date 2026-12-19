/**
 * P6 Director + mutator runtime tests (in-process, stub room, no network, no timers):
 *   beat table, Foreman threshold stacking (earliest wins), jolt window, noteJolt RELAX + shock-budget reset, micro curve,
 *   wave composition/caps/rest stop, seeded scripted events, epoch flag overlay, daily/weekly set, mutator adapters.
 *   npx tsx server/test/director.ts
 */
import { readFileSync } from "node:fs";
import { DEFAULT_MUTATOR_FLAGS, MAX_SHARED_ENEMIES, TICK_MS, generateLevel, epochFor, tuningFor, type MutatorFlags } from "@stratum/shared";
import { cellCenter } from "../systems/pathing";
import { Director, directorRng, waveComposition } from "../systems/director";
import { BEATS, EPOCH_FOREMAN_START_MS, Pacing, beatFor, foremanDue, joltWindow, microMeanMs } from "../systems/pacing";
import { DAILY_POOL, applyEpochFlags, dailyMutatorIds, epochRules, resolveRunMutators, startMutators, tickMutators, weekIdOf } from "../systems/mutatorRuntime";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const T = (ms: number) => Math.round(ms / TICK_MS);

// ── beat table ──
console.log("Beats");
check(BEATS.length === 12 && BEATS.every((b, i) => b.floor === i + 1 && b.headline.length > 0), "12 authored beats, ordered, each with a headline");
check(beatFor(6).foremanAtFrac === 0.5 && beatFor(8).foremanAtFrac === 0.55, "floor 6 Foreman at 50% remaining, floor 8 at 55%");
check(beatFor(9).restStopMs === 60_000 && beatFor(5).tremorP === 0.25 && beatFor(7).blackoutMin === 0.7, "floor 9 rest stop 60 s, floor 5 tremor 0.25, floor 7 blackout 0.7");
check(beatFor(12).foremanAtMs === 30_000, "floor 12 Foreman chases 30 s after floor start");
check(beatFor(20).headline === "Endless" && beatFor(20).foremanAtFrac === null, "endless floors get a plain beat");
check(beatFor(30, 4).foremanAtMs === EPOCH_FOREMAN_START_MS && beatFor(12, 4).foremanAtMs === 20_000, "Epoch 4: Foreman at floor start (20 s grace)");
check((beatFor(9, 4).foremanAtMs ?? 0) >= 65_000, "Epoch 4 never releases the Foreman inside the floor-9 rest stop");

// ── Foreman threshold: earliest source wins, never stacks ──
console.log("Foreman threshold");
const tot = 480_000;
check(!foremanDue(tot, tot * 0.7, beatFor(1), null), "floor 1 at 70% left: no Foreman");
check(foremanDue(tot, tot * 0.5, beatFor(6), null) && !foremanDue(tot, tot * 0.51, beatFor(6), null), "floor 6: exactly at 50% remaining");
check(foremanDue(tot, tot * 0.6, beatFor(6), 0.6), "hunted (60%) beats floor 6 (50%): earliest start, not summed");
check(!foremanDue(tot, tot * 0.61, beatFor(6), 0.6), "hunted does not start earlier than 60% (no stacking)");
check(foremanDue(tot, tot - 30_000, beatFor(12), null) && !foremanDue(tot, tot - 29_000, beatFor(12), null), "floor 12: 30 s after start");
check(!foremanDue(0, 0, beatFor(6), null), "zero-length meter never fires early logic (the GameRoom collapse rule owns it)");

// ── micro curve ──
console.log("Micro events");
check(microMeanMs(1) === 170_000 && microMeanMs(2) === 142_000 && microMeanMs(5) === 58_000, "mean = 170 s - 28 s per floor");
check(microMeanMs(6) === 55_000 && microMeanMs(40) === 55_000, "clamps at 55 s");
let mono = true; for (let f = 1; f < 15; f++) if (microMeanMs(f + 1) > microMeanMs(f)) mono = false;
check(mono, "monotonic non-increasing: deeper never idles longer");

// ── jolt gate ──
console.log("Jolt window");
check(!joltWindow("peak", 0, 0), "never during PEAK");
check(joltWindow("relax", 0.5, 0.25) && joltWindow("relax", 0.9, 0.1) && !joltWindow("relax", 0.1, 0.26), "RELAX only in its last 25%");
check(joltWindow("build", 0.34, 1) && !joltWindow("build", 0.35, 1), "BUILD only when intensity < 0.35");

// ── waves ──
console.log("Waves");
const sum = (k: Parameters<typeof waveComposition>[0], f: number, n = 1) => waveComposition(k, f, n).reduce((a, [, c]) => a + c, 0);
let capOk = true; for (const k of ["vault", "pack", "surge", "ambush"] as const) for (let f = 1; f <= 40; f++) for (const n of [1, 2, 4]) if (sum(k, f, n) > 6 || sum(k, f, n) < 1) capOk = false;
check(capOk, "every wave is 1..6 monsters at any floor and squad size");
const vc = waveComposition("vault", 6, 2);
check(vc.find(([a]) => a === "static_husk")?.[1] === 2 && vc.find(([a]) => a === "spiral_hound")?.[1] === 1, "vault wave = 2 husks + 1 hound (spec)");

// ── stub room ──
interface FP { id: string; x: number; z: number; hp: number; maxHp: number; state: string; headlamp: boolean; lamp: number; lucidity: number; stamina: number; sprint: boolean; stats: { lootValue: number; eventsSurvived: number } }
const level = generateLevel(777, 4);
const cellXZ = (x: number, y: number): [number, number] => cellCenter(x, y);
function mkRoom(opts: { floor?: number; mutators?: string[]; flags?: Partial<MutatorFlags> } = {}) {
  const sp = cellXZ(level.spawn.x, level.spawn.y);
  const pl: FP = { id: "p1", x: sp[0], z: sp[1], hp: 100, maxHp: 100, state: "alive", headlamp: true, lamp: 1, lucidity: 100, stamina: 100, sprint: false, stats: { lootValue: 0, eventsSurvived: 0 } };
  const events: any[] = [], fxs: any[] = [], notices: string[] = [];
  const made: any[] = [];
  const room: any = {
    level, tick: 1000, floor: opts.floor ?? 4, runSeed: 777, mode: "normal", weekly: false, dailyId: "2026-03-04", phase: "run",
    mutators: opts.mutators ?? [], mutatorFlags: { ...DEFAULT_MUTATOR_FLAGS, ...opts.flags },
    collapseTotalMs: 480_000, collapseMsLeft: 480_000,
    get tuning() { return tuningFor(this.floor, [], 0, this.mutators); },
    players: new Map([["p1", pl]]), noises: [] as any[],
    world: { blocks: () => false, inSecretRoom: () => false, dirty: false },
    enemies: { alive: [pl], enemies: made, hasForeman: false, spawnForeman() { this.hasForeman = true; },
      make: (arch: string) => ({ archetype: arch, x: 0, z: 0, hp: 10, scope: "shared", removed: false, boss: false, radius: 0.5, spawnMs: 0 }), add: (e: any) => made.push(e), privateOf: () => [] },
    broadcast: (m: any) => events.push(m), broadcastNotice: (t: string) => notices.push(t), fx: (_p: any, kind: string) => fxs.push(kind), fxAll: () => {},
    emitNoise(x: number, z: number, radius: number, sourceId: string, kind: string) { this.noises.push({ x, z, radius, tick: this.tick, sourceId, kind }); },
    lineClear: () => true, emitted: events,
  };
  room.director = new Director(room);
  return { room, pl, events, fxs, notices, made };
}

console.log("Director waves / rest stop");
{
  const { room, pl, made } = mkRoom();
  room.director.reset();
  pl.x = cellXZ(level.spawn.x, level.spawn.y)[0]; pl.z = cellXZ(level.spawn.x, level.spawn.y)[1];
  const n = room.director.spawnWave("vault", { x: pl.x, z: pl.z });
  check(n >= 1 && n <= 4 && made.length === n, `spawnWave spawned ${n} (<= composition)`);
  check(made.every((e: any) => Math.hypot(e.x - pl.x, e.z - pl.z) >= 16 && e.spawnMs === 900), "wave never within 16 m of a player; 900 ms emerge window set");
  check(room.noises.some((x: any) => x.kind === "wave"), "wave converges on the site (noise)");
  // shared cap
  for (let i = 0; i < MAX_SHARED_ENEMIES; i++) room.enemies.add({ scope: "shared", removed: false });
  const before = made.length;
  check(room.director.spawnWave("pack", { x: pl.x, z: pl.z }) === 0 && made.length === before, "no wave once MAX_SHARED_ENEMIES is reached");
}
{
  const { room, pl, made } = mkRoom({ floor: 9 });
  room.director.reset();
  check(room.director.beat.restStopMs === 60_000 && !room.director.spawnsAllowed, "floor 9 rest stop: spawns refused");
  check(room.director.spawnWave("vault", { x: pl.x, z: pl.z }) === 0, "wave refused during the rest stop");
  room.director.spawnFar("spiral_hound", 1, pl.x, pl.z);
  check(made.length === 0, "spawnFar refused during the rest stop");
  room.tick += T(61_000);
  check(room.director.spawnsAllowed, "rest stop ends after 60 s");
  room.director.update();
  room.tick += 5; room.director.update();
}

console.log("Director floor beats");
{
  const { room, events } = mkRoom({ floor: 6 });
  room.director.reset();
  room.collapseMsLeft = room.collapseTotalMs * 0.51; room.tick += 10; room.director.update();
  check(!room.enemies.hasForeman, "floor 6: not yet at 51% left");
  room.collapseMsLeft = room.collapseTotalMs * 0.5; room.tick += 10; room.director.update();
  check(room.enemies.hasForeman, "floor 6: Foreman released at 50% left");
  void events;
}
{
  const { room } = mkRoom({ floor: 2, mutators: ["hunted"] });
  room.director.reset();
  room.collapseMsLeft = room.collapseTotalMs * 0.59; room.tick += 10; room.director.update();
  check(room.enemies.hasForeman, "hunted: Foreman at 60% left on any floor");
}
{ // mini-boss falling -> breather
  const { room } = mkRoom({ floor: 3 });
  room.director.reset();
  const boss = { boss: true, removed: false, hp: 5, scope: "shared", alertLevel: () => 0 };
  room.enemies.enemies.push(boss);
  room.tick += 10; room.director.update();
  check(!room.director.pacing.relaxing, "boss alive: no breather");
  room.enemies.enemies.length = 0; room.tick += 10; room.director.update();
  check(room.director.pacing.relaxing, "boss gone: 60 s breather (RELAX)");
}

console.log("Seeded scripted events");
{
  const snap = (seed: number) => { const { room } = mkRoom({ floor: 7 }); room.runSeed = seed; room.director.reset(); const d: any = room.director; return [d.blackoutAt - room.tick, d.stormAt - room.tick, d.tremorAt]; };
  check(JSON.stringify(snap(5)) === JSON.stringify(snap(5)), "same run seed + floor -> identical blackout/storm/tremor schedule (daily squads match)");
  let differs = false; for (let s = 1; s < 30; s++) if (JSON.stringify(snap(s)) !== JSON.stringify(snap(5))) differs = true;
  check(differs, "different seeds produce different schedules");
  check(directorRng(1, 3)() === directorRng(1, 3)() && directorRng(1, 3)() !== directorRng(1, 4)(), "directorRng stream is a pure function of (seed, floor)");
  let tre = 0; for (let s = 1; s <= 200; s++) { const { room } = mkRoom({ floor: 5 }); room.runSeed = s; room.director.reset(); if ((room.director as any).tremorAt > 0) tre++; }
  check(tre >= 30 && tre <= 75, `floor 5 tremor chance ~25% over 200 seeds (${tre})`);
  const { room } = mkRoom({ floor: 18 }); room.director.reset();
  check(room.director.beat.headline === "Endless", "floor 18 (epoch 2) builds");
}

// ── pacing ──
console.log("Pacing jolt");
{
  const { room, pl, events } = mkRoom();
  const pc = new Pacing(room); room.director.pacing = pc; pc.reset();
  room.tick = 5000;
  check(pc.shock(pl as any) === true && pc.shock(pl as any) === false, "baseline: 1 shock per 45 s");
  room.tick += T(46_000);
  pc.noteJolt();
  check(pc.relaxing, "noteJolt starts a RELAX");
  check(events.some((e) => e.kind === "lull" && e.ms === 60_000), "noteJolt emits a 60 s lull for the music");
  check(pc.shock(pl as any) === false, "shock budget reset by the jolt (and RELAX suppresses)");
  (pc as any).state = "build"; room.tick += T(30_000);
  check(pc.shock(pl as any) === false, "still no shock inside 45 s of the jolt (RELAX over)");
  room.tick += T(16_000);
  check(pc.shock(pl as any) === true, "a full budget later shocks are allowed again");
  pc.relax(60_000); (pc as any).intensity = 0.9;
  check(!pc.joltWindowOpen(), "joltWindowOpen false at the start of RELAX");
  room.tick += T(50_000);
  check(pc.joltWindowOpen(), "joltWindowOpen true in the last 25% of RELAX");
}

// ── epochs / mutator flags ──
console.log("Epochs");
check(epochFor(12) === 0 && epochFor(13) === 1 && epochFor(18) === 2 && epochFor(23) === 3 && epochFor(28) === 4, "epoch boundaries 13/18/23/28 (from P0)");
const base = { ...DEFAULT_MUTATOR_FLAGS };
check(JSON.stringify(applyEpochFlags(base, 0)) === JSON.stringify(base) && applyEpochFlags(base, 1).lampDrainMult === 1, "epochs 0-1 add no flags");
check(applyEpochFlags(base, 2).hunterSpeedMult === 1.15 && applyEpochFlags(base, 2).lampDrainMult === 1, "epoch 2: surge speed +15%");
check(applyEpochFlags(base, 3).lampDrainMult === 1.5 && applyEpochFlags(base, 3).fogMult > 1, "epoch 3: lamp x1.5, thicker fog");
const once = applyEpochFlags(base, 5), twice = applyEpochFlags(base, 5);
check(JSON.stringify(once) === JSON.stringify(twice) && once.hunterSpeedMult <= 1.5, "overlay is pure; hunter speed capped");
check(applyEpochFlags({ ...base, hunterSpeedMult: 1.4 }, 3).hunterSpeedMult === 1.5, "mutator x epoch speed clamps at 1.5");
check(epochRules(4).collapseMult === 0.8 && epochRules(3).collapseMult === 1 && epochRules(1).extraMiniBoss && !epochRules(0).extraMiniBoss, "epoch rules: collapse -20% from 4, +1 mini-boss from 1");
{
  const { room } = mkRoom({ floor: 29 });
  startMutators(room);
  check(room.collapseTotalMs === 384_000 && room.collapseMsLeft === 384_000, "Epoch 4 shortens the collapse meter by 20%");
  startMutators(room);
  check(room.mutatorFlags.hunterSpeedMult === 1.15 && room.mutatorFlags.lampDrainMult === 1.5, "startMutators rebuilds flags per floor (never compounds)");
}

// ── daily / weekly ──
console.log("Daily / weekly");
const all = (ids: readonly string[]) => [...ids];
const d1 = dailyMutatorIds("2026-03-04", false, all), d1b = dailyMutatorIds("2026-03-04", false, all);
check(d1.length === 1 && JSON.stringify(d1) === JSON.stringify(d1b), "daily = 1 mutator, deterministic");
const seen = new Set<string>(); for (let d = 1; d <= 28; d++) seen.add(dailyMutatorIds(`2026-02-${String(d).padStart(2, "0")}`, false, all)[0]!);
check(seen.size >= 6, `daily set varies across a month (${seen.size} distinct)`);
const w = dailyMutatorIds("2026-03-04", true, all);
check(w.length === 3 && new Set(w).size === 3 && JSON.stringify(w) === JSON.stringify(dailyMutatorIds("2026-03-02", true, all)) && JSON.stringify(w) === JSON.stringify(dailyMutatorIds("2026-03-08", true, all)), "weekly = 3 distinct, same all week (Mon..Sun)");
check(weekIdOf("2026-03-08") === "2026-03-02" && weekIdOf("2026-03-02") === "2026-03-02" && weekIdOf("2026-03-09") === "2026-03-09", "weekIdOf = Monday (UTC)");
check(dailyMutatorIds("2026-03-04", false, () => []).length === 0, "nothing registered -> empty (neutral until P5 lands)");
check(dailyMutatorIds("2026-03-04", false, (ids) => ids.filter((i) => i === "pay_day")).join() === "pay_day", "only registered ids can be drawn");
check(DAILY_POOL.length === 12, "pool = the 12 spec mutators");
{
  const { room } = mkRoom(); room.mode = "daily";
  check(resolveRunMutators(room, ["glass_lamp"], 99).join() === dailyMutatorIds(room.dailyId, false).join(), "daily run ignores the host's picks");
  room.mode = "normal";
  check(Array.isArray(resolveRunMutators(room, ["bogus"], 0)), "normal run validates picks (unknown dropped)");
}

// ── mutator adapters ──
console.log("Mutator adapters");
const flagsRoom = (flags: Partial<MutatorFlags>) => { const r = mkRoom({ flags }); r.room.director.reset(); startMutators(r.room); r.room.mutatorFlags = { ...DEFAULT_MUTATOR_FLAGS, ...flags }; tickMutators(r.room, 0.05); r.room.tick++; return r; };
{
  const { room, pl } = flagsRoom({ lampDrainMult: 2 });
  const l0 = pl.lamp; tickMutators(room, 0.05);
  check(Math.abs((l0 - pl.lamp) - TICK_MS / (7 * 60_000)) < 1e-9, "lamp drains 2x: one extra base-rate step per tick");
  pl.headlamp = false; const l1 = pl.lamp; tickMutators(room, 0.05);
  check(pl.lamp === l1, "lamp off: no extra drain");
}
{
  const { room, pl } = flagsRoom({ lucidityDrainMult: 1.5 });
  pl.lucidity = 90; tickMutators(room, 0.05); // prev was 100: lost 10, plus 5 more
  check(Math.abs(pl.lucidity - 85) < 1e-9, "lucidity net loss amplified 1.5x (10 -> 15)");
  room.tick++; pl.lucidity = 95; const keep = pl.lucidity; tickMutators(room, 0.05);
  check(pl.lucidity === keep, "lucidity gains untouched");
}
{
  const { room, pl } = flagsRoom({ healMult: 1.5 });
  pl.hp = 50; tickMutators(room, 0.05); room.tick++; pl.hp = 70; tickMutators(room, 0.05);
  check(Math.abs(pl.hp - 80) < 1e-9, "med kit +50%: 20 -> 30");
  pl.hp = 95; room.tick++; tickMutators(room, 0.05); room.tick++; pl.hp = 100; tickMutators(room, 0.05);
  check(pl.hp <= pl.maxHp, "heal capped at maxHp");
  pl.hp = 5; room.tick++; tickMutators(room, 0.05); room.tick++; pl.hp = 75; tickMutators(room, 0.05);
  check(pl.hp === 75, "huge jumps (floor reset / revive) are not treated as heals");
  pl.state = "down"; room.tick++; tickMutators(room, 0.05); pl.state = "alive"; pl.hp = 25; room.tick++; tickMutators(room, 0.05);
  check(pl.hp === 25, "standing up from down is not a heal");
}
{
  const { room, pl } = flagsRoom({ sprintStaminaMult: 2 });
  pl.sprint = true; tickMutators(room, 0.05); room.tick++; pl.stamina = 95; tickMutators(room, 0.05);
  check(Math.abs(pl.stamina - 90) < 1e-9, "sprint stamina spend 2x");
  pl.sprint = false; room.tick++; tickMutators(room, 0.05); room.tick++; pl.stamina = 80; tickMutators(room, 0.05);
  check(pl.stamina === 80, "only sprinting costs extra");
}
{
  const { room, pl } = flagsRoom({ noiseMult: 1.5, pickupNoiseM: 10 });
  room.emitNoise(1, 1, 10, "p1", "step"); room.emitNoise(2, 2, 10, "", "env");
  tickMutators(room, 0.05); tickMutators(room, 0.05);
  const [a, b] = room.noises;
  check(a.radius === 15 && b.radius === 10, "player-made noise x1.5 exactly once; environment noise untouched");
  pl.stats.lootValue = 40; room.tick++; tickMutators(room, 0.05);
  check(room.noises.some((n: any) => n.kind === "pickup" && n.radius === 10), "pay_day: loot pickup emits a 10 m noise");
}
{
  const { room, pl } = flagsRoom({ startHpMult: 0.7 });
  room.tick++; tickMutators(room, 0.05);
  const r = mkRoom({ flags: { startHpMult: 0.7 } }); r.room.director.reset(); startMutators(r.room); r.room.mutatorFlags = { ...DEFAULT_MUTATOR_FLAGS, startHpMult: 0.7 };
  tickMutators(r.room, 0.05); tickMutators(r.room, 0.05);
  check(r.pl.maxHp === 70 && r.pl.hp === 70, "fragile: max hp 70 once per floor (not compounding)");
  void room; void pl;
}
{ // epoch 1 extra boss (floor 14 has no mini-boss row: 14 % 3 != 0)
  const { room, made } = mkRoom({ floor: 14 }); room.director.reset(); startMutators(room);
  const sp = cellXZ(level.spawn.x, level.spawn.y); room.players.get("p1").x = sp[0]; room.players.get("p1").z = sp[1];
  room.tick += T(21_000); tickMutators(room, 0.05);
  const b = made.find((e: any) => e.boss);
  check(!!b && Math.hypot(b.x - sp[0], b.z - sp[1]) >= 20, "Epoch 1: one extra mini-boss, far from the squad");
  room.tick += 5; tickMutators(room, 0.05);
  check(made.filter((e: any) => e.boss).length === 1, "never more than one boss");
  const f15 = mkRoom({ floor: 15 }); f15.room.director.reset(); startMutators(f15.room); f15.room.tick += T(21_000); tickMutators(f15.room, 0.05);
  check(f15.made.filter((e: any) => e.boss).length === 0, "floor 15 already has its tuning mini-boss: runtime adds none");
}
{ // blood moon only on every 3rd floor, once
  const a = mkRoom({ floor: 6, mutators: ["blood_moon"] }); a.room.director.reset(); startMutators(a.room);
  a.room.tick += T(13_000); tickMutators(a.room, 0.05); tickMutators(a.room, 0.05);
  check(a.room.noises.filter((n: any) => n.kind === "ping").length === 1 && a.notices.length === 1, "blood_moon: one global ping on floor 6");
  const b = mkRoom({ floor: 7, mutators: ["blood_moon"] }); b.room.director.reset(); startMutators(b.room); b.room.tick += T(13_000); tickMutators(b.room, 0.05);
  check(b.room.noises.length === 0, "blood_moon: nothing on floor 7");
}

// ── determinism rule ──
console.log("Source rules");
const src = readFileSync(new URL("../systems/mutatorRuntime.ts", import.meta.url), "utf8");
check(!/Math\.random/.test(src), "mutatorRuntime.ts has no Math.random (daily/weekly sets are seeded)");
console.log("director tests passed");
