import { critBonus, modStats } from "./mods";
import { SLEDGE_CHARGE, CELL_SIZE, ITEMS, affinityMult, mutatorExtras, NOISE, TICK_MS, MAX_LUCIDITY, type ActionKind, type Vec3 } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { EMPTY_SLOT, medChannelMs, medHeal, type Player } from "../rooms/state";
import { handleToolAction } from "./tools";
import { seenSpot } from "./lag";
import type { Enemy } from "./enemyAI";

export interface ActionMsg { kind: ActionKind; slot: number; dir: [number, number, number]; targetId?: string }

const msToTicks = (ms: number) => Math.max(1, Math.ceil(ms / TICK_MS));
export const MEDKIT_MS = 3000;
export const HAND_REVIVE_MS = 6000;
export const ROAD_FLARE_MS = 20_000;
export const FLARE_SHOT_MS = 8000;
export const ZONE_RADIUS = 8;

function aimXZ(p: Player, dir: [number, number, number]): [number, number] {
  const l = Math.hypot(dir[0], dir[2]);
  if (l < 0.05) return [-Math.sin(p.yaw), -Math.cos(p.yaw)];
  return [dir[0] / l, dir[2] / l];
}

function consume(p: Player, slot: number): void {
  const s = p.hotbar[slot];
  if (!s || !s.itemId) return;
  s.count -= 1;
  if (s.count <= 0) p.hotbar[slot] = EMPTY_SLOT();
}

/** Entry point for primary / secondary / use actions. interact + ping + reality_check are handled by the room. */
export function handleAction(room: GameRoom, p: Player, msg: ActionMsg): void {
  if (p.state !== "alive") return;
  const slot = Number.isInteger(msg.slot) && msg.slot >= 0 && msg.slot < p.hotbar.length ? msg.slot : p.sel;
  const stack = p.hotbar[slot];
  if (!stack || !stack.itemId) return;
  if (room.tick < p.nextActionTick) {
    // A repeat timed right on the client lands early here when the one before it was delayed more. Hold it, never speed it up.
    if (p.nextActionTick - room.tick <= EARLY_ACTION_TICKS) p.queuedAction = { slot, itemId: stack.itemId, msg: { kind: msg.kind, slot, dir: msg.dir } };
    return;
  }
  p.queuedAction = null;
  const def = ITEMS[stack.itemId];
  if (!def) return;
  const aim = aimXZ(p, msg.dir);
  if (handleToolAction(room, p, stack, slot, msg.kind, aim)) return;

  if (msg.kind === "secondary") {
    if (stack.itemId === "sledgehammer") return startCharge(room, p, slot);
    if (stack.itemId === "pickaxe") return melee(room, p, "pickaxe", aim, def.chargedDamage ?? 45, 1.6, 80, 1100, true);
    if (stack.itemId === "pocket_watch") {
      p.watchUntilTick = room.tick + msToTicks(700);
      return;
    }
    return;
  }

  // primary and "use" behave the same for consumables
  const isUse = msg.kind === "use";
  switch (stack.itemId) {
    case "pickaxe": if (!isUse) melee(room, p, "pickaxe", aim, def.damage ?? 28, 0.9, 65, 600, false); return;
    case "sledgehammer": if (!isUse) melee(room, p, "sledgehammer", aim, def.damage ?? 42, 3.0, 85, 1200, false); return;
    case "shovel": if (!isUse) melee(room, p, "shovel", aim, def.damage ?? 20, 2.4, 65, 450, false); return;
    case "pipe_wrench": if (!isUse) melee(room, p, "pipe_wrench", aim, def.damage ?? 22, 1.4, 65, 420, false); return;
    case "flare_gun": if (!isUse) shoot(room, p, stack, slot, aim, "flare_gun"); return;
    case "rivet_gun": if (!isUse) shoot(room, p, stack, slot, aim, "rivet_gun"); return;
    case "rivet_gun_plus": if (!isUse) shoot(room, p, stack, slot, aim, "rivet_gun_plus"); return;
    case "rusty_revolver": if (!isUse) shoot(room, p, stack, slot, aim, "rusty_revolver"); return;
    case "road_flare": dropRoadFlare(room, p, slot, aim); return;
    case "rx_pills": takePills(room, p, slot); return;
    case "med_kit": startMedKit(room, p, slot); return;
    default: return;
  }
}

/** how early (ticks) a swing may arrive and still be performed when the cooldown ends */
const EARLY_ACTION_TICKS = 6;
export function runQueuedAction(room: GameRoom, p: Player): void {
  const q = p.queuedAction;
  if (!q || room.tick < p.nextActionTick) return;
  p.queuedAction = null;
  if (p.hotbar[q.slot]?.itemId === q.itemId) handleAction(room, p, q.msg);
}

// ───────────── Melee ─────────────
function melee(room: GameRoom, p: Player, stackId: string, aim: [number, number], damage: number, knock: number, arcDeg: number, cdMs: number, heavy: boolean): void {
  const def = ITEMS[stackId]!;
  const mod = modStats(p, stackId);
  damage *= mod.dmg * (stackId === "pickaxe" ? room.mutatorFlags?.meleeDmgMult ?? 1 : 1); // One Pick promises a harder pickaxe, not harder everything
  p.nextActionTick = room.tick + msToTicks(cdMs * mod.cooldown);
  const range = (def.range ?? 2.4) * mod.range;
  const cosLimit = Math.cos((arcDeg * Math.PI) / 180);
  noteNoise(room, p, def.noise * mod.noise * (heavy ? 1.3 : 1), "melee");
  room.fxAll("swing", [p.x + aim[0] * 0.8, 1.2, p.z + aim[1] * 0.8], heavy ? 1 : 0);

  for (const e of room.enemies.getHittable()) {
    // where it is now, or where this player was still seeing it: never through a wall from either place
    const reaches = ([x, z]: [number, number]) => {
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      return d - e.radius <= range && (d <= 0.8 || (dx * aim[0] + dz * aim[1]) / d >= cosLimit); // one that has climbed inside you is hit whichever way you face
    };
    const past = seenSpot(room, p, e);
    if (!reaches([e.x, e.z]) && !(past && reaches(past) && room.lineClear(p.x, p.z, past[0], past[1], false))) continue;
    if (!room.lineClear(p.x, p.z, e.x, e.z, false)) continue;
    e.lastHitBy = p.id;
    const backstab = e.killable && e.alertLevel() === 0 && e.isBehind(p.x, p.z);
    const dealt = (backstab ? damage * NOISE.backstabDmgMult : damage) * affinityMult(stackId, e.archetype); // per-weapon kill speed (docs: REFINEMENT_PLAN v3)
    const struck = e.takeDamage(dealt, p.x, p.z, knock, room);
    const killed = struck || !!room.setPiece?.hit(stackId, e, p.x, p.z);
    room.emitNoise(e.x, e.z, NOISE.clang * (backstab ? NOISE.backstabMult : 1), p.id, "clang");
    room.fxAll("hit", [e.x, 1.2, e.z], dealt, backstab ? "backstab" : undefined);
    if (killed) room.fxAll("shatter", [e.x, 1.2, e.z]);
  }

  // Pickaxe / sledgehammer open barricaded rooms, mine ore veins, crack walls and clear rubble.
  if (stackId === "pickaxe" || stackId === "sledgehammer") {
    room.world.melee(p, stackId, aim, range, cosLimit, damage);
    for (const b of [...room.barricades.values()]) {
      const minX = b.cx * CELL_SIZE, minZ = b.cy * CELL_SIZE;
      const nx = Math.max(minX, Math.min(p.x, minX + CELL_SIZE)), nz = Math.max(minZ, Math.min(p.z, minZ + CELL_SIZE));
      const dx = nx - p.x, dz = nz - p.z;
      const d = Math.hypot(dx, dz);
      if (d > range + 0.3) continue;
      if (d > 0.01 && (dx * aim[0] + dz * aim[1]) / d < cosLimit) continue;
        b.hp -= damage;
      room.fxAll("hit", [nx, 1.2, nz], damage, "barricade");
      if (b.hp <= 0) room.breakBarricadeAt(b.cx, b.cy, false);
    }
  }
}

// ───────────── Ranged ─────────────
function shoot(room: GameRoom, p: Player, stack: { itemId: string; count: number }, slot: number, aim: [number, number], id: string): void {
  const def = ITEMS[id]!;
  const cd = id === "rusty_revolver" ? 900 : (id === "rivet_gun" || id === "rivet_gun_plus") ? 550 : 800;
  if (stack.count <= 0) {
    p.nextActionTick = room.tick + msToTicks(300);
    room.notice(p, "Click. Empty.");
    return;
  }
  const mod = modStats(p, id);
  p.nextActionTick = room.tick + msToTicks(cd * mod.cooldown);
  stack.count -= 1;
  void slot;
  if (def.lucidityCost) room.lucidity.drain(p, def.lucidityCost);
  room.emitNoise(p.x, p.z, def.noise * mod.noise, p.id, "gunshot");
  const range = (def.range ?? 20) * mod.range;
  const wallT = room.rayDistance(p.x, p.z, aim[0], aim[1], range, false);
  let best: Enemy | null = null, bestT = wallT, crit = false;
  for (const e of room.enemies.getHittable()) {
    const past = seenSpot(room, p, e);
    for (const [x, z] of past && room.lineClear(p.x, p.z, e.x, e.z, false) ? [[e.x, e.z] as const, past] : [[e.x, e.z] as const]) {
      const rx = x - p.x, rz = z - p.z;
      const proj = rx * aim[0] + rz * aim[1];
      if (proj < 0 || proj > wallT + e.radius) continue;
      const perp = Math.abs(rx * aim[1] - rz * aim[0]);
      if (perp > e.radius) continue;
      const t = Math.max(0, proj - Math.sqrt(e.radius * e.radius - perp * perp));
      if (t <= bestT) { bestT = t; best = e; crit = perp < e.radius * (0.3 + critBonus(p, id)); }
    }
  }
  const ex = p.x + aim[0] * bestT, ez = p.z + aim[1] * bestT;
  room.fxAll("gunshot", [p.x, 1.4, p.z], def.noise, id);
  if (best) {
    const dmg = Math.round((id === "rusty_revolver" && crit ? (def.crit ?? def.damage ?? 0) : (def.damage ?? 0)) * mod.dmg);
    const dealt = dmg * affinityMult(id, best.archetype);
    const knock = (id === "rivet_gun" || id === "rivet_gun_plus") ? 1.4 : id === "rusty_revolver" ? 0.8 : 0.2;
    best.lastHitBy = p.id;
    const struck = best.takeDamage(dealt, p.x, p.z, knock, room);
    const killed = struck || !!room.setPiece?.hit(id, best, p.x, p.z);
    if (id === "rivet_gun") best.stagger(1200); // the overbored version trades the pin for damage
    if (id === "flare_gun") best.stagger(3000);
    room.fxAll("hit", [best.x, 1.2, best.z], Math.round(dealt), crit ? "crit" : undefined);
    if (killed) room.fxAll("shatter", [best.x, 1.2, best.z]);
  }
  if (id === "flare_gun") {
    const px = best ? best.x : ex - aim[0] * 0.3, pz = best ? best.z : ez - aim[1] * 0.3;
    room.addZone(px, pz, ZONE_RADIUS, 1.5, FLARE_SHOT_MS, "flare_shot");
    room.fxAll("flare_burst", [px, 1, pz], FLARE_SHOT_MS);
  }
}

// ───────────── Utility / consumables ─────────────
function dropRoadFlare(room: GameRoom, p: Player, slot: number, aim: [number, number]): void {
  p.nextActionTick = room.tick + msToTicks(800);
  consume(p, slot);
  const t = Math.min(1.8, room.rayDistance(p.x, p.z, aim[0], aim[1], 1.8, false) - 0.3);
  const fx = p.x + aim[0] * Math.max(0, t), fz = p.z + aim[1] * Math.max(0, t);
  room.addZone(fx, fz, ZONE_RADIUS, 2.5, ROAD_FLARE_MS, "road_flare");
  room.emitNoise(fx, fz, ITEMS.road_flare!.noise, p.id, "flare");
  room.fxAll("flare_burst", [fx, 0.3, fz], ROAD_FLARE_MS);
}

function takePills(room: GameRoom, p: Player, slot: number): void {
  p.nextActionTick = room.tick + msToTicks(1000);
  consume(p, slot);
  p.pillsMs += 10_000;
  room.lucidity.restore(p, 4 * (p.upgrades.med_eff ?? 0));
  p.blurMs = 2500;
  room.fx(p, "flash", [p.x, 1.5, p.z], 0, "pills");
}

function startMedKit(room: GameRoom, p: Player, slot: number): void {
  if (p.channel) return;
  let target: Player | null = null, bd = 2.6;
  if (!room.mutatorFlags?.noRevives) {
    for (const o of room.players.values()) {
      if (o === p || o.state !== "down") continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d < bd) { bd = d; target = o; }
    }
  }
  if (!target && p.hp >= p.maxHp) { room.notice(p, "Already in good health"); return; }
  p.nextActionTick = room.tick + msToTicks(300);
  p.channel = {
    kind: "medkit", targetId: target ? target.id : p.id, totalMs: medChannelMs(p, MEDKIT_MS), remainingMs: medChannelMs(p, MEDKIT_MS), itemSlot: slot,
  };
  room.emitNoise(p.x, p.z, ITEMS.med_kit!.noise, p.id, "medkit");
}

/** Haul the sledge up. The blow lands when the wind-up ends, aimed wherever the miner faces then; taking a hit or changing hands loses it. */
function startCharge(room: GameRoom, p: Player, slot: number): void {
  if (p.channel) return;
  const k = modStats(p, "sledgehammer").cooldown;
  p.sel = slot;
  p.nextActionTick = room.tick + msToTicks((SLEDGE_CHARGE.windupMs + SLEDGE_CHARGE.recoverMs) * k);
  p.channel = { kind: "charge", targetId: p.id, totalMs: SLEDGE_CHARGE.windupMs * k, remainingMs: SLEDGE_CHARGE.windupMs * k, itemSlot: slot };
}

/** Start a bare-handed stabilise of the nearest downed teammate (interact). Returns true if started. */
export function startHandRevive(room: GameRoom, p: Player, target: Player): boolean {
  if (p.channel || target.state !== "down" || room.mutatorFlags?.noRevives) return false;
  p.channel = { kind: "revive", targetId: target.id, totalMs: HAND_REVIVE_MS, remainingMs: HAND_REVIVE_MS, itemSlot: -1 };
  return true;
}

/** Publish player noise: emits a world noise event and records the 0..1 loudness for the HUD (`Player.noiseNow`, owned by D). */
export function noteNoise(room: GameRoom, p: Player, radius: number, kind = "noise"): void {
  if (radius <= 0) return;
  room.emitNoise(p.x, p.z, radius, p.id, kind);
  const q = p as Player & { noiseNow?: number };
  q.noiseNow = Math.max(q.noiseNow ?? 0, Math.min(1, radius / 40));
}

export function cancelChannel(room: GameRoom, p: Player, why?: string): void {
  if (!p.channel) return;
  const kind = p.channel.kind;
  p.channel = null;
  if (why) room.notice(p, why);
  if (kind === "charge") room.fx(p, "flash", [p.x, 1, p.z], 0, "feat:charge_broken"); // so the owner's hands drop the swing
}

/** Per-tick: med kit/revive channels, rx_pills over time, blur decay. */
export function updateStatus(room: GameRoom, p: Player, dt: number): void {
  const dtMs = dt * 1000;
  if (p.blurMs > 0) p.blurMs = Math.max(0, p.blurMs - dtMs);
  if (p.state === "alive" && p.pillsMs > 0) {
    const used = Math.min(p.pillsMs, dtMs);
    p.pillsMs -= used;
    p.lucidity = Math.min(MAX_LUCIDITY, p.lucidity + 35 * mutatorExtras(room.mutators ?? []).pillsMult * (used / 10_000));
  }
  const c = p.channel;
  if (!c) return;
  if (p.state !== "alive") { p.channel = null; return; }
  const target = c.targetId === p.id ? p : room.players.get(c.targetId);
  if (!target) { p.channel = null; return; }
  if (target !== p) {
    if (target.state !== "down" || Math.hypot(target.x - p.x, target.z - p.z) > 3.6) {
      cancelChannel(room, p, "Lost contact");
      return;
    }
  }
  if (c.kind === "medkit" && p.hotbar[c.itemSlot]?.itemId !== "med_kit") { p.channel = null; return; }
  if (c.kind === "charge" && (p.sel !== c.itemSlot || p.hotbar[c.itemSlot]?.itemId !== "sledgehammer")) { cancelChannel(room, p); return; }
  c.remainingMs -= dtMs;
  if (c.remainingMs > 0) return;
  p.channel = null;
  if (c.kind === "charge") {
    const def = ITEMS.sledgehammer!, a = aimFromYaw(p.yaw);
    // melee() sets its own cooldown: keep the one already counted from the start of the wind-up
    const ready = p.nextActionTick;
    melee(room, p, "sledgehammer", [a[0], a[2]], def.chargedDamage ?? 72, 4.2, 95, 0, true);
    p.nextActionTick = ready;
    return;
  }
  if (c.kind === "medkit") {
    consume(p, c.itemSlot);
    if (target === p) {
      p.hp = Math.min(p.maxHp, p.hp + medHeal(p));
      p.bleedDotMs = 0;
      room.fx(p, "revive", [p.x, 1, p.z], medHeal(p), "healed");
    } else {
      room.reviveDowned(target, Math.min(target.maxHp, medHeal(p)), p);
    }
  } else {
    room.reviveDowned(target, Math.min(target.maxHp, 30), p);
  }
}

export function aimFromYaw(yaw: number, pitch = 0): Vec3 {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}
