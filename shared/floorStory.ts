// What is written on the walls and left lying around (SOUL S09/S13, FUN_SCARE B5). Placement is a pure function of the level, so every
// player sees the same thing without any network traffic. Nothing here collides: each piece hugs a wall within the gap the player's own
// radius keeps them out of, lies flat on the floor, or hangs above head height.
import { CELL_SIZE } from "./constants";
import { computeDens } from "./dens";
import { Cell, type Level } from "./levelGen";
import { MEMOS } from "./memos";
import { midrunCells } from "./midrun";
import { baseFloorProps } from "./props";
import { floorSeed, mulberry32, rngShuffle } from "./rng";
import { VIGNETTES, type VignetteDef } from "./vignettes";

export type StoryKind = "sign" | "landmark" | "vignette" | "remains";
export interface StoryPiece {
  kind: StoryKind;
  /** memo / vignette / landmark / remains id */
  id: string;
  /** point on the wall face at floor height */
  x: number; z: number;
  /** yaw that turns +Z to point out of the wall */
  yaw: number;
  title: string;
  text: string;
  style?: "poster" | "memo" | "graffiti" | "apophenia";
}

/** One unforgettable thing per biome. */
export const LANDMARKS: Readonly<Record<VignetteDef["biome"], { id: string; title: string; text: string }>> = {
  timber_shafts: { id: "bell_frame", title: "The Bell Frame", text: "An oak shift bell three times too big for this road. The rope still swings once a minute." },
  seepage: { id: "submerged_hoist", title: "The Sunken Hoist", text: "A brass winch half under black water. Clean oil on a cable nobody should be running." },
  sub_basalt: { id: "choir_pillar", title: "The Choir Pillar", text: "A basalt column drilled with neat pipe holes. The draught hums one steady note." },
  scribble_core: { id: "chalk_sundial", title: "The Chalk Sundial", text: "Chalk arcs ruled around a single nail. There is no sun down here to cast it." },
};

export const REMAINS: readonly { id: string; title: string; text: string }[] = [
  { id: "rem_sitting", title: "A miner, sitting", text: "Sat down to rest the lamp. Tag 17. The tin beside them is still full." },
  { id: "rem_counting", title: "A miner and a tally", text: "Chalk strokes on the wall, counting up to four. The fifth was started." },
  { id: "rem_boots", title: "A miner, boots off", text: "Boots set side by side, laces tucked. They meant to stay a while." },
  { id: "rem_radio", title: "A miner with a radio", text: "The radio is switched on and turned all the way down. Leave it there." },
  { id: "rem_note", title: "A miner holding a page", text: "The page reads: if you find me, count your squad before you count me." },
];

export function planFloorStory(level: Level, biome: VignetteDef["biome"], themeId = ""): StoryPiece[] {
  const rng = mulberry32((floorSeed(level.seed, level.floor) ^ 0x5709e7) >>> 0);
  const taken = new Set<number>();
  const mark = (cx: number, cy: number) => taken.add(cy * level.w + cx);
  const f = level.features;
  for (const d of f?.doors ?? []) mark(d.cx, d.cy);
  for (const s of f?.secrets ?? []) mark(s.cx, s.cy);
  for (const o of f?.ore ?? []) mark(o.cx, o.cy);
  if (f?.panel) mark(f.panel.cx, f.panel.cy);
  const mid = midrunCells(level);
  for (const [cx, cy] of mid) mark(cx, cy);
  for (const d of computeDens(level, mid)) mark(d.cx, d.cy);

  const wall = (cx: number, cy: number) => cx < 0 || cy < 0 || cx >= level.w || cy >= level.h || level.cells[cy * level.w + cx] === Cell.Wall;
  const props = baseFloorProps(level, biome).buckets;
  const faces: Array<{ cx: number; cy: number; x: number; z: number; yaw: number }> = [];
  for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
    if (level.cells[cy * level.w + cx] !== Cell.Floor || taken.has(cy * level.w + cx) || props.get(cy * level.w + cx)?.length) continue;
    const mx = (cx + 0.5) * CELL_SIZE, mz = (cy + 0.5) * CELL_SIZE, h = CELL_SIZE / 2;
    if (wall(cx, cy - 1)) faces.push({ cx, cy, x: mx, z: mz - h, yaw: 0 });
    if (wall(cx, cy + 1)) faces.push({ cx, cy, x: mx, z: mz + h, yaw: Math.PI });
    if (wall(cx - 1, cy)) faces.push({ cx, cy, x: mx - h, z: mz, yaw: Math.PI / 2 });
    if (wall(cx + 1, cy)) faces.push({ cx, cy, x: mx + h, z: mz, yaw: -Math.PI / 2 });
  }
  rngShuffle(rng, faces);

  const out: StoryPiece[] = [];
  const used: Array<{ cx: number; cy: number }> = [];
  /** next free face, at least `gap` cells from everything already placed */
  const take = (gap: number) => {
    const i = faces.findIndex((c) => used.every((u) => Math.abs(u.cx - c.cx) + Math.abs(u.cy - c.cy) >= gap));
    if (i < 0) return null;
    const [c] = faces.splice(i, 1);
    used.push(c!);
    return c!;
  };
  const put = (kind: StoryKind, d: { id: string; title: string; text: string }, gap: number, style?: StoryPiece["style"]) => {
    const c = take(gap) ?? take(1);
    if (c) out.push({ kind, id: d.id, title: d.title, text: d.text, x: c.x, z: c.z, yaw: c.yaw, ...(style ? { style } : {}) });
  };

  put("landmark", LANDMARKS[biome], 3);
  // not filtered by theme: these are solid, and collision is computed from the level alone
  const themed = VIGNETTES.filter((v) => v.biome === biome);
  rngShuffle(rng, themed);
  for (const v of themed.slice(0, 2)) put("vignette", { id: v.id, title: v.name, text: v.inspectText }, 3);
  if (level.floor >= 2) {
    const pool = [...REMAINS];
    rngShuffle(rng, pool);
    for (const r of pool.slice(0, level.floor >= 5 ? 2 : 1)) put("remains", r, 3);
  }
  const memos = MEMOS.filter((m) => (m.floorMin ?? 1) <= level.floor && level.floor <= (m.floorMax ?? 99) && (!m.theme || m.theme.includes(themeId)));
  rngShuffle(rng, memos);
  const TITLES = { poster: "Poster", memo: "Memo", graffiti: "Scratched on the wall", apophenia: "A note" } as const;
  for (const m of memos.slice(0, 5)) put("sign", { id: m.id, title: TITLES[m.kind], text: m.text }, 2, m.kind);
  return out;
}

/** The piece a player is reading: close, and roughly in front of them. `fx`/`fz` is the unit view direction. */
export function storyInView(pieces: readonly StoryPiece[], px: number, pz: number, fx: number, fz: number, reach = 2.8): StoryPiece | null {
  let best: StoryPiece | null = null, bd = reach;
  for (const s of pieces) {
    const dx = s.x - px, dz = s.z - pz, d = Math.hypot(dx, dz);
    if (d >= bd) continue;
    // in front of the wall (not through it), and looked at
    if (-dx * Math.sin(s.yaw) - dz * Math.cos(s.yaw) <= 0) continue;
    if (d > 0.01 && (dx * fx + dz * fz) / d < 0.75) continue;
    best = s; bd = d;
  }
  return best;
}
