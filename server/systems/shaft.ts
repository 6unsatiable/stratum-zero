import { CELL_SIZE, ITEMS, floorSeed, mulberry32, rngInt, shaftOptions, type FloorTuning, type Level, type ShaftOption, type ShaftOptionId, type ShaftView } from "@stratum/shared";
import type { WorldItem } from "../rooms/state";

/** Depth C1: what the chosen shaft does to the floor below it (options in shared/shaftChoice.ts). */
const COPY: Record<ShaftOptionId, { name: string; desc: string }> = {
  safe: { name: "Safe Shaft", desc: "Fewer things down there. Less worth taking." },
  deep: { name: "Deep Shaft", desc: "More of them. Richer pickings, and a hidden cache." },
};

export const shaftViews = (runSeed: number, floor: number): ShaftView[] =>
  shaftOptions(runSeed, floor).map((o) => ({ ...o, ...COPY[o.id] }));

export const shaftById = (runSeed: number, floor: number, id: string): ShaftOption | null =>
  shaftOptions(runSeed, floor).find((o) => o.id === id) ?? null;

/** Enemy counts and loot value follow the shaft. An archetype present on the floor never rounds down to zero. */
export function applyShaft(t: FloorTuning, s: ShaftOption, lootCap: number): FloorTuning {
  const counts = { ...t.counts };
  for (const k of Object.keys(counts) as Array<keyof typeof counts>) {
    if (counts[k] > 0) counts[k] = Math.max(1, Math.round(counts[k] * s.enemyMult));
  }
  return { ...t, counts, lootMult: Math.min(lootCap, Math.round(t.lootMult * s.lootMult * 100) / 100) };
}

/** The deep shaft's bonus: one geode in a seeded loot room. */
export function shaftCache(level: Level, runSeed: number, floor: number, lootMult: number): WorldItem | null {
  const rooms = level.rooms.filter((r) => r.kind === "loot");
  if (!rooms.length) return null;
  const rng = mulberry32((floorSeed(runSeed, floor) ^ 0x2c1b3c6d) >>> 0);
  const r = rooms[rngInt(rng, 0, rooms.length - 1)]!;
  const x = (r.x + Math.floor(r.w / 2) + 0.5) * CELL_SIZE, z = (r.y + Math.floor(r.h / 2) + 0.5) * CELL_SIZE;
  return { id: `cache${floor}`, itemId: "gem_geode", kind: "loot", x, y: 0.35, z, value: Math.round((ITEMS.gem_geode?.value ?? 0) * lootMult) };
}
