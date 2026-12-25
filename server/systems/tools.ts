import { ITEMS, TICK_MS, affinityMult, type ActionKind } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { EMPTY_SLOT, type Player } from "../rooms/state";
import { modStats } from "./mods";
import { fireCrossbow, fireNailGun, startArc, throwDynamite } from "./newWeapons";

const msToTicks = (ms: number) => Math.max(1, Math.ceil(ms / TICK_MS));

function consume(p: Player, slot: number): void {
  const s = p.hotbar[slot];
  if (!s || !s.itemId) return;
  s.count -= 1;
  if (s.count <= 0) p.hotbar[slot] = EMPTY_SLOT();
}

/** Where a thrown object lands: up to `max` metres along the aim, stopping short of walls. */
function throwSpot(room: GameRoom, p: Player, aim: [number, number], max: number): [number, number] {
  const t = Math.max(0, Math.min(max, room.rayDistance(p.x, p.z, aim[0], aim[1], max, false) - 0.4));
  return [p.x + aim[0] * t, p.z + aim[1] * t];
}

/**
 * New utility items. Returns true when the item id belongs to this module (handled, whether or not it did anything).
 * Melee tools (sledgehammer) go through combat.ts; their world interaction lives in FloorState.melee.
 */
export function handleToolAction(room: GameRoom, p: Player, stack: { itemId: string; count: number }, slot: number, kind: ActionKind, aim: [number, number]): boolean {
  const id = stack.itemId;
  switch (id) {
    case "noise_maker": {
      if (kind === "secondary") return true;
      p.nextActionTick = room.tick + msToTicks(700);
      consume(p, slot);
      const [x, z] = throwSpot(room, p, aim, 9);
      room.world.place(p, "decoy", x, z);
      room.emitNoise(x, z, ITEMS.noise_maker!.noise, p.id, "decoy");
      room.fxAll("flash", [x, 0.4, z], 0, "feat:decoy");
      return true;
    }
    case "chalk_ward": {
      if (kind === "secondary") return true;
      p.nextActionTick = room.tick + msToTicks(1200);
      consume(p, slot);
      room.world.place(p, "ward", p.x, p.z);
      room.emitNoise(p.x, p.z, ITEMS.chalk_ward!.noise, p.id, "ward");
      room.fxAll("flash", [p.x, 0.1, p.z], 0, "feat:ward");
      room.lucidity.restore(p, 6);
      return true;
    }
    case "smoke_flare": {
      if (kind === "secondary") return true;
      p.nextActionTick = room.tick + msToTicks(800);
      consume(p, slot);
      const [x, z] = throwSpot(room, p, aim, 6);
      room.world.place(p, "smoke", x, z);
      room.emitNoise(x, z, ITEMS.smoke_flare!.noise, p.id, "flare");
      room.fxAll("flash", [x, 0.6, z], 0, "feat:smoke");
      return true;
    }
    case "battery": {
      if (kind === "secondary") return true;
      p.nextActionTick = room.tick + msToTicks(900);
      consume(p, slot);
      p.lampMs = Math.max(p.lampMs, 90_000);
      p.lamp = 1;
      room.fx(p, "flash", [p.x, 1.5, p.z], 0, "feat:battery");
      room.notice(p, "Headlamp overcharged.");
      return true;
    }
    case "gas_mask": {
      if (kind !== "secondary") room.notice(p, `Worn passively while in the hotbar (${Math.ceil(stack.count)}s of filter left).`);
      return true;
    }
    case "key_rust": case "key_brass": case "fuse": return true;
    case "blast_charge": {
      if (kind === "secondary" || kind === "use") return true;
      blast(room, p, stack, aim);
      return true;
    }
    case "nail_gun": if (kind === "primary") fireNailGun(room, p, stack, aim); return true;
    case "rebar_crossbow": if (kind === "primary") fireCrossbow(room, p, stack, aim); return true;
    case "dynamite": if (kind === "primary") throwDynamite(room, p, stack, aim); return true;
    case "arc_prod": if (kind === "primary") startArc(room, p, stack); return true;
    default: return false;
  }
}

function blast(room: GameRoom, p: Player, stack: { itemId: string; count: number }, aim: [number, number]): void {
  const def = ITEMS.blast_charge!;
  if (stack.count <= 0) {
    p.nextActionTick = room.tick + msToTicks(300);
    room.notice(p, "Click. Empty.");
    return;
  }
  const mod = modStats(p, "blast_charge");
  p.nextActionTick = room.tick + msToTicks(1500 * mod.cooldown);
  stack.count -= 1;
  if (def.lucidityCost) room.lucidity.drain(p, def.lucidityCost);
  room.emitNoise(p.x, p.z, def.noise * mod.noise, p.id, "gunshot");
  room.fxAll("gunshot", [p.x, 1.4, p.z], def.noise * mod.noise, "blast_charge");
  room.fxAll("flash", [p.x + aim[0] * 2.2, 1.2, p.z + aim[1] * 2.2], 0, "feat:blast");
  const range = (def.range ?? 8) * mod.range;
  const cos = Math.cos((32 * Math.PI) / 180);
  for (const e of room.enemies.getHittable()) {
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz);
    if (d - e.radius > range) continue;
    if (d > 0.4 && (dx * aim[0] + dz * aim[1]) / d < cos) continue;
    if (!room.lineClear(p.x, p.z, e.x, e.z, false)) continue;
    const dmg = Math.round((def.damage ?? 100) * mod.dmg * Math.max(0.3, 1 - d / (range + 1)));
    const dealt = Math.round(dmg * affinityMult("blast_charge", e.archetype));
    e.lastHitBy = p.id;
    const struck = e.takeDamage(dealt, p.x, p.z, 2.5, room);
    const killed = struck || !!room.setPiece?.hit("blast_charge", e, p.x, p.z);
    e.stagger(1500);
    room.fxAll("hit", [e.x, 1.2, e.z], dealt);
    if (killed) room.fxAll("shatter", [e.x, 1.2, e.z]);
  }
  room.world.blastWorld(p, aim, 5, Math.cos((38 * Math.PI) / 180));
}
