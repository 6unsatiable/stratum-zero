/** Depth C3: buying a mod for the held weapon, and its effect. */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { modLines, modStats, parseMod, sanitizeMods } from "../systems/mods";

const ws = { readyState: 1, OPEN: 1, send: () => {} };
const room = new GameRoom("MODS");
const p = room.join(ws as never, { roomCode: "MODS", name: "Tester", character: DEFAULT_CHARACTER })!;
room.handleMessage(p, { t: "start", mode: "normal" });
p.hotbar[0] = { itemId: "pickaxe", count: 1 }; p.sel = 0;
const ids = modLines(p, 1000).map((l) => l.id);
assert.ok(ids.includes("mod:pickaxe:muffled"));
assert.ok(!ids.some((i) => i.endsWith("lucky_edge") || i.endsWith("steady_grip")), "no dud mods");
assert.equal(parseMod(p, "mod:shovel:muffled"), null, "must be the held weapon");
const m = parseMod(p, "mod:pickaxe:muffled")!;
p.mods[m.itemId] = m.modId;
assert.equal(modStats(p, "pickaxe").noise, 0.7);
assert.equal(parseMod(p, "mod:pickaxe:heavy_load"), null, "one mod per weapon");
assert.deepEqual(sanitizeMods({ pickaxe: "muffled", shovel: "nope", toString: "muffled" }), { pickaxe: "muffled" });
console.log("mods: ok");
process.exit(0);
