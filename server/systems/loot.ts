import {
  CELL_SIZE, Cell, ITEMS, LOOT_IDS, LOOT_WEIGHTS, bfs, floorSeed, isWalkable, mulberry32, rngInt, rngShuffle,
  type InventorySlot, type Level, type Rng, type Room,
} from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { carriedValue, packCapFor, type Barricade, type Player, type WorldItem } from "../rooms/state";

export const BARRICADE_HP = 56;
export const PICKUP_RANGE = 2.2;

const TOOL_WEIGHTS: Array<[string, number, [number, number]]> = [
  // itemId, weight, [minCount, maxCount]  (count = stack size, or rounds for guns)
  ["road_flare", 20, [1, 2]],
  ["rx_pills", 16, [1, 1]],
  ["med_kit", 16, [1, 1]],
  ["flare_gun", 9, [2, 3]],
  ["rivet_gun", 7, [4, 6]],
  ["rusty_revolver", 4, [3, 4]],
  ["shovel", 8, [1, 1]],
];

export interface FloorContent { items: WorldItem[]; barricades: Barricade[] }

function weightedPick<T>(rng: Rng, entries: Array<[T, number]>): T {
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = rng() * total;
  for (const [v, w] of entries) { r -= w; if (r <= 0) return v; }
  return entries[entries.length - 1]![0];
}

const cellInRect = (r: Room, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

/** Entrance cells of a room: orthogonally adjacent walkable cells just outside its rectangle. */
function entranceCells(level: Level, r: Room): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let x = r.x; x < r.x + r.w; x++) {
    if (isWalkable(level, x, r.y - 1)) out.push([x, r.y - 1]);
    if (isWalkable(level, x, r.y + r.h)) out.push([x, r.y + r.h]);
  }
  for (let y = r.y; y < r.y + r.h; y++) {
    if (isWalkable(level, r.x - 1, y)) out.push([r.x - 1, y]);
    if (isWalkable(level, r.x + r.w, y)) out.push([r.x + r.w, y]);
  }
  return out;
}

/** True if, with the given blocked cells, the whole level outside the sealed rooms remains reachable from spawn. */
function stillConnected(level: Level, blockedCells: Set<number>, sealed: Room[]): boolean {
  const view = { w: level.w, h: level.h, cells: level.cells.slice() };
  for (const i of blockedCells) view.cells[i] = Cell.Wall;
  const d = bfs(view, level.spawn.x, level.spawn.y);
  for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
    const i = y * level.w + x;
    if (level.cells[i] === Cell.Wall || blockedCells.has(i)) continue;
    if (sealed.some((r) => cellInRect(r, x, y))) continue;
    if (d[i]! < 0) return false;
  }
  return true;
}

function placeBarricades(level: Level, rng: Rng, floor: number): Barricade[] {
  const lootRooms = level.rooms.map((r, i) => ({ r, i })).filter((q) => q.r.kind === "loot");
  const want = floor >= 3 ? 2 : 1;
  const blockedCells = new Set<number>();
  const sealed: Room[] = [];
  const out: Barricade[] = [];
  for (const { r, i } of rngShuffle(rng, lootRooms)) {
    if (sealed.length >= want) break;
    const cells = entranceCells(level, r).filter(([x, y]) => !blockedCells.has(y * level.w + x));
    if (cells.length === 0) continue;
    const trial = new Set(blockedCells);
    for (const [x, y] of cells) trial.add(y * level.w + x);
    if (!stillConnected(level, trial, [...sealed, r])) continue;
    sealed.push(r);
    for (const [x, y] of cells) {
      blockedCells.add(y * level.w + x);
      out.push({ id: `b${y * level.w + x}`, cx: x, cy: y, hp: BARRICADE_HP, roomIndex: i });
    }
  }
  return out;
}

/** Deterministically populate a floor with loot, tool pickups and barricaded rooms. */
export function populateFloor(level: Level, runSeed: number, floor: number): FloorContent {
  const rng = mulberry32((floorSeed(runSeed, floor) ^ 0x5bd1e995) >>> 0);
  const items: WorldItem[] = [];
  let n = 0;
  const nid = (p: string) => `${p}${floor}_${n++}`;
  const barricades = placeBarricades(level, rng, floor);
  const sealedRooms = new Set(barricades.map((b) => b.roomIndex));

  const lootEntries: Array<[string, number]> = LOOT_IDS.map((id) => [
    id, (LOOT_WEIGHTS[id] ?? 1) * (id === "scrap_copper" ? 1 : 1 + 0.08 * (floor - 1)),
  ]);

  level.rooms.forEach((r, ri) => {
    if (r.kind !== "loot") return;
    const count = rngInt(rng, 2, 4) + (sealedRooms.has(ri) ? 3 : 0);
    for (let k = 0; k < count; k++) {
      let id = weightedPick(rng, lootEntries);
      if (sealedRooms.has(ri) && k === 0 && rng() < 0.5) id = rng() < 0.5 ? "survey_compass" : "mine_log";
      const cx = r.x + rngInt(rng, 0, r.w - 1), cy = r.y + rngInt(rng, 0, r.h - 1);
      items.push({
        id: nid("l"), itemId: id, kind: "loot", value: ITEMS[id]!.value,
        x: (cx + 0.2 + rng() * 0.6) * CELL_SIZE, y: 0.35, z: (cy + 0.2 + rng() * 0.6) * CELL_SIZE,
      });
    }
  });

  const placeTool = (cx: number, cy: number) => {
    const [itemId, , [lo, hi]] = weightedPick(rng, TOOL_WEIGHTS.map((t) => [t, t[1]] as [typeof t, number]));
    items.push({
      id: nid("t"), itemId, kind: "tool", count: rngInt(rng, lo, hi),
      x: (cx + 0.3 + rng() * 0.4) * CELL_SIZE, y: 0.35, z: (cy + 0.3 + rng() * 0.4) * CELL_SIZE,
    });
  };
  for (const r of level.rooms) if (r.kind === "alcove") placeTool(r.x, r.y + rngInt(rng, 0, r.h - 1));

  // Scatter a few extra tools in corridors, away from spawn.
  const dist = bfs(level, level.spawn.x, level.spawn.y);
  const corridor: Array<[number, number]> = [];
  for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
    const i = y * level.w + x;
    if (level.cells[i] === Cell.Floor && dist[i]! >= 4) corridor.push([x, y]);
  }
  rngShuffle(rng, corridor);
  const extra = rngInt(rng, 2, 3);
  for (let k = 0; k < extra && k < corridor.length; k++) placeTool(corridor[k]![0], corridor[k]![1]);

  return { items, barricades };
}

export function itemName(itemId: string): string {
  if (itemId === "crate") return "Dropped Pack";
  return ITEMS[itemId]?.name ?? itemId;
}

/** Add `count` of an item into the hotbar (stack, ammo-merge, or first empty slot). Returns count actually added. */
export function addToHotbar(p: Player, itemId: string, count: number): number {
  const def = ITEMS[itemId];
  if (!def) return 0;
  const existing = p.hotbar.find((s) => s.itemId === itemId);
  if (existing) {
    if (def.category === "ranged") { existing.count += count; return count; } // more rounds
    if (def.maxStack) {
      const room = def.maxStack - existing.count;
      const add = Math.max(0, Math.min(room, count));
      existing.count += add;
      return add;
    }
    return 0; // duplicate melee tool: no use
  }
  const empty = p.hotbar.findIndex((s) => !s.itemId);
  if (empty < 0) return 0;
  const stack = def.maxStack ? Math.min(def.maxStack, count) : def.category === "ranged" ? count : 1;
  p.hotbar[empty] = { itemId, count: stack };
  return stack;
}

/** Attempt to pick up a world item. Returns true if the item was fully taken (removed from the world). */
export function tryPickup(room: GameRoom, p: Player, item: WorldItem): boolean {
  if (item.kind === "loot") {
    if (p.pack.length >= packCapFor(p)) { room.notice(p, "Pack full"); return false; }
    p.pack.push({ itemId: item.itemId, count: 1 });
    room.fx(p, "pickup", [item.x, item.y, item.z], item.value, itemName(item.itemId));
    room.items.delete(item.id);
    return true;
  }
  if (item.kind === "tool") {
    const want = item.count ?? 1;
    const added = addToHotbar(p, item.itemId, want);
    if (added <= 0) { room.notice(p, "Can't carry more " + itemName(item.itemId)); return false; }
    room.fx(p, "pickup", [item.x, item.y, item.z], added, itemName(item.itemId));
    if (added >= want || ITEMS[item.itemId]?.category === "ranged") { room.items.delete(item.id); return true; }
    item.count = want - added;
    return false;
  }
  if (item.kind === "crate") {
    const cap = packCapFor(p);
    const left: InventorySlot[] = [];
    let taken = 0;
    for (const s of item.contents ?? []) {
      if (p.pack.length < cap) { p.pack.push(s); taken++; } else left.push(s);
    }
    if (taken === 0) { room.notice(p, "Pack full"); return false; }
    room.fx(p, "pickup", [item.x, item.y, item.z], taken, "Recovered loot");
    if (left.length === 0) { room.items.delete(item.id); return true; }
    item.contents = left;
    item.value = left.reduce((a, s) => a + (ITEMS[s.itemId]?.value ?? 0), 0);
    room.notice(p, "Pack full, crate still holds loot");
    return false;
  }
  return false;
}

/** Death drops the unbanked backpack as a physical crate. */
export function dropCrate(room: GameRoom, p: Player): void {
  if (p.pack.length === 0) return;
  const contents = p.pack;
  p.pack = [];
  const crate: WorldItem = {
    id: room.nextId("c"), itemId: "crate", kind: "crate", x: p.x, y: 0.3, z: p.z,
    contents, value: contents.reduce((a, s) => a + (ITEMS[s.itemId]?.value ?? 0), 0), ownerHint: p.name,
  };
  room.items.set(crate.id, crate);
}

/** Bank carried loot: returns value added to p.banked. */
export function bankCarried(p: Player, multiplier: number): number {
  const v = Math.round(carriedValue(p) * multiplier);
  p.banked += v;
  p.pack = [];
  return v;
}

/** Final payout on extract: banked plus carried * multiplier. */
export function extractPayout(p: Player, multiplier: number): number {
  return p.banked + Math.round(carriedValue(p) * multiplier);
}

export function promptForItem(item: WorldItem): string {
  if (item.kind === "loot") return `Take ${itemName(item.itemId)} (${item.value})`;
  if (item.kind === "crate") return `Recover ${item.ownerHint ?? "dropped"} pack (${item.value ?? 0})`;
  return `Pick up ${itemName(item.itemId)}`;
}
