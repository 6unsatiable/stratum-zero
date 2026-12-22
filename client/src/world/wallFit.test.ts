// Every monster, at every size, with its back to a wall and in corners, is drawn clear of walls and props.
import { generateLevel, Cell } from "../../../shared/levelGen";
import { CELL_SIZE } from "../../../shared/constants";
import { resolveCollision } from "../../../shared/movement";
import { fitMonster, footOf, footOverlap, type Foot, type World } from "./wallFit";
import type { ModelId } from "./monsterModelPlan";

const IDS: ModelId[] = ["alpha_spiral", "eye_cluster", "foreman", "grinning_man", "hollow_miner", "lamp_eater", "matron_static", "mimic", "occupant", "scrivener", "shadow_tall", "shadowcaster", "spiral_hound", "static_husk", "surveyor", "tessellate", "tick_heap", "weight"];
const CLIPS = ["*", "strike", "tell", "stagger", "death", "run", "howl", "roar"];
let fails = 0, runs = 0, shrunk = 0, minScale = 1, unfit = 0;
const far: number[] = [], calm: number[] = [];
for (const [floor, seed] of [[1, 7], [2, 11], [5, 3], [8, 21], [10, 5]] as const) {
  const level = generateLevel(seed, floor), w: World = { level };
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < level.w && y < level.h && level.cells[y * level.w + x] !== Cell.Wall;
  const spots: Array<[number, number]> = []; // where the server could stand one: against a wall, or in a corner
  for (let y = 1; y < level.h - 1; y++) for (let x = 1; x < level.w - 1; x++) {
    if (!open(x, y)) continue;
    const walls = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => !open(x + dx!, y + dy!));
    if (!walls.length) continue;
    let px = (x + 0.5) * CELL_SIZE, pz = (y + 0.5) * CELL_SIZE;
    for (const [dx, dy] of walls) { px += dx! * 1.6; pz += dy! * 1.6; }
    spots.push(resolveCollision(level, px, pz, 0.4));
  }
  const step = Math.max(1, Math.floor(spots.length / 24));
  for (let s = 0; s < spots.length; s += step) for (const id of IDS) for (const clip of CLIPS) {
    const at = spots[s]!, base = footOf(id, clip)!;
    // the player stands in the open, at each of 4 sides, within melee range; the monster faces them
    for (let a = 0; a < 4; a++) {
      const cam = resolveCollision(level, at[0] + Math.sin(a * Math.PI / 2) * 1.0, at[1] + Math.cos(a * Math.PI / 2) * 1.0, 0.4);
      const dx = at[0] - cam[0], dz = at[1] - cam[1], d = Math.hypot(dx, dz);
      if (d < 0.3) continue;
      const k = id === "foreman" ? 1.5 : 1, min = 2.1 * k;
      const to: [number, number] = d < min ? [cam[0] + (dx / d) * min, cam[1] + (dz / d) * min] : [...at];
      const yaw = Math.atan2(dx, dz); // front (-Z) towards the camera
      const f = base.map((v) => v * k) as Foot;
      f[2] = Math.max(f[2], Math.min(footOf(id, "*")![2] * k, -Math.min(d, min)));
      const r = fitMonster(w, at, to, yaw, f);
      const over = footOverlap(w, r.x, r.z, yaw, f.map((v) => v * r.scale) as Foot);
      const moved = Math.hypot(r.x - at[0], r.z - at[1]); far.push(moved); if (clip === "*" && id !== "foreman" && id !== "matron_static") calm.push(moved); runs++; if (r.scale < 1) shrunk++; minScale = Math.min(minScale, r.scale);
      if (over > 0.01) { fails++; if (r.scale < 0.35) unfit++; if (fails < 6) console.log("inside wall", { floor, seed, id, clip, at, over, r }); }
    }
  }
}
console.log(`wallFit: ${runs} placements, ${fails} inside a wall or prop, ${shrunk} shrunk to fit (smallest ${minScale.toFixed(2)}, unfit ${unfit})`);
const pc = (a: number[], q: number) => a.sort((x, y) => x - y)[Math.floor((a.length - 1) * q)]!.toFixed(2);
console.log(`moved from the server spot (median, 95%, 99%, worst): all ${[0.5, 0.95, 0.99, 1].map((q) => pc(far, q)).join(" ")}; ordinary monsters standing ${[0.5, 0.95, 0.99, 1].map((q) => pc(calm, q)).join(" ")}`);
if (fails || runs < 10000) process.exit(1);
