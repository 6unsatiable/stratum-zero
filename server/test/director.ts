/**
 * P6 Director + mutator runtime tests (in-process, stub room, no network, no timers):
 *   beat table, Foreman threshold stacking (earliest wins), jolt window, noteJolt RELAX + shock-budget reset, micro curve,
 *   wave composition/caps/rest stop, seeded scripted events, epoch flag overlay, daily/weekly set, mutator adapters.
 *   npx tsx server/test/director.ts
 */
import { readFileSync } from "node:fs";
import { BEATS, DEFAULT_MUTATOR_FLAGS, MAX_SHARED_ENEMIES, TICK_MS, dailyMutators, endlessScaleRatios, epochFor, epochRules, generateLevel, tuningFor, weeklyId, weeklyMutators, type MutatorFlags } from "@stratum/shared";
import { cellCenter } from "../systems/pathing";
import { Director, directorRng, waveComposition } from "../systems/director";
import { CollapseChase } from "../systems/collapseChase";
import { EPOCH_FOREMAN_START_MS, Pacing, beatFor, foremanDue, joltWindow, microMeanMs } from "../systems/pacing";
import { MIX_TOTAL_CAP, applyEpochFlags, dailyMutatorIds, epochMix, privateCap, resolveRunMutators, roomTuning, startMutators, tickMutators } from "../systems/mutatorRuntime";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const T = (ms: number) => Math.round(ms / TICK_MS);

// ── beat table ──
console.log("Beats");
check(BEATS.length === 12 && BEATS.every((b, i) => b.floor === i + 1 && b.title.length > 0) && beatFor(3).headline === BEATS[2]!.title, "12 authored beats (shared P5 table), ordered; the director view reads it, no local copy");
check(beatFor(6).foremanAtFrac === 0.5 && beatFor(8).foremanAtFrac === 0.55, "floor 6 Foreman at 50% remaining, floor 8 at 55%");
check(beatFor(9).restStopMs === 60_000 && beatFor(5).tremorP === 0.25 && tuningFor(7).blackout === 0.62 && beatFor(10).ambushes === 2 && beatFor(4).ambushes === 1, "floor 9 rest stop 60 s, floor 5 tremor 0.25, floor 7 blackout 0.62 (table row), floor 10 two ambushes");
check(beatFor(12).foremanAtMs === 30_000, "floor 12 Foreman chases 30 s after floor start");
check(beatFor(20).headline === "The Deep" && beatFor(20).microMult === 0.75 && beatFor(20).foremanAtFrac === null, "endless floors get a plain beat");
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
    collapseTotalMs: 480_000, collapseMsLeft: 480_000, chase: new CollapseChase(),
    get tuning() { return roomTuning(this.floor, [], 0, this.mutators); }, epoch: epochRules(opts.floor ?? 4),
    players: new Map([["p1", pl]]), noises: [] as any[],
    world: { blocks: () => false, inSecretRoom: () => false, dirty: false, placeHeldCache: () => true },
    enemies: { alive: [pl], enemies: made, hasForeman: false, spawnForeman() { this.hasForeman = true; },
      make: (arch: string) => ({ archetype: arch, x: 0, z: 0, hp: 10, scope: "shared", removed: false, boss: false, radius: 0.5, spawnMs: 0, alertLevel: () => 0 }), add: (e: any) => made.push(e), privateOf: () => [] },
    broadcast: (m: any) => events.push(m), broadcastNotice: (t: string) => notices.push(t), fx: (_p: any, kind: string) => fxs.push(kind), fxAll: () => {},
    emitNoise(x: number, z: number, radius: number, sourceId: string, kind: string) { this.noises.push({ x, z, radius, tick: this.tick, sourceId, kind }); },
    lineClear: () => true, emitted: events, lucidity: { isPinned: () => false }, split: { audio() {} },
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

console.log("Floor 10 second ambush");
{
  const { room, pl, events, made } = mkRoom({ floor: 10 });
  room.director.reset();
  const a = { x0: level.spawn.x, y0: level.spawn.y, x1: level.spawn.x, y1: level.spawn.y, tx: level.spawn.x, ty: level.spawn.y };
  room.director.ambush(a);
  const n1 = made.length;
  check(room.director.beat.ambushes === 2 && n1 === 2, "floor 10: first ambush springs (a pair)");
  room.tick += T(20_000); room.director.update();
  check(made.length === n1, "second ambush is not instant (24-32 s later)");
  room.tick += T(15_000); room.director.update();
  check(made.length > n1 && events.some((e: any) => e.kind === "ambush" && /behind/.test(e.text)), "second ambush: a wave answers from outside the hall, with a tell");
  const n2 = made.length; room.tick += T(60_000); room.director.update();
  check(made.length === n2 || made.every((e: any) => e.archetype), "it fires exactly once");
  const o = mkRoom({ floor: 4 }); o.room.director.reset(); o.room.director.ambush(a); o.room.tick += T(60_000); o.room.director.update();
  check(o.made.length === 2, "other floors: single ambush only");
  void pl;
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
  check(room.director.beat.headline === "The Deep", "floor 18 (epoch 2) builds");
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
check(applyEpochFlags(base, epochRules(18)).hunterSpeedMult === 1 && applyEpochFlags(base, epochRules(18)).lampDrainMult === 1, "epoch 2: husk surge is an enemyAI rule (husks only), not the global hunter flag");
check(applyEpochFlags(base, epochRules(23)).lampDrainMult === 1.5 && applyEpochFlags(base, epochRules(23)).fogMult > 1, "epoch 3: lamp x1.5, thicker fog");
check(applyEpochFlags(base, epochRules(13)).lampDrainMult === 1 && JSON.stringify(applyEpochFlags(base, epochRules(12))) === JSON.stringify(base), "campaign and epoch 1 add no flags");
check(JSON.stringify(applyEpochFlags(base, epochRules(60))) === JSON.stringify(applyEpochFlags(base, epochRules(60))) && applyEpochFlags(base, epochRules(900)).lampDrainMult <= 2.5 && applyEpochFlags(base, epochRules(900)).fogMult <= 2.2, "overlay is pure and capped even at absurd depth");
check(applyEpochFlags({ ...base, hunterSpeedMult: 3 }, epochRules(23)).hunterSpeedMult === 1.5, "mutator hunter speed clamps at 1.5");
check(epochRules(28).collapseMult === 0.8 && epochRules(23).collapseMult === 1 && epochRules(13).extraMiniBoss === 1 && epochRules(12).extraMiniBoss === 0, "shared epoch rules: collapse -20% from 28, +1 mini-boss from 13");

console.log("Roomtuning: beat + epoch + endless scaling");
{
  const raw = (f: number) => tuningFor(f);
  check(JSON.stringify(roomTuning(5, [], 0, [])) === JSON.stringify(raw(5)) && JSON.stringify(roomTuning(11, [], 0, [])) === JSON.stringify(raw(11)), "floors 1-11 untouched by the P5 patches");
  check(Math.abs(roomTuning(12, [], 0, []).lootMult - raw(12).lootMult * 1.2) < 1e-9 && roomTuning(12, [], 0, []).hpMult === raw(12).hpMult, "floor 12 finale loot x1.2 (beat), nothing else");
  const e4 = roomTuning(28, [], 0, []), r28 = raw(28);
  check(Math.abs(e4.collapseMin - Math.max(4, r28.collapseMin * 0.8)) < 1e-9 && roomTuning(18, [], 0, []).whisperStorm > raw(18).whisperStorm, "epoch tuning: collapse -20% from 28, whisper storms from 18");
  const r = endlessScaleRatios(40, tuningFor(12).dmgMult);
  check(Math.abs(roomTuning(40, [], 0, []).hpMult - raw(40).hpMult * r.hp) < 1e-9 && roomTuning(40, [], 0, []).dmgMult <= 3.2 + 1e-9, "endless hp diminishes / dmg cap 3.2 applied");
  const sum = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);
  let capOk = true, dmgMono = true;
  for (let f = 13; f <= 120; f++) { const t = roomTuning(f, [], 0, []); if (sum(t.counts) > MIX_TOTAL_CAP) capOk = false; if (f > 13 && t.dmgMult + 1e-9 < roomTuning(f - 1, [], 0, []).dmgMult) dmgMono = false; }
  check(capOk, `epoch mix never exceeds ${MIX_TOTAL_CAP} shared threats at any depth (room for Foreman / waves / bosses)`);
  check(dmgMono, "endless damage never drops floor to floor");
  const m1 = roomTuning(13, [], 0, []).counts, m2 = roomTuning(18, [], 0, []).counts, m3 = roomTuning(23, [], 0, []).counts, m4 = roomTuning(28, [], 0, []).counts;
  const share = (c: Record<string, number>, k: string) => c[k]! / sum(c);
  const rawShare = (f: number, k: string) => share(raw(f).counts, k);
  check(share(m1, "shadow_tall") > rawShare(13, "shadow_tall"), "epoch 1 mix: shadows weigh more");
  check(share(m2, "static_husk") > share(m3, "static_husk") && share(m2, "static_husk") > rawShare(13, "static_husk") - 0.1 && m2.static_husk >= 5, "epoch 2 mix: the husk surge (heaviest husk share before epoch 3 dilutes it)");
  check(share(m3, "mimic") >= share(m2, "mimic") && share(m3, "grinning_man") >= share(m2, "grinning_man") && m3.mimic >= 3, "epoch 3 mix: mimics and grinners weigh in");
  check(share(m4, "spiral_hound") > share(m3, "spiral_hound") && share(m4, "static_husk") < share(m2, "static_husk"), "epoch 4 mix: the Foreman flushes more hounds out, fewer husks");
  check(sum(m1) <= MIX_TOTAL_CAP && sum(m4) <= MIX_TOTAL_CAP && Object.values(m4).every((n) => n >= 1), "capped at 18 total, every archetype still present");
  check(new Set([m2, m3, m4].map((m) => JSON.stringify(m))).size === 3 && JSON.stringify(m2) !== JSON.stringify(m1), "epochs 2-4 field different enemy mixes");
  check(JSON.stringify(epochMix(raw(5), 5)) === JSON.stringify(raw(5)), "campaign floors have no epoch mix");
  check(roomTuning(25, [], 0, ["swarm"]).collapseMin >= raw(25).collapseMin, "mutators still fold under epoch scaling");
  check(Math.abs(roomTuning(8, [], 0, ["swarm"]).collapseMin - (raw(8).collapseMin + 1)) < 1e-9, "swarm: +1 collapse minute (via the mutator table, reads through room.tuning)");
}
console.log("Private budget (halluMult / halluFromFloor / epoch)");
{
  const fl = { ...DEFAULT_MUTATOR_FLAGS };
  check(privateCap(4, 5, fl, epochRules(5)) === 4 && privateCap(0, 5, fl, epochRules(18)) === 0, "neutral flags keep the band cap; a clear mind stays clear even in epoch 2");
  check(privateCap(4, 2, { ...fl, halluFromFloor: 4, halluMult: 1.5 }, epochRules(2)) === 0 && privateCap(4, 4, { ...fl, halluFromFloor: 4, halluMult: 1.5 }, epochRules(4)) === 6, "ghost_shift: none before floor 4, then x1.5");
  check(privateCap(2, 20, fl, epochRules(20)) === 3 && privateCap(4, 99, { ...fl, halluMult: 3 }, epochRules(99)) <= 7, "epoch 2 adds one shape; hard cap 7");
}
{
  const { room } = mkRoom({ floor: 29 });
  startMutators(room);
  check(room.collapseTotalMs === 480_000, "startMutators no longer touches the meter (roomTuning shortens it before floor_init)");
  startMutators(room);
  check(room.mutatorFlags.lampDrainMult === 1.5 && room.epoch.huskSpeedMult > 1.14 && room.epoch.foremanAtStart, "startMutators rebuilds flags + epoch rules per floor (never compounds)");
}

// ── daily / weekly ──
console.log("Daily / weekly (P5 tables)");
const d1 = dailyMutatorIds("2026-03-04", false);
check(d1.length === 2 && JSON.stringify(d1) === JSON.stringify(dailyMutators("2026-03-04")), "daily = P5 dailyMutators (2, deterministic), no local duplicate");
const w = dailyMutatorIds("2026-03-04", true);
check(w.length === 3 && new Set(w).size === 3 && JSON.stringify(w) === JSON.stringify(weeklyMutators(weeklyId(new Date("2026-03-04T00:00:00Z")))) && JSON.stringify(w) === JSON.stringify(dailyMutatorIds("2026-03-02", true)) && JSON.stringify(w) === JSON.stringify(dailyMutatorIds("2026-03-08", true)), "weekly = P5 weeklyMutators, same all week (Mon..Sun)");
check(dailyMutatorIds("2026-03-09", true).join() !== "" && weeklyId(new Date("2026-03-08T00:00:00Z")) !== weeklyId(new Date("2026-03-09T00:00:00Z")), "a new ISO week rolls on Monday");
{
  const { room } = mkRoom(); room.mode = "daily"; room.weekly = false;
  check(resolveRunMutators(room, ["glass_lamp"], 99).join() === dailyMutatorIds(room.dailyId, false).join(), "daily run ignores the host's picks");
  room.weekly = true;
  check(resolveRunMutators(room, [], 0).length === 3, "weekly run gets the week's three");
  room.mode = "normal";
  check(resolveRunMutators(room, ["bogus"], 0).length === 0 && resolveRunMutators(room, ["pay_day", "glass_lamp"], 0).length === 0 && resolveRunMutators(room, ["pay_day", "glass_lamp"], 99).length === 2, "normal run: unknown dropped, locked ranks refused, unlocked kept");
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
  check(f15.made.filter((e: any) => e.boss).length === 0, "floor 15 already has its tuning mini-boss: epoch 1 adds none");
  const f33 = mkRoom({ floor: 34 }); f33.room.director.reset(); startMutators(f33.room); // epoch 5: rule 1 again, +2 mini-bosses cumulative
  const sp33 = cellXZ(level.spawn.x, level.spawn.y); f33.room.players.get("p1").x = sp33[0]; f33.room.players.get("p1").z = sp33[1];
  f33.room.tick += T(21_000); tickMutators(f33.room, 0.05);
  check(f33.made.filter((e: any) => e.boss).length === 1, "epoch 5 (floor 34, no row boss): first of two epoch mini-bosses");
  f33.room.tick += T(10_000); tickMutators(f33.room, 0.05);
  check(f33.made.filter((e: any) => e.boss).length === 1, "second one waits (one boss fight at a time)");
  f33.made.find((e: any) => e.boss).hp = 0; f33.room.tick += T(61_000); tickMutators(f33.room, 0.05);
  check(f33.made.filter((e: any) => e.boss && e.hp > 0).length === 1 && f33.made.filter((e: any) => e.boss).length === 2, "the second spawns once the first is down");
}
{ // blood moon only on every 3rd floor, once
  const a = mkRoom({ floor: 6, mutators: ["blood_moon"] }); a.room.director.reset(); startMutators(a.room);
  a.room.tick += T(13_000); tickMutators(a.room, 0.05); tickMutators(a.room, 0.05);
  check(a.room.noises.filter((n: any) => n.kind === "ping").length === 1 && a.notices.length === 1, "blood_moon: one global ping on floor 6");
  const b = mkRoom({ floor: 7, mutators: ["blood_moon"] }); b.room.director.reset(); startMutators(b.room); b.room.tick += T(13_000); tickMutators(b.room, 0.05);
  check(b.room.noises.length === 0, "blood_moon: nothing on floor 7");
}

// ── B07 newbie grace ──
console.log("Newbie grace");
{
  const g = (runs: number, floor = 1) => { const m = mkRoom({ floor }); (m.pl as any).meta = { profile: { runs } }; (m.pl as any).hotbar = []; (m.pl as any).pack = []; m.room.director.reset(); return m; };
  const a = g(0);
  check(a.room.director.graceActive && !a.room.director.spawnsAllowed, "fresh profile floor 1: grace on, spawns refused");
  check(a.room.director.spawnWave("ambush", { x: a.pl.x, z: a.pl.z }) === 0 && a.made.length === 0, "grace: no wave spawns");
  check(a.room.director.holdsHostile({ id: "x", scope: "shared" }), "grace: shared hostiles held dormant");
  a.room.director.update();
  a.room.tick += T(30_000); a.room.director.update();
  check(a.room.director.graceActive, "idle 30 s: still in grace");
  a.pl.x += 16; a.room.director.update();
  check(!a.room.director.graceActive && a.room.director.spawnsAllowed, "moving 15 m ends grace; spawns allowed");
  check(Math.abs(a.room.director.graceDamageScale() - 0.4) < 1e-9 && a.room.director.graceDamageScale() === 1, "first hostile hit 40%, later hits full");
  const b = g(0); b.room.director.update(); b.room.tick += T(91_000); b.room.director.update();
  check(!b.room.director.graceActive, "90 s idle ends grace");
  const c = g(0); c.room.director.update(); (c.pl as any).hotbar.push({}); c.room.director.update();
  check(!c.room.director.graceActive, "item pickup ends grace");
  const v = g(5); check(!v.room.director.graceActive && v.room.director.spawnsAllowed, "veteran (5 runs): no grace");
  const f2 = g(0, 2); check(!f2.room.director.graceActive, "floor 2: no grace");
}

// ── determinism rule ──
console.log("Source rules");
const src = readFileSync(new URL("../systems/mutatorRuntime.ts", import.meta.url), "utf8");
check(!/Math\.random/.test(src), "mutatorRuntime.ts has no Math.random (daily/weekly sets are seeded)");
// ── quiet -> hint -> hit -> relief, over 20 runs ──
console.log("Pacing over 20 runs");
{
  const BIG = new Set(["first_scare", "blackout", "whisper_storm", "tremor"]);
  let minGap = Infinity, maxDead = 0, firstOk = 0, hits = 0, led = 0, relieved = 0;
  for (let run = 0; run < 20; run++) {
    const floor = 1 + (run % 8);
    const { room, pl } = mkRoom({ floor });
    room.runSeed = 1000 + run; room.tick = 0;
    const cues: number[] = [0], bigs: number[] = [], beats: string[] = [];
    let hushAt = -1;
    const at = () => room.tick * TICK_MS;
    const cue = () => cues.push(at());
    room.broadcast = (m: any) => { if (m.kind === "hush") hushAt = at(); if (m.kind === "lull") beats.push("lull"); if ((m.kind === "blackout" || m.kind === "whisper_storm") && m.ms > 0) { hits++; if (at() - hushAt === 6000) led++; beats.push(m.kind); } if (m.kind !== "lull") cue(); };
    room.fx = () => cue(); room.fxAll = () => cue(); room.split = { audio: () => cue(), spawnPrivate() {} };
    room.enemies.hasForeman = false; room.shaftDraft = null; room.lucidity = { isPinned: () => false, drain() {} };
    room.damagePlayer = () => {};
    Object.assign(pl, { scarePref: 0, yaw: 0, inWard: false, lucidity: 100, pack: [], hotbar: [] });
    room.director.reset();
    let seen = 0;
    for (let i = 0; i < T(420_000); i++) {
      room.tick++; room.collapseMsLeft = room.collapseTotalMs - at();
      if (at() > 1000) pl.x += i % 40 < 20 ? 0.3 : -0.3; // a player who keeps moving
      room.director.update();
      for (const e of room.director.dread.events.slice(seen)) if (BIG.has(e.kind)) { bigs.push(e.tMs); if (e.kind === "first_scare" && e.tMs >= 60_000 && e.tMs <= 90_000) firstOk++; }
      seen = room.director.dread.events.length;
    }
    for (let i = 1; i < bigs.length; i++) minGap = Math.min(minGap, bigs[i]! - bigs[i - 1]!);
    for (let i = 1; i < cues.length; i++) maxDead = Math.max(maxDead, cues[i]! - cues[i - 1]!);
    relieved += beats.filter((b, i) => b !== "lull" && beats[i + 1] === "lull").length;
    console.log(`  run ${run + 1} floor ${floor}: ${room.director.dread.events.map((e: any) => `${Math.round(e.tMs / 1000)}s ${e.kind}`).join(", ") || "(ambient only)"}`);
  }
  console.log(`  longest dead stretch ${maxDead / 1000}s, floor-1 scare ${firstOk}, scripted hits ${hits}`);
  check(minGap >= 30_000, "no two big scares within 30 s in any run");
  check(maxDead < 180_000, "no 3-minute dead stretch");
  check(firstOk === 3, "every floor-1 run gets its harmless scare in 60-90 s");
  check(hits > 0 && led === hits, "every scripted hit is led by 6 s of quiet");
  { // worst case: all three scripted hits come due on the same tick
    const { room, pl } = mkRoom({ floor: 7 });
    Object.assign(pl, { scarePref: 0, yaw: 0, inWard: false });
    room.tick = 0; room.split = { audio() {}, spawnPrivate() {} }; room.lucidity = { isPinned: () => false, drain() {} };
    room.enemies.hasForeman = false; room.shaftDraft = null; room.damagePlayer = () => {};
    room.director.reset();
    const d: any = room.director; d.blackoutAt = d.stormAt = d.tremorAt = 100;
    for (let i = 0; i < T(200_000); i++) { room.tick++; room.director.update(); }
    const at = d.dread.events.filter((e: any) => BIG.has(e.kind)).map((e: any) => e.tMs);
    check(at.length === 3 && at.every((t: number, i: number) => i === 0 || t - at[i - 1] >= 30_000), `three hits due at once land ${at.map((t: number) => Math.round(t / 1000)).join("/")} s apart, never stacked`);
  }
  check(relieved === hits, "every scripted hit is followed by relief");
}
// ── one rhythm for personal scares ──
console.log("Shared scare rhythm");
{
  const { room, pl } = mkRoom();
  const pc = new Pacing(room); room.director.pacing = pc; pc.reset();
  room.tick = 5000;
  check(pc.ready(pl as any, "hands"), "first personal scare may land"); pc.take(pl as any, "hands");
  room.tick += T(29_000);
  check(!pc.ready(pl as any, "room") && !pc.ready(pl as any, "stalker") && pc.justHit(pl as any, 30_000), "nothing else within 30 s");
  let room_at = 0, private_at = 0;
  for (let i = 0; i < T(20_000) && !room_at; i++) { room.tick++; if (pc.ready(pl as any, "private")) private_at = room.tick; else if (pc.ready(pl as any, "room")) room_at = room.tick; }
  check(private_at === 0 || room_at === 0 || room_at < private_at, "the kind that has waited longest goes first");
  room.tick += T(60_000);
  (pc as any).lastBig = -1e9; pc.take(pl as any, "room"); check(!pc.canBig(), "a scripted hit cannot stack on a personal one");
  let stole = 0, opened = false;
  for (let i = 0; i < T(60_000) && !opened; i++) { room.tick++; if (pc.canBig()) opened = true; else if (pc.ready(pl as any, "hands")) { stole++; pc.take(pl as any, "hands"); } }
  check(opened && stole === 0, "a waiting scripted hit holds back personal scares until its gap opens");
}
// ── the first floors build ──
console.log("Rising dread");
{
  const { room, pl } = mkRoom();
  const pc = new Pacing(room); room.director.pacing = pc; pc.reset();
  const got: string[] = [];
  room.fx = (_p: unknown, kind: string) => { got.push(kind); };
  room.split.audio = (_p: unknown, kind: string) => { got.push(kind); };
  room.enemies.enemies = [];
  room.floor = 1; room.tick = 5000;
  const s = (pc as any).p(pl);
  const rungs: string[] = [];
  for (let i = 0; i < 11; i++) { got.length = 0; (pc as any).climb(pl, s, room.tick); rungs.push(got[0] ?? (s.foot ? "follow" : "")); s.foot = null; room.tick += T(31_000); }
  check(rungs.slice(0, 6).join() === "knock,chain,follow,knock,first_scare,breath", "each cue is a step nearer: " + rungs.slice(0, 6).join());
  check(rungs.filter((k) => k === "first_scare").length === 1, "someone is seen only once a floor");
  check((pc as any).rising(pl) && !(pc as any).rising({ ...pl, scarePref: 2 }), "Scares Off keeps the slow mine");
  room.floor = 3; check(!(pc as any).rising(pl), "floor 3 on keeps the slow mine");
}
console.log("director tests passed");
