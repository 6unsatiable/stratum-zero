/**
 * "The one that got you" (server/systems/grudge.ts): blame on down, grudge on death only, return with a name and more hp,
 * one visit per run, bounty on kill. In-process, stub room + real EnemyManager. npx tsx server/test/grudge.ts
 */
import { generateLevel, tuningFor, grudgeBounty } from "@stratum/shared";
import { EnemyManager } from "../systems/enemyAI";
import { GrudgeSystem } from "../systems/grudge";
/* eslint-disable @typescript-eslint/no-explicit-any */

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };

const p: any = { id: "a", name: "Ana", connected: true, accountId: "", meta: { cash: 0 } };
const notes: string[] = [];
const room: any = {
  level: generateLevel(7, 3), floor: 3, mode: "normal", players: new Map([["a", p]]), tuning: tuningFor(3),
  notice(_p: unknown, t: string) { notes.push(t); }, broadcastNotice(t: string) { notes.push(t); },
};
room.enemies = new EnemyManager();
const g = new GrudgeSystem(room);
const cells: Array<[number, number]> = [[3, 3], [10, 10], [20, 20], [30, 30], [5, 25], [25, 5]];

const hound = room.enemies.make("spiral_hound", 1, 1);
hound.x = 8; hound.z = 8; room.enemies.enemies.push(hound);
g.startRun();
g.noteDowned(p, 8, 8); g.revived(p); g.noteDeath(p);
check(!p.meta.grudge, "a revived miner holds no grudge");
g.noteDowned(p, 40, 40); g.noteDeath(p);
check(!p.meta.grudge, "damage with no monster at its source blames nobody");
g.noteDowned(p, 8, 8); g.noteDeath(p); g.noteDeath(p);
check(p.meta.grudge?.arch === "spiral_hound" && p.meta.grudge.rank === 1 && p.meta.grudge.floor === 3, "death records the killer once");

room.enemies.clear(); g.startRun();
room.floor = 2; g.startFloor(cells);
check(room.enemies.enemies.length === 0, "it does not appear above its depth");
room.floor = 5; g.startFloor(cells);
check(room.enemies.enemies.length === 0, "it does not join a boss fight");
room.floor = 3; g.startFloor(cells);
const h = room.enemies.enemies[0];
const plain = room.enemies.make("spiral_hound", room.tuning.hpMult, 1);
check(h?.boss && h.title === p.meta.grudge.name && h.maxHp > plain.maxHp * 1.5, "it returns named, as a tougher boss");
check(h.toEntity(0).nm === h.title, "the name reaches the snapshot");
room.enemies.clear(); g.startFloor(cells);
check(room.enemies.enemies.length === 0, "only once a run");

g.startRun(); g.startFloor(cells);
const back = room.enemies.enemies[0];
g.onKill(plain);
check(p.meta.grudge && p.meta.cash === 0, "killing another of its kind settles nothing");
const name = p.meta.grudge.name;
g.onKill(back);
check(!p.meta.grudge && p.meta.settled[0] === name && p.meta.cash === grudgeBounty(3, 1), "killing it pays the bounty and records the name");

room.mode = "daily"; room.enemies.clear(); room.enemies.enemies.push(hound);
g.noteDowned(p, 8, 8); g.noteDeath(p);
check(!p.meta.grudge, "the daily mine takes no grudges");

// lost loot: the killer holds half, once, and pays it back with the bounty
room.mode = "normal"; room.enemies.clear(); room.enemies.enemies.push(hound);
p.meta.cash = 0; g.startRun();
g.noteDowned(p, 8, 8); g.noteDeath(p);
check(g.holdsLootOf(p), "the killer holds this miner's loot (so no echo crate as well)");
g.takeLoot(p, 301); g.takeLoot(p, 301);
check(p.meta.grudge.pack === 150, "it keeps half of what is lost, once");
room.enemies.clear(); g.startRun(); notes.length = 0; g.startFloor(cells);
check(notes.some((t) => t.includes("$150")), "the run opens with who has your loot");
g.onKill(room.enemies.enemies[0]);
check(p.meta.cash === grudgeBounty(3, 1) + 150, "killing it returns the loot with the bounty");
