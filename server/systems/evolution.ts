/**
 * Server evolution seam (enemies.md 4.1). GameRoom calls the five exported hooks (P0 wired them); EnemyManager reads the
 * spawn context through `takeSpawnCtx()` right after `prepareFloorEvolution` and keeps it for later (director) spawns.
 *  - `prepareFloorEvolution(room)`: floor start, before `spawnForFloor`. Builds the roll context (runSeed, mode, career rank, run style).
 *  - `endFloorEvolution(room)`: floor / run end -> SquadMemory.endFloor().
 *  - `resetEvolution(room)`: run start, wipe, hub return.
 *  - `sampleEvolution(room, dt)`: every tick after enemies.update (4 Hz inside).
 *  - `evoInfoFor(room)`: floor_init.evo flavour (tier + rank only; carries no spawn info).
 * Per-room state lives in a WeakMap, never module globals, because one server process hosts many rooms.
 * This file must not value-import enemyAI.ts (enemyAI imports it).
 */
import { APEX_DEFS, careerRank, evoMult, evoTier, rollEvolution, type EvoTier, type RunMode, type SpawnArch, type SquadStyle } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Enemy } from "./enemyAI";
import { SquadMemory } from "./adaptation";
import { buildMods, ELITE } from "./mutations";

export interface SpawnCtx { runSeed: number; mode: RunMode; rank: number; style?: SquadStyle; daily: boolean; floor: number; tier: EvoTier }

const memories = new WeakMap<GameRoom, SquadMemory>();
const pending = new WeakMap<GameRoom, SpawnCtx>();
let handoff: SpawnCtx | null = null;

export function memoryOf(room: GameRoom): SquadMemory {
  let m = memories.get(room);
  if (!m) { m = new SquadMemory(); memories.set(room, m); }
  return m;
}

export function prepareFloorEvolution(room: GameRoom): void {
  const daily = room.mode === "daily"; // weekly reuses mode "daily"
  const profiles = [...room.players.values()].map((p) => (p.accountId ? p.meta.profile : null));
  const ctx: SpawnCtx = {
    runSeed: room.runSeed, mode: room.mode, floor: room.floor, tier: evoTier(room.floor, room.mode), daily,
    rank: daily ? 0 : careerRank(profiles), style: daily ? undefined : memoryOf(room).style(),
  };
  pending.set(room, ctx);
  handoff = ctx; // consumed synchronously by the very next EnemyManager.spawnForFloor
}
/** EnemyManager.spawnForFloor: take the context prepared for this floor (null when nobody prepared one, e.g. unit tests). */
export function takeSpawnCtx(): SpawnCtx | null { const c = handoff; handoff = null; return c; }

export function endFloorEvolution(room: GameRoom): void { memories.get(room)?.endFloor(); }
export function resetEvolution(room: GameRoom): void { memories.get(room)?.reset(); pending.delete(room); handoff = null; }
export function sampleEvolution(room: GameRoom, dt: number): void { if (room.phase === "run") memoryOf(room).sample(room, dt); }
export function evoInfoFor(room: GameRoom): { tier: EvoTier; rank: number } | undefined {
  const c = pending.get(room);
  return c ? { tier: c.tier, rank: c.rank } : undefined;
}

/**
 * Roll and apply mutations / elite to a freshly made shared enemy. `slot` = stable spawn index (population order),
 * `bossK` = hp multiplier the spawner already applied (mini-boss). Elites REPLACE a normal spawn; they never add count.
 */
export function applyEvolution(e: Enemy, ctx: SpawnCtx, slot: number, opts: { isMiniBoss?: boolean; bossK?: number } = {}): void {
  e.evolved = true;
  if (e.scope !== "shared" || !e.killable) return;
  const arch = e.archetype as SpawnArch;
  const r = rollEvolution({ runSeed: ctx.runSeed, floor: ctx.floor, slot, arch, tier: ctx.tier, rank: ctx.rank, style: ctx.style, daily: ctx.daily, isMiniBoss: !!opts.isMiniBoss });
  if (!r.muts.length && !r.elite) return;
  e.muts = r.muts; e.elite = r.elite;
  const m = buildMods(r.muts, r.elite, opts.bossK ?? 1);
  e.mods = m;
  e.hp *= m.hpK; e.maxHp *= m.hpK;
  e.dmgScale *= m.dmgK;
  if (r.elite) e.radius *= ELITE.radius;
}

/**
 * Turn a freshly made shared husk / hound into the floor's apex (Matron Static / Alpha Spiral): fixed mutation set, hp / dmg / radius from
 * `evoMult(arch, muts, 2)` (apex hp replaces the mutation product, capped x4.0). It is the floor's boss: `boss` is set so the director's
 * "one boss at a time" and the boss purse rules treat it as one, while `elite = 2` selects the apex purse and behaviours.
 */
export function applyApex(e: Enemy, ctx: SpawnCtx): boolean {
  const arch = e.archetype as SpawnArch;
  if (!APEX_DEFS[arch]) return false;
  const r = rollEvolution({ runSeed: ctx.runSeed, floor: Math.max(ctx.floor, 7), slot: 300 + ctx.floor, arch, tier: ctx.tier, rank: ctx.rank, daily: ctx.daily, isMiniBoss: false, apex: true });
  const m = evoMult(arch, r.muts, 2);
  e.evolved = true; e.muts = r.muts; e.elite = 2; e.boss = true;
  const base = buildMods(r.muts, 0);
  e.mods = { ...base, hpK: m.hp, dmgK: m.dmg };
  e.hp *= m.hp; e.maxHp = e.hp; e.dmgScale *= m.dmg; e.radius *= m.radius;
  return true;
}
