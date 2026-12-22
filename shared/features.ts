import { CELL_SIZE, needsBreaker, fusesNeeded, tuningFor, biomeForFloor } from "./constants";
import { LOCK_COLORS, type LockColor } from "./items";
import { mulberry32, rngInt, rngShuffle, type Rng } from "./rng";
import type { Level, Room } from "./levelGen";

/**
 * Deterministic per-floor content layered on top of the base layout: room variants, ore veins, locked doors + keys,
 * breaker fuses/panel, secret rooms behind cracked walls, ambient hazards, flooded cells and the long-hall ambush.
 * Pure function of the Level (which is itself a pure function of runSeed+floor), so client and server agree with no
 * extra network traffic. Uses its own PRNG stream (never Math.random) and runs AFTER layout validation, so base layouts
 * for existing seeds are unchanged (only secret rooms add cells).
 */
export type RoomVariant = "plain" | "collapsed_hall" | "machine_shop" | "pump_room" | "shrine" | "flooded_sump";
export const ROOM_VARIANT_NAMES: Record<RoomVariant, string> = {
  plain: "Cavern", collapsed_hall: "Collapsed Hall", machine_shop: "Machine Shop", pump_room: "Pump Room", shrine: "Chalk Shrine", flooded_sump: "Flooded Sump",
};

export interface OreVein { id: string; cx: number; cy: number; dx: number; dy: number; tier: 1 | 2 | 3 }
export interface LockedDoor { id: string; cx: number; cy: number; lock: LockColor; room: number }
export interface KeySpot { id: string; lock: LockColor; cx: number; cy: number }
export interface FuseSpot { id: string; cx: number; cy: number }
export interface SecretRoom { id: string; cx: number; cy: number; room: number }
export type HazardKind = "cave_in" | "gas" | "timber";
export interface Hazard { id: string; kind: HazardKind; cx: number; cy: number }
export interface Ambush { x0: number; y0: number; x1: number; y1: number; tx: number; ty: number }

export interface FloorFeatures {
  /** parallel to level.rooms */
  variants: RoomVariant[];
  ore: OreVein[];
  doors: LockedDoor[];
  keys: KeySpot[];
  fuses: FuseSpot[];
  panel: { cx: number; cy: number } | null;
  secrets: SecretRoom[];
  hazards: Hazard[];
  ambush: Ambush | null;
  /** 1 = flooded cell (row-major like level.cells) */
  flood: Uint8Array;
  /** rooms sealed behind locked doors (so the barricade placer leaves them alone) */
  doorRooms: number[];
}

const W = 0, FLOOR = 1, SPAWN = 2, EXIT = 3, LOOT = 4, ALCOVE = 5;
const DIRS: ReadonlyArray<readonly [number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const emptyFeatures = (l: Pick<Level, "w" | "h" | "rooms">): FloorFeatures => ({
  variants: l.rooms.map(() => "plain" as RoomVariant), ore: [], doors: [], keys: [], fuses: [], panel: null, secrets: [], hazards: [], ambush: null,
  flood: new Uint8Array(l.w * l.h), doorRooms: [],
});

export const isFlooded = (l: Pick<Level, "w" | "h" | "features">, cx: number, cy: number): boolean =>
  !!l.features && cx >= 0 && cy >= 0 && cx < l.w && cy < l.h && l.features.flood[cy * l.w + cx] === 1;

const inRect = (r: Room, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
const walk = (l: Pick<Level, "w" | "h" | "cells">, x: number, y: number) => x >= 0 && y >= 0 && x < l.w && y < l.h && l.cells[y * l.w + x] !== W;

function bfsFrom(l: Pick<Level, "w" | "h" | "cells">, sx: number, sy: number, blocked?: ReadonlySet<number>): Int32Array {
  const dist = new Int32Array(l.w * l.h).fill(-1);
  const q: number[] = [sy * l.w + sx];
  dist[q[0]!] = 0;
  for (let qi = 0; qi < q.length; qi++) {
    const cur = q[qi]!, cx = cur % l.w, cy = (cur / l.w) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!walk(l, nx, ny)) continue;
      const ni = ny * l.w + nx;
      if (dist[ni] !== -1 || blocked?.has(ni)) continue;
      dist[ni] = dist[cur]! + 1;
      q.push(ni);
    }
  }
  return dist;
}

/** Entrance cells of a room: orthogonally adjacent walkable cells just outside its rectangle. */
/** Widest room entrance we will seal with locked doors. */
const MAX_DOOR_CELLS = 2;

export function entranceCells(level: Pick<Level, "w" | "h" | "cells">, r: Room): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let x = r.x; x < r.x + r.w; x++) {
    if (walk(level, x, r.y - 1)) out.push([x, r.y - 1]);
    if (walk(level, x, r.y + r.h)) out.push([x, r.y + r.h]);
  }
  for (let y = r.y; y < r.y + r.h; y++) {
    if (walk(level, r.x - 1, y)) out.push([r.x - 1, y]);
    if (walk(level, r.x + r.w, y)) out.push([r.x + r.w, y]);
  }
  return out;
}

/** True if, with the given blocked cells, the whole level outside the sealed rooms stays reachable from spawn. */
export function stillConnected(level: Pick<Level, "w" | "h" | "cells" | "spawn">, blockedCells: ReadonlySet<number>, sealed: readonly Room[]): boolean {
  const d = bfsFrom(level, level.spawn.x, level.spawn.y, blockedCells);
  for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) {
    const i = y * level.w + x;
    if (level.cells[i] === W || blockedCells.has(i)) continue;
    if (sealed.some((r) => inRect(r, x, y))) continue;
    if (d[i]! < 0) return false;
  }
  return true;
}

function weighted<T>(rng: Rng, entries: Array<[T, number]>): T {
  let tot = 0;
  for (const [, w] of entries) tot += w;
  let r = rng() * tot;
  for (const [v, w] of entries) { r -= w; if (r <= 0) return v; }
  return entries[entries.length - 1]![0];
}

/** Generate and attach `level.features`. Called once at the end of generateLevel. */
export function decorateLevel(l: Level): void {
  const rng = mulberry32((l.seed ^ 0x7e57ab1e) >>> 0);
  const f = emptyFeatures(l);
  l.features = f;
  const t = tuningFor(l.floor);
  const biome = biomeForFloor(l.floor);
  const idx = (x: number, y: number) => y * l.w + x;
  let uid = 0;
  const nid = (p: string) => `fx_${p}${uid++}`;
  const base = bfsFrom(l, l.spawn.x, l.spawn.y);
  const roomOf = (x: number, y: number) => l.rooms.findIndex((r) => inRect(r, x, y));
  const kindAt = (x: number, y: number) => l.cells[idx(x, y)]!;
  const protectedCell = (x: number, y: number) => { const c = kindAt(x, y); return c === SPAWN || c === EXIT; };
  const taken = new Set<number>(); // cells already used by a feature
  const farEnough = (x: number, y: number, list: Array<[number, number]>, d: number) => list.every(([a, b]) => Math.abs(a - x) + Math.abs(b - y) >= d);

  // ── 1. room variants (loot rooms only) ──
  l.rooms.forEach((r, i) => {
    if (r.kind !== "loot") return;
    const early = l.floor <= 1;
    f.variants[i] = weighted<RoomVariant>(rng, [
      ["plain", 3], ["collapsed_hall", 3], ["machine_shop", 3],
      ["pump_room", early ? 0 : biome === "seepage" ? 4 : 2],
      ["shrine", l.floor < 3 ? 0 : biome === "scribble_core" ? 4 : 2],
      ["flooded_sump", early ? 0 : biome === "seepage" ? 4 : 2],
    ]);
  });

  // ── 2. flooded cells: sumps + wet corridor stretches ──
  const flood = f.flood;
  l.rooms.forEach((r, i) => {
    if (f.variants[i] !== "flooded_sump") return;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) flood[idx(x, y)] = 1;
  });
  {
    const corridor: Array<[number, number]> = [];
    for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) if (kindAt(x, y) === FLOOR && base[idx(x, y)]! >= 3) corridor.push([x, y]);
    rngShuffle(rng, corridor);
    for (let k = 0, n = 0; n < t.flood && k < corridor.length; k++) {
      const [sx, sy] = corridor[k]!;
      if (flood[idx(sx, sy)]) continue;
      n++;
      let frontier: Array<[number, number]> = [[sx, sy]];
      flood[idx(sx, sy)] = 1;
      for (let step = 0, size = 0; step < 3 && size < 7; step++) {
        const nxt: Array<[number, number]> = [];
        for (const [x, y] of frontier) for (const [dx, dy] of DIRS) {
          const nx = x + dx, ny = y + dy;
          if (!walk(l, nx, ny) || protectedCell(nx, ny) || flood[idx(nx, ny)]) continue;
          flood[idx(nx, ny)] = 1; size++; nxt.push([nx, ny]);
        }
        frontier = nxt;
      }
    }
  }

  // ── 3. secret rooms behind cracked walls ──
  const secretCount = l.floor < 2 ? 0 : (rng() < 0.75 ? 1 : 0) + (l.floor >= 6 && rng() < 0.5 ? 1 : 0);
  const wallCells: Array<[number, number]> = [];
  for (let y = 3; y < l.h - 3; y++) for (let x = 3; x < l.w - 3; x++) if (kindAt(x, y) === W) wallCells.push([x, y]);
  rngShuffle(rng, wallCells);
  for (let s = 0; s < secretCount; s++) {
    let placed = false;
    for (const [cx, cy] of wallCells) {
      if (placed) break;
      if (kindAt(cx, cy) !== W) continue;
      for (const [dx, dy] of rngShuffle(rng, DIRS.slice() as Array<readonly [number, number]>)) {
        const nx = cx - dx, ny = cy - dy; // the corridor cell the crack opens onto
        if (kindAt(nx, ny) !== FLOOR || protectedCell(nx, ny)) continue;
        if (f.secrets.some((q) => q.cx === nx && q.cy === ny)) continue; // never off another crack
        const px = dy !== 0 ? 1 : 0, py = dx !== 0 ? 1 : 0; // perpendicular
        const cells: Array<[number, number]> = [];
        for (let i = 1; i <= 2; i++) for (let j = 0; j < 2; j++) cells.push([cx + dx * i + px * j, cy + dy * i + py * j]);
        const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        if (x0 < 2 || y0 < 2 || x1 > l.w - 3 || y1 > l.h - 3) continue;
        let clear = true;
        for (let y = y0 - 1; y <= y1 + 1 && clear; y++) for (let x = x0 - 1; x <= x1 + 1; x++) if (kindAt(x, y) !== W) { clear = false; break; }
        if (!clear) continue;
        // only one walkable neighbour for the crack cell
        let open = 0;
        for (const [ax, ay] of DIRS) if (walk(l, cx + ax, cy + ay)) open++;
        if (open !== 1) continue;
        for (const [x, y] of cells) l.cells[idx(x, y)] = LOOT;
        l.cells[idx(cx, cy)] = FLOOR;
        const room: Room = { kind: "secret", x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
        l.rooms.push(room); f.variants.push("plain");
        f.secrets.push({ id: nid("s"), cx, cy, room: l.rooms.length - 1 });
        placed = true;
        break;
      }
    }
  }
  const secretRooms = new Set(f.secrets.map((s) => s.room));
  const inSecret = (x: number, y: number) => f.secrets.some((s) => inRect(l.rooms[s.room]!, x, y)) || f.secrets.some((s) => s.cx === x && s.cy === y);

  // Base reachability with all new gating considered open (used to pick sensible spots).
  const reach = bfsFrom(l, l.spawn.x, l.spawn.y);
  const open = (x: number, y: number) => reach[idx(x, y)]! >= 0 && !inSecret(x, y) && !protectedCell(x, y);

  // ── 4. locked doors + keys ──
  const doorCount = l.floor < 2 ? 0 : l.floor >= 7 ? 2 : 1;
  const doorCells = new Set<number>();
  const sealed: Room[] = [];
  const lootIdx = rngShuffle(rng, l.rooms.map((r, i) => i).filter((i) => l.rooms[i]!.kind === "loot" && f.variants[i] !== "flooded_sump"));
  let colorI = 0;
  for (const ri of lootIdx) {
    if (f.doorRooms.length >= doorCount) break;
    const r = l.rooms[ri]!;
    const cells = entranceCells(l, r);
    // a wide opening would render as a row of identical slabs: only seal narrow (1-2 cell) entrances
    if (!cells.length || cells.length > MAX_DOOR_CELLS || cells.some(([x, y]) => doorCells.has(idx(x, y)) || protectedCell(x, y))) continue;
    const trial = new Set(doorCells);
    for (const [x, y] of cells) trial.add(idx(x, y));
    if (!stillConnected(l, trial, [...sealed, r])) continue;
    const lock = LOCK_COLORS[colorI++ % LOCK_COLORS.length]!;
    sealed.push(r); f.doorRooms.push(ri);
    for (const [x, y] of cells) { doorCells.add(idx(x, y)); f.doors.push({ id: nid("d"), cx: x, cy: y, lock, room: ri }); }
  }
  for (const c of doorCells) taken.add(c); // nothing else is ever placed in a doorway
  // loot-room entrances may be barricaded later by the server: keep keys, fuses and hazards out of them
  for (const r of l.rooms) if (r.kind === "loot") for (const [x, y] of entranceCells(l, r)) taken.add(idx(x, y));
  const distNoDoors = bfsFrom(l, l.spawn.x, l.spawn.y, doorCells);
  const sealedRoomAt = (x: number, y: number) => sealed.some((r) => inRect(r, x, y));
  const keyCandidates = (): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) {
      const i = idx(x, y);
      if (kindAt(x, y) === W || distNoDoors[i]! < 5 || protectedCell(x, y) || sealedRoomAt(x, y) || inSecret(x, y) || taken.has(i)) continue;
      out.push([x, y]);
    }
    return rngShuffle(rng, out);
  };
  const locksUsed = [...new Set(f.doors.map((d) => d.lock))];
  const keyCells: Array<[number, number]> = [];
  for (const lock of locksUsed) {
    const c = keyCandidates().find(([x, y]) => farEnough(x, y, keyCells, 6)) ?? keyCandidates()[0];
    if (!c) continue;
    keyCells.push(c); taken.add(idx(c[0], c[1]));
    f.keys.push({ id: nid("k"), lock, cx: c[0], cy: c[1] });
  }

  // ── 5. breaker puzzle (deep even floors): fuses scattered, panel in an alcove ──
  if (needsBreaker(l.floor)) {
    const n = fusesNeeded(l.floor);
    const fuseCells: Array<[number, number]> = [];
    // the last fuse sits inside the locked room when there is one: a key -> room -> fuse chain. Not on floor 2: the first locked
    // door a new player meets guards a bonus room, never the way out
    if (sealed.length && l.floor >= 3) {
      const r = sealed[0]!;
      const x = r.x + rngInt(rng, 0, r.w - 1), y = r.y + rngInt(rng, 0, r.h - 1);
      fuseCells.push([x, y]); taken.add(idx(x, y));
    }
    for (const c of keyCandidates()) {
      if (fuseCells.length >= n) break;
      if (!farEnough(c[0], c[1], [...fuseCells, ...keyCells], 6)) continue;
      fuseCells.push(c); taken.add(idx(c[0], c[1]));
    }
    for (const [x, y] of fuseCells) f.fuses.push({ id: nid("f"), cx: x, cy: y });
    const alcoves = l.rooms.filter((r) => r.kind === "alcove" && open(r.x, r.y));
    if (alcoves.length) {
      // keep the rng draw count identical (so later draws do not shift), but place the panel in the alcove nearest the exit
      void rngInt(rng, 0, alcoves.length - 1);
      let best = alcoves[0]!;
      let bestD = (best.x - l.exit.x) ** 2 + (best.y - l.exit.y) ** 2;
      for (const r of alcoves) {
        const d = (r.x - l.exit.x) ** 2 + (r.y - l.exit.y) ** 2;
        if (d < bestD) { best = r; bestD = d; }
      }
      f.panel = { cx: best.x, cy: best.y };
      // low-fuse floors must not send the player across the whole map: cap the walk from the lift (no extra rng draws)
      const capM = n <= 1 ? 30 : n === 2 ? 40 : 52;
      const exM = (l.exit.x + 0.5) * CELL_SIZE, ezM = (l.exit.y + 0.5) * CELL_SIZE;
      const dEx = (cx: number, cy: number) => Math.hypot((cx + 0.5) * CELL_SIZE - exM, (cy + 0.5) * CELL_SIZE - ezM);
      if (dEx(best.x, best.y) > capM) {
        let pick: [number, number] | null = null, score = Infinity;
        for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) {
          const i = idx(x, y);
          if (kindAt(x, y) !== FLOOR || protectedCell(x, y) || sealedRoomAt(x, y) || inSecret(x, y) || taken.has(i) || distNoDoors[i]! < 0) continue;
          const d = dEx(x, y);
          if (d < 10 || d > capM) continue;
          const sc = Math.abs(d - capM * 0.6);
          if (sc < score) { score = sc; pick = [x, y]; }
        }
        if (pick) f.panel = { cx: pick[0], cy: pick[1] };
      }
    } else {
      const c = keyCandidates().find(([x, y]) => kindAt(x, y) === FLOOR) ?? keyCandidates()[0];
      f.panel = c ? { cx: c[0], cy: c[1] } : { cx: l.spawn.x, cy: l.spawn.y };
    }
    taken.add(idx(f.panel.cx, f.panel.cy));
  }

  // ── 6. ore veins on wall faces ──
  const oreSpots: Array<[number, number]> = [];
  const veinCandidates: Array<{ cx: number; cy: number; dx: number; dy: number }> = [];
  for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) {
    if (kindAt(x, y) === W || protectedCell(x, y) || sealedRoomAt(x, y) || taken.has(idx(x, y)) || f.secrets.some((s) => s.cx === x && s.cy === y)) continue; // not in a doorway or a cracked-wall cell (locked door / loot-room entrance that may be barricaded): the vein would be unreachable
    for (const [dx, dy] of DIRS) {
      const wx = x + dx, wy = y + dy;
      if (wx < 1 || wy < 1 || wx > l.w - 2 || wy > l.h - 2 || kindAt(wx, wy) !== W) continue;
      if (f.secrets.some((s) => s.cx === wx && s.cy === wy)) continue;
      veinCandidates.push({ cx: x, cy: y, dx, dy });
    }
  }
  rngShuffle(rng, veinCandidates);
  const mkVein = (c: { cx: number; cy: number; dx: number; dy: number }, tierBoost = 0) => {
    const roll = rng() + tierBoost + l.floor * 0.012;
    f.ore.push({ id: nid("o"), cx: c.cx, cy: c.cy, dx: c.dx, dy: c.dy, tier: roll > 1.05 ? 3 : roll > 0.8 ? 2 : 1 });
    oreSpots.push([c.cx, c.cy]);
  };
  for (const s of f.secrets) {
    const r = l.rooms[s.room]!;
    const c = veinCandidates.find((v) => inRect(r, v.cx, v.cy));
    if (c) mkVein(c, 0.35);
  }
  for (const c of veinCandidates) {
    if (f.ore.length >= t.ore + f.secrets.length) break;
    if (!farEnough(c.cx, c.cy, oreSpots, 3) || f.ore.some((o) => o.cx === c.cx && o.cy === c.cy)) continue;
    mkVein(c);
  }

  // ── 7. hazards ──
  const hazCells: Array<[number, number]> = [];
  const placeHazards = (kind: HazardKind, count: number, accept: (x: number, y: number) => boolean, spacing: number) => {
    const cands: Array<[number, number]> = [];
    for (let y = 1; y < l.h - 1; y++) for (let x = 1; x < l.w - 1; x++) {
      if (kindAt(x, y) === W || !open(x, y) || base[idx(x, y)]! < 4 || taken.has(idx(x, y)) || !accept(x, y)) continue;
      cands.push([x, y]);
    }
    rngShuffle(rng, cands);
    let n = 0;
    for (const [x, y] of cands) {
      if (n >= count) break;
      if (!farEnough(x, y, hazCells, spacing)) continue;
      f.hazards.push({ id: nid("h"), kind, cx: x, cy: y });
      hazCells.push([x, y]); n++;
    }
  };
  const isCorridor = (x: number, y: number) => kindAt(x, y) === FLOOR && !flood[idx(x, y)];
  const hallCount = l.rooms.filter((r, i) => f.variants[i] === "collapsed_hall").length;
  // rubble-prone cells: corridors and the collapsed halls themselves
  placeHazards("cave_in", t.cave_in + (l.floor >= 2 ? hallCount : 0), (x, y) => isCorridor(x, y) || f.variants[roomOf(x, y)] === "collapsed_hall", 4);
  const wetRoomBonus = l.rooms.filter((r, i) => f.variants[i] === "pump_room" || f.variants[i] === "flooded_sump").length;
  placeHazards("gas", t.gas + wetRoomBonus, (x, y) => kindAt(x, y) !== FLOOR || rng() < 0.5 || f.variants[roomOf(x, y)] === "pump_room", 5);
  placeHazards("timber", t.timber, (x, y) => isCorridor(x, y), 3);

  // ── 8. long hall ambush ──
  if (l.floor >= 3) {
    let best: Ambush | null = null, bestLen = 5;
    const scan = (horizontal: boolean) => {
      const outer = horizontal ? l.h : l.w, inner = horizontal ? l.w : l.h;
      for (let a = 1; a < outer - 1; a++) {
        let run = 0;
        for (let b = 0; b <= inner; b++) {
          const x = horizontal ? b : a, y = horizontal ? a : b;
          const ok = b < inner && kindAt(x, y) === FLOOR && !flood[idx(x, y)] && !taken.has(idx(x, y))
            && (horizontal ? !walk(l, x, y - 1) && !walk(l, x, y + 1) : !walk(l, x - 1, y) && !walk(l, x + 1, y));
          if (ok) { run++; continue; }
          if (run > bestLen) {
            const b0 = b - run, b1 = b - 1, bm = (b0 + b1) >> 1;
            const sx = horizontal ? b0 : a, sy = horizontal ? a : b0, ex = horizontal ? b1 : a, ey = horizontal ? a : b1;
            const tx = horizontal ? bm : a, ty = horizontal ? a : bm;
            if (base[idx(tx, ty)]! >= 4) { bestLen = run; best = { x0: sx, y0: sy, x1: ex, y1: ey, tx, ty }; }
          }
          run = 0;
        }
      }
    };
    scan(true); scan(false);
    f.ambush = best;
  }
  void secretRooms;
}

/** World-space centre of a cell. */
export const cellWorld = (cx: number, cy: number): [number, number] => [(cx + 0.5) * CELL_SIZE, (cy + 0.5) * CELL_SIZE];

/** World position of an ore vein on its wall face, and the face normal (pointing into the tunnel). */
export function veinWorld(o: OreVein): { x: number; z: number; nx: number; nz: number } {
  const [wx, wz] = cellWorld(o.cx, o.cy);
  return { x: wx + o.dx * (CELL_SIZE / 2 - 0.06), z: wz + o.dy * (CELL_SIZE / 2 - 0.06), nx: -o.dx, nz: -o.dy };
}
