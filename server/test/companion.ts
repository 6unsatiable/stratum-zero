/** The solo radio on the server: solo only, owner only, costs lamp and noise, cools down, judges what you point at. */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, RADIO, TICK_MS } from "@stratum/shared";
import { createPlayer } from "../rooms/state";
import { Companion } from "../systems/companion";
import { SplitReality } from "../systems/splitReality";

const mk = (name: string) => createPlayer({ name, character: DEFAULT_CHARACTER, token: name, ws: null as never, upgrades: {} });
const a = mk("Alice"), b = mk("Bob");
a.x = 10; a.z = 10;
const sent: any[] = [];
let noises = 0;
const room: any = {
  players: new Map([[a.id, a]]), tick: 100, phase: "run", floor: 3,
  send: (p: any, m: any) => sent.push({ to: p.id, ...m }), emitNoise: () => noises++,
  rayDistance: () => 12, occupant: { hiddenIds: () => new Set() }, enemies: { enemies: [] as any[] },
};
room.split = new SplitReality(room);
const radio = new Companion(room);
const ahead: [number, number, number] = [0, 0, -1];
const enemy = (scope: string, ownerId: string) => ({ id: "e", scope, ownerId, removed: false, checkRadius: 0.8, markPos: () => [10, 4] });

assert.equal(room.split.truthAlong(a, ahead), "nothing");
room.enemies.enemies = [enemy("shared", "")];
assert.equal(room.split.truthAlong(a, ahead), "real");
assert.equal(room.split.truthAlong(a, [0, 0, 1]), "nothing", "behind you is not pointed at");
room.enemies.enemies = [enemy("private", b.id)];
assert.equal(room.split.truthAlong(a, ahead), "nothing", "another miner's hallucination is never revealed");
room.enemies.enemies = [enemy("private", a.id)];
assert.equal(room.split.truthAlong(a, ahead), "false");

radio.update();
assert.equal(sent.length, 0, "quiet while the floor card is up");
room.tick += 1000;
radio.update(); radio.update();
assert.equal(sent.length, 1, "one greeting a run");
assert.ok(radio.ask(a, ahead));
assert.equal(sent[1].to, a.id);
assert.ok(Math.abs(a.lamp - (1 - RADIO.lampCost)) < 1e-9 && noises === 1, "costs lamp and makes noise");
assert.ok(!radio.ask(a, ahead), "cooling down");
room.tick += Math.round(RADIO.cooldownMs / TICK_MS);
assert.ok(radio.ask(a, ahead));
room.tick += 10_000; room.players.set(b.id, b);
assert.ok(!radio.ask(a, ahead), "no radio with a squad");
console.log("PASS (radio server)");
