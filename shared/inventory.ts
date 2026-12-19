import { ITEMS } from "./items";
import type { InventorySlot } from "./types";

/**
 * Pack + hotbar rules, shared by the server (authoritative) and the client (UI hints only).
 *
 * CAPACITY: the pack holds `cap` SLOTS (not items). Identical loot (raw ore, gem geodes, quartz, scrap) shares one slot up to
 * `stackMax(itemId)`; relics and cursed idols never stack. Tools can sit in the pack too (stackable ones stack up to their
 * hotbar maxStack) but must be on the hotbar to be used; loot can never go on the hotbar.
 *
 * VALUE: a pack loot slot's `value` is the TOTAL cash value of all `count` units in it (floor multiplier baked in at pickup).
 * Moving a part of a stack carries `share(total, count, k)` of that value and the remainder stays, so splitting, merging,
 * dropping and selling can never create or lose cash (the last unit always takes the exact remainder).
 */
export type InvZone = "hotbar" | "pack";
export interface InvPos { z: InvZone; i: number }
export interface InvState { hotbar: InventorySlot[]; pack: InventorySlot[]; cap: number }

export const isLootId = (id: string): boolean => ITEMS[id]?.category === "loot";
/** Tools, healing, grounding gear and weapons may sit on the hotbar. Loot and quest items never. */
export const canHotbar = (id: string): boolean => { const c = ITEMS[id]?.category; return !!c && c !== "loot" && c !== "quest"; };
export const canPack = (id: string): boolean => { const c = ITEMS[id]?.category; return !!c && c !== "quest"; };
/** How many units share one slot. 1 = never merges (weapons carry rounds, the gas mask carries filter seconds, relics are unique). */
export function stackMax(id: string): number {
  const d = ITEMS[id];
  if (!d || d.category === "quest" || d.category === "ranged" || d.passive) return 1;
  return Math.max(1, d.maxStack ?? 1);
}
export const isStackable = (id: string): boolean => stackMax(id) > 1;

/** Cash value of a whole slot (loot only). A slot without an explicit value falls back to the item's base value per unit. */
export const slotValue = (s: InventorySlot): number => s.value ?? (ITEMS[s.itemId]?.value ?? 0) * Math.max(1, s.count);
/** Value carried by `k` of the `count` units of a slot worth `total`; the last unit takes the exact remainder. */
export const share = (total: number, count: number, k: number): number => (k >= count ? total : Math.max(0, Math.min(total, Math.round((total * k) / count))));

const clone = (s: InventorySlot): InventorySlot => (s.value === undefined ? { itemId: s.itemId, count: s.count } : { itemId: s.itemId, count: s.count, value: s.value });
/** A slot with an item id but 0 rounds is still a gun (an empty revolver can be dropped, moved and picked up), so only the id decides. */
const empty = (s: InventorySlot | undefined): boolean => !s || !s.itemId;
export const EMPTY: InventorySlot = Object.freeze({ itemId: "", count: 0 }) as InventorySlot;

/** Remove `k` units from a slot (mutates), returning the part taken. Loot slots split their value by `share`. */
function takePart(s: InventorySlot, k: number): InventorySlot {
  const loot = isLootId(s.itemId);
  const out: InventorySlot = { itemId: s.itemId, count: k };
  if (loot) { const total = slotValue(s), v = share(total, s.count, k); out.value = v; s.value = total - v; }
  s.count -= k;
  return out;
}
/** Add a part onto an existing slot of the same item (mutates). */
function addPart(s: InventorySlot, part: InventorySlot): void {
  if (isLootId(s.itemId)) s.value = slotValue(s) + slotValue(part);
  s.count += part.count;
}

/**
 * Add `count` units of an item (worth `value` in total, loot only) to a pack: top up existing stacks first, then open new
 * slots while `cap` allows. Returns the units added and the value that went in; the caller keeps the rest.
 */
export function packAdd(pack: InventorySlot[], cap: number, itemId: string, count: number, value?: number): { added: number; value: number } {
  if (!canPack(itemId) || !(count > 0)) return { added: 0, value: 0 };
  const loot = isLootId(itemId);
  const max = stackMax(itemId);
  let left = Math.floor(count);
  let vLeft = loot ? (value ?? (ITEMS[itemId]?.value ?? 0) * left) : 0;
  const v0 = vLeft, n0 = left;
  if (max > 1) {
    for (const s of pack) {
      if (left <= 0) break;
      if (s.itemId !== itemId || s.count >= max) continue;
      const k = Math.min(max - s.count, left), v = loot ? share(vLeft, left, k) : 0;
      addPart(s, loot ? { itemId, count: k, value: v } : { itemId, count: k });
      left -= k; vLeft -= v;
    }
  }
  while (left > 0 && pack.length < cap) {
    const k = max > 1 ? Math.min(max, left) : loot ? 1 : left, v = loot ? share(vLeft, left, k) : 0; // unstackable loot (relics): one slot per unit; a gun / mask slot's count is its payload (rounds / seconds)
    pack.push(loot ? { itemId, count: k, value: v } : { itemId, count: k });
    left -= k; vLeft -= v;
  }
  return { added: n0 - left, value: v0 - vLeft };
}

/** Add a whole slot (crate contents, saved runs). Returns the part that did not fit (null when everything went in). */
export function packAddSlot(pack: InventorySlot[], cap: number, s: InventorySlot): InventorySlot | null {
  if (s.count <= 0) { if (!s.itemId || !canPack(s.itemId)) return null; if (pack.length >= cap) return clone(s); pack.push(clone(s)); return null; } // an empty gun is still a gun
  const r = packAdd(pack, cap, s.itemId, s.count, isLootId(s.itemId) ? slotValue(s) : undefined);
  if (r.added >= s.count) return null;
  const rest = clone(s);
  rest.count = s.count - r.added;
  if (isLootId(s.itemId)) rest.value = slotValue(s) - r.value;
  return rest;
}

/** Remove up to `n` units of an item (newest slots first). Returns units taken and the loot value that left with them. */
export function packTake(pack: InventorySlot[], itemId: string, n: number): { taken: number; value: number } {
  let need = Math.floor(n), taken = 0, value = 0;
  for (let i = pack.length - 1; i >= 0 && need > 0; i--) {
    const s = pack[i]!;
    if (s.itemId !== itemId) continue;
    const k = Math.min(need, s.count), part = takePart(s, k);
    taken += k; need -= k; value += part.value ?? 0;
    if (s.count <= 0) pack.splice(i, 1);
  }
  return { taken, value };
}

/** Remove `n` units from the slot at `i` (clamped to what it holds). Returns the value that left with them. */
export function packTakeAt(pack: InventorySlot[], i: number, n: number): number {
  const s = pack[i];
  if (!s) return 0;
  const part = takePart(s, Math.max(0, Math.min(Math.floor(n), s.count)));
  if (s.count <= 0) pack.splice(i, 1);
  return part.value ?? 0;
}

export const packUnits = (pack: readonly InventorySlot[], itemId: string): number => { let n = 0; for (const s of pack) if (s.itemId === itemId) n += s.count; return n; };
export const packHasLoot = (pack: readonly InventorySlot[]): boolean => pack.some((s) => s.itemId && s.count > 0 && isLootId(s.itemId));
/** Total cash value of every loot slot in a pack. */
export function packValue(pack: readonly InventorySlot[]): number { let v = 0; for (const s of pack) if (isLootId(s.itemId)) v += slotValue(s); return v; }
/** Remove every loot unit from a pack (banking) and return their total value. Tools and gear stay. */
export function packBankLoot(pack: InventorySlot[]): number {
  let v = 0;
  for (let i = pack.length - 1; i >= 0; i--) if (isLootId(pack[i]!.itemId)) { v += slotValue(pack[i]!); pack.splice(i, 1); }
  return v;
}

function hotbarProblem(hot: readonly InventorySlot[]): string | null {
  const seen = new Set<string>();
  for (const s of hot) {
    if (empty(s)) continue;
    if (!canHotbar(s.itemId)) return "Only tools fit on the toolbar";
    if (seen.has(s.itemId)) return "Already on the toolbar";
    seen.add(s.itemId);
  }
  return null;
}

/**
 * Move `count` (default: all) units from one slot to another, merging, swapping or filling an empty slot. Returns null on
 * success or a short reason. On any failure the inventory is untouched. A pack index >= pack.length means "an empty slot".
 * `expect` (the itemId the client saw in the source slot) turns a stale or replayed request into a harmless no-op.
 */
export function invMove(inv: InvState, from: InvPos, to: InvPos, count?: number, expect?: string): string | null {
  const hot = inv.hotbar.map(clone), pack = inv.pack.map(clone);
  const list = (z: InvZone) => (z === "hotbar" ? hot : pack);
  if ((from.z !== "hotbar" && from.z !== "pack") || (to.z !== "hotbar" && to.z !== "pack")) return "Bad slot";
  if (!Number.isInteger(from.i) || !Number.isInteger(to.i) || from.i < 0 || to.i < 0) return "Bad slot";
  if (from.i >= list(from.z).length) return "Nothing there";
  if (to.z === "hotbar" ? to.i >= hot.length : to.i >= Math.max(inv.cap, pack.length)) return "Bad slot";
  if (from.z === to.z && from.i === to.i) return "Same slot";
  const src = list(from.z)[from.i]!;
  if (empty(src) || !ITEMS[src.itemId] || !canPack(src.itemId)) return "Nothing there";
  if (expect !== undefined && expect !== src.itemId) return "Changed";
  const n = count ?? src.count;
  if (!Number.isInteger(n) || n < 0 || n > src.count || (n === 0 && src.count !== 0)) return "Bad count";
  const whole = n === src.count;
  const id = src.itemId, max = stackMax(id);
  if (!whole && max < 2) return "Can't split that";
  if (to.z === "hotbar" && !canHotbar(id)) return "Only tools fit on the toolbar";

  const dst = to.z === "hotbar" ? hot[to.i] : to.i < pack.length ? pack[to.i] : undefined;
  const clearSrc = () => { if (from.z === "hotbar") hot[from.i] = { itemId: "", count: 0 }; else pack.splice(from.i, 1); };

  if (dst && !empty(dst) && dst.itemId === id && max > 1) {
    const room = max - dst.count;
    if (room <= 0) return "Stack full";
    const part = takePart(src, Math.min(n, room));
    addPart(dst, part);
    if (src.count <= 0) clearSrc();
  } else if (!dst || empty(dst)) {
    if (to.z === "pack") {
      if (from.z === "pack" && whole) { const s = pack.splice(from.i, 1)[0]!; pack.push(s); }
      else {
        if (pack.length >= inv.cap) return "Pack full";
        const part = takePart(src, n);
        pack.push(part);
        if (src.count <= 0) clearSrc();
      }
    } else {
      const part = takePart(src, n);
      hot[to.i] = part;
      if (src.count <= 0) clearSrc();
    }
  } else {
    // occupied by something else (or an unmergeable twin): whole-slot swap only
    if (!whole) return "Slot occupied";
    if (from.z === "hotbar" && !canHotbar(dst.itemId)) return "Only tools fit on the toolbar";
    const a = clone(src), b = clone(dst);
    if (from.z === "hotbar") hot[from.i] = b; else pack[from.i] = b;
    if (to.z === "hotbar") hot[to.i] = a; else pack[to.i] = a;
  }
  const bad = hotbarProblem(hot);
  if (bad) return bad;
  const live = pack.filter((s) => !empty(s));
  if (live.length > Math.max(inv.cap, inv.pack.length)) return "Pack full";
  inv.hotbar = hot; inv.pack = live;
  return null;
}

/** Split `count` (default half, rounded down) off a stack into a NEW pack slot. A hotbar stack splits into the pack. */
export function invSplit(inv: InvState, from: InvPos, count?: number, expect?: string): string | null {
  if (!from || (from.z !== "hotbar" && from.z !== "pack") || !Number.isInteger(from.i) || from.i < 0) return "Bad slot";
  const s = (from.z === "hotbar" ? inv.hotbar : inv.pack)[from.i];
  if (empty(s) || !s) return "Nothing there";
  if (stackMax(s.itemId) < 2 || s.count < 2) return "Can't split that";
  const k = count ?? Math.floor(s.count / 2);
  if (!Number.isInteger(k) || k < 1 || k >= s.count) return "Bad count";
  if (inv.pack.length >= inv.cap) return "Pack full";
  return invMove(inv, from, { z: "pack", i: inv.pack.length }, k, expect);
}

const GROUP: Record<string, number> = { ranged: 2, melee: 3, healing: 4, grounding: 5, utility: 6 };
function groupOf(id: string): number {
  if (isLootId(id)) return isStackable(id) ? 0 : 1; // ores / gems / minerals together, then relics
  return GROUP[ITEMS[id]?.category ?? ""] ?? 7;
}
/** Organise the pack: merge identical stacks (full stacks first), group by type (ores together), most valuable first. Idempotent; never changes any total. */
export function invSort(inv: InvState): string | null {
  const byId = new Map<string, InventorySlot[]>();
  const out: InventorySlot[] = [];
  for (const s of inv.pack) {
    if (empty(s) || !canPack(s.itemId)) continue;
    if (stackMax(s.itemId) < 2) { out.push(clone(s)); continue; }
    const l = byId.get(s.itemId) ?? []; l.push(s); byId.set(s.itemId, l);
  }
  for (const [id, slots] of byId) {
    const max = stackMax(id), loot = isLootId(id);
    let left = 0, vLeft = 0;
    for (const s of slots) { left += s.count; if (loot) vLeft += slotValue(s); }
    while (left > 0) {
      const k = Math.min(max, left), v = loot ? share(vLeft, left, k) : 0;
      out.push(loot ? { itemId: id, count: k, value: v } : { itemId: id, count: k });
      left -= k; vLeft -= v;
    }
  }
  const rank = (s: InventorySlot) => groupOf(s.itemId);
  const base = (s: InventorySlot) => ITEMS[s.itemId]?.value ?? 0;
  // Array.prototype.sort is stable: equal keys keep the merge order above (full stacks first)
  out.sort((a, b) => rank(a) - rank(b) || base(b) - base(a) || (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0) || b.count - a.count || slotValue(b) - slotValue(a));
  inv.pack = out;
  return null;
}

/** Take `count` (default all) of a slot out of an inventory entirely, for dropping. Returns the part removed or an error. */
export function invRemove(inv: InvState, from: InvPos, count?: number, expect?: string): InventorySlot | string {
  if (!from || (from.z !== "hotbar" && from.z !== "pack") || !Number.isInteger(from.i) || from.i < 0) return "Bad slot";
  const list = (from.z === "hotbar" ? inv.hotbar : inv.pack).map(clone);
  const s = list[from.i];
  if (!s || empty(s) || !ITEMS[s.itemId]) return "Nothing there";
  if (expect !== undefined && expect !== s.itemId) return "Changed";
  const n = count ?? s.count;
  if (!Number.isInteger(n) || n < 0 || n > s.count || (n === 0 && s.count !== 0)) return "Bad count";
  if (n < s.count && stackMax(s.itemId) < 2) return "Can't split that";
  const part = takePart(s, n);
  if (s.count <= 0) { if (from.z === "hotbar") list[from.i] = { itemId: "", count: 0 }; else list.splice(from.i, 1); }
  if (from.z === "hotbar") inv.hotbar = list; else inv.pack = list;
  return part;
}
