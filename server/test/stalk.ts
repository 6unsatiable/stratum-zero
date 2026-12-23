/** The hunting mind: it lurks still, springs when you are close, slips away from a lamp, and goes quiet before it rushes. */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, TICK_MS } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { StalkMind, ambushCells, type Stalker } from "../systems/stalk";
import { cellCenter } from "../systems/pathing";

const sent: string[] = [];
const room = new GameRoom("STALK");
const p = room.join({ readyState: 1, OPEN: 1, send(raw: string) { sent.push(raw); } } as never, { roomCode: "STALK", name: "T", character: DEFAULT_CHARACTER })!;
room.handleMessage(p, { t: "start", mode: "endless" });
room.runSeed = 7;
room.testJumpToFloor(3);
room.enemies.alive = [p];

const nooks = ambushCells(room.level, () => 0.5);
assert.ok(nooks.length > 0, "a floor has somewhere to lie in wait");
const [x, z] = cellCenter(...nooks[0]!);
let moved = 0;
const me: Stalker & { cooling: number } = { x, z, yaw: 0, hp: 90, anim: "walk", cooling: 0, go() { moved++; return 5; } };
const mind = new StalkMind();
const dt = TICK_MS / 1000;
const run = (ms: number, seen: typeof p | null) => { let r = "none"; for (let t = 0; t < ms; t += TICK_MS) r = mind.step(room, me, seen, dt); return r; };

mind.lurk();
p.x = x + 40; p.z = z;
assert.equal(run(2000, null), "handled");
assert.equal(me.anim, "idle");
assert.equal(moved, 0, "lurking, it does not move");

p.x = x; p.z = z + 1;
run(TICK_MS, null);
assert.equal(mind.state, "hush", "you come close and it wakes");
assert.ok(sent.some((s) => s.includes('"hush"')), "the sound drops away for its prey");
assert.equal(run(800, p), "rush");

me.cooling = 500; me.anim = "walk";
run(TICK_MS, p);
assert.equal(mind.state, "vanish", "one swing and it is gone");

mind.reset(); me.cooling = 0; mind.commit(p); me.hp = 90; run(TICK_MS, p); me.hp = 50; me.cooling = 500;
assert.equal(run(TICK_MS, p), "rush", "fought, it stays and fights");
console.log("stalk: ok");
process.exit(0);
