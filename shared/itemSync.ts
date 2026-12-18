import type { ItemDelta, ItemView } from "./protocol";

/** Snapshot ticks between forced full item lists (self-heals any desync). 100 ticks = 5s at 20Hz. */
export const ITEM_FULL_EVERY = 100;

/**
 * Server side: per-viewer item delta encoder. `views` MUST already be that viewer's own filtered list (split reality
 * lives in the filter, so a delta can only ever mention ids the viewer was already allowed to see).
 */
export class ItemDeltaEncoder {
  private prev = new Map<string, string>();
  private lastFullTick = -Infinity;
  private dirty = true;

  /** Force the next encode() to emit a full list (new floor, reconnect, dropped snapshot). */
  invalidate(): void { this.dirty = true; }

  encode(tick: number, views: readonly ItemView[], forceFull = false): { items: ItemView[]; itemsFull?: true; itemsD?: ItemDelta } {
    const sigs = new Map<string, string>();
    for (const v of views) sigs.set(v.id, JSON.stringify(v));
    if (forceFull || this.dirty || tick - this.lastFullTick >= ITEM_FULL_EVERY) {
      this.dirty = false; this.lastFullTick = tick; this.prev = sigs;
      return { items: views.slice(), itemsFull: true };
    }
    const add: ItemView[] = [], upd: ItemView[] = [], del: string[] = [];
    for (const v of views) {
      const p = this.prev.get(v.id);
      if (p === undefined) add.push(v);
      else if (p !== sigs.get(v.id)) upd.push(v);
    }
    for (const id of this.prev.keys()) if (!sigs.has(id)) del.push(id);
    this.prev = sigs;
    if (!add.length && !upd.length && !del.length) return { items: [] };
    const d: ItemDelta = {};
    if (add.length) d.add = add;
    if (upd.length) d.upd = upd;
    if (del.length) d.del = del;
    return { items: [], itemsD: d };
  }
}

/** Client side: rebuilds the full item list from full + delta snapshots. */
export class ItemMirror {
  private map = new Map<string, ItemView>();
  private cache: ItemView[] = [];
  private dirty = true;

  reset(): void { this.map.clear(); this.cache = []; this.dirty = false; }

  apply(m: { items: ItemView[]; itemsFull?: boolean; itemsD?: ItemDelta }): ItemView[] {
    if (m.itemsFull) {
      this.map.clear();
      for (const v of m.items) this.map.set(v.id, v);
      this.dirty = true;
    } else if (m.itemsD) {
      for (const v of m.itemsD.add ?? []) this.map.set(v.id, v);
      for (const v of m.itemsD.upd ?? []) this.map.set(v.id, v);
      for (const id of m.itemsD.del ?? []) this.map.delete(id);
      this.dirty = true;
    }
    if (this.dirty) { this.cache = [...this.map.values()]; this.dirty = false; }
    return this.cache;
  }
}
