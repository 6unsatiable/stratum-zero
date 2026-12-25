import assert from "node:assert/strict";
import { ITEMS, TICK_MS, WEAPON_AFFINITY, affinityMult } from "@stratum/shared";
import { ARC, CROSSBOW, DYNAMITE, NAIL, fireCrossbow, fireNailGun, isSpentBolt, startArc, throwDynamite, updateNewWeapons } from "../systems/newWeapons";
import { handleToolAction } from "../systems/tools";
import { handleAction } from "../systems/combat";

const ticks = (ms: number) => Math.ceil(ms / TICK_MS);
function harness() {
  const p: any = { id: "p1", x: 0, z: 0, yaw: -Math.PI / 2, state: "alive", nextActionTick: 0 };
  const enemy: any = { x: 1.5, z: 0, radius: 0.5, archetype: "shadow_tall", killable: true, taken: 0, staggered: 0, alertLevel: () => 0, stagger(ms: number) { this.staggered = ms; }, takeDamage(n: number) { this.taken += n; return false; } };
  const log = { selfDmg: 0, blasts: 0, notices: [] as string[] };
  const room: any = {
    tick: 100, players: new Map([[p.id, p]]), enemies: { getHittable: () => [enemy] },
    rayDistance: (_x: number, _z: number, _dx: number, _dz: number, max: number) => max, lineClear: () => true,
    lucidity: { drain() {} }, emitNoise() {}, fxAll() {}, notice: (_p: unknown, t: string) => log.notices.push(t),
    fx: (_p: unknown, _k: string, _pos: unknown, _v: number, t: string) => log.notices.push(t),
    damagePlayer: (_p: unknown, n: number) => { log.selfDmg += n; },
    world: { dropBolt: () => "bolt1", blastAt: () => { log.blasts++; } },
  };
  return { p, enemy, room, log };
}

{ // nail gun: four nails per squeeze, jams when spammed, empty clicks
  const { p, enemy, room, log } = harness();
  const stack = { count: 5 };
  fireNailGun(room, p, stack, [1, 0]);
  assert.equal(stack.count, 4);
  assert.equal(enemy.taken, Math.round(ITEMS.nail_gun!.damage! * NAIL.count * affinityMult("nail_gun", "shadow_tall")));
  for (let i = 0; i < NAIL.jamAfter - 1; i++) { room.tick += ticks(NAIL.cdMs); fireNailGun(room, p, stack, [1, 0]); }
  assert.ok(log.notices.some((n) => n.startsWith("Jammed")), "rapid fire jams");
  assert.ok(log.notices.includes("feat:nail_jam"), "the shooter is told their gun jammed");
  assert.equal(p.nextActionTick, room.tick + ticks(NAIL.jamMs));
  stack.count = 0; const before = enemy.taken;
  fireNailGun(room, p, stack, [1, 0]);
  assert.equal(enemy.taken, before);
}
{ // crossbow: unaware bonus, bolt left behind
  const { p, enemy, room } = harness();
  fireCrossbow(room, p, { count: 1 }, [1, 0]);
  assert.equal(enemy.taken, Math.round(ITEMS.rebar_crossbow!.damage! * CROSSBOW.unawareMult * affinityMult("rebar_crossbow", "shadow_tall")));
  assert.ok(isSpentBolt(room, "bolt1"));
}
{ // dynamite: nothing until the fuse burns, then hurts enemies and the thrower and cracks walls
  const { p, enemy, room, log } = harness();
  throwDynamite(room, p, { count: 1 }, [0, 1]);
  p.z = ITEMS.dynamite!.range! - 1;
  enemy.x = 0; enemy.z = ITEMS.dynamite!.range!;
  updateNewWeapons(room);
  assert.equal(enemy.taken, 0);
  room.tick += ticks(DYNAMITE.fuseMs);
  updateNewWeapons(room);
  assert.ok(enemy.taken > 0 && log.selfDmg > 0 && log.blasts === 1);
}
{ // arc prod: a channel of several ticks
  const { p, enemy, room } = harness();
  startArc(room, p, { count: 1 });
  for (let i = 0; i < 40; i++) { updateNewWeapons(room); room.tick++; }
  assert.equal(enemy.taken, ARC.ticks * Math.round(ITEMS.arc_prod!.damage! * affinityMult("arc_prod", "shadow_tall")));
}
{ // bench mods the trader sells for these weapons take effect
  const { p, enemy, room } = harness();
  p.mods = { nail_gun: "heavy_load", rebar_crossbow: "quick_hands" };
  fireNailGun(room, p, { count: 1 }, [1, 0]);
  assert.equal(enemy.taken, Math.round(ITEMS.nail_gun!.damage! * 1.1 * NAIL.count * affinityMult("nail_gun", "shadow_tall")));
  fireCrossbow(room, p, { count: 1 }, [1, 0]);
  assert.equal(p.nextActionTick, room.tick + ticks(CROSSBOW.cdMs * 0.85));
}
{ // balance: every new weapon kills every listed enemy in under 4x the shovel's time
  const dps: Record<string, number> = {
    shovel: ITEMS.shovel!.damage! / 450, pipe_wrench: ITEMS.pipe_wrench!.damage! / 420,
    nail_gun: (ITEMS.nail_gun!.damage! * NAIL.count * NAIL.jamAfter) / (NAIL.cdMs * (NAIL.jamAfter - 1) + NAIL.jamMs),
    rebar_crossbow: ITEMS.rebar_crossbow!.damage! / CROSSBOW.cdMs, dynamite: ITEMS.dynamite!.damage! / DYNAMITE.fuseMs,
    arc_prod: (ITEMS.arc_prod!.damage! * ARC.ticks) / ARC.cdMs,
  };
  for (const enemyId of Object.keys(WEAPON_AFFINITY))
    for (const id of Object.keys(dps))
      assert.ok(dps.shovel! * affinityMult("shovel", enemyId) / (dps[id]! * affinityMult(id, enemyId)) < 4, `${id} vs ${enemyId} too slow`);
}
{ // tuning guard: the common finds stay near the old weapons, not far above them
  const nail = (ITEMS.nail_gun!.damage! * NAIL.count) / ((NAIL.rapidMs + TICK_MS) / 1000); // paced just under the jam
  assert.ok(nail <= ITEMS.rusty_revolver!.damage! / 0.9, "nail gun sustained dps <= revolver");
  const wrench = ITEMS.pipe_wrench!.damage! / 0.42, pick = ITEMS.pickaxe!.damage! / 0.6;
  assert.ok(wrench > pick && wrench <= pick * 1.2, "pipe wrench is the fastest melee, but only just");
}
{ // regression: dynamite tags teammate hits as "dynamite" (not "own_dynamite")
  const { p, enemy, room } = harness();
  const mate: any = { id: "p2", x: 0, z: ITEMS.dynamite!.range! - 1, yaw: 0, state: "alive", nextActionTick: 0 };
  room.players.set(mate.id, mate);
  const causes = new Map<string, string>();
  room.damagePlayer = (q: any, _n: number, _x: number, _z: number, _k: number, cause: string) => { causes.set(q.id, cause); };
  throwDynamite(room, p, { count: 1 }, [0, 1]);
  p.z = ITEMS.dynamite!.range! - 1;
  enemy.x = 0; enemy.z = ITEMS.dynamite!.range!;
  room.tick += ticks(DYNAMITE.fuseMs);
  updateNewWeapons(room);
  assert.equal(causes.get("p1"), "own_dynamite");
  assert.equal(causes.get("p2"), "dynamite");
}
{ // regression: battery restores lamp charge + preserves higher lampMs; rivet_gun_plus does not stagger; blast_charge + revolver report affinity-scaled dealt damage in hit fx
  const { p, enemy, room } = harness();
  p.lamp = 0.25;
  p.lampMs = 120_000;
  p.hotbar = [{ itemId: "battery", count: 1 }, { itemId: "blast_charge", count: 1 }, { itemId: "rusty_revolver", count: 2 }, { itemId: "rivet_gun_plus", count: 2 }];
  p.sel = 0;
  const hitValues: number[] = [];
  room.fxAll = (k: string, _pos: unknown, v: number) => { if (k === "hit") hitValues.push(v); };
  room.world.blastWorld = () => {};
  handleToolAction(room, p, p.hotbar[0], 0, "primary", [1, 0]);
  assert.equal(p.lampMs, 120_000, "battery preserves higher lampMs");
  assert.equal(p.lamp, 1, "battery restores headlamp charge to full");

  enemy.archetype = "static_husk";
  enemy.taken = 0;
  handleToolAction(room, p, p.hotbar[1], 1, "primary", [1, 0]);
  assert.equal(hitValues[0], enemy.taken, "blast_charge hit fx matches affinity-scaled dealt damage");

  room.tick += 100;
  enemy.taken = 0;
  handleAction(room, p, { kind: "primary", slot: 2, dir: [1, 0, 0] });
  assert.equal(hitValues[1], Math.round(enemy.taken), "ranged shoot hit fx matches affinity-scaled dealt damage");

  room.tick += 100;
  enemy.staggered = 0;
  handleAction(room, p, { kind: "primary", slot: 3, dir: [1, 0, 0] });
  assert.equal(enemy.staggered, 0, "rivet_gun_plus does not stagger (only the base rivet gun does)");
}
console.log("newWeapons: ok");
