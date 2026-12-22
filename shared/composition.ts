// Where a floor gets composed: what stands at the end of a long sightline, which lamps lead on, what waits in a dead end, where
// light falls from above and which ways in are framed. Pure function of the level, so every player sees the same mine.
// Nothing here collides: everything hugs a wall, lies flat or hangs overhead, so routes and pickups are untouched.
import type { Biome } from "./constants";
import { dressClear, mirrorFaceFor, type Face } from "./dressing";
import { entranceCells } from "./features";
import { planFloorStory } from "./floorStory";
import { Cell, bfs, isWalkable, type Level } from "./levelGen";

export interface Composition {
  /** end walls of the longest sightlines: something to walk towards */
  vistas: Face[];
  /** shift lamps left at turns on the way to the lift */
  lanterns: Face[];
  /** the back wall of a dead end */
  nooks: Face[];
  /** junctions where the roof has broken and light falls in */
  shafts: { cx: number; cy: number }[];
  /** framed ways into loot rooms; `side` is the edge of the outside cell that faces the room */
  portals: Face[];
}

/** same order as dressing's sides: north, south, west, east */
const SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;
const MAX = { vistas: 5, lanterns: 7, nooks: 4, shafts: 2 } as const;

export const faceKey = (f: Face): string => `${f.cx},${f.cy},${f.side}`;

const cache = new WeakMap<Level, Map<Biome, Composition>>();

export function planComposition(level: Level, biome: Biome): Composition {
  let byBiome = cache.get(level);
  if (!byBiome) cache.set(level, (byBiome = new Map()));
  let hit = byBiome.get(biome);
  if (!hit) byBiome.set(biome, (hit = compose(level, biome)));
  return hit;
}

function compose(level: Level, biome: Biome): Composition {
  const clear = dressClear(level, biome, planFloorStory(level, biome));
  const mirror = mirrorFaceFor(level);
  const key = (cx: number, cy: number) => cy * level.w + cx;
  const walk = (cx: number, cy: number) => isWalkable(level, cx, cy);
  const free = (cx: number, cy: number) => walk(cx, cy) && !clear.has(key(cx, cy)) && !(mirror && mirror.cx === cx && mirror.cy === cy);
  const far = (a: { cx: number; cy: number }, list: { cx: number; cy: number }[], d: number) =>
    list.every((b) => Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy) >= d);
  /** a fixed shuffle: the same cell always sorts the same way */
  const hash = (cx: number, cy: number) => (Math.imul(cx + 1, 73856093) ^ Math.imul(cy + 1, 19349663) ^ level.seed) >>> 0;
  const cells: { cx: number; cy: number; open: number }[] = [];
  for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
    if (free(cx, cy)) cells.push({ cx, cy, open: SIDES.filter(([dx, dy]) => walk(cx + dx, cy + dy)).length });
  }
  cells.sort((a, b) => hash(a.cx, a.cy) - hash(b.cx, b.cy));
  const used: { cx: number; cy: number }[] = [];

  const nooks: Face[] = [];
  for (const c of cells) {
    if (nooks.length >= MAX.nooks) break;
    if (c.open !== 1 || level.cells[key(c.cx, c.cy)] === Cell.Spawn || !far(c, used, 2)) continue;
    const entry = SIDES.findIndex(([dx, dy]) => walk(c.cx + dx, c.cy + dy));
    const side = entry ^ 1; // the wall facing the way in
    nooks.push({ cx: c.cx, cy: c.cy, side });
    used.push(c);
  }

  // sightlines: walk back from every wall face and count the open cells in front of it
  const views: { f: Face; n: number }[] = [];
  for (const c of cells) for (let side = 0; side < 4; side++) {
    const [dx, dy] = SIDES[side]!;
    if (walk(c.cx + dx, c.cy + dy)) continue;
    let n = 1;
    while (walk(c.cx - dx * n, c.cy - dy * n)) n++;
    if (n >= 3) views.push({ f: { cx: c.cx, cy: c.cy, side }, n });
  }
  views.sort((a, b) => b.n - a.n); // stable: ties keep the hashed cell order
  const vistas: Face[] = [];
  for (const v of views) {
    if (vistas.length >= MAX.vistas) break;
    if (!far(v.f, used, 3)) continue;
    vistas.push(v.f);
    used.push(v.f);
  }

  // lamps where the road to the lift turns, on the wall a walker is facing as they arrive
  const lanterns: Face[] = [];
  const dist = bfs(level, level.spawn.x, level.spawn.y);
  const path = [{ cx: level.exit.x, cy: level.exit.y }];
  for (let cur = path[0]!; dist[key(cur.cx, cur.cy)]! > 0; path.push(cur)) {
    const d = dist[key(cur.cx, cur.cy)]!;
    const [dx, dy] = SIDES.find(([x, y]) => walk(cur.cx + x, cur.cy + y) && dist[key(cur.cx + x, cur.cy + y)] === d - 1)!;
    cur = { cx: cur.cx + dx, cy: cur.cy + dy };
  }
  path.reverse();
  for (let i = 1; i + 1 < path.length && lanterns.length < MAX.lanterns; i++) {
    const p = path[i - 1]!, c = path[i]!, n = path[i + 1]!;
    const dx = c.cx - p.cx, dy = c.cy - p.cy;
    if ((n.cx - c.cx === dx && n.cy - c.cy === dy) || walk(c.cx + dx, c.cy + dy) || !free(c.cx, c.cy) || !far(c, used, 3)) continue;
    lanterns.push({ cx: c.cx, cy: c.cy, side: SIDES.findIndex(([x, y]) => x === dx && y === dy) });
    used.push(c);
  }

  const shafts: { cx: number; cy: number }[] = [];
  for (const min of [3, 2]) for (const c of cells) {
    if (shafts.length >= MAX.shafts) break;
    if (c.open < min || level.cells[key(c.cx, c.cy)] !== Cell.Floor || dist[key(c.cx, c.cy)]! < 4 || !far(c, shafts, 6) || !far(c, used, 2)) continue;
    shafts.push({ cx: c.cx, cy: c.cy });
  }

  // a frame needs rock on both sides of the passage to stand against
  const portals: Face[] = [];
  const doors = new Set((level.features?.doors ?? []).map((d) => key(d.cx, d.cy)));
  for (const room of level.rooms) {
    if (room.kind !== "loot") continue;
    for (const [cx, cy] of entranceCells(level, room)) {
      if (doors.has(key(cx, cy))) continue;
      const side = cy < room.y ? 1 : cy >= room.y + room.h ? 0 : cx < room.x ? 3 : 2;
      const [dx, dy] = SIDES[side]!;
      if (walk(cx + dy, cy + dx) || walk(cx - dy, cy - dx)) continue;
      if (!portals.some((p) => p.cx === cx && p.cy === cy)) portals.push({ cx, cy, side });
    }
  }
  return { vistas, lanterns, nooks, shafts, portals };
}
