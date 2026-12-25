import { ITEMS, NOISE, TICK_MS, affinityMult } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";
import type { Enemy } from "./enemyAI";
import { modStats } from "./mods";

/** Server behaviour for the nail gun, rebar crossbow, dynamite and arc prod. Ammo is the hotbar stack count. */

export const NAIL = { count: 4, spread: 0.03, cdMs: 350, rapidMs: 650, jamAfter: 4, jamMs: 2000 };
export const CROSSBOW = { cdMs: 2000, unawareMult: 1.5 };
export const DYNAMITE = { fuseMs: 1800, radius: 5, selfRadius: 4, selfDmg: 45, cdMs: 900 };
export const ARC = { ticks: 4, everyMs: 300, cdMs: 1500, arcCos: Math.cos((35 * Math.PI) / 180) };

const msToTicks = (ms: number) => Math.max(1, Math.ceil(ms / TICK_MS));

interface Pending {
  fuses: { x: number; z: number; due: number; owner: string; dmg: number }[];
  zaps: { owner: string; due: number; left: number }[];
  nails: Map<string, { heat: number; last: number }>;
  bolts: Set<string>;
}
const pending = new WeakMap<GameRoom, Pending>();
function state(room: GameRoom): Pending {
  let s = pending.get(room);
  if (!s) pending.set(room, (s = { fuses: [], zaps: [], nails: new Map(), bolts: new Set() }));
  return s;
}
export function resetNewWeapons(room: GameRoom): void { pending.delete(room); }
/** A spent crossbow bolt lying in the world: only a miner who carries the crossbow can take it back. */
export function isSpentBolt(room: GameRoom, itemId: string): boolean { return !!pending.get(room)?.bolts.has(itemId); }

function outOfAmmo(room: GameRoom, p: Player, stack: { count: number }): boolean {
  if (stack.count > 0) return false;
  p.nextActionTick = room.tick + msToTicks(300);
  room.notice(p, "Click. Empty.");
  return true;
}

/** First enemy along a ray, stopping at walls. */
function hitscan(room: GameRoom, p: Player, aim: [number, number], range: number): { e: Enemy | null; t: number } {
  let t = room.rayDistance(p.x, p.z, aim[0], aim[1], range, false);
  let best: Enemy | null = null;
  for (const e of room.enemies.getHittable()) {
    const rx = e.x - p.x, rz = e.z - p.z;
    const proj = rx * aim[0] + rz * aim[1];
    if (proj < 0 || proj > t + e.radius) continue;
    const perp = Math.abs(rx * aim[1] - rz * aim[0]);
    if (perp > e.radius) continue;
    const at = Math.max(0, proj - Math.sqrt(e.radius * e.radius - perp * perp));
    if (at <= t) { t = at; best = e; }
  }
  return { e: best, t };
}

function hurt(room: GameRoom, owner: string, itemId: string, e: Enemy, dmg: number, fromX: number, fromZ: number, knock: number): void {
  e.lastHitBy = owner;
  const dealt = Math.round(dmg * affinityMult(itemId, e.archetype));
  const struck = e.takeDamage(dealt, fromX, fromZ, knock, room);
  const killed = struck || !!room.setPiece?.hit(itemId, e, fromX, fromZ);
  room.fxAll("hit", [e.x, 1.2, e.z], dealt);
  if (killed) room.fxAll("shatter", [e.x, 1.2, e.z]);
}

function fireCost(room: GameRoom, p: Player, itemId: string): void {
  const def = ITEMS[itemId]!;
  if (def.lucidityCost) room.lucidity.drain(p, def.lucidityCost);
  const noise = def.noise * modStats(p, itemId).noise;
  room.emitNoise(p.x, p.z, noise, p.id, "gunshot");
  room.fxAll("gunshot", [p.x, 1.4, p.z], noise, itemId);
}

export function fireNailGun(room: GameRoom, p: Player, stack: { count: number }, aim: [number, number]): void {
  if (outOfAmmo(room, p, stack)) return;
  const s = state(room);
  const n = s.nails.get(p.id) ?? { heat: 0, last: -1e9 };
  s.nails.set(p.id, n);
  n.heat = room.tick - n.last <= msToTicks(NAIL.rapidMs) ? n.heat + 1 : 1;
  n.last = room.tick;
  stack.count -= 1;
  fireCost(room, p, "nail_gun");
  const def = ITEMS.nail_gun!, mod = modStats(p, "nail_gun");
  const base = Math.atan2(aim[1], aim[0]);
  const perEnemy = new Map<Enemy, number>();
  for (let i = 0; i < NAIL.count; i++) {
    const a = base + (i - (NAIL.count - 1) / 2) * NAIL.spread;
    const { e } = hitscan(room, p, [Math.cos(a), Math.sin(a)], (def.range ?? 10) * mod.range);
    if (e) perEnemy.set(e, (perEnemy.get(e) ?? 0) + (def.damage ?? 14) * mod.dmg);
  }
  for (const [e, dmg] of perEnemy) hurt(room, p.id, "nail_gun", e, dmg, p.x, p.z, 0.2);
  if (n.heat >= NAIL.jamAfter) {
    n.heat = 0;
    p.nextActionTick = room.tick + msToTicks(NAIL.jamMs);
    room.notice(p, "Jammed! Ease off the trigger.");
    room.fx(p, "flash", [p.x, 1, p.z], 0, "feat:nail_jam"); // so the owner's gun jams even if their own shot count differs
  } else p.nextActionTick = room.tick + msToTicks(NAIL.cdMs * mod.cooldown);
}

export function fireCrossbow(room: GameRoom, p: Player, stack: { count: number }, aim: [number, number]): void {
  if (outOfAmmo(room, p, stack)) return;
  const mod = modStats(p, "rebar_crossbow");
  p.nextActionTick = room.tick + msToTicks(CROSSBOW.cdMs * mod.cooldown);
  stack.count -= 1;
  fireCost(room, p, "rebar_crossbow");
  const def = ITEMS.rebar_crossbow!;
  const { e, t } = hitscan(room, p, aim, (def.range ?? 28) * mod.range);
  if (e) {
    const unaware = e.killable && e.alertLevel() === 0;
    hurt(room, p.id, "rebar_crossbow", e, (def.damage ?? 70) * mod.dmg * (unaware ? CROSSBOW.unawareMult : 1), p.x, p.z, 0.8);
  }
  const back = Math.max(0, t - 0.4); // the bolt lands just short of what stopped it
  const id = room.world.dropBolt(p.x + aim[0] * back, p.z + aim[1] * back);
  state(room).bolts.add(id);
}

export function throwDynamite(room: GameRoom, p: Player, stack: { count: number }, aim: [number, number]): void {
  if (outOfAmmo(room, p, stack)) return;
  const mod = modStats(p, "dynamite");
  p.nextActionTick = room.tick + msToTicks(DYNAMITE.cdMs * mod.cooldown);
  stack.count -= 1;
  const def = ITEMS.dynamite!;
  if (def.lucidityCost) room.lucidity.drain(p, def.lucidityCost);
  const max = (def.range ?? 12) * mod.range;
  // the stick drops at the first monster in the throwing line, else as far as it flies before a wall
  const hit = hitscan(room, p, aim, max);
  const d = hit.e ? hit.t : Math.max(0, hit.t - 0.4);
  const x = p.x + aim[0] * d, z = p.z + aim[1] * d;
  state(room).fuses.push({ x, z, due: room.tick + msToTicks(DYNAMITE.fuseMs), owner: p.id, dmg: mod.dmg });
  room.fxAll("flare_burst", [x, 0.2, z], DYNAMITE.fuseMs); // the lit fuse is visible where it lands
}

export function startArc(room: GameRoom, p: Player, stack: { count: number }): void {
  if (outOfAmmo(room, p, stack)) return;
  p.nextActionTick = room.tick + msToTicks(ARC.cdMs * modStats(p, "arc_prod").cooldown);
  stack.count -= 1;
  fireCost(room, p, "arc_prod");
  state(room).zaps.push({ owner: p.id, due: room.tick, left: ARC.ticks });
}

function explode(room: GameRoom, f: Pending["fuses"][number]): void {
  const def = ITEMS.dynamite!;
  const owner = room.players.get(f.owner);
  const noise = def.noise * (owner ? modStats(owner, "dynamite").noise : 1);
  room.emitNoise(f.x, f.z, noise, f.owner, "gunshot");
  room.fxAll("gunshot", [f.x, 1, f.z], noise, "dynamite");
  room.fxAll("flash", [f.x, 0.8, f.z], 0, "feat:blast");
  for (const e of room.enemies.getHittable()) {
    const d = Math.hypot(e.x - f.x, e.z - f.z);
    if (d - e.radius > DYNAMITE.radius || !room.lineClear(f.x, f.z, e.x, e.z, false)) continue;
    hurt(room, f.owner, "dynamite", e, (def.damage ?? 120) * f.dmg * Math.max(0.3, 1 - d / (DYNAMITE.radius + 1)), f.x, f.z, 2.5);
    e.stagger(1500);
  }
  for (const q of room.players.values()) {
    const d = Math.hypot(q.x - f.x, q.z - f.z);
    if (q.state !== "alive" || d > DYNAMITE.selfRadius || !room.lineClear(f.x, f.z, q.x, q.z, false)) continue;
    room.damagePlayer(q, Math.round(DYNAMITE.selfDmg * Math.max(0.3, 1 - d / (DYNAMITE.selfRadius + 1))), f.x, f.z, 1.5, q.id === f.owner ? "own_dynamite" : "dynamite");
  }
  if (owner) room.world.blastAt(owner, f.x, f.z, DYNAMITE.radius - 1);
}

/** Per tick: burning fuses and running arc channels. */
export function updateNewWeapons(room: GameRoom): void {
  const s = pending.get(room);
  if (!s) return;
  for (let i = s.fuses.length - 1; i >= 0; i--) {
    const f = s.fuses[i]!;
    if (room.tick < f.due) continue;
    s.fuses.splice(i, 1);
    explode(room, f);
  }
  const def = ITEMS.arc_prod!;
  for (let i = s.zaps.length - 1; i >= 0; i--) {
    const z = s.zaps[i]!;
    const p = room.players.get(z.owner);
    if (!p || p.state !== "alive") { s.zaps.splice(i, 1); continue; }
    if (room.tick < z.due) continue;
    const aim: [number, number] = [-Math.sin(p.yaw), -Math.cos(p.yaw)];
    room.fxAll("flash", [p.x + aim[0], 1.1, p.z + aim[1]], 0, "feat:arc");
    const mod = modStats(p, "arc_prod");
    room.emitNoise(p.x, p.z, NOISE.clang * 0.5 * mod.noise, p.id, "clang");
    for (const e of room.enemies.getHittable()) {
      const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz);
      if (d - e.radius > (def.range ?? 2) * mod.range) continue;
      if (d > 0.4 && (dx * aim[0] + dz * aim[1]) / d < ARC.arcCos) continue;
      if (!room.lineClear(p.x, p.z, e.x, e.z, false)) continue;
      hurt(room, p.id, "arc_prod", e, (def.damage ?? 18) * mod.dmg, p.x, p.z, 0.1);
      e.stagger(350);
    }
    z.due = room.tick + msToTicks(ARC.everyMs);
    if (--z.left <= 0) s.zaps.splice(i, 1);
  }
}
