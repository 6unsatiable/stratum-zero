import { CELL_SIZE, FLOOD_SPEED_MULT } from "./constants";
import { isFlooded } from "./features";
import type { Level, Room } from "./levelGen";
import { isWalkable } from "./levelGen";
import { propCollidersAt } from "./props";
import type { Vec3 } from "./types";

/**
 * World space: x = cellX * CELL_SIZE, z = cellY * CELL_SIZE, y up. Cell (cx,cy) spans [cx*C,(cx+1)*C).
 * Yaw 0 looks toward -Z (three.js camera convention). forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw).
 */
export const PLAYER_RADIUS = 0.35;
export const EYE_HEIGHT = 1.6;
export const EYE_HEIGHT_CROUCH = 1.0;
export const WALK_SPEED = 3.2;
export const SPRINT_SPEED = 5.4;
export const CROUCH_SPEED = 1.6;

export const cellToWorldCenter = (cx: number, cy: number): [number, number] => [(cx + 0.5) * CELL_SIZE, (cy + 0.5) * CELL_SIZE];
export const worldToCell = (x: number, z: number): [number, number] => [Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)];
export const roomCenterWorld = (r: Room): [number, number] => [(r.x + r.w / 2) * CELL_SIZE, (r.y + r.h / 2) * CELL_SIZE];
export const spawnWorldPos = (level: Level): Vec3 => {
  const r = level.rooms.find((q) => q.kind === "spawn")!;
  const [x, z] = roomCenterWorld(r);
  return [x, 0, z];
};

export interface MoveInput { move: [number, number]; yaw: number; sprint: boolean; crouch: boolean }
export type BlockFn = (cx: number, cy: number) => boolean; // extra blockers (barricades)

export function moveSpeed(i: Pick<MoveInput, "sprint" | "crouch">, mult = 1): number {
  return (i.crouch ? CROUCH_SPEED : i.sprint ? SPRINT_SPEED : WALK_SPEED) * mult;
}

/** Deterministic circle-vs-grid movement. Identical on client prediction and server authority. Returns new [x,z]. */
export function stepPlayer(level: Level, x: number, z: number, input: MoveInput, dt: number, speedMult = 1, blocked?: BlockFn): [number, number] {
  let [mx, mf] = input.move;
  const len = Math.hypot(mx, mf);
  if (len > 1) { mx /= len; mf /= len; }
  const s = Math.sin(input.yaw), c = Math.cos(input.yaw);
  const [fcx, fcy] = worldToCell(x, z);
  const sp = moveSpeed(input, isFlooded(level, fcx, fcy) ? speedMult * FLOOD_SPEED_MULT : speedMult) * dt;
  let nx = x + (-s * mf + c * mx) * sp;
  let nz = z + (-c * mf - s * mx) * sp;
  return resolveCollision(level, nx, nz, PLAYER_RADIUS, blocked);
}

export function solidAt(level: Level, cx: number, cy: number, blocked?: BlockFn): boolean {
  return !isWalkable(level, cx, cy) || (blocked ? blocked(cx, cy) : false);
}

export function resolveCollision(level: Level, x: number, z: number, r: number, blocked?: BlockFn): [number, number] {
  for (let pass = 0; pass < 2; pass++) {
    const [cx, cy] = worldToCell(x, z);
    const props = propCollidersAt(level, cx, cy);
    if (props) {
      for (const p of props) {
        if (p.kind === "circle") {
          const ddx = x - p.cx, ddz = z - p.cz, minD = r + p.r;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 >= minD * minD) continue;
          if (d2 < 1e-9) { x = p.cx + minD; }
          else { const d = Math.sqrt(d2); x = p.cx + (ddx / d) * minD; z = p.cz + (ddz / d) * minD; }
        } else {
          const minX = p.cx - p.hx, maxX = p.cx + p.hx, minZ = p.cz - p.hz, maxZ = p.cz + p.hz;
          const px = Math.max(minX, Math.min(x, maxX)), pz = Math.max(minZ, Math.min(z, maxZ));
          const ddx = x - px, ddz = z - pz;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 >= r * r) continue;
          if (d2 < 1e-9) {
            const l = x - minX, rr = maxX - x, t = z - minZ, b = maxZ - z, m = Math.min(l, rr, t, b);
            if (m === l) x = minX - r; else if (m === rr) x = maxX + r; else if (m === t) z = minZ - r; else z = maxZ + r;
          } else {
            const d = Math.sqrt(d2);
            x = px + (ddx / d) * r; z = pz + (ddz / d) * r;
          }
        }
      }
    }
    const [wcx, wcy] = worldToCell(x, z);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const ix = wcx + dx, iy = wcy + dy;
      if (!solidAt(level, ix, iy, blocked)) continue;
      const minX = ix * CELL_SIZE, maxX = minX + CELL_SIZE, minZ = iy * CELL_SIZE, maxZ = minZ + CELL_SIZE;
      const px = Math.max(minX, Math.min(x, maxX)), pz = Math.max(minZ, Math.min(z, maxZ));
      const ddx = x - px, ddz = z - pz;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 >= r * r) continue;
      if (d2 < 1e-9) { // center inside solid cell: push out along nearest face
        const l = x - minX, rr = maxX - x, t = z - minZ, b = maxZ - z, m = Math.min(l, rr, t, b);
        if (m === l) x = minX - r; else if (m === rr) x = maxX + r; else if (m === t) z = minZ - r; else z = maxZ + r;
      } else {
        const d = Math.sqrt(d2);
        x = px + (ddx / d) * r; z = pz + (ddz / d) * r;
      }
    }
  }
  return [x, z];
}

/** Grid DDA line-of-sight on the 2D grid (walls + optional blockers). */
export function hasLineOfSight(level: Level, ax: number, az: number, bx: number, bz: number, blocked?: BlockFn): boolean {
  const dist = Math.hypot(bx - ax, bz - az);
  const steps = Math.ceil(dist / (CELL_SIZE / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const [cx, cy] = worldToCell(ax + (bx - ax) * t, az + (bz - az) * t);
    if (solidAt(level, cx, cy, blocked)) return false;
  }
  return true;
}
