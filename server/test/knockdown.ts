import "./seed.js";
/** The Foreman is never hurt, but heavy damage drops him for a few seconds, and then not again for a while. */
import { CELL_SIZE, FOREMAN, TICK_MS, foremanKnockDamage, generateLevel } from "@stratum/shared";
import { Foreman } from "../systems/enemyAI";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const level = generateLevel(4242, 1);
const fx: string[] = [];
const room: any = { level, players: new Map(), noises: [], zones: [], mutatorFlags: {}, fxAll: (k: string) => fx.push(k), broadcastNotice: () => {} };
const f = new Foreman("f1");
f.x = (level.spawn.x + 0.5) * CELL_SIZE; f.z = (level.spawn.y + 0.5) * CELL_SIZE;
(f as any).roarMs = 0;
const dt = TICK_MS / 1000;
const run = (ms: number) => { for (let t = 0; t < ms; t += TICK_MS) f.update(room, dt); };
const hit = (n: number) => check(f.takeDamage(n, f.x, f.z + 1, 2, room) === false && !f.killable, "never dies");

hit(foremanKnockDamage(1) - 1);
check(f.downMs === 0, "just under the bar leaves him standing");
run(10_000);
hit(90);
check(f.downMs === 0, "slow damage fades away");
hit(100);
check(f.downMs === FOREMAN.downMs && f.anim === "knocked" && fx.includes("dust_pop"), "a burst knocks him down");
hit(10_000);
check(f.downMs === FOREMAN.downMs, "hits on the ground do nothing");
run(FOREMAN.downMs - FOREMAN.riseMs + 200);
check(f.anim === "roar" && fx.includes("foreman_roar"), "he gets up roaring");
run(FOREMAN.riseMs);
check(f.downMs === 0 && f.immuneMs > 0, "back on his feet");
hit(10_000);
check(f.downMs === 0, "cannot be dropped again straight away");
run(FOREMAN.knockImmuneMs + 200);
hit(10_000);
check(f.downMs > 0, "can be dropped again once the wait is over");
check(foremanKnockDamage(4) > foremanKnockDamage(1), "a squad needs more damage");
