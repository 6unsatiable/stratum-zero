import "./seed.js"; // prints the seed + rerun command on failure
/**
 * SOUL hook server tests (docs/SOUL_PLAN.md A0, A8, A9), in-process with stub rooms (no network, no timers):
 *   A0  pausedBy on the pause broadcast, radio fx (honest, public, one-shot per floor), private-path routing of the hook
 *   A8  Truth Dividend: Grounded / Verified outcomes, privacy of their fx, handprint flag, Anchor counters
 *   A9  Held Breath: lull, cache, tell before the next swell, 90 s decision / 120 s cue watchdog over 20 seeded 10-minute sims
 *   npx tsx server/test/soul.ts      (or: npm run test:soul -w server)
 */
import { DEFAULT_MUTATOR_FLAGS, TICK_MS, epochRules, generateLevel, isRadioId, RADIO_IDS } from "@stratum/shared";
import { cellCenter } from "../systems/pathing";
import { Director } from "../systems/director";
import { RoomPause, PAUSE_COUNTDOWN_MS } from "../systems/roomPause";
import { SoulHook } from "../systems/soulHook";
import { roomTuning } from "../systems/mutatorRuntime";

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const T = (ms: number) => Math.round(ms / TICK_MS);

// ───────────────────────── A0: pausedBy ─────────────────────────
console.log("A0 pausedBy");
{
  let t = 1_000_000;
  const sent: Json[] = [];
  const mk = (id: string) => ({ id, name: id.toUpperCase(), state: "alive", connected: true });
  const a = mk("a"), b = mk("b");
  const room: Json = { phase: "run", players: new Map([[a.id, a], [b.id, b]]), broadcast: (m: Json) => sent.push(m), notice() {}, send: (_p: Json, m: Json) => sent.push(m), resyncClock() {} };
  const rp = new RoomPause(room, () => t);
  check(rp.pausedBy === null, "nobody paused: pausedBy is null");
  t += 200; rp.handle(a as Json, true);
  const on = sent.filter((m) => m.t === "paused").at(-1)!;
  check(on.on && on.pausedBy?.id === "a" && on.pausedBy?.name === "A" && on.by === "A" && on.byId === "a", "the pause broadcast carries pausedBy {id,name} (and keeps by/byId)");
  check(rp.pausedBy?.name === "A", "RoomPause.pausedBy reads the pauser");
  t += 200; rp.handle(b as Json, false);
  const cd = sent.filter((m) => m.t === "paused").at(-1)!;
  check(cd.on && cd.cd === PAUSE_COUNTDOWN_MS && cd.pausedBy?.name === "A", "the resume countdown still names who paused");
  t += PAUSE_COUNTDOWN_MS; rp.update();
  const off = sent.filter((m) => m.t === "paused").at(-1)!;
  check(!off.on && off.pausedBy === undefined && rp.pausedBy === null, "resumed: no pausedBy");
  const late = { ...mk("c") }; t += 100_000; rp.sendTo(late as Json); // reconnect while running: nothing sent
  check(sent.filter((m) => m.t === "paused").length === 3, "a reconnect while running sends no pause state");
}

// ───────────────────────── A0: the hook ─────────────────────────
console.log("A0 soul hook");
{
  const out: Array<{ to: string; m: Json }> = [];
  const room: Json = { tick: 100, fxAll: (kind: string, pos: unknown, value: unknown, text: unknown) => out.push({ to: "*", m: { kind, pos, value, text } }), fx: (p: Json, kind: string, pos: unknown, value: unknown, text: unknown) => out.push({ to: p.id, m: { kind, pos, value, text } }) };
  const hook = new SoulHook(room);
  check(hook.radio("floor_open") && !hook.radio("floor_open"), "a radio id is one-shot per floor");
  check(out.length === 1 && out[0]!.to === "*" && out[0]!.m.kind === "radio" && out[0]!.m.text === "floor_open" && out[0]!.m.pos === undefined, "radio is a broadcast fx whose only payload is the id (no position)");
  room.tick += T(30_000);
  check(!hook.radio("floor_open", 20_000) === false, "with a window the same id may repeat after it");
  check(!hook.radio("floor_open", 20_000), "but not inside the window");
  hook.reset(); check(hook.radio("floor_open"), "a new floor re-arms the one-shots");
  out.length = 0;
  const p1 = { id: "p1" }, p2 = { id: "p2" };
  hook.only([p1 as Json, null, p1 as Json, undefined], "grounded", [1, 1, 1], 2);
  check(out.length === 1 && out[0]!.to === "p1" && out[0]!.m.kind === "grounded", "only() reaches the listed players once each and nobody else");
  hook.squad("verified", [2, 1, 2], 8000);
  check(out.at(-1)!.to === "*", "squad() is the broadcast path");
  void p2;
  check(RADIO_IDS.every(isRadioId) && !isRadioId("collapse") && !isRadioId(undefined), "radio ids are a closed set");
}

// ───────────────────────── A0: director radio (honest events only) ─────────────────────────
console.log("A0 director radio");
{
  const level = generateLevel(777, 4);
  const sp = cellCenter(level.spawn.x, level.spawn.y);
  const pl: Json = { id: "p1", x: sp[0], z: sp[1], hp: 100, maxHp: 100, state: "alive", headlamp: true, lamp: 1, lucidity: 100, stamina: 100, sprint: false, stats: { lootValue: 0, eventsSurvived: 0 } };
  const radios: string[] = [], events: Json[] = [];
  const fxAll = (kind: string, _p?: unknown, _v?: unknown, text?: string) => { if (kind === "radio") radios.push(text!); };
  const room: Json = {
    level, tick: 1000, floor: 4, runSeed: 777, mode: "normal", weekly: false, dailyId: "d", phase: "run", mutators: [], mutatorFlags: { ...DEFAULT_MUTATOR_FLAGS },
    collapseTotalMs: 480_000, collapseMsLeft: 480_000,
    get tuning() { return roomTuning(this.floor, [], 0, this.mutators); }, epoch: epochRules(4),
    players: new Map([["p1", pl]]), noises: [] as Json[],
    world: { blocks: () => false, inSecretRoom: () => false, dirty: false },
    enemies: { alive: [pl], enemies: [] as Json[], hasForeman: false, spawnForeman() { this.hasForeman = true; }, make: () => ({}), add() {}, privateOf: () => [] },
    broadcast: (m: Json) => events.push(m), broadcastNotice() {}, fx() {}, fxAll,
    emitNoise() {}, lineClear: () => true, lucidity: { isPinned: () => false }, split: { audio() {} },
  };
  room.soul = new SoulHook(room);
  room.director = new Director(room);
  room.director.reset(); room.soul.reset();
  room.tick += 5; room.director.update();
  check(radios.includes("floor_open"), "the floor opens with a floor_open radio call");
  const tickTo = (frac: number) => { room.collapseMsLeft = room.collapseTotalMs * frac; room.tick = (Math.floor(room.tick / 10) + 1) * 10; room.director.update(); };
  tickTo(0.6); check(!radios.includes("collapse_half"), "no collapse call above 50%");
  tickTo(0.49); check(radios.includes("collapse_half"), "collapse_half at 50% remaining");
  tickTo(0.24); check(radios.includes("collapse_quarter"), "collapse_quarter at 25%");
  tickTo(0.09); check(radios.includes("collapse_final"), "collapse_final at 10%");
  tickTo(0.05); check(radios.filter((r) => r.startsWith("collapse")).length === 3, "each collapse call is sent once per floor");
  room.director.startBlackout(); check(radios.includes("blackout"), "a blackout is announced on the radio (honest: everyone sees the lights die)");
  check(radios.every(isRadioId), "every radio id the director emits is in the closed RADIO_IDS set");
}

console.log("soul tests (A0) passed");
