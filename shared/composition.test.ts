import { biomeForFloor } from "./constants";
import { faceKey, planComposition } from "./composition";
import { generateLevel, isWalkable } from "./levelGen";

const SIDES = [[0, -1], [0, 1], [-1, 0], [1, 0]] as const;
let fails = 0;
const check = (ok: boolean, what: string) => { if (!ok) { fails++; console.error("FAIL", what); } };
let shafts = 0, nooks = 0, portals = 0;
for (let seed = 1; seed <= 40; seed++) for (const floor of [1, 2, 3, 4, 5, 6, 7, 8, 10, 14]) {
  const at = `seed ${seed} floor ${floor}`;
  const level = generateLevel(seed, floor);
  const c = planComposition(level, biomeForFloor(floor));
  check(JSON.stringify(c) === JSON.stringify(planComposition(generateLevel(seed, floor), biomeForFloor(floor))), `${at}: deterministic`);
  const walls = [...c.vistas, ...c.lanterns, ...c.nooks];
  for (const q of walls) check(isWalkable(level, q.cx, q.cy) && !isWalkable(level, q.cx + SIDES[q.side]![0], q.cy + SIDES[q.side]![1]), `${at}: wall piece on rock`);
  for (const p of c.portals) check(isWalkable(level, p.cx + SIDES[p.side]![0], p.cy + SIDES[p.side]![1]), `${at}: portal faces a way in`);
  check(new Set(walls.map(faceKey)).size === walls.length, `${at}: one piece per wall`);
  check(c.vistas.length >= 1, `${at}: something to walk towards`);
  shafts += c.shafts.length; nooks += c.nooks.length; portals += c.portals.length;
}
check(shafts > 400 && nooks > 100 && portals > 400, `floors are composed (shafts ${shafts}, nooks ${nooks}, portals ${portals})`);
if (fails) process.exit(1);
console.log("composition tests ok");
