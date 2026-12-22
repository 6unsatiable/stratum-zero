import { CELL_SIZE, floorSeed, mulberry32, pickObjective, rngInt, solidAt, type SideObjective } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player, WorldItem } from "../rooms/state";

/** Depth C2: the floor's optional side job. Its items are ordinary world items with ids starting "obj". */
export class Objectives {
  current: SideObjective | null = null;
  progress = 0;
  /** survey pages earned this run, per player id */
  private pages = new Map<string, Set<string>>();

  constructor(private readonly room: GameRoom) {}

  resetRun() { this.current = null; this.progress = 0; this.pages.clear(); }

  /** Call after the floor's level, barricades and doors are loaded. */
  startFloor() {
    const { room } = this;
    this.progress = 0;
    this.current = pickObjective(room.runSeed, room.floor, room.players.size > 1);
    const o = this.current;
    if (!o) return;
    const cells = this.reachableRoomCells();
    if (cells.length < o.target) { this.current = null; return; }
    const rng = mulberry32((floorSeed(room.runSeed, room.floor) ^ 0x3c6ef372) >>> 0);
    for (let i = 0; i < o.target; i++) {
      const [cx, cy] = cells.splice(rngInt(rng, 0, cells.length - 1), 1)[0]!;
      room.items.set(`obj${room.floor}_${i}`, this.makeItem(o, i, (cx + 0.5) * CELL_SIZE, (cy + 0.5) * CELL_SIZE));
    }
  }

  private makeItem(o: SideObjective, i: number, x: number, z: number): WorldItem {
    const id = `obj${this.room.floor}_${i}`;
    if (o.kind === "lost_tool") return { id, itemId: "survey_compass", kind: "tool", x, y: 0.35, z, label: "Recover the lost compass" };
    return { id, itemId: o.kind, kind: "note", x, y: 0.9, z, label: o.kind === "glyph_trio" ? "Trace the chalk glyph" : "Take the rescue note" };
  }

  /** One centre cell per room that can be walked to from spawn without opening anything (spawn room excluded). */
  reachableRoomCells(): Array<[number, number]> {
    const { level, blockFn } = this.room;
    const seen = new Set<number>([level.spawn.y * level.w + level.spawn.x]);
    const queue: Array<[number, number]> = [[level.spawn.x, level.spawn.y]];
    for (let h = 0; h < queue.length; h++) {
      const [x, y] = queue[h]!;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as const) {
        const k = ny * level.w + nx;
        if (seen.has(k) || nx < 0 || ny < 0 || nx >= level.w || ny >= level.h || solidAt(level, nx, ny, blockFn)) continue;
        seen.add(k); queue.push([nx, ny]);
      }
    }
    const out: Array<[number, number]> = [];
    for (const r of level.rooms) {
      const cx = r.x + Math.floor(r.w / 2), cy = r.y + Math.floor(r.h / 2);
      const isSpawn = level.spawn.x >= r.x && level.spawn.x < r.x + r.w && level.spawn.y >= r.y && level.spawn.y < r.y + r.h;
      if (!isSpawn && seen.has(cy * level.w + cx)) out.push([cx, cy]);
    }
    return out;
  }

  message() {
    const o = this.current;
    if (!o) return null;
    const done = this.progress >= o.target;
    return { t: "objective" as const, id: o.id, kind: o.kind, text: o.text, progress: this.progress, target: o.target, done: done || undefined, reward: o.reward };
  }

  /** `item` is an objective item `p` just interacted with. Pays the whole squad once, on the last one. */
  collect(p: Player, item: WorldItem): boolean {
    const { room } = this;
    const o = this.current;
    room.items.delete(item.id);
    if (!o) return true;
    this.progress++;
    room.fx(p, "pickup", [item.x, item.y, item.z], 0, o.kind);
    room.broadcast(this.message()!);
    if (this.progress < o.target) return true;
    for (const q of room.players.values()) {
      if (!q.connected) continue;
      q.banked += o.reward.scrap; // banked, so a wipe keeps it
      room.notice(q, `Side job done: +${o.reward.scrap} salvage`);
      const page = o.reward.page;
      if (!page) continue;
      const have = this.pages.get(q.id) ?? new Set<string>();
      room.send(q, { t: "lore_page", id: page, first: !have.has(page) });
      this.pages.set(q.id, have.add(page));
    }
    return true;
  }
}
