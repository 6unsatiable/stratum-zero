import assert from "node:assert/strict";
import { CELL_SIZE } from "./constants";
import { planFloorStory } from "./floorStory";
import { biomeForFloor } from "./constants";
import { generateLevel, isWalkable, type Level } from "./levelGen";
import { PLAYER_RADIUS, resolveCollision } from "./movement";
import { baseFloorProps, computeFloorProps, type PropCollider } from "./props";
import { STORY_SOLIDS } from "./dressing";

const STEP = 0.25;
/** flood a disc of radius `r` across the floor from spawn; returns a lookup of the points it can stand on */
function reach(level: Level, list: readonly PropCollider[], r: number) {
  const W = Math.round((level.w * CELL_SIZE) / STEP), H = Math.round((level.h * CELL_SIZE) / STEP);
  const solid = new Uint8Array(W * H);
  const fill = (x0: number, z0: number, x1: number, z1: number, hit: (x: number, z: number) => boolean) => {
    for (let j = Math.max(0, Math.floor(z0 / STEP)); j <= Math.min(H - 1, Math.ceil(z1 / STEP)); j++)
      for (let i = Math.max(0, Math.floor(x0 / STEP)); i <= Math.min(W - 1, Math.ceil(x1 / STEP)); i++) if (hit(i * STEP, j * STEP)) solid[j * W + i] = 1;
  };
  const box = (ax: number, az: number, bx: number, bz: number) =>
    fill(ax - r, az - r, bx + r, bz + r, (x, z) => Math.hypot(x - Math.max(ax, Math.min(x, bx)), z - Math.max(az, Math.min(z, bz))) < r - 1e-6);
  for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) if (!isWalkable(level, cx, cy)) box(cx * CELL_SIZE, cy * CELL_SIZE, (cx + 1) * CELL_SIZE, (cy + 1) * CELL_SIZE);
  for (const c of list) {
    if (c.kind === "box") box(c.cx - c.hx, c.cz - c.hz, c.cx + c.hx, c.cz + c.hz);
    else fill(c.cx - c.r - r, c.cz - c.r - r, c.cx + c.r + r, c.cz + c.r + r, (x, z) => Math.hypot(x - c.cx, z - c.cz) < c.r + r);
  }
  const seen = new Uint8Array(W * H);
  const room = level.rooms.find((q) => q.kind === "spawn")!;
  const sx = Math.round(((room.x + room.w / 2) * CELL_SIZE) / STEP), sz = Math.round(((room.y + room.h / 2) * CELL_SIZE) / STEP);
  const q = [sz * W + sx];
  assert.ok(!solid[q[0]!], "spawn point is clear");
  seen[q[0]!] = 1;
  for (let k = 0; k < q.length; k++) {
    const at = q[k]!;
    for (const n of [at - 1, at + 1, at - W, at + W]) if (n >= 0 && n < W * H && !seen[n] && !solid[n]) { seen[n] = 1; q.push(n); }
  }
  /** can the disc get within `near` metres of (x, z)? */
  return (x: number, z: number, near: number) => {
    for (let j = Math.floor((z - near) / STEP); j <= Math.ceil((z + near) / STEP); j++)
      for (let i = Math.floor((x - near) / STEP); i <= Math.ceil((x + near) / STEP); i++)
        if (seen[j * W + i] && Math.hypot(i * STEP - x, j * STEP - z) <= near) return true;
    return false;
  };
}

const SEEDS = Number(process.env.SEEDS ?? 40);
let checked = 0, solids = 0;
for (let seed = 1; seed <= SEEDS; seed++) for (const floor of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12]) {
  const level = generateLevel(seed * 7919, floor);
  const base = baseFloorProps(level).colliders, all = computeFloorProps(level).colliders;
  solids += all.length - base.length;
  // the player and the widest enemy must still get everywhere they could before
  for (const r of [PLAYER_RADIUS, 0.8]) {
    const before = reach(level, base, r), after = reach(level, all, r);
    for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
      if (!isWalkable(level, cx, cy)) continue;
      const x = (cx + 0.5) * CELL_SIZE, z = (cy + 0.5) * CELL_SIZE;
      if (before(x, z, 1.5)) { checked++; assert.ok(after(x, z, 1.5), `cut off: seed ${seed} floor ${floor} cell ${cx},${cy} radius ${r}`); }
    }
  }
  // no cell centre (where enemies, keys, fuses and stalls are put) is inside dressing
  for (const c of all.slice(base.length)) {
    assert.equal(c.kind, "box");
    if (c.kind !== "box") continue;
    for (let cy = 0; cy < level.h; cy++) for (let cx = 0; cx < level.w; cx++) {
      if (!isWalkable(level, cx, cy)) continue;
      const x = (cx + 0.5) * CELL_SIZE, z = (cy + 0.5) * CELL_SIZE;
      assert.ok(Math.hypot(x - Math.max(c.cx - c.hx, Math.min(x, c.cx + c.hx)), z - Math.max(c.cz - c.hz, Math.min(z, c.cz + c.hz))) > 0.8, `centre blocked by ${c.tag}: seed ${seed} floor ${floor} cell ${cx},${cy}`);
    }
  }
  // every solid story piece stops a body walking straight at it, and theme never moves one
  for (const p of planFloorStory(level, biomeForFloor(floor))) {
    if (!STORY_SOLIDS[p.kind === "remains" ? "remains" : p.id]) continue;
    const s = p.id === "bell_frame" ? 1.35 : 0, nx = Math.sin(p.yaw), nz = Math.cos(p.yaw), ax = Math.cos(p.yaw), az = -Math.sin(p.yaw);
    let x = p.x + ax * s + nx * 1.6, z = p.z + az * s + nz * 1.6;
    for (let i = 0; i < 40; i++) [x, z] = resolveCollision(level, x - nx * 0.15, z - nz * 0.15, PLAYER_RADIUS);
    assert.ok((x - p.x) * nx + (z - p.z) * nz > 0.55, `walked into ${p.id}: seed ${seed} floor ${floor}`);
  }
  const solid = (theme: string) => planFloorStory(level, biomeForFloor(floor), theme).filter((p) => p.kind !== "sign");
  assert.deepEqual(solid("flooded_shaft"), solid(""));
}
assert.ok(solids / (SEEDS * 11) > 20, "dressing is really solid");
console.log(`dressing: ok (${SEEDS * 11} floors, ${checked} cells reachable, ${(solids / (SEEDS * 11)).toFixed(0)} solids/floor)`);
