// The big set dressing that bodies bump into: growth climbing the walls, corridor ribs, loot-room bones, and the solid story pieces.
// Placement lives here so the server's collision and the client's meshes (horrorDressing.ts, floorStoryVisuals.ts) come from one roll.
// Everything solid hugs a wall and reaches less than 0.8 m out, so a 4 m cell always keeps a clear lane down it.
import { CEILING_HEIGHT, CELL_SIZE, hasFreightElevator, type Biome } from "./constants";
import { computeDens } from "./dens";
import { planFloorStory, type StoryPiece } from "./floorStory";
import { Cell, isWalkable, type Level } from "./levelGen";
import { midrunCells } from "./midrun";
import { baseFloorProps, type PropCollider } from "./props";
import { mulberry32, type Rng } from "./rng";

const C = CELL_SIZE, H = CEILING_HEIGHT;
/** nothing above this height can be walked into */
const HEAD = 1.6;

export const DRESS_MIX = {
  timber_shafts: { growth: 0.3, claws: 0.2, hands: 0.08, smear: 0.16, figure: 0.05, growthKey: "flesh" },
  seepage: { growth: 0.36, claws: 0.08, hands: 0.22, smear: 0.1, figure: 0.06, growthKey: "bone" },
  sub_basalt: { growth: 0.22, claws: 0.18, hands: 0.18, smear: 0.28, figure: 0.06, growthKey: "flesh" },
  scribble_core: { growth: 0.34, claws: 0.2, hands: 0.08, smear: 0.1, figure: 0.26, growthKey: "flesh" },
} as const satisfies Record<Biome, unknown>;

export interface Face { cx: number; cy: number; side: number }
/** side: 0 = north wall, 1 = south, 2 = west, 3 = east */
const SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;

/** the same per-cell stream meshBuilder.ts uses */
export const dressRng = (level: Level, cx: number, cy: number, salt: number): Rng =>
  mulberry32((level.seed + Math.imul(cx + 1, 73856093) + Math.imul(cy + 1, 19349663) + salt * 83492791) >>> 0);

/** World x/z of a wall-local point: s metres along the face, `out` metres off the wall. */
export function faceXZ(f: Face, s: number, out: number): [number, number] {
  const x0 = f.cx * C, z0 = f.cy * C;
  switch (f.side) {
    case 0: return [x0 + C / 2 + s, z0 + out];
    case 1: return [x0 + C / 2 - s, z0 + C - out];
    case 2: return [x0 + out, z0 + C / 2 - s];
    default: return [x0 + C - out, z0 + C / 2 + s];
  }
}

/** The exit-room wall replaced by the freight elevator's mirror: nothing grows there. */
export function mirrorFaceFor(level: Level): Face | null {
  const room = level.rooms.find((r) => r.kind === "exit");
  if (!room || !hasFreightElevator(level.floor)) return null;
  const mx = room.x + 1, my = room.y + 1;
  const cands: Face[] = [{ cx: mx, cy: room.y, side: 0 }, { cx: mx, cy: room.y + 2, side: 1 }, { cx: room.x, cy: my, side: 2 }, { cx: room.x + 2, cy: my, side: 3 }];
  return cands.find((c) => !isWalkable(level, c.cx + SIDES[c.side]![0], c.cy + SIDES[c.side]![1])) ?? null;
}

/** cells that already hold a crate, bench, console or the like */
const propCells = (level: Level, biome: Biome): Set<number> =>
  new Set(baseFloorProps(level, biome).colliders.map((c) => Math.floor(c.cz / C) * level.w + Math.floor(c.cx / C)));

/** Cells that stay bare: base props, secrets, doors, the breaker, ore, lockers, stations, notes, story pieces and both lift rooms. */
export function dressClear(level: Level, biome: Biome, story: readonly StoryPiece[]): Set<number> {
  const clear = propCells(level, biome);
  const mark = (cx: number, cy: number) => clear.add(cy * level.w + cx);
  const f = level.features;
  for (const d of f?.doors ?? []) mark(d.cx, d.cy);
  for (const s of f?.secrets ?? []) mark(s.cx, s.cy);
  for (const o of f?.ore ?? []) mark(o.cx, o.cy);
  if (f?.panel) mark(f.panel.cx, f.panel.cy);
  const mid = midrunCells(level);
  for (const [cx, cy] of mid) mark(cx, cy);
  for (const d of computeDens(level, mid)) mark(d.cx, d.cy);
  // a piece sits on its wall face; the cell is the one just off it
  for (const p of story) mark(Math.floor((p.x + Math.sin(p.yaw) * 0.5) / C), Math.floor((p.z + Math.cos(p.yaw) * 0.5) / C));
  for (const r of level.rooms) if (r.kind === "exit" || r.kind === "spawn") {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) mark(x, y);
  }
  return clear;
}

/** wall-local point: [s, y, out] */
export type WallPt = [number, number, number];
export interface WallGrowth {
  fingers: { pts: WallPt[]; r: number }[];
  sacs: { at: WallPt; rad: number; tall: number; rx: number; ry: number }[];
}

/** Growth on one wall face. Consumes `r` exactly as the decals that follow expect. */
export function wallGrowth(r: Rng, biome: Biome): WallGrowth {
  const rnd = (a: number, b: number) => a + r() * (b - a);
  const out: WallGrowth = { fingers: [], sacs: [] };
  if (r() >= DRESS_MIX[biome].growth) return out;
  const s = rnd(-1.6, 1.6);
  const n = 2 + Math.floor(r() * 3);
  for (let k = 0; k < n; k++) {
    const s2 = s + rnd(-0.9, 0.9);
    const top = rnd(1.6, H - 0.15);
    const pts: WallPt[] = [[s + rnd(-0.15, 0.15), 0, 0.14], [(s + s2) / 2 + rnd(-0.35, 0.35), top * 0.5, rnd(0.08, 0.26)], [s2, top, 0.1]];
    if (top > H - 0.9) pts.push([s2 + rnd(-0.4, 0.4), H - 0.08, 0.3], [s2 + rnd(-0.7, 0.7), H - rnd(0.15, 0.55), rnd(0.7, 1.3)]);
    out.fingers.push({ pts, r: rnd(0.09, 0.2) });
  }
  if (r() < 0.45) for (let k = 0; k < 4; k++) {
    const rad = rnd(0.07, 0.19);
    out.sacs.push({ at: [s + rnd(-0.4, 0.4), H - rnd(0.25, 0.8), 0.14], rad, tall: rnd(1.1, 1.7), rx: r() * 3, ry: r() * 3 });
  }
  return out;
}

/** true when the cell is a straight corridor: "ew" runs east-west (walls north and south) */
export function corridorAxis(level: Level, cx: number, cy: number): "ew" | "ns" | null {
  if (level.cells[cy * level.w + cx] !== Cell.Floor) return null;
  const open = (dx: number, dy: number) => isWalkable(level, cx + dx, cy + dy);
  if (!open(0, -1) && !open(0, 1) && open(-1, 0) && open(1, 0)) return "ew";
  if (!open(-1, 0) && !open(1, 0) && open(0, -1) && open(0, 1)) return "ns";
  return null;
}

export interface Rib {
  /** [across, y, along] from the cell centre */
  pts: [number, number, number][];
  thick: number;
  spikes: { j: number; len: number; rx: number; rz: number }[];
}

export interface CellDressing {
  smear: { dx: number; dz: number; w: number; len: number; yaw: number } | null;
  ribs: Rib[];
  /** the cell's stream, positioned for the biome litter that follows */
  r: Rng;
}

/** The floor stain and corridor ribs of one walkable cell. */
export function cellDressing(level: Level, biome: Biome, cx: number, cy: number): CellDressing {
  const r = dressRng(level, cx, cy, 50);
  const rnd = (a: number, b: number) => a + r() * (b - a);
  const smear = r() < DRESS_MIX[biome].smear ? { dx: rnd(-0.8, 0.8), dz: rnd(-0.8, 0.8), w: rnd(1.6, 2.4), len: rnd(2.8, 4.2), yaw: rnd(0, Math.PI * 2) } : null;
  const ribs: Rib[] = [];
  if (corridorAxis(level, cx, cy) && r() < 0.34) {
    const n = 2 + Math.floor(r() * 2);
    for (let k = 0; k < n; k++) {
      const s = -1.2 + k * 1.1 + rnd(-0.25, 0.25);
      const pts: Rib["pts"] = [
        [-1.86, 0, s], [-1.66, rnd(1, 1.5), s + rnd(-0.25, 0.25)], [rnd(-1.6, -1.3), rnd(2.5, 2.8), s + rnd(-0.3, 0.3)],
        [rnd(-0.5, 0.5), H - rnd(0.08, 0.45), s + rnd(-0.5, 0.5)],
        [rnd(1.3, 1.6), rnd(2.5, 2.8), s + rnd(-0.3, 0.3)], [1.66, rnd(1, 1.5), s + rnd(-0.25, 0.25)], [1.86, 0, s],
      ];
      const thick = rnd(0.1, 0.17);
      const spikes = [2, 3, 4].map((j) => ({ j, len: rnd(0.2, 0.6), rx: rnd(-0.4, 0.4), rz: rnd(-0.4, 0.4) }));
      ribs.push({ pts, thick, spikes });
    }
  }
  return { smear, ribs, r };
}

export interface RoomRib { x: number; z: number; side: -1 | 1; room: number }

/** Seepage loot rooms arch with giant ribs. A foot only stands where there is rock behind it, never in a way in. */
export function roomRibs(level: Level, biome: Biome): RoomRib[] {
  if (biome !== "seepage") return [];
  const out: RoomRib[] = [];
  const busy = propCells(level, biome);
  level.rooms.filter((q) => q.kind === "loot").slice(0, 3).forEach((room, n) => {
    const x0 = room.x * C, z0 = room.y * C, w = room.w * C, d = room.h * C;
    for (let k = 0; k < 4; k++) {
      const z = z0 + 0.7 + (k * (d - 1.4)) / 3, cy = Math.floor(z / C);
      for (const side of [-1, 1] as const) {
        const edge = side < 0 ? room.x : room.x + room.w - 1;
        if (isWalkable(level, edge + side, cy) || busy.has(cy * level.w + edge)) continue;
        out.push({ x: x0 + w / 2 + side * (w / 2 - 0.2), z, side, room: n });
      }
    }
  });
  return out;
}

/** Story pieces big enough to stop a body: [from, to] along the wall and how far they reach off it. The rest is litter. */
export const STORY_SOLIDS: Readonly<Record<string, ReadonlyArray<readonly [number, number, number]>>> = {
  bell_frame: [[-1.45, -1.25, 0.32], [1.25, 1.45, 0.32]],
  submerged_hoist: [[-0.97, 1.27, 0.34]],
  choir_pillar: [[-0.6, 0.6, 0.36]],
  lunch_bench: [[-0.7, 0.7, 0.36]],
  tally_post: [[-0.13, 0.13, 0.28]],
  rail_switch: [[-0.4, 0.45, 0.36]],
  sump_gauge: [[-0.26, 0.26, 0.3]],
  pump_bell: [[-0.25, 0.25, 0.35]],
  boot_rack: [[-0.6, 0.6, 0.34]],
  core_drill: [[-0.5, 1.2, 0.35]],
  survey_tripod: [[-0.4, 0.4, 0.38]],
  breaker_desk: [[-0.6, 0.6, 0.36]],
  paper_stack: [[-0.3, 0.3, 0.34]],
  remains: [[-0.45, 0.45, 0.75]],
};

/** boxes reach a little back into the rock so there is no seam; their centre must stay on the floor (every depth is more than this) */
const BACK = 0.18;

type Box = Extract<PropCollider, { kind: "box" }>;

/**
 * A slot too narrow to stand in, between two growths on one wall or across a corner, would squeeze a body from both sides.
 * Close it by stretching one of them along its own wall, never further out into the passage.
 */
function closeSlots(walls: { side: number; box: Box }[]): void {
  for (const a of walls) for (const b of walls) {
    if (a === b) continue;
    const alongX = a.side < 2; // north and south walls run along x
    const [p, q] = alongX ? [a.box.cx, b.box.cx] : [a.box.cz, b.box.cz];
    const [hp, hq] = alongX ? [a.box.hx, b.box.hx] : [a.box.hz, b.box.hz];
    const across = alongX ? Math.abs(a.box.cz - b.box.cz) - a.box.hz - b.box.hz : Math.abs(a.box.cx - b.box.cx) - a.box.hx - b.box.hx;
    const gap = Math.abs(p - q) - hp - hq;
    if (across > 0 || gap <= 0 || gap >= 0.75) continue;
    const shift = (Math.sign(q - p) * gap) / 2;
    if (alongX) { a.box.cx += shift; a.box.hx += gap / 2; } else { a.box.cz += shift; a.box.hz += gap / 2; }
  }
}

function faceBox(f: Face, s0: number, s1: number, depth: number, tag: string): PropCollider {
  const [ax, az] = faceXZ(f, s0, -BACK), [bx, bz] = faceXZ(f, s1, depth);
  return { kind: "box", cx: (ax + bx) / 2, cz: (az + bz) / 2, hx: Math.abs(bx - ax) / 2, hz: Math.abs(bz - az) / 2, tag };
}

export function dressColliders(level: Level, biome: Biome): PropCollider[] {
  const out: PropCollider[] = [];
  const story = planFloorStory(level, biome);
  for (const p of story) {
    for (const [s0, s1, depth] of STORY_SOLIDS[p.kind === "remains" ? "remains" : p.id] ?? []) {
      // local +x (along) and +z (out), turned by the piece's yaw
      const c = Math.cos(p.yaw), n = Math.sin(p.yaw);
      const at = (x: number, z: number): [number, number] => [p.x + c * x + n * z, p.z - n * x + c * z];
      const [ax, az] = at(s0, -BACK), [bx, bz] = at(s1, depth);
      out.push({ kind: "box", cx: (ax + bx) / 2, cz: (az + bz) / 2, hx: Math.abs(bx - ax) / 2, hz: Math.abs(bz - az) / 2, tag: `story_${p.id}` });
    }
  }

  // one box per wall face, however much grows on it: overlapping boxes would fight each other over a body between them
  const faces = new Map<string, { f: Face; lo: number; hi: number; deep: number; tag: string }>();
  const grow = (f: Face, lo: number, hi: number, deep: number, tag: string) => {
    const key = `${f.cx},${f.cy},${f.side}`, had = faces.get(key);
    if (!had) faces.set(key, { f, lo, hi, deep, tag });
    else { had.lo = Math.min(had.lo, lo); had.hi = Math.max(had.hi, hi); had.deep = Math.max(had.deep, deep); }
  };

  const clear = dressClear(level, biome, story);
  const mirror = mirrorFaceFor(level);
  for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
    if (!isWalkable(level, cx, cy) || clear.has(cy * level.w + cx)) continue;
    for (let side = 0; side < 4; side++) {
      if (isWalkable(level, cx + SIDES[side]![0], cy + SIDES[side]![1])) continue;
      if (mirror && mirror.cx === cx && mirror.cy === cy && mirror.side === side) continue;
      let lo = Infinity, hi = -Infinity, deep = 0;
      const take = (s: number, o: number, r: number) => { lo = Math.min(lo, s - r); hi = Math.max(hi, s + r); deep = Math.max(deep, o + r); };
      for (const f of wallGrowth(dressRng(level, cx, cy, 40 + side), biome).fingers) {
        for (let i = 0; i + 1 < f.pts.length; i++) {
          const a = f.pts[i]!, b = f.pts[i + 1]!, r = f.r * (1 - (i / f.pts.length) * 0.75);
          if (a[1] >= HEAD) continue;
          const t = b[1] > HEAD ? (HEAD - a[1]) / (b[1] - a[1]) : 1; // the part below head height
          take(a[0], a[2], r);
          take(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t, r);
        }
      }
      if (deep > 0) grow({ cx, cy, side }, lo, hi, deep, "growth");
    }

    const axis = corridorAxis(level, cx, cy);
    if (!axis) continue;
    for (const rib of cellDressing(level, biome, cx, cy).ribs) {
      const depth = C / 2 - 1.66 + rib.thick;
      for (const [foot, knee, side] of [[0, 1, axis === "ew" ? 0 : 2], [6, 5, axis === "ew" ? 1 : 3]] as const) {
        // `along` is +x or +z; faces 1 and 2 count s the other way
        const sign = side === 1 || side === 2 ? -1 : 1;
        const a = rib.pts[foot]![2] * sign, b = rib.pts[knee]![2] * sign;
        grow({ cx, cy, side }, Math.min(a, b) - rib.thick, Math.max(a, b) + rib.thick, depth, "rib");
      }
    }
  }

  for (const rib of roomRibs(level, biome)) {
    const cx = Math.floor(rib.x / C), cy = Math.floor(rib.z / C), s = (rib.z - (cy + 0.5) * C) * rib.side;
    grow({ cx, cy, side: rib.side < 0 ? 2 : 3 }, s - 0.19, s + 0.19, 0.42, "room_rib");
  }

  const walls = [...faces.values()].map((b) => ({ side: b.f.side, box: faceBox(b.f, Math.max(-1.9, b.lo), Math.min(1.9, b.hi), Math.min(0.6, b.deep), b.tag) as Box }));
  closeSlots(walls);
  for (const w of walls) out.push(w.box);
  return out;
}
