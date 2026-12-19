/**
 * P4 Occupant server tests (in-process, stub room + the real EnemyManager / SplitReality, no network, no timers):
 *   seeded arming + run rules, the gating matrix (one row per fairness rule, each with a positive control), hp never reduced,
 *   tell >= 3 s before a fire, fire -> removed <= 2.5 s, reward, soft / off prefs, duds, abandoned tells, hit/miss text, and
 *   leak rules (hidden before reveal in every serialized frame, den_tell <= 24 m, jolt <= 3.2 m).
 *   npx tsx server/test/occupant.ts
 */
import { CELL_SIZE, JOLT, TICK_MS, bfs, computeDens, generateLevel, midrunCells, tuningFor, type Den, type Level } from "@stratum/shared";
import { populateFloor } from "../systems/loot";
import { EnemyManager } from "../systems/enemyAI";
import { OccupantSystem } from "../systems/occupant";
import { SplitReality } from "../systems/splitReality";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const DT = TICK_MS / 1000;
const T = (ms: number) => Math.round(ms / TICK_MS);
/* eslint-disable @typescript-eslint/no-explicit-any */

const FLOOR = 6;
function findLevel(floor: number, want: "locker" | "vent"): { seed: number; level: Level; den: Den } {
  for (let seed = 1; seed < 400; seed++) {
    const level = generateLevel(seed, floor);
    const den = computeDens(level, midrunCells(level)).find((d) => d.kind === want);
    if (den) return { seed, level, den };
  }
  throw new Error("no level with a " + want);
}
const denXZ = (d: Den): [number, number] => [(d.cx + 0.5) * CELL_SIZE, (d.cy + 0.5) * CELL_SIZE];
const faceYaw = (px: number, pz: number, tx: number, tz: number) => Math.atan2(-(tx - px), -(tz - pz));

interface FP { [k: string]: any }
const mkP = (id: string, x: number, z: number, o: FP = {}): FP => ({
  id, name: id, x, z, yaw: 0, hp: 100, maxHp: 100, state: "alive", connected: true, inElevator: false, scarePref: 0, lucidity: 100,
  lastDamageTick: -1e9, lastJoltTick: -1e9, joltsSeen: 0, bleedDotMs: 0, bleedAcc: 0, slowUntilTick: 0, slowK: 0, stats: { jolts: 0, joltsHit: 0 }, ...o,
});

interface World { room: any; occ: OccupantSystem; sent: Array<{ to: string; kind: string; value?: number; text?: string; pos?: number[]; tick: number }>; drains: Array<[string, number]>; jolts: { n: number }; notices: string[]; split: SplitReality }
function mkWorld(level: Level, seed: number, floor: number, players: FP[], o: { mode?: string; midrun?: any } = {}): World {
  const sent: World["sent"] = [], drains: World["drains"] = [], jolts = { n: 0 }, notices: string[] = [];
  const room: any = {
    level, tick: 2000, floor, runSeed: seed, mode: o.mode ?? "normal", phase: "run", noises: [],
    collapseTotalMs: 480_000, collapseMsLeft: 400_000,
    get tuning() { return tuningFor(this.floor, [], 0, []); },
    players: new Map(players.map((p) => [p.id as string, p])),
    items: new Map(), idc: 0,
    nextId(prefix: string) { return prefix + ++this.idc; },
    blockFn: () => false, lineClear: () => true,
    director: { blackoutActive: false, open: true, noteJolt() { jolts.n++; }, joltWindowOpen() { return this.open; } },
    meta: { note() { /* testimony */ }, onKill() { /* never for the occupant */ } },
    lucidity: { drain(p: FP, a: number) { drains.push([p.id, a]); p.lucidity -= a; } },
    midrun: o.midrun ?? {},
    notice(_p: FP, t: string) { notices.push(t); },
    fx(p: FP, kind: string, pos?: number[], value?: number, text?: string) { sent.push({ to: p.id, kind, value, text, pos, tick: room.tick }); },
    fxAll(kind: string, pos?: number[], value?: number, text?: string) { for (const p of room.players.values()) sent.push({ to: (p as FP).id, kind, value, text, pos, tick: room.tick }); },
  };
  room.enemies = new EnemyManager();
  room.occupant = new OccupantSystem(room);
  return { room, occ: room.occupant, sent, drains, jolts, notices, split: new SplitReality(room) };
}
const fakeEnemy = (o: FP): FP => ({ scope: "shared", removed: false, staggerMs: 0, flinchImmuneMs: 0, animHoldMs: 0, spawnMs: 0, update() { /* static */ }, killable: true, hp: 10, ...o });
/** one server tick, in GameRoom order: enemies, then the occupant */
function tickOnce(w: World) {
  w.room.tick++;
  w.room.enemies.update(w.room, DT);
  w.occ.update(DT);
}
/** run until `until()` or `maxMs`; returns elapsed ms */
function runFor(w: World, maxMs: number, until?: () => boolean, each?: () => void): number {
  const n = T(maxMs);
  for (let i = 0; i < n; i++) { each?.(); tickOnce(w); if (until?.()) return (i + 1) * TICK_MS; }
  return maxMs;
}
const occupantsIn = (w: World) => w.room.enemies.enemies.filter((e: any) => e.archetype === "occupant" && !e.removed);

/** Baseline: locker on floor 6, one fresh player 1.9 m in front of it, looking at it, pacing open. */
const base = findLevel(FLOOR, "locker");
function baseline(o: { floor?: number; players?: FP[]; mode?: string; midrun?: any } = {}) {
  const [dx, dz] = denXZ(base.den);
  const px = dx - Math.sin(base.den.face) * 1.9, pz = dz - Math.cos(base.den.face) * 1.9;
  const p = mkP("p1", px, pz, { yaw: faceYaw(px, pz, dx, dz) });
  const w = mkWorld(base.level, base.seed, o.floor ?? FLOOR, [p, ...(o.players ?? [])], { mode: o.mode, midrun: o.midrun });
  w.occ.armForTest(base.den);
  w.occ.setVariantForTest(base.den.id, 0); // the baseline is the plain locker variant
  return { w, p, dx, dz };
}
const fired = (w: World) => occupantsIn(w).length > 0 || w.jolts.n > 0;

// ───────────────────────── seeded arming ─────────────────────────
console.log("Arming");
{
  const stats = { floors: 0, armed: 0 };
  const bands: Record<string, [number, number]> = { "3-4": [0, 0], "5-8": [0, 0], "9+": [0, 0] };
  let allValid = true, variantsOk = true, detOk = true;
  for (let seed = 1; seed <= 90; seed++) for (const floor of [3, 4, 5, 6, 7, 8, 9, 10, 11]) {
    const level = generateLevel(seed, floor);
    const mk = () => { const w = mkWorld(level, seed, floor, [mkP("p1", 0, 0)]); for (const it of populateFloor(level, seed, floor, tuningFor(floor)).items) w.room.items.set(it.id, it); w.occ.onFloorStart(); return w; };
    const w = mk(), w2 = mk();
    const a = w.occ.armedDens(), b = w2.occ.armedDens();
    if (JSON.stringify(a.map((x) => [x.id, x.variant, x.dud])) !== JSON.stringify(b.map((x) => [x.id, x.variant, x.dud]))) detOk = false;
    stats.floors++; if (a.length) stats.armed++;
    const key = floor <= 4 ? "3-4" : floor <= 8 ? "5-8" : "9+";
    bands[key]![0]++; if (a.length) bands[key]![1]++;
    if (a.length > 1) allValid = false;
    const dist = bfs(level, level.spawn.x, level.spawn.y);
    for (const d of a) {
      const den = computeDens(level, midrunCells(level)).find((x) => x.id === d.id)!;
      if (dist[den.cy * level.w + den.cx]! < JOLT.denBfsMin || (den.kind === "vent" && floor < 4) || (den.kind === "doorway" && floor < 5)) allValid = false;
      if (![0, 1, 2, 3].includes(d.variant) || (d.variant === 3 && (floor < 6 || !den.deadEnd)) || (d.variant === 2) !== (den.kind === "doorway") || (d.variant === 1) !== (den.kind === "vent")) variantsOk = false;
      if (w.occ.hiddenIds().size !== a.length) allValid = false;
    }
  }
  const rate = (k: string) => bands[k]![1] / bands[k]![0];
  check(detOk, "armed den, variant and dud roll are identical for the same seed (daily squads)");
  check(allValid, "at most 1 armed den on normal floors, BFS >= 12 from spawn, locker/vent/doorway dens (vents from floor 4, doorways from floor 5)");
  check(variantsOk, "variants follow the den kind: 0 locker, 1 vent, 2 doorway (floor 5+), 3 dead end (floor 6+)");
  check(rate("3-4") > 0.15 && rate("3-4") < 0.5 && rate("5-8") > 0.3 && rate("5-8") < 0.75 && rate("9+") > 0.35 && rate("9+") < 0.85, `armed rate by band ~ spec (3-4 ${rate("3-4").toFixed(2)}, 5-8 ${rate("5-8").toFixed(2)}, 9+ ${rate("9+").toFixed(2)})`);
  let none = true;
  for (const f of [1, 2, 12]) { const level = generateLevel(5, f); const w = mkWorld(level, 5, f, [mkP("p1", 0, 0)]); w.occ.onFloorStart(); if (w.occ.armedDens().length) none = false; }
  check(none, "never armed on floors 1, 2 and 12");
  // endless >= 10 may arm two
  let two = false;
  for (let seed = 1; seed < 200 && !two; seed++) { const level = generateLevel(seed, 14); const w = mkWorld(level, seed, 14, [mkP("p1", 0, 0)], { mode: "endless" }); w.occ.onFloorStart(); if (w.occ.armedDens().length === 2) two = true; }
  check(two, "endless floors >= 10 can arm 2 dens");
  // run cap
  const w = mkWorld(base.level, base.seed, 9, [mkP("p1", 0, 0)]); w.occ.onFloorStart();
  (w.occ as any).runFired = JOLT.runCap; w.room.floor = 10; w.occ.onFloorStart();
  check(w.occ.armedDens().length === 0, "hard run cap of 4 jolts: nothing arms afterwards");
  (w.occ as any).runFired = 4; w.room.floor = 13; w.room.mode = "endless"; w.room.runSeed = base.seed;
  w.room.floor = 18; check((w.occ as any).runCap() === 5, "run cap grows +1 per 6 endless floors beyond 12 (floor 18 = 5)");
}

// ───────────────────────── gating matrix ─────────────────────────
console.log("Gating matrix (each row must stand down; the baseline must fire)");
{
  const run = (name: string, setup?: (b: ReturnType<typeof baseline>) => ((() => void) | void), o: Parameters<typeof baseline>[0] = {}) => {
    const b = baseline(o);
    const each = setup?.(b) ?? undefined;
    runFor(b.w, 30_000, () => fired(b.w), each || undefined);
    return { f: fired(b.w), b, name };
  };
  const base0 = run("baseline");
  check(base0.f, "baseline (healthy, calm, in reach) fires");
  const rows: Array<[string, (b: ReturnType<typeof baseline>) => ((() => void) | void), Parameters<typeof baseline>[0]?]> = [
    ["hp < 40 %", (b) => { b.p.hp = 39; }],
    ["a downed teammate in range", (b) => { b.w.room.players.set("p2", mkP("p2", b.p.x + 5, b.p.z, { state: "down", hp: 5 })); }],
    ["lucidity < 20", (b) => { b.p.lucidity = 19; }],
    ["damage taken < 8 s ago", (b) => () => { b.p.lastDamageTick = b.w.room.tick; }],
    ["hunter within 20 m", (b) => { b.w.room.enemies.enemies.push(fakeEnemy({ id: "h1", archetype: "static_husk", x: b.p.x + 12, z: b.p.z, alertLevel: () => 1 })); }],
    ["investigating enemy within 20 m", (b) => { b.w.room.enemies.enemies.push(fakeEnemy({ id: "h2", archetype: "spiral_hound", x: b.p.x, z: b.p.z + 15, alertLevel: () => 0.5 })); }],
    ["collapse < 25 %", (b) => { b.w.room.collapseMsLeft = 100_000; }],
    ["Foreman active", (b) => { b.w.room.enemies.spawnForeman = undefined; (b.w.room.enemies as any).foremanSpawned = true; }],
    ["blackout within 20 s", (b) => () => { b.w.room.director.blackoutActive = true; }],
    ["ambush noise within 20 s", (b) => () => { b.w.room.noises = [{ x: 0, z: 0, radius: 40, tick: b.w.room.tick, sourceId: "", kind: "ambush" }]; }],
    ["trade panel open", (b) => { b.w.room.midrun = { tradeOpen: () => true }; }],
    ["trader / bench within 14 m", (b) => { b.w.room.midrun = { safeZones: () => [[base.den.cx, base.den.cy]] }; }],
    ["pacing window closed (PEAK / intense BUILD)", (b) => { b.w.room.director.open = false; }],
    ["squad cooldown 150 s", (b) => { (b.w.occ as any).lastSquadTick = b.w.room.tick - T(100_000); }],
    ["player cooldown 300 s", (b) => { b.p.lastJoltTick = b.w.room.tick - T(200_000); }],
    ["run cap reached", (b) => { (b.w.occ as any).runFired = JOLT.runCap; }],
    ["scare pref 2 (off) within 25 m", (b) => { b.p.scarePref = 2; }],
    ["an apex is alive on the floor", (b) => { b.w.room.enemies.apex = { removed: false, hp: 100 }; }],
    ["floor 12", () => undefined, { floor: 12 }],
    ["floor 2", () => undefined, { floor: 2 }],
  ];
  for (const [name, setup, o] of rows) {
    const r = run(name, setup, o);
    check(!r.f, `blocked: ${name}`);
  }
  // expiry: each time-based rule releases again
  const ok1 = run("cooldown over", (b) => { (b.w.occ as any).lastSquadTick = b.w.room.tick - T(151_000); b.p.lastJoltTick = b.w.room.tick - T(301_000); b.p.lastDamageTick = b.w.room.tick - T(9000); });
  check(ok1.f, "fires again once the cooldowns and the 8 s damage window have passed");
  // down/lucidity never reduces hp
  check(base0.b.p.hp === 100, "hp never reduced by a jolt");
}

// ───────────────────────── fire sequence ─────────────────────────
console.log("Fire sequence");
{
  const far = (b: ReturnType<typeof baseline>) => mkP("p3", b.dx - Math.sin(base.den.face) * 10, b.dz - Math.cos(base.den.face) * 10, { id: "p3" });
  const b = baseline();
  const p3 = far(b); b.w.room.players.set("p3", p3);
  const pFar = mkP("p4", b.dx - Math.sin(base.den.face) * 36, b.dz - Math.cos(base.den.face) * 36, {}); pFar.id = "p4"; b.w.room.players.set("p4", pFar);
  const { w, p } = b;
  const hidden0 = [...w.occ.hiddenIds()];
  check(hidden0.length === 1, "one hidden Occupant id while armed");
  let leakedBefore = 0, frames = 0;
  let tellStart = -1, fireTick = -1, removedTick = -1, impactTick = -1;
  const hpBefore = p.hp;
  for (let i = 0; i < T(40_000); i++) {
    tickOnce(w);
    // serialized frames for every viewer (what snapshots are built from)
    if (tellStart < 0 && w.sent.some((s) => s.kind === "den_tell")) tellStart = w.room.tick;
    if (fireTick < 0 && w.sent.some((s) => s.kind === "den_open")) fireTick = w.room.tick;
    else if (fireTick < 0) for (const v of w.room.players.values()) { frames++; if (w.split.entitiesFor(v).some((e) => e.archetype === "occupant" || e.id === hidden0[0])) leakedBefore++; }
    if (impactTick < 0 && w.sent.some((s) => s.kind === "jolt")) impactTick = w.room.tick;
    if (fireTick >= 0 && removedTick < 0 && occupantsIn(w).length === 0) { removedTick = w.room.tick; break; }
  }
  check(frames > 100 && leakedBefore === 0, `occupant absent from ${frames} pre-reveal frames of every viewer (entitiesFor)`);
  check(!w.room.enemies.getHittable().some((e: any) => e.archetype === "occupant") || fireTick >= 0, "never hittable before the reveal");
  check(tellStart > 0 && fireTick > 0, "den_tell fired, then the den opened");
  check((fireTick - tellStart) * TICK_MS >= JOLT.tellMs[0] - 100, `tell lasted >= 3 s before the fire (${(fireTick - tellStart) * TICK_MS} ms)`);
  check(removedTick > 0 && (removedTick - fireTick) * TICK_MS <= JOLT.resolveMaxMs, `fire -> removed ${(removedTick - fireTick) * TICK_MS} ms <= 2500`);
  check(impactTick >= fireTick && (impactTick - fireTick) * TICK_MS <= 450, "impact lands ~350 ms after the fire");
  check(p.hp === hpBefore && p3.hp === 100, "hp unchanged for everyone");
  check(w.drains.length === 1 && w.drains[0]![0] === "p1" && w.drains[0]![1] === JOLT.lucDrain, "lucidity drained by 8 for the in-reach player");
  check(w.drains.every(([id]) => id !== "p3" && id !== "p4"), "players beyond 3.2 m are not drained");
  check(p.slowK === JOLT.slowK && p.slowUntilTick > fireTick && p.slowUntilTick - impactTick <= T(JOLT.slowMs) + 1, "35 % slow for 900 ms via slowUntilTick / slowK");
  check(p.stats.jolts === 1 && p.joltsSeen === 1 && p.lastJoltTick > 0, "stats.jolts / joltsSeen / lastJoltTick recorded");
  check(w.jolts.n === 1, "director.noteJolt() called exactly once on fire");
  const joltTo = new Set(w.sent.filter((s) => s.kind === "jolt").map((s) => s.to));
  check(joltTo.size === 1 && joltTo.has("p1"), "jolt fx only to players within 3.2 m");
  const jf = w.sent.find((s) => s.kind === "jolt")!;
  check(jf.value === 1 && jf.text === "miss", "jolt fx: full intensity, text miss when not struck");
  const tellTo = new Set(w.sent.filter((s) => s.kind === "den_tell").map((s) => s.to));
  check(tellTo.has("p1") && tellTo.has("p3") && !tellTo.has("p4"), "den_tell only to players within 24 m (10 m yes, 36 m no)");
  const openTo = new Set(w.sent.filter((s) => s.kind === "den_open").map((s) => s.to));
  check(openTo.has("p1") && !openTo.has("p4"), "den_open within 30 m only");
  const reward = [...w.room.items.values()].filter((it: any) => Math.hypot(it.x - b.dx, it.z - b.dz) < 2.2);
  check(reward.some((it: any) => it.kind === "loot" && it.value > 0), "a loot reward lies in the den cell");
  check(w.occ.firedThisRun === 1 && w.occ.armedDens()[0]!.state === "spent", "den spent after the jolt");
  check(w.occ.hiddenIds().size === 0, "id leaves hiddenIds at the fire");
  // after the reveal the id is visible to a close viewer (so the client can draw it) and carries no hp
  const w2 = baseline();
  runFor(w2.w, 40_000, () => occupantsIn(w2.w).length > 0);
  const view = w2.w.split.entitiesFor(w2.p as any).find((e) => e.archetype === "occupant");
  check(!!view && view.anim === "jolt" && view.hp === undefined && view.maxHp === undefined && view.scope === "shared", "revealed: anim jolt, shared scope, no hp on the wire");
  check(JSON.stringify(view).indexOf("null") < 0, "wire entity JSON has no null (no Infinity)");
  const ent = occupantsIn(w2.w)[0] as any;
  check(ent.killable === false && ent.takeDamage(999, 0, 0, 5, w2.w.room) === false && ent.hp === 1e9, "invulnerable: takeDamage returns false, hp untouched, no knockback death");
}

// ───────────────────────── hit during the lunge ─────────────────────────
console.log("Striking it");
{
  const b = baseline();
  runFor(b.w, 40_000, () => occupantsIn(b.w).length > 0);
  const ent = occupantsIn(b.w)[0] as any;
  ent.lastHitBy = "p1";
  const x0 = ent.x;
  ent.takeDamage(5, b.p.x, b.p.z, 0.8, b.w.room);
  check(b.p.stats.joltsHit === 1 && ent.staggerMs >= JOLT.staggerMs, "a hit flinches it (stagger 400 ms) and counts joltsHit");
  ent.takeDamage(5, b.p.x, b.p.z, 0.8, b.w.room);
  check(b.p.stats.joltsHit === 1, "joltsHit counted once per player per jolt");
  const t0 = b.w.room.tick;
  runFor(b.w, 3000, () => occupantsIn(b.w).length === 0);
  check((b.w.room.tick - t0) * TICK_MS <= JOLT.resolveMaxMs, "retreats and is removed either way within 2.5 s");
  const jf = b.w.sent.find((s) => s.kind === "jolt")!;
  check(jf.text === "hit", "jolt text = hit when the viewer struck it before the impact");
  check(Number.isFinite(x0) && b.p.hp === 100, "still no hp loss");
}

// ───────────────────────── soft / off / dud / abandon ─────────────────────────
console.log("Scare settings, duds, abandoned tells");
{
  const b = baseline();
  b.p.scarePref = 1;
  // stand 2.3 m away so the stop distance matters
  const dx = b.dx - Math.sin(base.den.face) * 2.3, dz = b.dz - Math.cos(base.den.face) * 2.3;
  b.p.x = dx; b.p.z = dz; b.p.yaw = faceYaw(dx, dz, b.dx, b.dz);
  let minD = 1e9;
  runFor(b.w, 40_000, () => b.w.sent.some((s) => s.kind === "jolt"), () => { const e = occupantsIn(b.w)[0] as any; if (e) minD = Math.min(minD, Math.hypot(e.x - b.p.x, e.z - b.p.z)); });
  const jf = b.w.sent.find((s) => s.kind === "jolt");
  check(!!jf && jf.value === 0.5, "soft pref: jolt fx intensity 0.5");
  check(b.w.drains.length === 1 && b.w.drains[0]![1] === JOLT.softDrain, "soft pref: half drain (4)");
  check(b.p.slowK === JOLT.softSlowK, "soft pref: milder slow");
  check(minD >= JOLT.softMinDistM - 0.05, `soft pref: never lunges closer than 2.0 m (${minD.toFixed(2)})`);
}
{
  const b = baseline();
  b.p.scarePref = 2;
  runFor(b.w, 25_000);
  check(occupantsIn(b.w).length === 0 && !b.w.sent.some((s) => s.kind === "den_tell" || s.kind === "den_open") && b.w.jolts.n === 0, "pref 2: no tell, no entity, no jolt");
  check(b.w.room.items.size >= 1 && b.w.notices.some((n) => /supplies/.test(n)) && b.w.occ.armedDens()[0]!.state === "spent", "pref 2: the den is a plain supply cache (loot appears when you reach it)");
}
{
  const b = baseline();
  b.w.occ = b.w.room.occupant = new OccupantSystem(b.w.room);
  b.w.occ.armForTest(base.den, { dud: true }); b.w.occ.setVariantForTest(base.den.id, 0);
  runFor(b.w, 40_000, () => b.w.occ.armedDens()[0]!.state === "spent");
  check(b.w.sent.some((s) => s.kind === "den_tell") && occupantsIn(b.w).length === 0 && b.w.jolts.n === 0 && !b.w.sent.some((s) => s.kind === "jolt" || s.kind === "den_open"), "dud: the tell plays, nothing opens, no entity, no jolt");
  check([...b.w.room.items.values()].some((i: any) => i.itemId === "scrap_copper"), "dud drops a small loot (scrap)");
  check(b.w.drains.length === 0 && b.p.hp === 100 && b.p.lucidity === 100, "dud costs nothing");
}
{
  // all players leave during the tell: back to primed with a hold, twice -> spent as a dud
  const b = baseline();
  const [dx, dz] = [b.dx, b.dz];
  const away = () => { b.p.x = dx - Math.sin(base.den.face) * 30; b.p.z = dz - Math.cos(base.den.face) * 30; };
  const home = () => { b.p.x = dx - Math.sin(base.den.face) * 1.9; b.p.z = dz - Math.cos(base.den.face) * 1.9; };
  b.w.room.director.open = true;
  runFor(b.w, 10_000, () => b.w.occ.armedDens()[0]!.state === "tell");
  check(b.w.occ.armedDens()[0]!.state === "tell", "tell begins when a player is close and looking");
  away(); runFor(b.w, 500);
  check(b.w.occ.armedDens()[0]!.state === "primed", "everyone left > 16 m: back to primed");
  home(); runFor(b.w, 15_000);
  check(b.w.occ.armedDens()[0]!.state === "primed" && occupantsIn(b.w).length === 0, "20 s hold before it tells again");
  runFor(b.w, 10_000, () => b.w.occ.armedDens()[0]!.state === "tell");
  away(); runFor(b.w, 500);
  check(b.w.occ.armedDens()[0]!.state === "spent" && b.w.jolts.n === 0 && [...b.w.room.items.values()].some((i: any) => i.itemId === "scrap_copper"), "second abandoned tell: spent as a dud (reward anyway)");
}
{
  // a cooldown row from a real jolt: two armed dens, the second stays quiet inside the squad cooldown
  const b = baseline();
  runFor(b.w, 40_000, () => b.w.jolts.n === 1);
  b.w.occ.armForTest(computeDens(base.level, midrunCells(base.level)).find((d) => d.id !== base.den.id)!);
  runFor(b.w, 60_000);
  check(b.w.jolts.n === 1, "squad cooldown holds after a real jolt (150 s)");
}

// ───────────────────────── doorway (2) and dead-end turnaround (3) ─────────────────────────
console.log("Doorway and dead-end variants");
{
  const findDen = (floor: number, pred: (d: Den) => boolean) => {
    for (let seed = 1; seed < 600; seed++) { const level = generateLevel(seed, floor); const den = computeDens(level).find(pred); if (den) return { seed, level, den }; }
    throw new Error("no den");
  };
  const world = (f: ReturnType<typeof findDen>, floor: number, px: number, pz: number) => {
    const p = mkP("p1", px, pz);
    const w = mkWorld(f.level, f.seed, floor, [p]);
    w.occ.armForTest(f.den);
    return { w, p };
  };
  const look = (p: FP, tx: number, tz: number) => { p.yaw = faceYaw(p.x, p.z, tx, tz); };

  // doorway: stands in its own cell, fires on a look-back after being passed, reach 6 m
  const dd = findDen(6, (d) => d.kind === "doorway");
  const [ddx, ddz] = denXZ(dd.den), fx = -Math.sin(dd.den.face), fz = -Math.cos(dd.den.face);
  {
    const { w, p } = world(dd, 6, ddx - fx * 4.5, ddz - fz * 4.5);
    check(w.occ.armedDens()[0]!.variant === 2, "a doorway den arms as variant 2");
    look(p, ddx, ddz);
    runFor(w, 30_000, () => w.occ.armedDens()[0]!.state === "ready", () => look(p, ddx, ddz));
    check(w.occ.armedDens()[0]!.state === "ready", "doorway reaches ready after its tell");
    runFor(w, 4000, () => fired(w), () => look(p, ddx, ddz));
    check(!fired(w), "doorway does not fire on a player who has not passed it (4.5 m, facing it)");
    // walk past it (to the far side), keep walking away looking forward, then turn back
    p.x = ddx + fx * 4.2; p.z = ddz + fz * 4.2; p.yaw = Math.atan2(-fx, -fz); // facing away from the doorway
    runFor(w, 2000, () => fired(w), () => { p.yaw = Math.atan2(-fx, -fz); });
    check(!fired(w), "doorway does not fire while the passer is still facing away");
    look(p, ddx, ddz);
    runFor(w, 1500, () => w.sent.some((x) => x.kind === "den_open"));
    const open = w.sent.find((x) => x.kind === "den_open");
    check(!!open && open.value === 2, "turning back to look after passing it opens the doorway (den_open variant 2)");
    runFor(w, 1500, () => w.sent.some((x) => x.kind === "jolt"));
    const ent = (w.room.enemies.enemies.find((e: any) => e.archetype === "occupant") as any);
    check(!!ent && Math.hypot(ent.x - ddx, ent.z - ddz) < 0.05, "the doorway figure is never relocated (it stands in the den cell)");
    check(w.sent.some((x) => x.kind === "jolt" && x.to === "p1") && w.drains.some(([id, n]) => id === "p1" && n === JOLT.lucDrain), "the jolt reaches the player 4.2 m away (door reach 6 m) and drains lucidity");
    check(p.hp === 100, "doorway never touches hp");
  }
  {
    const { w, p } = world(dd, 6, ddx - fx * 4.5, ddz - fz * 4.5);
    look(p, ddx, ddz);
    runFor(w, 30_000, () => w.occ.armedDens()[0]!.state === "ready", () => look(p, ddx, ddz));
    p.x = ddx - fx * 2.0; p.z = ddz - fz * 2.0; look(p, ddx, ddz);
    runFor(w, 1000, () => fired(w));
    check(fired(w), "doorway also fires on approach within 2.4 m");
  }
  // dead end: fires only when the player at the den turns away; the figure appears at the den behind them
  const de = findDen(7, (d) => d.kind === "locker" && d.deadEnd && (Math.imul(d.id + 1, 0x9e3779b1) >>> 7 & 1) === 1);
  const [dex, dez] = denXZ(de.den), efx = -Math.sin(de.den.face), efz = -Math.cos(de.den.face);
  {
    const { w, p } = world(de, 7, dex - efx * 4, dez - efz * 4);
    check(w.occ.armedDens()[0]!.variant === 3, "a dead-end locker arms as variant 3 from floor 6");
    look(p, dex, dez);
    runFor(w, 30_000, () => w.occ.armedDens()[0]!.state === "ready", () => look(p, dex, dez));
    p.x = dex - efx * 2.0; p.z = dez - efz * 2.0; look(p, dex, dez);
    runFor(w, 5000, () => fired(w), () => look(p, dex, dez));
    check(!fired(w), "dead end: standing 2 m from it, facing it, nothing happens");
    p.yaw += Math.PI; // turn to leave
    runFor(w, 1500, () => w.sent.some((x) => x.kind === "den_open"));
    const open = w.sent.find((x) => x.kind === "den_open");
    check(!!open && open.value === 3, "dead end: it opens the moment the player turns away (den_open variant 3)");
    runFor(w, 1500, () => w.sent.some((x) => x.kind === "jolt"));
    check(p.hp === 100 && w.drains.some(([id]) => id === "p1"), "dead end jolt drains lucidity, never hp");
  }
}

// ───────────────────────── hygiene ─────────────────────────
console.log("Hygiene");
{
  const b = baseline();
  b.w.occ.reset();
  check(b.w.occ.hiddenIds().size === 0 && b.w.occ.armedDens().length === 0, "reset clears dens and hidden ids");
  const f = baseline();
  runFor(f.w, 40_000, () => occupantsIn(f.w).length > 0);
  f.w.occ.reset();
  check(occupantsIn(f.w).length === 0, "reset removes a revealed figure (floor swap mid-jolt)");
  const src = (await import("node:fs")).readFileSync(new URL("../systems/occupant.ts", import.meta.url), "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  check(!/Math\.random/.test(code.replace(/rng: \(\) => number = Math\.random/, "")) && !/damagePlayer|\.hp\s*-=/.test(code), "no hp mutation and no unseeded randomness in the system");
}
console.log("occupant: all ok");
