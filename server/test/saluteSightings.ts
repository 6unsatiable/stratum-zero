/**
 * Salute ("Raise lamp"), revive reward and the "What did you see?" private-sight log, on a real GameRoom with stubbed sockets.
 * Also proves sightings only ever leave the server in run_end (never mid-run).
 */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, QUICK_CHAT, SALUTE_LUCIDITY, SALUTE_PRESET, REVIVE_REWARD_CASH, REVIVE_REWARD_LUCIDITY } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { createPlayer } from "../rooms/state";

assert.equal(QUICK_CHAT[SALUTE_PRESET], "Raise lamp");

const room = new GameRoom("TSALUTE") as any;
const sent: Array<{ to: string; msg: any }> = [];
room.send = (p: { id: string }, msg: unknown) => { sent.push({ to: p.id, msg }); };
room.broadcast = (msg: unknown) => { sent.push({ to: "*", msg }); };
const mk = (name: string, x: number) => {
  const p = createPlayer({ name, character: DEFAULT_CHARACTER, token: name, ws: null as never, upgrades: {} });
  p.connected = true; p.state = "alive"; p.x = x; p.z = 0; p.lucidity = 50; p.hp = 100; p.maxHp = 100;
  room.players.set(p.id, p);
  return p;
};
const a = mk("Ann", 0), b = mk("Bo", 5), far = mk("Far", 80);
room.phase = "run";

// lone salute: nothing
room.salute(a);
assert.equal(a.lucidity, 50, "lone salute steadies nobody");
// answered salute steadies both, not the far one
room.salute(b);
assert.equal(a.lucidity, 50 + SALUTE_LUCIDITY);
assert.equal(b.lucidity, 50 + SALUTE_LUCIDITY);
assert.equal(far.lucidity, 50, "out of range miner untouched");
assert.equal(a.stats.salutes, 1);
// spam does not farm
room.salute(a); room.salute(b);
assert.equal(a.lucidity, 50 + SALUTE_LUCIDITY, "pair cooldown holds");
// dead cannot salute
far.state = "dead"; far.lucidity = 10; room.salute(far);
assert.equal(far.lucidity, 10);

// revive reward
b.state = "down"; b.bleedMs = 1000;
const banked0 = a.banked, luc0 = a.lucidity;
room.reviveDowned(b, 40, a);
assert.equal(b.state, "alive");
assert.equal(a.banked, banked0 + REVIVE_REWARD_CASH);
assert.equal(a.lucidity, Math.min(100, luc0 + REVIVE_REWARD_LUCIDITY));
// immediate re-revive of the same mate pays nothing
b.state = "down"; const banked1 = a.banked; room.reviveDowned(b, 40, a);
assert.equal(a.banked, banked1, "no revive farming");

// sightings: log, caught flag, and never sent mid-run
room.meta.startRun("standard");
room.meta.sight(a, "entity", "A Tall shadow");
room.meta.sight(b, "room", "a collapsed tunnel");
room.meta.sightCaught(a);
const out = room.meta.sightingsOut();
assert.equal(out.length, 2);
const mine = out.find((s: any) => s.playerId === a.id);
assert.equal(mine.label, "a Tall shadow");
assert.equal(mine.caught, true);
assert.ok(!sent.some((s) => s.msg?.sightings), "no message carries sightings mid-run");
console.log("saluteSightings ok");
process.exit(0);
