import { CELL_SIZE, biomeForFloor, hasFreightElevator, needsBreaker, type Biome } from "./constants";
import { computeDens } from "./dens";
import { dressColliders } from "./dressing";
import { Cell, isWalkable, type Level, type Room } from "./levelGen";
import { midrunCells, placeMidrun } from "./midrun";
import { mulberry32 } from "./rng";

/**
 * Deterministic static prop placement & solid collision shapes shared by the server (`shared/movement.ts`,
 * `server/systems/loot.ts`) and the client (`meshBuilder.ts`, `featureVisuals.ts`, `prediction.ts`).
 *
 * Uses its own PRNG stream (`level.seed ^ 0x6f707270`) and never mutates `level.cells` or `level.features`,
 * so existing floor layout hashes stay identical.
 */
export type PropCollider =
  | { kind: "box"; cx: number; cz: number; hx: number; hz: number; tag: string }
  | { kind: "circle"; cx: number; cz: number; r: number; tag: string };

export interface CrateProp {
  x: number; z: number; s: number; yaw: number;
  stacked?: { dx: number; dz: number; s: number; yaw: number };
  barrel?: { x: number; z: number };
}
export interface BarrelProp { x: number; z: number }
export interface SlabProp { x: number; z: number; r: number; h: number; rx: number; ry: number; rz: number }
export interface TableProp { x: number; z: number; w: number; d: number; yaw: number; barrel?: { x: number; z: number } }
export interface MachineProp { x: number; z: number; yaw: number }
export interface WallBenchProp { x: number; z: number; sx: number; sz: number }
export interface TankProp { x: number; z: number }

export interface FloorProps {
  corridorCrates: CrateProp[];
  corridorBarrels: BarrelProp[];
  coalSlabs: SlabProp[];
  lootCrates: CrateProp[];
  alcoveTables: TableProp[];
  machines: MachineProp[];
  wallBenches: WallBenchProp[];
  pumpTanks: TankProp[];
  colliders: PropCollider[];
  /** spatial lookup: cell index (cy * level.w + cx) -> nearby solid prop colliders */
  buckets: Map<number, PropCollider[]>;
}

const C = CELL_SIZE;
const cache = new WeakMap<Level, Map<Biome, FloorProps>>();

function addBucket(level: Level, buckets: Map<number, PropCollider[]>, c: PropCollider) {
  const pad = 0.75; // covers PLAYER_RADIUS + largest enemy radius
  const hx = c.kind === "box" ? c.hx : c.r;
  const hz = c.kind === "box" ? c.hz : c.r;
  const minX = Math.max(0, Math.floor((c.cx - hx - pad) / C));
  const maxX = Math.min(level.w - 1, Math.floor((c.cx + hx + pad) / C));
  const minY = Math.max(0, Math.floor((c.cz - hz - pad) / C));
  const maxY = Math.min(level.h - 1, Math.floor((c.cz + hz + pad) / C));
  for (let cy = minY; cy <= maxY; cy++) {
    for (let cx = minX; cx <= maxX; cx++) {
      const k = cy * level.w + cx;
      let list = buckets.get(k);
      if (!list) { list = []; buckets.set(k, list); }
      list.push(c);
    }
  }
}

const baseCache = new WeakMap<Level, Map<Biome, FloorProps>>();

/** Crates, barrels, lift fittings and stations only. The wall dressing plans itself around these. */
export function baseFloorProps(level: Level, biome: Biome = biomeForFloor(level.floor)): FloorProps {
  let byBiome = baseCache.get(level);
  if (!byBiome) { byBiome = new Map(); baseCache.set(level, byBiome); }
  let hit = byBiome.get(biome);
  if (!hit) byBiome.set(biome, (hit = buildFloorProps(level, biome)));
  return hit;
}

/** Every solid thing on the floor: the base props plus the big wall dressing (shared/dressing.ts). */
export function computeFloorProps(level: Level, biome: Biome = biomeForFloor(level.floor)): FloorProps {
  let byBiome = cache.get(level);
  if (!byBiome) { byBiome = new Map(); cache.set(level, byBiome); }
  const hit = byBiome.get(biome);
  if (hit) return hit;

  const base = baseFloorProps(level, biome);
  const colliders = [...base.colliders];
  const buckets = new Map([...base.buckets].map(([k, v]) => [k, [...v]]));
  for (const c of dressColliders(level, biome)) { colliders.push(c); addBucket(level, buckets, c); }
  const props = { ...base, colliders, buckets };
  byBiome.set(biome, props);
  return props;
}

/** The Event Room's cart, safe or desk: picked at run time by the server, so it is registered on the level by both sides. */
const siteSolids = new WeakMap<Level, Map<number, PropCollider[]>>();
export const EVENT_SITE_RADIUS = 0.6;

export function setSiteCollider(level: Level, site: { x: number; z: number } | null | undefined): void {
  if (!site) { siteSolids.delete(level); return; }
  const buckets = new Map<number, PropCollider[]>();
  addBucket(level, buckets, { kind: "circle", cx: site.x, cz: site.z, r: EVENT_SITE_RADIUS, tag: "event_site" });
  siteSolids.set(level, buckets);
}

export function propCollidersAt(level: Level, cx: number, cy: number): readonly PropCollider[] | undefined {
  if (cx < 0 || cy < 0 || cx >= level.w || cy >= level.h) return undefined;
  const k = cy * level.w + cx, fixed = computeFloorProps(level).buckets.get(k), site = siteSolids.get(level)?.get(k);
  return site ? (fixed ? [...fixed, ...site] : site) : fixed;
}

function buildFloorProps(level: Level, biome: Biome): FloorProps {
  const rng = mulberry32((level.seed ^ 0x6f707270) >>> 0);
  const rnd = (a = 0, b = 1) => a + rng() * (b - a);
  const rint = (a: number, b: number) => a + Math.floor(rng() * (b - a + 1));
  const cellRng = (cx: number, cy: number, salt: number) =>
    mulberry32((level.seed + Math.imul(cx + 1, 73856093) + Math.imul(cy + 1, 19349663) + salt * 83492791) >>> 0);

  const cellAt = (cx: number, cy: number) =>
    cx < 0 || cy < 0 || cx >= level.w || cy >= level.h ? Cell.Wall : (level.cells[cy * level.w + cx] as Cell);
  const walk = (cx: number, cy: number) => isWalkable(level, cx, cy);
  const idx = (cx: number, cy: number) => cy * level.w + cx;

  const colliders: PropCollider[] = [];
  const buckets = new Map<number, PropCollider[]>();
  const pushCollider = (c: PropCollider) => { colliders.push(c); addBucket(level, buckets, c); };

  const feats = level.features;
  const midrun = placeMidrun(level);
  const dens = computeDens(level, midrunCells(level));

  // Cells reserved by doors, cracks, keys, fuses, panel, stalls, or locker dens: decorative props avoid these cells.
  const reserved = new Set<number>();
  for (const d of feats?.doors ?? []) reserved.add(idx(d.cx, d.cy));
  for (const s of feats?.secrets ?? []) reserved.add(idx(s.cx, s.cy));
  for (const k of feats?.keys ?? []) reserved.add(idx(k.cx, k.cy));
  for (const fu of feats?.fuses ?? []) reserved.add(idx(fu.cx, fu.cy));
  if (feats?.panel) reserved.add(idx(feats.panel.cx, feats.panel.cy));
  for (const st of [midrun.trader, midrun.bench, midrun.altar]) if (st) reserved.add(idx(st.cx, st.cy));
  for (const [nx, ny] of midrun.notes.slice(0, midrun.noteCount)) reserved.add(idx(nx, ny));
  for (const d of dens) reserved.add(idx(d.cx, d.cy));
  // Keep scatter out of the freight-elevator / spawn lift rooms (plus a 1-cell margin).
  for (const r of level.rooms) if (r.kind === "exit" || r.kind === "spawn") for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) reserved.add(idx(x, y));

  // World-space clearance check against already-placed solid colliders (pad > 2*PLAYER_RADIUS prevents pinch traps).
  const overlaps = (x: number, z: number, r: number, pad = 0.78): boolean => {
    for (const c of colliders) {
      const cr = c.kind === "circle" ? c.r : Math.hypot(c.hx, c.hz);
      if (Math.hypot(x - c.cx, z - c.cz) < r + cr + pad) return true;
    }
    return false;
  };
  const inWalkableMargin = (x: number, z: number, r: number): boolean => {
    const cx = Math.floor(x / C), cy = Math.floor(z / C);
    if (!walk(cx, cy)) return false;
    // Keep away from any adjacent solid wall by at least `r` (so props never clip halfway through walls).
    const lx = x - cx * C, lz = z - cy * C;
    if (lx < r && !walk(cx - 1, cy)) return false;
    if (lx > C - r && !walk(cx + 1, cy)) return false;
    if (lz < r && !walk(cx, cy - 1)) return false;
    if (lz > C - r && !walk(cx, cy + 1)) return false;
    return true;
  };

  // Room entrance cells (any cell inside a room that borders a walkable cell outside the room).
  const isEntrance = (room: Room, cx: number, cy: number): boolean => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < room.x || nx >= room.x + room.w || ny < room.y || ny >= room.y + room.h) {
        if (walk(nx, ny)) return true;
      }
    }
    return false;
  };
  const nearRoomEntrance = (room: Room, x: number, z: number, minDist: number): boolean => {
    for (let y = room.y; y < room.y + room.h; y++) {
      for (let x0 = room.x; x0 < room.x + room.w; x0++) {
        if (!isEntrance(room, x0, y)) continue;
        if (Math.hypot(x - (x0 + 0.5) * C, z - (y + 0.5) * C) < minDist) return true;
      }
    }
    return false;
  };

  // 1) Spawn lift console + 4 corner posts (matches meshBuilder.ts exact coordinates)
  const spawnRoom = level.rooms.find((r) => r.kind === "spawn");
  if (spawnRoom) {
    const spX = (spawnRoom.x + spawnRoom.w / 2) * C, spZ = (spawnRoom.y + spawnRoom.h / 2) * C;
    pushCollider({ kind: "box", cx: spX + 1.4, cz: spZ - 1.4, hx: 0.26, hz: 0.21, tag: "spawn_console" });
    for (const [dx, dz] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]] as const) {
      pushCollider({ kind: "box", cx: spX + dx, cz: spZ + dz, hx: 0.09, hz: 0.09, tag: "spawn_post" });
    }
  }

  // 2) Exit lift corner posts + Freight elevator control console
  const exitRoom = level.rooms.find((r) => r.kind === "exit");
  if (exitRoom) {
    const exX = (exitRoom.x + exitRoom.w / 2) * C, exZ = (exitRoom.y + exitRoom.h / 2) * C;
    for (const [dx, dz] of [[-2.45, -2.45], [2.45, -2.45], [-2.45, 2.45], [2.45, 2.45]] as const) {
      pushCollider({ kind: "box", cx: exX + dx, cz: exZ + dz, hx: 0.11, hz: 0.11, tag: "exit_post" });
    }
    if (hasFreightElevator(level.floor)) {
      pushCollider({ kind: "box", cx: exX + 3.2, cz: exZ + 1.2, hx: 0.36, hz: 0.31, tag: "exit_console" });
    }
  }

  // 3) Breaker panel + Mid-run stations (trader, bench, altar) — circle colliders well inside interact range (2.6–3.2 m)
  if (feats?.panel && needsBreaker(level.floor)) {
    pushCollider({ kind: "circle", cx: (feats.panel.cx + 0.5) * C, cz: (feats.panel.cy + 0.5) * C, r: 0.48, tag: "panel" });
  }
  if (midrun.trader) pushCollider({ kind: "circle", cx: (midrun.trader.cx + 0.5) * C, cz: (midrun.trader.cy + 0.5) * C, r: 0.78, tag: "trader" });
  if (midrun.bench) pushCollider({ kind: "circle", cx: (midrun.bench.cx + 0.5) * C, cz: (midrun.bench.cy + 0.5) * C, r: 0.78, tag: "bench" });
  if (midrun.altar) pushCollider({ kind: "circle", cx: (midrun.altar.cx + 0.5) * C, cz: (midrun.altar.cy + 0.5) * C, r: 0.68, tag: "altar" });

  // 4) Locker dens from shared/dens.ts (sits flush against its wall, never blocks passage)
  for (const d of dens) {
    if (d.kind !== "locker") continue;
    const dx = Math.sin(d.face), dz = Math.cos(d.face);
    const lx = (d.cx + 0.5) * C - dx * (C / 2 - 0.42);
    const lz = (d.cy + 0.5) * C - dz * (C / 2 - 0.42);
    const horiz = Math.abs(dx) > 0.5;
    pushCollider({ kind: "box", cx: lx, cz: lz, hx: horiz ? 0.36 : 0.48, hz: horiz ? 0.48 : 0.36, tag: "locker" });
  }

  // Helper: pick a wall-hugged position inside a corridor cell (cx, cy) so the center 2m lane stays completely open.
  const wallHug = (cx: number, cy: number, inset: number, r: () => number): [number, number] | null => {
    const walls: Array<[number, number]> = [];
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
      if (!walk(cx + dx, cy + dy)) walls.push([dx, dy]);
    }
    if (!walls.length) return null;
    const [wx, wy] = walls[Math.floor(r() * walls.length)]!;
    const x0 = cx * C, z0 = cy * C;
    const along = 0.8 + r() * (C - 1.6);
    if (wx === -1) return [x0 + inset, z0 + along];
    if (wx === 1) return [x0 + C - inset, z0 + along];
    if (wy === -1) return [x0 + along, z0 + inset];
    return [x0 + along, z0 + C - inset];
  };

  // 5) Corridor crates, barrels, and scribble_core tall coal slabs (wall-hugged so corridors ALWAYS have >= 2.6 m clear passage)
  const corridorCrates: CrateProp[] = [];
  const corridorBarrels: BarrelProp[] = [];
  const coalSlabs: SlabProp[] = [];

  for (let cy = 0; cy < level.h; cy++) {
    for (let cx = 0; cx < level.w; cx++) {
      if (cellAt(cx, cy) !== Cell.Floor) continue;
      if (reserved.has(idx(cx, cy))) continue;
      // Avoid cells directly bordering doors/cracks so players have clear approach to interactables
      if (reserved.has(idx(cx - 1, cy)) || reserved.has(idx(cx + 1, cy)) || reserved.has(idx(cx, cy - 1)) || reserved.has(idx(cx, cy + 1))) continue;

      const r = cellRng(cx, cy, 8);
      const roll = r();
      if (roll >= 0.1 && roll < 0.15) {
        const pos = wallHug(cx, cy, 0.56, r);
        if (pos && inWalkableMargin(pos[0], pos[1], 0.42) && !overlaps(pos[0], pos[1], 0.44)) {
          const s = 0.8, yaw = r() * 3;
          const stacked = r() < 0.45 ? { dx: (r() - 0.5) * 0.12, dz: (r() - 0.5) * 0.12, s: 0.58, yaw: r() * 3 } : undefined;
          corridorCrates.push({ x: pos[0], z: pos[1], s, yaw, stacked });
          pushCollider({ kind: "circle", cx: pos[0], cz: pos[1], r: s * 0.54, tag: "crate" });
        }
      } else if (roll >= 0.15 && roll < 0.19) {
        const pos = wallHug(cx, cy, 0.48, r);
        if (pos && inWalkableMargin(pos[0], pos[1], 0.36) && !overlaps(pos[0], pos[1], 0.36)) {
          corridorBarrels.push({ x: pos[0], z: pos[1] });
          pushCollider({ kind: "circle", cx: pos[0], cz: pos[1], r: 0.36, tag: "barrel" });
        }
      }

      if (biome === "scribble_core") {
        const r7 = cellRng(cx, cy, 7);
        if (r7() < 0.14) {
          const pos = wallHug(cx, cy, 0.52, r7);
          if (pos && inWalkableMargin(pos[0], pos[1], 0.36) && !overlaps(pos[0], pos[1], 0.36)) {
            const rad = 0.24 + r7() * 0.16;
            const h = 0.9 + r7() * 0.9;
            coalSlabs.push({ x: pos[0], z: pos[1], r: rad, h, rx: (r7() - 0.5) * 0.4, ry: r7() * 6, rz: (r7() - 0.5) * 0.5 });
            pushCollider({ kind: "circle", cx: pos[0], cz: pos[1], r: Math.max(0.3, rad), tag: "slab" });
          }
        }
      }
    }
  }

  // 6) Loot room corner crates/barrels & alcove tables/barrels
  const lootCrates: CrateProp[] = [];
  const alcoveTables: TableProp[] = [];
  const stallRooms = new Set([midrun.trader?.room, midrun.bench?.room, midrun.altar?.room].filter((v): v is number => v !== undefined));

  level.rooms.forEach((room, ri) => {
    if (room.kind !== "loot" && room.kind !== "alcove") return;
    const rx = room.x * C, rz = room.y * C, rw = room.w * C, rh = room.h * C;
    if (room.kind === "loot") {
      const n = rint(2, 4);
      for (let k = 0; k < n; k++) {
        const corner = rint(0, 3);
        const px = rx + (corner % 2 ? rw - 0.72 - rnd(0, 0.35) : 0.72 + rnd(0, 0.35));
        const pz = rz + (corner < 2 ? 0.72 + rnd(0, 0.35) : rh - 0.72 - rnd(0, 0.35));
        const s = rnd(0.7, 0.95);
        const yaw = rnd(0, 3);
        const stacked = rng() < 0.5 ? { dx: rnd(-0.1, 0.1), dz: rnd(-0.1, 0.1), s: 0.58, yaw: rnd(0, 3) } : undefined;
        const wantBarrel = rng() < 0.4;
        if (nearRoomEntrance(room, px, pz, 1.8) || !inWalkableMargin(px, pz, s * 0.55) || overlaps(px, pz, s * 0.55)) continue;
        const prop: CrateProp = { x: px, z: pz, s, yaw, stacked };
        pushCollider({ kind: "circle", cx: px, cz: pz, r: s * 0.54, tag: "loot_crate" });
        if (wantBarrel) {
          const bx = px + (corner % 2 ? -1.55 : 1.55), bz = pz;
          if (!nearRoomEntrance(room, bx, bz, 1.8) && inWalkableMargin(bx, bz, 0.38) && !overlaps(bx, bz, 0.38)) {
            prop.barrel = { x: bx, z: bz };
            pushCollider({ kind: "circle", cx: bx, cz: bz, r: 0.36, tag: "loot_barrel" });
          }
        }
        lootCrates.push(prop);
      }
    } else if (!stallRooms.has(ri)) {
      // Alcove: skip if any cell in the alcove is reserved (locker, key, fuse, panel)
      let hasRes = false;
      for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (reserved.has(idx(x, y))) hasRes = true;
      if (hasRes) return;
      const tx = rx + rw / 2, tz = rz + rh / 2;
      const yaw = rnd(0, 3);
      const wantBarrel = rng() < 0.5;
      if (!overlaps(tx, tz, 0.65) && inWalkableMargin(tx, tz, 0.65)) {
        const tp: TableProp = { x: tx, z: tz, w: 0.9, d: 1.35, yaw };
        pushCollider({ kind: "circle", cx: tx, cz: tz, r: 0.58, tag: "alcove_table" });
        if (wantBarrel) {
          const bx = tx + 1.65, bz = tz;
          if (!nearRoomEntrance(room, bx, bz, 1.4) && inWalkableMargin(bx, bz, 0.38) && !overlaps(bx, bz, 0.38)) {
            tp.barrel = { x: bx, z: bz };
            pushCollider({ kind: "circle", cx: bx, cz: bz, r: 0.36, tag: "alcove_barrel" });
          }
        }
        alcoveTables.push(tp);
      }
    }
  });

  // 7) Room-variant solid props (machine_shop machines & wall benches, pump_room tanks) — replaces local RNG in featureVisuals.ts
  const machines: MachineProp[] = [];
  const wallBenches: WallBenchProp[] = [];
  const pumpTanks: TankProp[] = [];
  if (feats) {
    level.rooms.forEach((r, i) => {
      const v = feats.variants[i] ?? "plain";
      if (v !== "machine_shop" && v !== "pump_room") return;
      const vrng = mulberry32((level.seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0);
      if (v === "machine_shop") {
        const count = 2 + (r.w * r.h > 4 ? 1 : 0);
        for (let k = 0; k < count; k++) {
          const mx = (r.x + 0.45 + vrng() * (r.w - 0.9)) * C;
          const mz = (r.y + 0.45 + vrng() * (r.h - 0.9)) * C;
          const yaw = vrng() * Math.PI;
          if (nearRoomEntrance(r, mx, mz, 2.0) || !inWalkableMargin(mx, mz, 0.72) || overlaps(mx, mz, 0.72)) continue;
          machines.push({ x: mx, z: mz, yaw });
          pushCollider({ kind: "circle", cx: mx, cz: mz, r: 0.68, tag: "machine" });
        }
        const faces: Array<{ cx: number; cy: number; dx: number; dy: number }> = [];
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            if (!walk(x + dx, y + dy)) faces.push({ cx: x, cy: y, dx, dy });
          }
        }
        let placed = 0;
        for (const wf of faces) {
          if (placed >= 2) break;
          const wx = (wf.cx + 0.5) * C + wf.dx * 1.5;
          const wz = (wf.cy + 0.5) * C + wf.dy * 1.5;
          const sx = wf.dx ? 0.7 : 2.6, sz = wf.dx ? 2.6 : 0.7;
          if (nearRoomEntrance(r, wx, wz, 1.8) || overlaps(wx, wz, Math.max(sx, sz) * 0.45)) continue;
          wallBenches.push({ x: wx, z: wz, sx, sz });
          pushCollider({ kind: "box", cx: wx, cz: wz, hx: sx / 2, hz: sz / 2, tag: "wall_bench" });
          placed++;
        }
      } else if (v === "pump_room") {
        const tx = (r.x + 0.45 + vrng() * (r.w - 0.9)) * C;
        const tz = (r.y + 0.45 + vrng() * (r.h - 0.9)) * C;
        if (!nearRoomEntrance(r, tx, tz, 2.0) && inWalkableMargin(tx, tz, 0.85) && !overlaps(tx, tz, 0.85)) {
          pumpTanks.push({ x: tx, z: tz });
          pushCollider({ kind: "circle", cx: tx, cz: tz, r: 0.78, tag: "pump_tank" });
        }
      }
    });
  }

  return { corridorCrates, corridorBarrels, coalSlabs, lootCrates, alcoveTables, machines, wallBenches, pumpTanks, colliders, buckets };
}
