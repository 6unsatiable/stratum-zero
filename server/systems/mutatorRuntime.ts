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
import { DEFAULT_MUTATOR_FLAGS, MAX_SHARED_ENEMIES, TICK_MS, bfs, dailyId, dailySeed, isWalkable, epochFor, mulberry32, mutatorFlagsFor, validateMutators, type MutatorFlags } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { NoiseEvent } from "../rooms/state";
import { cellCenter } from "./pathing";

// ───────────── pure helpers (unit tested in server/test/director.ts) ─────────────
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Epoch rules as a flag overlay (DEPTH_REPLAYABILITY 5.3). Cumulative: Epoch n applies every rule <= n. Pure and idempotent. */
export interface EpochRules {
  epoch: number;
  /** Epoch 1: +1 mini-boss on floors that do not already have one (one boss per floor). */
  extraMiniBoss: boolean;
  /** Epoch 4: the collapse meter is 20% shorter. */
  collapseMult: number;
}
export function epochRules(epoch: number): EpochRules {
  return { epoch, extraMiniBoss: epoch >= 1, collapseMult: epoch >= 4 ? 0.8 : 1 };
}
export function applyEpochFlags(base: Readonly<MutatorFlags>, epoch: number): MutatorFlags {
  const f: MutatorFlags = { ...DEFAULT_MUTATOR_FLAGS, ...base };
  if (epoch >= 2) { f.hunterSpeedMult *= 1.15; f.halluMult *= 1.2; } // Static Tide: husks surge, one more private shape on the budget
  if (epoch >= 3) { f.lampDrainMult *= 1.5; f.fogMult *= 1.15; }       // Hollow Hours: the lamp is hungrier, the dark thicker
  f.hunterSpeedMult = clamp(f.hunterSpeedMult, 0.5, 1.5);                // enemy speed rules still cap the final speed
  return f;
}

/** Candidate pool for the fixed daily/weekly mutator (ids that are not registered are skipped at pick time). */
export const DAILY_POOL = ["glass_lamp", "pay_day", "one_pick", "ghost_shift", "heavy_sleeper", "hunted", "long_dark", "cramped", "fragile", "swarm", "blood_moon", "no_second_chances"] as const;
/** Monday (UTC) of the week of a YYYY-MM-DD id, as an id. Pure. */
export function weekIdOf(dailyId: string): string {
  const [y, m, d] = dailyId.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
  return dt.toISOString().slice(0, 10);
}
/**
 * The day's (1 mutator) or week's (3 mutators) fixed set. Ignores rank (everyone plays the same set), pure in `dailyId`
 * (mulberry32 over the date seed, no unseeded randomness). `validate` (default: the live registry at max rank) drops unregistered ids and conflicting combinations.
 * TODO(P5): shared/daily.ts `dailyMutators` supersedes this once merged.
 */
export function dailyMutatorIds(dailyId: string, weekly: boolean, validate: (ids: readonly string[]) => string[] = (ids) => validateMutators(ids, 999)): string[] {
  const pool = DAILY_POOL.filter((id) => validate([id]).length === 1);
  if (pool.length === 0) return [];
  const rng = mulberry32(dailySeed(weekly ? weekIdOf(dailyId) : dailyId) ^ (weekly ? 0x77ee4b : 0xda11fa));
  const want = weekly ? Math.min(3, pool.length) : 1;
  const picks: string[] = [];
  const bag = [...pool];
  while (picks.length < want && bag.length) {
    const id = bag.splice(Math.floor(rng() * bag.length), 1)[0]!;
    if (validate([...picks, id]).length === picks.length + 1) picks.push(id); // conflicts dropped
  }
  return picks;
}

// ───────────── per-room runtime ─────────────
interface PlayerPrev { luc: number; hp: number; stamina: number; loot: number; alive: boolean }
interface RtState {
  prev: Map<string, PlayerPrev>;
  scaledNoises: WeakSet<NoiseEvent>;
  hpScaled: boolean;
  floorStart: number;
  bloodMoonAt: number;
  bossPending: boolean;
}
const states = new WeakMap<GameRoom, RtState>();
const stateOf = (room: GameRoom): RtState => {
  let s = states.get(room);
  if (!s) { s = { prev: new Map(), scaledNoises: new WeakSet(), hpScaled: true, floorStart: 0, bloodMoonAt: -1, bossPending: false }; states.set(room, s); }
  return s;
};
const ticks = (ms: number) => Math.round(ms / TICK_MS);

/** Once per floor (after `startFloor` populated the floor): per-floor mutator setup (epoch rules, blood_moon ping, ...). Idempotent per floor. */
export function startMutators(room: GameRoom): void {
  const st = stateOf(room), epoch = epochFor(room.floor), rules = epochRules(epoch);
  room.mutatorFlags = applyEpochFlags(mutatorFlagsFor(room.mutators), epoch); // rebuilt from the run's mutators each floor: never compounds
  st.prev.clear(); st.hpScaled = false; st.floorStart = room.tick; st.scaledNoises = new WeakSet();
  st.bloodMoonAt = room.mutators.includes("blood_moon") && room.floor % 3 === 0 ? room.tick + ticks(12_000) : -1;
  st.bossPending = rules.extraMiniBoss && !room.tuning.miniBoss;
  if (rules.collapseMult !== 1) { // Epoch 4 "The Foreman's Count"; floor_init is sent after this, so clients see the shortened meter
    room.collapseTotalMs = Math.round(room.collapseTotalMs * rules.collapseMult);
    room.collapseMsLeft = room.collapseTotalMs;
  }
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
  if (st.bossPending && tick >= st.floorStart + ticks(20_000) && room.director.spawnsAllowed) {
    st.bossPending = false;
    spawnEpochBoss(room); // Epoch 1+: the floor's mini-boss when the tuning row has none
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

/** Epoch 1+ extra mini-boss on a floor whose tuning row has none (never when one already exists: one boss per floor). */
function spawnEpochBoss(room: GameRoom): void {
  const alive = room.enemies.alive;
  if (!alive.length || room.enemies.enemies.some((e) => e.boss && !e.removed)) return;
  if (room.enemies.enemies.filter((e) => e.scope === "shared" && !e.removed).length >= MAX_SHARED_ENEMIES) return;
  const t = room.tuning, husk = room.floor % 2 === 0;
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
  if (!best) return;
  const e = room.enemies.make(arch, t.hpMult * (husk ? 3.0 : 2.6), t.dmgMult * 1.3);
  e.boss = true; e.radius *= 1.35;
  [e.x, e.z] = cellCenter(best[0], best[1]);
  room.enemies.add(e);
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
