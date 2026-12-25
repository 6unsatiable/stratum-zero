import {
  CELL_SIZE, Cell, ITEMS, invRemove, isLootId, packAdd, packAddSlot, packBankLoot, TICK_MS, LOOT_IDS, LOOT_WEIGHTS, CLATTER_RADIUS, FRAGILE_CHIP, hasVerb, lootVerbs, bfs, entranceCells, floorSeed, mulberry32, resolveCollision, rngInt, rngShuffle, stillConnected, tuningFor,
  type InventorySlot, type Level, type Rng,
} from "@stratum/shared";
import { isSpentBolt } from "./newWeapons";
import type { GameRoom } from "../rooms/GameRoom";
import { cancelChannel } from "./combat";
import { applyInv, invView, packCapFor, slotValue, type Barricade, type Player, type WorldItem } from "../rooms/state";
import { carriedValue } from "../rooms/state";
import { accounts } from "../accounts/service";

export const BARRICADE_HP = 56;
export const PICKUP_RANGE = 2.2;
/** Dropper can't re-grab their own drop for this long (ms); teammates can pick it up immediately. */
export const DROP_PICKUP_COOLDOWN_MS = 1500;
const DROP_RATE_MS = 300;
const DROP_REACH = 1.0;
/** Max live player-dropped items per room; the oldest are recycled so drop spam can't bloat snapshots. */
const MAX_DROPPED = 64;
const MAX_DROPPED_PER_PLAYER = 20;

/** [itemId, weight, [minCount, maxCount], minFloor] */
const TOOL_WEIGHTS: Array<[string, number, [number, number], number]> = [
  // itemId, weight, [minCount, maxCount]  (count = stack size, or rounds for guns)
  ["road_flare", 20, [1, 2], 1],
  ["rx_pills", 16, [1, 1], 1],
  ["med_kit", 16, [1, 1], 1],
  ["flare_gun", 9, [2, 3], 1],
  ["rivet_gun", 7, [4, 6], 1],
  ["rusty_revolver", 4, [3, 4], 1],
  ["shovel", 8, [1, 1], 1],
  ["noise_maker", 9, [1, 2], 1],
  ["battery", 8, [1, 1], 1],
  ["smoke_flare", 7, [1, 2], 2],
  ["gas_mask", 6, [30, 60], 2],
  ["chalk_ward", 7, [1, 1], 3],
  ["sledgehammer", 3, [1, 1], 3],
  ["blast_charge", 3, [1, 2], 4],
  ["pipe_wrench", 6, [1, 1], 1],
  ["nail_gun", 5, [5, 8], 2],
  ["rebar_crossbow", 4, [3, 5], 3],
  ["dynamite", 4, [1, 2], 4],
  ["arc_prod", 3, [3, 5], 6],
];

export interface FloorContent { items: WorldItem[]; barricades: Barricade[] }

function weightedPick<T>(rng: Rng, entries: Array<[T, number]>): T {
  let total = 0;
  for (const [, w] of entries) total += w;
  let r = rng() * total;
  for (const [v, w] of entries) { r -= w; if (r <= 0) return v; }
  return entries[entries.length - 1]![0];
}

function placeBarricades(level: Level, rng: Rng, floor: number): Barricade[] {
  const doorRooms = new Set(level.features?.doorRooms ?? []);
  // a barricade needs a pickaxe: never wall off a room that holds a key, fuse or the breaker panel (the run could soft-lock)
  const f = level.features;
  const required: Array<[number, number]> = [...(f?.keys ?? []).map((k) => [k.cx, k.cy] as [number, number]), ...(f?.fuses ?? []).map((k) => [k.cx, k.cy] as [number, number])];
  if (f?.panel) required.push([f.panel.cx, f.panel.cy]);
  const holdsRequired = (r: Level["rooms"][number]) => required.some(([x, y]) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  const lootRooms = level.rooms.map((r, i) => ({ r, i })).filter((q) => q.r.kind === "loot" && !doorRooms.has(q.i) && !holdsRequired(q.r));
  const want = floor >= 3 ? 2 : 1;
  // locked doors are already sealing their rooms: start from that state so connectivity checks stay honest
  const blockedCells = new Set<number>((level.features?.doors ?? []).map((d) => d.cy * level.w + d.cx));
  const sealed = [...doorRooms].map((i) => level.rooms[i]!);
  const sealedBarricades: typeof sealed = [];
  const out: Barricade[] = [];
  // barricade planks must never be stacked in the elevator shaft (exit) or the spawn room
  const exitSpawnRooms = level.rooms.filter((r) => r.kind === "exit" || r.kind === "spawn");
  const inExitOrSpawn = (x: number, y: number) =>
    // 2-cell margin: planks right at the lift edge read as stacked in the shaft
    exitSpawnRooms.some((r) => x >= r.x - 2 && x < r.x + r.w + 2 && y >= r.y - 2 && y < r.y + r.h + 2);
  for (const { r, i } of rngShuffle(rng, lootRooms)) {
    if (sealedBarricades.length >= want) break;
    const cells = entranceCells(level, r).filter(([x, y]) => !blockedCells.has(y * level.w + x));
    if (cells.length === 0) continue;
    // dropping any entrance cell would change which cells are needed to seal the room: skip it instead
    const safeCells = cells.filter(([x, y]) => !inExitOrSpawn(x, y));
    if (safeCells.length === 0 || safeCells.length !== cells.length) continue;
    const trial = new Set(blockedCells);
    for (const [x, y] of safeCells) trial.add(y * level.w + x);
    if (!stillConnected(level, trial, [...sealed, r])) continue;
    sealed.push(r); sealedBarricades.push(r);
    for (const [x, y] of safeCells) {
      blockedCells.add(y * level.w + x);
      out.push({ id: `b${y * level.w + x}`, cx: x, cy: y, hp: BARRICADE_HP, roomIndex: i });
    }
  }
  return out;
}

/** Deterministically populate a floor with loot, tool pickups and barricaded rooms. */
export function populateFloor(level: Level, runSeed: number, floor: number, tuningOverride?: ReturnType<typeof tuningFor>): FloorContent {
  const rng = mulberry32((floorSeed(runSeed, floor) ^ 0x5bd1e995) >>> 0);
  const items: WorldItem[] = [];
  let n = 0;
  const nid = (p: string) => `${p}${floor}_${n++}`;
  const barricades = placeBarricades(level, rng, floor);
  const sealedRooms = new Set([...barricades.map((b) => b.roomIndex), ...(level.features?.doorRooms ?? [])]);
  const tuning = tuningOverride ?? tuningFor(floor);

  const lootEntries: Array<[string, number]> = LOOT_IDS.map((id) => [
    id, (LOOT_WEIGHTS[id] ?? 1) * (id === "scrap_copper" ? 1 : 1 + 0.08 * (floor - 1)),
  ]);

  level.rooms.forEach((r, ri) => {
    if (r.kind !== "loot") return;
    const count = rngInt(rng, 1, 3) + (sealedRooms.has(ri) ? 2 : 0);
    for (let k = 0; k < count; k++) {
      let id = weightedPick(rng, lootEntries);
      if (sealedRooms.has(ri) && k === 0 && rng() < 0.5) id = rng() < 0.5 ? "survey_compass" : "mine_log";
      const cx = r.x + rngInt(rng, 0, r.w - 1), cy = r.y + rngInt(rng, 0, r.h - 1);
      let [ix, iz] = resolveCollision(level, (cx + 0.2 + rng() * 0.6) * CELL_SIZE, (cy + 0.2 + rng() * 0.6) * CELL_SIZE, 0.35);
      // second pass from slightly closer to cell center if nudged against a wall-hugged prop
      [ix, iz] = resolveCollision(level, ix, iz, 0.35);
      items.push({
        id: nid("l"), itemId: id, kind: "loot", value: Math.round((ITEMS[id]!.value ?? 0) * tuning.lootMult),
        x: ix, y: 0.35, z: iz,
      });
    }
  });

  // tools/loot never spawn inside a doorway, barricade or cracked wall (they would be buried in a solid-looking blocker)
  const blockedCell = new Set<number>([...barricades.map((b) => b.cy * level.w + b.cx), ...(level.features?.doors ?? []).map((d) => d.cy * level.w + d.cx), ...(level.features?.secrets ?? []).map((s) => s.cy * level.w + s.cx)]);
  const placeTool = (cx: number, cy: number) => {
    if (blockedCell.has(cy * level.w + cx)) return;
    const [itemId, , [lo, hi]] = weightedPick(rng, TOOL_WEIGHTS.filter((t) => t[3] <= floor).map((t) => [t, t[1]] as [typeof t, number]));
    const [ix, iz] = resolveCollision(level, (cx + 0.3 + rng() * 0.4) * CELL_SIZE, (cy + 0.3 + rng() * 0.4) * CELL_SIZE, 0.28);
    items.push({
      id: nid("t"), itemId, kind: "tool", count: rngInt(rng, lo, hi),
      x: ix, y: 0.35, z: iz,
    });
  };
  for (const r of level.rooms) if (r.kind === "alcove" && rng() < 0.55) placeTool(r.x, r.y + rngInt(rng, 0, r.h - 1));

  // Scatter a few extra tools in corridors, away from spawn.
  const dist = bfs(level, level.spawn.x, level.spawn.y);
  const corridor: Array<[number, number]> = [];
  for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
    const i = y * level.w + x;
    if (level.cells[i] === Cell.Floor && dist[i]! >= 4 && !blockedCell.has(i)) corridor.push([x, y]);
  }
  rngShuffle(rng, corridor);
  const extra = rngInt(rng, 1, 2);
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

/** True when `p` already carries any melee weapon (hotbar or pack); used by the `one_pick` mutator. */
export function hasMeleeWeapon(p: Pick<Player, "hotbar" | "pack">): boolean {
  return p.hotbar.some((s) => !!s.itemId && ITEMS[s.itemId]?.category === "melee") || p.pack.some((s) => !!s.itemId && ITEMS[s.itemId]?.category === "melee");
}

/** Attempt to pick up a world item. Returns true if the item was fully taken (removed from the world). */
export function tryPickup(room: GameRoom, p: Player, item: WorldItem): boolean {
  const cap = packCapFor(p, room.mutatorFlags?.packCapDelta ?? 0);
  if (item.kind === "loot") {
    const want = Math.max(1, item.count ?? 1);
    const total = item.value ?? (ITEMS[item.itemId]?.value ?? 0) * want;
    const r = packAdd(p.pack, cap, item.itemId, want, total);
    if (r.added <= 0) { room.notice(p, "Pack full"); return false; }
    room.fx(p, "pickup", [item.x, item.y, item.z], r.value, itemName(item.itemId));
    if (r.added >= want) { room.items.delete(item.id); return true; }
    // a dropped stack that only partly fits: what did not fit stays on the floor (value and count both shrink, nothing is lost)
    item.count = want - r.added; item.value = total - r.value;
    room.notice(p, "Pack full, some left on the ground");
    return false;
  }
  if (item.id.startsWith("obj")) return room.objectives.collect(p, item);
  if (item.kind === "note") return room.midrun.readNote(p, item);
  if (item.kind === "key" || item.kind === "fuse") {
    if (room.world.pickupQuest(p, item)) { room.items.delete(item.id); return true; }
    return false;
  }
  if (item.kind === "tool") {
    if (isSpentBolt(room, item.id) && !p.hotbar.some((sl) => sl.itemId === item.itemId)) { room.notice(p, "A crossbow bolt. You have no crossbow."); return false; }
    if (room.mutatorFlags?.singleMelee && ITEMS[item.itemId]?.category === "melee" && hasMeleeWeapon(p)) { room.notice(p, "One melee weapon per run."); return false; }
    const want = item.count ?? 1;
    const had = p.hotbar.some((sl) => sl.itemId === item.itemId);
    const added = addToHotbar(p, item.itemId, want);
    // an empty gun (0 rounds) dropped by its owner is still a gun: placing it counts as a successful pickup
    if (added <= 0 && want <= 0 && !had && p.hotbar.some((sl) => sl.itemId === item.itemId)) {
      room.fx(p, "pickup", [item.x, item.y, item.z], 0, itemName(item.itemId));
      room.items.delete(item.id);
      return true;
    }
    if (added <= 0 && (!had || !!ITEMS[item.itemId]?.maxStack)) {
      // no hotbar room: a tool can ride in the pack (move it onto the toolbar from the inventory screen), so a dropped tool is never stranded
      const rest = packAddSlot(p.pack, cap, { itemId: item.itemId, count: want });
      if (!rest) { room.fx(p, "pickup", [item.x, item.y, item.z], want, itemName(item.itemId)); room.items.delete(item.id); return true; }
      if (rest.count < want) { item.count = rest.count; room.fx(p, "pickup", [item.x, item.y, item.z], want - rest.count, itemName(item.itemId)); room.notice(p, "Pack full, some left on the ground"); return false; }
    }
    if (added <= 0) { room.notice(p, "Can't carry more " + itemName(item.itemId)); return false; }
    room.fx(p, "pickup", [item.x, item.y, item.z], added, itemName(item.itemId));
    if (added >= want || ITEMS[item.itemId]?.category === "ranged") { room.items.delete(item.id); return true; }
    item.count = want - added;
    return false;
  }
  if (item.kind === "crate") {
    const left: InventorySlot[] = [];
    let taken = 0;
    for (const s of item.contents ?? []) {
      if (room.mutatorFlags?.singleMelee && ITEMS[s.itemId]?.category === "melee" && hasMeleeWeapon(p)) { left.push(s); continue; }
      const rest = packAddSlot(p.pack, cap, s);
      if (!rest) taken += s.count; else { if (rest.count < s.count) taken += s.count - rest.count; left.push(rest); }
    }
    if (taken === 0) { room.notice(p, "Pack full"); return false; }
    room.fx(p, "pickup", [item.x, item.y, item.z], taken, "Recovered loot");
    if (left.length === 0) {
      room.items.delete(item.id);
      if (item.echoOf) { const o = room.players.get(item.echoOf.playerId); if (o) accounts().claimEcho(o, item.echoOf.echoId); room.broadcastNotice(`${item.ownerHint ?? "A miner"}'s echo is at rest.`); }
      return true;
    }
    item.contents = left;
    item.value = left.reduce((a, s) => a + slotValue(s), 0);
    room.notice(p, "Pack full, crate still holds loot");
    return false;
  }
  return false;
}

/** Death drops the unbanked backpack as a physical crate. */
export function dropCrate(room: GameRoom, p: Player): void {
  if (p.pack.length === 0) return;
  const contents = p.pack.filter((s) => s.itemId && s.count > 0);
  p.pack = [];
  if (!contents.length) return;
  const crate: WorldItem = {
    id: room.nextId("c"), itemId: "crate", kind: "crate", x: p.x, y: 0.3, z: p.z,
    contents, value: contents.reduce((a, s) => a + slotValue(s), 0), ownerHint: p.name,
  };
  room.items.set(crate.id, crate);
}

/**
 * Last Stand cost (J): spill `frac` (0..1) of unbanked carried loot value into a recoverable crate at (p.x, p.z).
 * Tools in pack stay with the player. Total value is strictly conserved (crateValue + remainingCarried === before).
 */
export function dropLootFracCrate(room: GameRoom, p: Player, frac: number): number {
  const f = Math.max(0, Math.min(1, frac));
  if (f <= 0 || p.pack.length === 0) return 0;
  const totalBefore = carriedValue(p);
  if (totalBefore <= 0) return 0;
  const targetDrop = Math.round(totalBefore * f);
  if (targetDrop <= 0) return 0;

  const dropped: typeof p.pack = [];
  const kept: typeof p.pack = [];
  let droppedVal = 0;

  for (const s of p.pack) {
    const isLoot = !!(s.itemId && s.count > 0 && isLootId(s.itemId));
    if (!isLoot || droppedVal >= targetDrop) {
      kept.push(s);
      continue;
    }
    const sv = slotValue(s);
    const need = targetDrop - droppedVal;
    if (sv <= need) {
      dropped.push({ ...s });
      droppedVal += sv;
    } else if (s.count > 1) {
      const unitVal = sv / s.count;
      const takeCount = Math.max(1, Math.min(s.count - 1, Math.round(need / unitVal)));
      const takeVal = Math.round(unitVal * takeCount);
      dropped.push({ itemId: s.itemId, count: takeCount, value: takeVal });
      kept.push({ itemId: s.itemId, count: s.count - takeCount, value: sv - takeVal });
      droppedVal += takeVal;
    } else {
      // Single indivisible high-value slot: split its dollar value cleanly (no duplication)
      const takeVal = Math.max(1, Math.min(sv - 1, need));
      dropped.push({ itemId: s.itemId, count: 1, value: takeVal });
      kept.push({ itemId: s.itemId, count: 1, value: sv - takeVal });
      droppedVal += takeVal;
    }
  }

  if (dropped.length === 0 || droppedVal <= 0) return 0;
  p.pack = kept;
  const crate: WorldItem = {
    id: room.nextId("c"), itemId: "crate", kind: "crate", x: p.x, y: 0.3, z: p.z,
    contents: dropped, value: droppedVal, ownerHint: p.name,
  };
  room.items.set(crate.id, crate);
  return droppedVal;
}

/** A hit cracks fragile loot: each fragile slot loses a slice of its value (never all of it). Returns the ids that cracked. */
export function crackFragile(pack: InventorySlot[]): string[] {
  const cracked: string[] = [];
  for (const s of pack) {
    if (s.count <= 0 || !hasVerb(s.itemId, "fragile")) continue;
    const v = slotValue(s), next = Math.max(1, Math.round(v * (1 - FRAGILE_CHIP)));
    if (next >= v) continue;
    s.value = next;
    cracked.push(s.itemId);
  }
  return cracked;
}

/** Bank carried loot: returns value added to p.banked. */
export function bankCarried(p: Player, multiplier: number): number {
  const v = Math.round(packBankLoot(p.pack) * multiplier); // loot only: tools stored in the pack stay with the player
  p.banked += v;
  return v;
}

/** Final payout on extract: banked plus carried * multiplier. */
export function extractPayout(p: Player, multiplier: number): number {
  return p.banked + Math.round(carriedValue(p) * multiplier);
}

export function promptForItem(item: WorldItem, aloneAs?: string): string {
  if (item.label) return item.label;
  if (item.kind === "loot") {
    const verbs = lootVerbs(item.itemId);
    return `Take ${itemName(item.itemId)} (${item.value})${verbs.length ? ` · ${verbs.join(", ")}` : ""}`;
  }
  if (item.kind === "key" || item.kind === "fuse") return `Take ${itemName(item.itemId)}`;
  if (item.kind === "note") return "Read the note";
  if (item.kind === "crate" && item.echoOf) return `Recover ${item.ownerHint ?? "an echo"} (${item.value ?? 0})`;
  if (item.kind === "crate") {
    // alone, your own name reads as a second miner
    return `Recover ${aloneAs !== undefined && item.ownerHint === aloneAs ? "your" : item.ownerHint ?? "dropped"} pack (${item.value ?? 0})`;
  }
  return `Pick up ${itemName(item.itemId)}`;
}

/** True while `p` is still locked out of re-grabbing their own drop. */
export function pickupLocked(room: GameRoom, p: Player, it: WorldItem): boolean {
  return it.droppedBy === p.id && (it.noPickupUntil ?? 0) > room.tick;
}

/**
 * Server-authoritative drop. Moves one hotbar slot (whole stack) or one pack item out of the player's inventory and into
 * the world as an ordinary item with a server-owned id, so item delta sync, pickup, weight and bank/extract accounting
 * all keep working unchanged: pack loot leaves `carriedValue` the moment it is dropped. `count` drops part of a stack
 * (default: the whole slot); a dropped loot stack lands as ONE world item carrying its count and exact share of the value.
 */
export function dropItem(room: GameRoom, p: Player, slot: number, from: "hotbar" | "pack", count?: number): boolean {
  if (p.state !== "alive") return false;
  if (room.tick < p.nextDropTick) return false;
  if (!Number.isInteger(slot) || slot < 0) return false;
  const list = from === "pack" ? p.pack : p.hotbar;
  if (slot >= (from === "pack" ? list.length : p.hotbar.length)) { room.notice(p, "Nothing to drop"); return false; }
  const s = list[slot];
  if (!s || !s.itemId || !ITEMS[s.itemId]) { room.notice(p, "Nothing to drop"); return false; }
  const view = invView(p);
  const taken = invRemove(view, { z: from, i: slot }, count);
  if (typeof taken === "string") { room.notice(p, taken); return false; }
  applyInv(p, view);
  p.nextDropTick = room.tick + Math.max(1, Math.ceil(DROP_RATE_MS / TICK_MS));

  // don't let the item land inside a wall: clamp the toss to the first solid cell ahead
  const dx = -Math.sin(p.yaw), dz = -Math.cos(p.yaw);
  const reach = Math.max(0, Math.min(DROP_REACH, room.rayDistance(p.x, p.z, dx, dz, DROP_REACH, false) - 0.25));
  const x = p.x + dx * reach, z = p.z + dz * reach;
  const common = { x, y: 0.35, z, droppedBy: p.id, noPickupUntil: room.tick + Math.ceil(DROP_PICKUP_COOLDOWN_MS / TICK_MS) };
  let it: WorldItem;
  if (isLootId(taken.itemId)) it = { id: room.nextId("d"), itemId: taken.itemId, kind: "loot", value: slotValue(taken), ...(taken.count > 1 ? { count: taken.count } : {}), ...common };
  else it = { id: room.nextId("d"), itemId: taken.itemId, kind: "tool", count: taken.count, ...common };
  if (from === "hotbar" && p.channel?.kind === "medkit" && p.channel.itemSlot === slot) cancelChannel(room, p, "Interrupted");
  room.items.set(it.id, it);
  // a player recycles their OWN oldest drops first, so spamming drops cannot erase a teammate's dropped loot
  let mine = 0;
  for (const w of room.items.values()) if (w.droppedBy === p.id) mine++;
  if (mine > MAX_DROPPED_PER_PLAYER) {
    for (const w of room.items.values()) {
      if (w.droppedBy !== p.id || w.id === it.id) continue;
      room.items.delete(w.id);
      if (--mine <= MAX_DROPPED_PER_PLAYER) break;
    }
  }
  // recycle the oldest dropped items beyond the cap
  let dropped = 0;
  for (const w of room.items.values()) if (w.droppedBy) dropped++;
  if (dropped > MAX_DROPPED) {
    for (const w of room.items.values()) {
      if (!w.droppedBy || w.id === it.id) continue;
      room.items.delete(w.id);
      if (--dropped <= MAX_DROPPED) break;
    }
  }
  room.fxAll("drop", [round2(x), 0.35, round2(z)], 0, s.itemId);
  if (hasVerb(taken.itemId, "loud")) room.emitNoise(x, z, CLATTER_RADIUS, p.id, "decoy"); // thrown scrap is a lure
  room.notice(p, `Dropped ${itemName(s.itemId)}`);
  return true;
}
const round2 = (n: number) => Math.round(n * 100) / 100;
