/**
 * Mutator + epoch runtime (P6). `room.mutators` (validated ids) and `room.mutatorFlags` (pre-folded flags, defaults all neutral) are
 * set by GameRoom.handleStart before `startMutators`. Consumers (enemyAI, lucidity, tools) read ONLY `room.mutatorFlags`.
 *
 * What this module applies ITSELF (so a mutator works even before every consumer file gets its one-line multiplier):
 *   lampDrainMult, lucidityDrainMult (on net loss), healMult (on gains), sprintStaminaMult (on spend), noiseMult (player-made noises),
 *   pickupNoiseM (loot pickup noise), startHpMult (max hp per floor), blood_moon ping, hunted Foreman threshold (Director), the Epoch rules
 *   (flags overlay, collapse -20% from Epoch 4, +1 mini-boss from Epoch 1).
 * What consumers still read from `room.mutatorFlags` (see the P6 report): hunterSpeedMult, meleeDmgMult, halluMult/halluFromFloor,
 *   packCapDelta, hotbarSlots, lootRespawn, noRevives, oneLife, singleMelee, fogMult (client via floor_init.epoch).
 */
import {
  DEFAULT_MUTATOR_FLAGS, MAX_SHARED_ENEMIES, TICK_MS, WEEKLY_TIER, applyBeatTuning, applyEpochTuning, bfs, dailyId, dailyMutators, endlessScaleRatios, epochFor, epochRules,
  isWalkable, mutatorExtras, mutatorFlagsFor, tuningFor, validateMutators, weeklyId, weeklyMutators, type EpochRules, type FloorTuning, type MutatorFlags, type SpawnArch,
} from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { NoiseEvent } from "../rooms/state";
import { cellCenter } from "./pathing";

// ───────────── pure helpers (unit tested in server/test/director.ts) ─────────────
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Epoch rules as a flag overlay (DEPTH_REPLAYABILITY 5.3). The rule table itself is P5's `epochRules(floor)` (cumulative, cycles after
 * Epoch 4); this only folds the flag-shaped parts into the run's mutator flags. Husk surge speed is NOT a flag: enemyAI reads
 * `room.epoch.huskSpeedMult` for husks only. Pure and idempotent (always rebuilt from the run's mutators).
 */
export function applyEpochFlags(base: Readonly<MutatorFlags>, rules: Readonly<EpochRules>): MutatorFlags {
  const f: MutatorFlags = { ...DEFAULT_MUTATOR_FLAGS, ...base };
  f.lampDrainMult *= rules.lampDrainMult;
  f.fogMult = clamp(f.fogMult / rules.ambientMult, 0.5, 2.2); // darker ambient = thicker fog on the client (fog only, no extra lights)
  f.hunterSpeedMult = clamp(f.hunterSpeedMult, 0.5, 1.5);
  return f;
}

/** Hallucination (private entity) cap for a player: the lucidity band cap scaled by `halluMult`, gated by `halluFromFloor`, plus the epoch budget. Pure. */
export function privateCap(bandCap: number, floor: number, flags: Readonly<Pick<MutatorFlags, "halluMult" | "halluFromFloor">>, rules: Readonly<Pick<EpochRules, "privateBudgetAdd">>): number {
  if (bandCap <= 0 || floor < flags.halluFromFloor) return 0;
  return Math.min(7, Math.ceil(bandCap * flags.halluMult) + rules.privateBudgetAdd);
}

/**
 * Epoch ENEMY MIX (endless must change what you fight, not only how hard it hits). The extrapolated table out-grows MAX_SHARED_ENEMIES, so
 * past floor 12 the floor's total is pinned to the campaign finale's 18 and the table row only supplies the base proportions. Each epoch rule
 * then re-weights the archetypes (cumulative, same cycle as `epochRules`, per-archetype weight capped at x2.5):
 *   1 The Shallows Below: shadows x1.5 (they watch from the dark)   2 Static Tide: husks x1.5 (the surge)
 *   3 Hollow Hours: mimics x1.6, grinners x1.4 (the dark hides them)   4 The Foreman's Count: hounds x1.5, husks x0.8 (he flushes you out)
 * Shares become counts by largest remainder; every archetype the row has keeps at least one. Pure.
 */
export const MIX_TOTAL_CAP = 18; // = the campaign finale's total; MAX_SHARED_ENEMIES (20) leaves room for the Foreman, waves and mini-bosses
const MIX_RULES: ReadonlyArray<Partial<Record<SpawnArch, number>>> = [
  { shadow_tall: 1.5 }, { static_husk: 1.5 }, { mimic: 1.6, grinning_man: 1.4 }, { spiral_hound: 1.5, static_husk: 0.8 },
];
export function epochMix(t: FloorTuning, floor: number): FloorTuning {
  const n = epochFor(floor);
  if (n <= 0) return t;
  const keys = Object.keys(t.counts) as SpawnArch[];
  const w: Record<SpawnArch, number> = { ...t.counts };
  for (let e = 1; e <= n; e++) for (const [k, m] of Object.entries(MIX_RULES[(e - 1) % 4]!) as Array<[SpawnArch, number]>) w[k] *= m;
  for (const k of keys) w[k] = Math.min(w[k], Math.max(1, t.counts[k]) * 2.5);
  let sum = 0; for (const k of keys) sum += w[k];
  if (sum <= 0) return t;
  const counts = { ...t.counts };
  const rem: Array<[SpawnArch, number]> = [];
  let used = 0;
  for (const k of keys) {
    if (t.counts[k] <= 0) { counts[k] = 0; continue; }
    const v = (w[k] * MIX_TOTAL_CAP) / sum;
    counts[k] = Math.max(1, Math.floor(v)); used += counts[k]; rem.push([k, v - Math.floor(v)]);
  }
  rem.sort((a, b) => b[1] - a[1]);
  for (let i = 0; used < MIX_TOTAL_CAP && rem.length; i = (i + 1) % rem.length) { counts[rem[i]![0]]++; used++; }
  for (let i = 0; used > MIX_TOTAL_CAP; i = (i + 1) % keys.length) { const k = keys[i]!; if (counts[k] > 1) { counts[k]--; used--; } }
  return { ...t, counts };
}

/** The last authored row's damage (the P5 `endlessScaleRatios` reference); computed once. */
const LAST_ROW_DMG = tuningFor(12).dmgMult;
/**
 * THE per-floor tuning every system reads (`room.tuning`): table row + cards + tier + mutators, then the beat patch (finale loot x1.2),
 * the epoch tuning (collapse, whisper storms), the epoch enemy mix and the endless hp/dmg scaling beyond floor 12 (diminishing hp, dmg cap 3.2).
 * Identity beyond the base fold on floors 1-11. Pure.
 */
export function roomTuning(floor: number, cards: readonly string[], tier: number, mutators: readonly string[]): FloorTuning {
  let t = applyBeatTuning(tuningFor(floor, cards, tier, mutators), floor);
  if (epochFor(floor) > 0) {
    t = epochMix(applyEpochTuning(t, floor), floor);
    const r = endlessScaleRatios(floor, LAST_ROW_DMG);
    t = { ...t, hpMult: t.hpMult * r.hp, dmgMult: t.dmgMult * r.dmg };
  }
  return t;
}

/** The day's (2 mutators) or week's (3 mutators) fixed set, from P5's shared tables (ignores rank, pure in the id). `dailyId` = a YYYY-MM-DD day. */
export function dailyMutatorIds(day: string, weekly: boolean): string[] {
  return weekly ? weeklyMutators(weeklyId(new Date(`${day}T00:00:00Z`))) : dailyMutators(day);
}

// ───────────── per-room runtime ─────────────
interface PlayerPrev { luc: number; hp: number; stamina: number; loot: number; alive: boolean }
interface RtState {
  prev: Map<string, PlayerPrev>;
  scaledNoises: WeakSet<NoiseEvent>;
  hpScaled: boolean;
  floorStart: number;
  bloodMoonAt: number;
  /** epoch mini-bosses still to spawn this floor (rule: epoch extraMiniBoss, never more than one boss on a floor that already has one unless the rule says so) */
  bossesPending: number;
  nextBossAt: number;
}
const states = new WeakMap<GameRoom, RtState>();
const stateOf = (room: GameRoom): RtState => {
  let s = states.get(room);
  if (!s) { s = { prev: new Map(), scaledNoises: new WeakSet(), hpScaled: true, floorStart: 0, bloodMoonAt: -1, bossesPending: 0, nextBossAt: 0 }; states.set(room, s); }
  return s;
};
const ticks = (ms: number) => Math.round(ms / TICK_MS);

/** Once per floor (after `startFloor` populated the floor): per-floor mutator setup (epoch rules, blood_moon ping, ...). Idempotent per floor. */
export function startMutators(room: GameRoom): void {
  const st = stateOf(room), rules = epochRules(room.floor), extras = mutatorExtras(room.mutators);
  room.epoch = rules;
  room.mutatorFlags = applyEpochFlags(mutatorFlagsFor(room.mutators), rules); // rebuilt from the run's mutators each floor: never compounds
  st.prev.clear(); st.hpScaled = false; st.floorStart = room.tick; st.scaledNoises = new WeakSet();
  // blood_moon cadence comes from the mutator's own data (bloodMoonEvery), not a hard-coded 3
  st.bloodMoonAt = extras.bloodMoonEvery > 0 && room.floor % extras.bloodMoonEvery === 0 ? room.tick + ticks(12_000) : -1;
  // Epoch mini-bosses: the floor ends up with max(its own mini-boss, rules.extraMiniBoss) bosses; the first epoch boss is the old "+1 on a boss-less floor"
  st.bossesPending = Math.max(0, rules.extraMiniBoss - (room.tuning.miniBoss ? 1 : 0));
  st.nextBossAt = room.tick + ticks(20_000);
  // the Epoch 4 collapse shortening is part of `roomTuning` (applyEpochTuning), so collapseTotalMs already includes it when floor_init is sent
}

/** Every tick, after `director.update`. Cheap fast path when nothing is active. */
export function tickMutators(room: GameRoom, _dt: number): void {
  const f = room.mutatorFlags, st = stateOf(room), tick = room.tick;
  const players = [...room.players.values()];

  // per-floor one-shots (after floor_init reached the clients)
  if (!st.hpScaled) {
    st.hpScaled = true;
    if (f.startHpMult !== 1) for (const p of players) { p.maxHp = Math.max(1, Math.round(p.maxHp * f.startHpMult)); p.hp = Math.min(p.hp, p.maxHp); }
  }
  if (st.bossesPending > 0 && tick >= st.nextBossAt && room.director.spawnsAllowed) {
    // Epoch 1+: extra mini-bosses, staggered a minute apart; a refused spawn (a boss / apex is alive, floor full) retries in 5 s
    if (spawnEpochBoss(room)) { st.bossesPending--; st.nextBossAt = tick + ticks(60_000); } else st.nextBossAt = tick + ticks(5_000);
  }
  if (st.bloodMoonAt > 0 && tick >= st.bloodMoonAt && room.director.spawnsAllowed) {
    st.bloodMoonAt = -1;
    const alive = room.enemies.alive;
    if (alive.length) {
      let cx = 0, cz = 0; for (const p of alive) { cx += p.x; cz += p.z; }
      room.emitNoise(cx / alive.length, cz / alive.length, 90, "", "ping"); // every hunter in earshot comes
      room.broadcastNotice("The blood moon rises. Everything in the mine just woke up.");
      room.broadcast({ t: "event", kind: "swell", ms: 6000, text: "" });
    }
  }

  const neutral = f.lampDrainMult === 1 && f.lucidityDrainMult === 1 && f.healMult === 1 && f.sprintStaminaMult === 1 && f.noiseMult === 1 && f.pickupNoiseM <= 0;
  if (neutral) { if (st.prev.size) st.prev.clear(); return; }

  if (f.noiseMult !== 1) {
    for (let i = room.noises.length - 1; i >= 0; i--) {
      const n = room.noises[i]!;
      if (n.tick < tick) break;
      if (n.sourceId && !st.scaledNoises.has(n)) { st.scaledNoises.add(n); n.radius *= f.noiseMult; }
    }
  }
  for (const p of players) {
    const alive = p.state === "alive", prev = st.prev.get(p.id);
    if (alive && prev && prev.alive) {
      if (f.lampDrainMult !== 1 && p.headlamp) p.lamp = clamp(p.lamp - (f.lampDrainMult - 1) * TICK_MS / (7 * 60_000), 0, 1);
      if (f.lucidityDrainMult !== 1 && p.lucidity < prev.luc) p.lucidity = clamp(p.lucidity - (prev.luc - p.lucidity) * (f.lucidityDrainMult - 1), 0, 100);
      if (f.healMult !== 1 && p.hp > prev.hp && p.hp - prev.hp <= 60) p.hp = clamp(p.hp + (p.hp - prev.hp) * (f.healMult - 1), 0, p.maxHp);
      if (f.sprintStaminaMult !== 1 && p.stamina < prev.stamina && p.sprint) p.stamina = clamp(p.stamina - (prev.stamina - p.stamina) * (f.sprintStaminaMult - 1), 0, 100);
      const loot = p.stats?.lootValue ?? 0;
      if (f.pickupNoiseM > 0 && loot > prev.loot) room.emitNoise(p.x, p.z, f.pickupNoiseM, p.id, "pickup");
    }
    st.prev.set(p.id, { luc: p.lucidity, hp: p.hp, stamina: p.stamina, loot: p.stats?.lootValue ?? 0, alive });
  }
}

/** Epoch extra mini-boss (one boss fight at a time). Returns whether one spawned. */
function spawnEpochBoss(room: GameRoom): boolean {
  const alive = room.enemies.alive;
  // one boss fight at a time: nothing spawns while a living boss or an apex (elite 2) exists on the floor
  if (!alive.length || room.enemies.enemies.some((e) => !e.removed && e.hp > 0 && e.scope === "shared" && (e.boss || e.elite === 2))) return false;
  if (room.enemies.enemies.filter((e) => e.scope === "shared" && !e.removed).length >= MAX_SHARED_ENEMIES) return false;
  const t = room.tuning, husk = (room.floor + room.epoch.epoch) % 2 === 0;
  const arch = husk ? "static_husk" : "grinning_man";
  // the cell farthest from every living player, same rule as the Foreman
  const level = room.level;
  let best: [number, number] | null = null, bestD = -1;
  for (let y = 0; y < level.h; y += 2) for (let x = 0; x < level.w; x += 2) {
    if (room.world.blocks(x, y) || room.world.inSecretRoom(x, y)) continue;
    const [wx, wz] = cellCenter(x, y);
    if (!isFloorCell(room, x, y)) continue;
    let m = Infinity; for (const p of alive) m = Math.min(m, Math.hypot(p.x - wx, p.z - wz));
    if (m > bestD && m >= 20) { bestD = m; best = [x, y]; }
  }
  if (!best) return false;
  const e = room.enemies.make(arch, t.hpMult * (husk ? 3.0 : 2.6), t.dmgMult * 1.3);
  e.boss = true; e.radius *= 1.35;
  [e.x, e.z] = cellCenter(best[0], best[1]);
  room.enemies.add(e);
  return true;
}
const reach = new WeakMap<object, Int32Array | number[]>();
function isFloorCell(room: GameRoom, x: number, y: number): boolean {
  let d = reach.get(room.level) as ArrayLike<number> | undefined;
  if (!d) { d = bfs(room.level, room.level.spawn.x, room.level.spawn.y) as ArrayLike<number>; reach.set(room.level, d as Int32Array); }
  return isWalkable(room.level, x, y) && d[y * room.level.w + x]! >= 0;
}

/**
 * Mutators for a new run. Called by GameRoom.handleStart AFTER beginRun (so `room.mode`, `room.dailyId`, `room.weekly` are set).
 * `picked` = the host's `start.mutators` (shape-validated, max 3); `rank` = host account rank (0 for guests).
 * Daily/weekly runs (weekly reuses mode "daily") get the fixed day/week set whatever the host picked.
 */
export function resolveRunMutators(room: GameRoom, picked: readonly string[], rank: number): string[] {
  if (room.mode === "daily") return dailyMutatorIds(room.dailyId ?? dailyId(), room.weekly === true);
  return validateMutators(picked, rank);
}
