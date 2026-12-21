import "./seed.js"; // prints the seed + rerun command on failure
/**
 * Weapon affinity coverage (server, in-process, stub room):
 *  the real combat path (handleAction -> melee) must scale damage by
 *  affinityMult(weaponId, enemy.archetype).
 *    static_husk:  shovel x1.5, pickaxe x0.5
 *    grinning_man: shovel x0.5, pickaxe x1.5
 *   npx tsx server/test/weaponAffinity.ts
 */
import { CELL_SIZE, ITEMS, affinityMult, generateLevel, type EnemyId } from "@stratum/shared";
import { handleAction } from "../systems/combat";
import { GrinningMan, StaticHusk, type Enemy } from "../systems/enemyAI";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };

const hpOf = (e: Enemy): number => (e as unknown as { hp: number }).hp;
const setHp = (e: Enemy, v: number): void => { const q = e as unknown as { hp: number; maxHp: number }; q.hp = v; q.maxHp = v; };

// combat reads the grid (wall checks, barricades), so the stub needs a real level; the swing happens at the lift-room centre
const level = generateLevel(4242, 1);
const OX = (level.spawn.x + 0.5) * CELL_SIZE, OZ = (level.spawn.y + 0.5) * CELL_SIZE;

function stubRoom(enemies: Enemy[]) {
  const events: string[] = [];
  const room: any = {
    tick: 0, floor: 1, level, collapseMsLeft: 0,
    players: new Map(), barricades: new Map(), zones: [], noises: [],
    enemies: { getHittable: () => enemies, enemies, alive: [], privateOf: () => [] },
    world: { melee: () => {}, inSecretRoom: () => false },
    director: { pacing: null, blackoutActive: false },
    split: { audio: () => {} },
    lucidity: { drain: () => {}, restore: () => {}, isPinned: () => false },
    lineClear: () => true,
    blockFn: () => false,
    rayDistance: () => 0,
    emitNoise: () => {},
    addZone: () => {},
    breakBarricadeAt: () => {},
    damagePlayer: () => {},
    reviveDowned: () => {},
    fxAll: (k: string) => events.push(k),
    fx: (_p: unknown, k: string) => events.push(k),
    notice: () => {},
    broadcast: () => {},
  };
  return { room, events };
}

function mkPlayer(x: number, z: number, itemId: string) {
  return {
    id: "p1", x, z, yaw: 0, state: "alive", sel: 0, nextActionTick: 0,
    hp: 100, maxHp: 100, upgrades: {}, channel: null, noiseNow: 0,
    hotbar: [{ itemId, count: 1 }],
  } as any;
}

/** One real melee swing: player at origin facing -Z, enemy 1.6 m ahead and facing the player (so no backstab). */
function swing(make: () => Enemy, weaponId: string): { lost: number; base: number } {
  const e = make();
  e.x = OX; e.z = OZ - 1.6; e.yaw = Math.PI; // enemy faces +Z, i.e. toward the player -> not behind it
  setHp(e, 1000);
  const { room } = stubRoom([e]);
  const p = mkPlayer(OX, OZ, weaponId);
  room.players.set(p.id, p);
  const before = hpOf(e);
  handleAction(room, p, { kind: "primary", slot: 0, dir: [0, 0, -1] });
  return { lost: before - hpOf(e), base: ITEMS[weaponId]!.damage ?? 0 };
}

const combos: Array<{ label: string; make: () => Enemy; archetype: EnemyId; weapon: string; mult: number }> = [
  { label: "static_husk", make: () => new StaticHusk("e1"), archetype: "static_husk", weapon: "shovel", mult: 1.5 },
  { label: "static_husk", make: () => new StaticHusk("e2"), archetype: "static_husk", weapon: "pickaxe", mult: 0.5 },
  { label: "grinning_man", make: () => new GrinningMan("e3"), archetype: "grinning_man", weapon: "shovel", mult: 0.5 },
  { label: "grinning_man", make: () => new GrinningMan("e4"), archetype: "grinning_man", weapon: "pickaxe", mult: 1.5 },
];

console.log("Weapon affinity");
for (const c of combos) {
  check(affinityMult(c.weapon, c.archetype) === c.mult, `${c.label} ${c.weapon} affinity is x${c.mult}`);
  const { lost, base } = swing(c.make, c.weapon);
  check(lost > 0, `${c.label} ${c.weapon} melee connects (lost ${lost} hp)`);
  check(Math.abs(lost - base * c.mult) < 1e-6, `${c.label} ${c.weapon}: lost ${lost} == ${base} x ${c.mult} = ${base * c.mult}`);
}
console.log("weapon affinity tests passed");
