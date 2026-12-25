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
import { SplitReality } from "../systems/splitReality";
import { RunMeta } from "../systems/runMeta";
import { Pacing, joltWindow } from "../systems/pacing";
import { ShadowTall, StaticHusk } from "../systems/enemyAI";
import { ClaspRing, CLASP_COOLDOWN_MS, CLASP_RING_MS } from "../systems/clasp";
import { GameRoom } from "../rooms/GameRoom";
import { createPlayer } from "../rooms/state";
import { HELD_BREATH, PACING, mulberry32, emptyRunStats, superlatives, REALITY_VERIFY_LUCIDITY, TRUTH, type CharacterConfig } from "@stratum/shared";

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



// ───────────────────────── A8: Truth Dividend ─────────────────────────
console.log("A8 Truth Dividend");
interface Sent { to: string; kind: string; pos?: unknown; value?: unknown; text?: unknown }
function mkSplit(ids: string[]) {
  const sent: Sent[] = [], results: Array<{ to: string; m: Json }> = [];
  const players = new Map<string, Json>(ids.map((id, i) => [id, { id, name: id.toUpperCase(), x: i * 2, z: 0, yaw: 0, state: "alive", lucidity: 100, nextActionTick: 0, stats: emptyRunStats(), groundedUntilTick: 0 }]));
  const room: Json = {
    tick: 1000, players, level: generateLevel(1, 2),
    enemies: { enemies: [] as Json[], newId: () => "e" + Math.random().toString(16).slice(2, 10), add(e: Json) { this.enemies.push(e); }, privateOf: () => [] },
    rayDistance: () => 12, lineClear: () => true, blockFn: () => false,
    send: (p: Json, m: Json) => { if (m.t === "reality_result") results.push({ to: p.id, m }); },
    fx: (p: Json, kind: string, pos?: unknown, value?: unknown, text?: unknown) => sent.push({ to: p.id, kind, pos, value, text }),
    fxAll: (kind: string, pos?: unknown, value?: unknown, text?: unknown) => sent.push({ to: "*", kind, pos, value, text }),
    notice() {}, nextId: (p: string) => p + "1",
    lucidity: { restore(p: Json, n: number) { p.lucidity = Math.min(100, p.lucidity + n); }, drain() {} },
  };
  room.meta = new RunMeta(room); room.soul = new SoulHook(room); room.split = new SplitReality(room);
  const P = (id: string) => players.get(id)!;
  /** player `id` checks toward +x; the target sits at (tx, 0) */
  const check_ = (id: string) => { room.tick += 30; room.split.realityCheck(P(id), [1, 0, 0]); };
  const soulFx = () => sent.filter((f) => f.kind === "grounded" || f.kind === "verified");
  return { room, sent, results, P, check_, soulFx };
}
const ids = (xs: Json[]) => JSON.stringify(xs);
{
  // a real (shared) threat: Verified for the whole squad, positions and values public, no entity id on the wire
  const { room, sent, results, P, check_, soulFx } = mkSplit(["a", "b", "c"]);
  const husk = new StaticHusk("husk-secret-id"); husk.x = 6; husk.z = 0; room.enemies.enemies.push(husk);
  check_("a");
  const v = soulFx();
  check(v.length === 1 && v[0]!.kind === "verified" && v[0]!.to === "*" && v[0]!.value === TRUTH.verifiedMs && Array.isArray(v[0]!.pos), "a check that confirms a real shared threat broadcasts verified for 8 s at its position");
  check(!JSON.stringify(sent).includes("husk-secret-id"), "verified carries no entity id");
  check(results.length === 1 && results[0]!.m.outcome === "real", "the checker still gets the real result");
  check(P("a").groundedUntilTick === 0, "a real result does not pay Grounded");
}
{
  // nothing there: nothing is marked
  const { sent, results, check_, soulFx } = mkSplit(["a", "b"]);
  check_("a");
  check(soulFx().length === 0 && results[0]!.m.outcome === "real" && sent.every((f) => f.kind !== "verified"), "a check on empty air marks nothing and pays nothing");
}
{
  // private fakes: a lone check proves nothing, so it pays nothing and says nothing to the squad
  const { room, sent, results, P, check_, soulFx } = mkSplit(["a", "b", "c"]);
  const fake = room.split.spawnPrivate(P("a"), "shadow_tall", { x: 6, z: 0 }) as ShadowTall;
  check(P("a").stats.fakesTotal === 1 && fake.scope === "private", "a fake shown to its owner counts toward fakesTotal");
  check_("b"); // non-owner, lone
  check(soulFx().length === 0 && results.at(-1)!.m.outcome === "real" && (results.at(-1)!.m.targetPos[0] ?? 0) > 11, "a lone check by a bystander pays nothing and reveals no position (ray end, not the entity)");
  room.tick += 400; check_("a"); // owner, lone, others alive: still unproven
  check(soulFx().length === 0 && results.at(-1)!.m.outcome === "real" && P("a").groundedUntilTick === 0, "the owner's lone check with company is unproven: no Grounded, no Verified");
  check(!sent.some((f) => f.kind === "grounded" || f.kind === "verified"), "no soul fx at all leaked from the private target");
}
{
  // two players resolve a fake: Grounded to exactly the two, Anchor credit to the verifier, counters, no ids or positions
  const { room, sent, results, P, check_, soulFx } = mkSplit(["a", "b", "c"]);
  const fake = room.split.spawnPrivate(P("a"), "shadow_tall", { x: 6, z: 0 }) as ShadowTall;
  check_("b"); const t0 = room.tick; check_("a"); // b first, owner confirms within the 4 s window
  const g = soulFx();
  check(room.tick - t0 === 30 && fake.removed, "two checks inside the window dissolve the fake");
  check(g.length === 2 && g.every((f) => f.kind === "grounded" && f.to !== "*" && f.pos === undefined && f.value === TRUTH.groundedMs) && new Set(g.map((f) => f.to)).size === 2 && g.some((f) => f.to === "a") && g.some((f) => f.to === "b"), "dissolved: Grounded fx goes only to the two who checked, with no position");
  check(!JSON.stringify(g).includes(fake.id) && !soulFx().some((f) => f.to === "c"), "grounded never names the entity and never reaches the third player");
  check(P("a").groundedUntilTick > room.tick && P("b").groundedUntilTick > room.tick && P("c").groundedUntilTick === 0, "Grounded timers are set for the participants only (2 s)");
  check(P("a").groundedUntilTick - room.tick === Math.ceil(TRUTH.groundedMs / TICK_MS), "Grounded lasts exactly TRUTH.groundedMs");
  check(P("b").stats.anchored === 1 && !P("a").stats.anchored && P("a").stats.fakesSpotted === 1 && P("b").stats.fakesSpotted === 1 && !P("c").stats.fakesSpotted, "counters: both spotted it, only the bystander who verified is anchored");
  check(P("a").lucidity === 100 && results.filter((r) => r.m.outcome === "dissolved").length === 2, "both players get the dissolved result");
  check(sent.filter((f) => f.kind === "verified").length === 0, "a dissolved fake never produces a verified mark");
  const sup = superlatives([...["a", "b", "c"]].map((id) => ({ id, name: id, stats: P(id).stats })));
  check(sup.find((x) => x.id === "anchor")?.playerId === "b" && sup.find((x) => x.id === "anchor")?.title === "The Anchor", "The Anchor superlative goes to the verifier");
}
{
  // a shaken verifier spreads the delusion instead: no dividend
  const { room, P, check_, soulFx } = mkSplit(["a", "b"]);
  room.split.spawnPrivate(P("a"), "shadow_tall", { x: 6, z: 0 });
  P("b").lucidity = REALITY_VERIFY_LUCIDITY - 1;
  check_("a"); check_("b");
  check(soulFx().length === 0 && P("a").groundedUntilTick === 0 && P("b").groundedUntilTick === 0, "a shaken verifier spreads it: nothing is paid");
}
{
  // solo owner with enough lucidity can verify alone: Grounded, no anchor (nobody else to anchor for)
  const { room, P, check_, soulFx } = mkSplit(["a"]);
  room.split.spawnPrivate(P("a"), "shadow_tall", { x: 6, z: 0 });
  check_("a");
  check(soulFx().length === 1 && soulFx()[0]!.to === "a" && P("a").groundedUntilTick > room.tick && !P("a").stats.anchored, "solo: the lone owner dissolves their own fake, is Grounded, is not The Anchor");
}
{
  const r = new ClaspRing();
  check(CLASP_COOLDOWN_MS === 40_000 && CLASP_RING_MS === 60_000, "clasp pair cooldown stays 40 s and the verified ring 60 s");
  check(r.ready("a", "b", 0), "a fresh pair may clasp");
  const until = r.start("a", "b", 100, 5000);
  check(until === 5000 + CLASP_RING_MS && !r.ready("b", "a", 100 + 799) && r.ready("a", "b", 100 + 800), "cooldown is symmetric and lasts 800 ticks (40 s)");
  check(r.handprint("a", "b", 5000) && r.handprint("b", "a", 64_999) && !r.handprint("a", "b", 65_000), "handprint shows for the pair for 60 s of game time");
  check(!r.handprint("a", "c", 5000) && !r.handprint("c", "b", 5000), "the handprint is pair-specific: a third player sees none");
}
{
  // Grounded actually pays: stamina regen (no delay, x3) and the lamp holds its charge. Real GameRoom, no network.
  const ws: Json = { send() {}, readyState: 1, close() {}, on() {} };
  const room = new GameRoom("SOUL"); room.dispose();
  const ch: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
  const p: Json = createPlayer({ name: "A", character: ch, token: "t", ws, upgrades: {} });
  const regen = (grounded: boolean) => { p.stamina = 10; p.staminaDelayMs = 700; p.groundedUntilTick = grounded ? room.tick + 100 : 0; (room as Json).regenStamina(p, 0.5); return p.stamina; };
  const base = regen(false), boosted = regen(true);
  check(base === 10 && boosted > 10 + 15 * 0.5 * 2, `Grounded: no regen delay and triple regen (${base} -> ${boosted.toFixed(1)} in 0.5 s)`);
  p.state = "alive"; p.headlamp = true; room.players.set(p.id, p);
  (room as Json).phase = "run"; (room as Json).housekeep = () => false; // the lamp only drains in a run; skip the rest of the tick (no level loaded)
  p.lamp = 1; p.groundedUntilTick = room.tick + 1000; (room as Json).step(); const held = p.lamp;
  p.lamp = 1; p.groundedUntilTick = 0; (room as Json).step();
  check(held === 1 && p.lamp < 1, "Grounded: the lamp does not drain; normally it does");
  check(TRUTH.groundedMs === 2000 && TRUTH.regenMult === 3 && TRUTH.verifiedMs === 8000, "Truth Dividend constants");
}



// ───────────────────────── A9: Held Breath ─────────────────────────
console.log("A9 Held Breath");
interface Ev { tick: number; kind: string; ms?: number }
function mkPacing(nPlayers = 1, opts: { scarePref?: number; lucidity?: number } = {}) {
  const level = generateLevel(1234, 6);
  const sp = cellCenter(level.spawn.x, level.spawn.y);
  const players: Json[] = [];
  for (let i = 0; i < nPlayers; i++) players.push({ id: "p" + i, x: sp[0] + i, z: sp[1], yaw: 0, hp: 100, maxHp: 100, state: "alive", headlamp: true, lamp: 1, inWard: false, lucidity: opts.lucidity ?? 100, scarePref: opts.scarePref ?? 0, stats: { lootValue: 0 } });
  const evs: Ev[] = [], caches: number[] = [], cacheAt: number[] = [], spawns: number[] = [], audio: number[] = [], radios: string[] = [], fxs: Array<{ tick: number; kind: string; to?: string }> = [];
  const room: Json = {
    level, tick: 0, floor: 6, players: new Map(players.map((p) => [p.id, p])), noises: [], collapseTotalMs: 900_000, collapseMsLeft: 600_000,
    blockFn: () => false, lineClear: () => true, lucidity: { isPinned: () => false },
    enemies: { alive: players, enemies: [] as Json[], hasForeman: false, privateOf: () => [] },
    director: { blackoutActive: false, startBlackout() {}, spawnFar() { spawns.push(room.tick); }, beat: { microMult: 1 } },
    world: { placeHeldCache(_a: unknown, n: number) { caches.push(n); cacheAt.push(room.tick); return true; }, inSecretRoom: () => false },
    split: { audio() { audio.push(room.tick); } },
    broadcast: (m: Json) => evs.push({ tick: room.tick, kind: String(m.kind ?? m.t), ms: m.ms }),
    fx: (p: Json, kind: string) => fxs.push({ tick: room.tick, kind, to: p.id }),
    fxAll: (kind: string, _pos?: unknown, _v?: unknown, text?: string) => { fxs.push({ tick: room.tick, kind }); if (kind === "radio") radios.push(text!); },
  };
  room.soul = new SoulHook(room);
  const pc = new Pacing(room); room.director.pacing = pc;
  pc.reset(false);
  const husk: Json = { scope: "shared", removed: false, alertLevel: () => 1, x: players[0]!.x + 3, z: players[0]!.z };
  const threat = (on: boolean) => { const i = room.enemies.enemies.indexOf(husk); if (on && i < 0) room.enemies.enemies.push(husk); if (!on && i >= 0) room.enemies.enemies.splice(i, 1); };
  const run = (ticks: number, until?: () => boolean) => { for (let i = 0; i < ticks && !(until?.()); i++) { room.tick++; pc.update(); } };
  return { room, pc, players, evs, caches, cacheAt, spawns, audio, radios, fxs, threat, run };
}
const T9 = (ms: number) => Math.round(ms / TICK_MS);
{
  const { room, pc, evs, caches, radios, threat, run } = mkPacing();
  threat(true); run(T9(120_000), () => evs.some((e) => e.kind === "swell"));
  check(evs.some((e) => e.kind === "swell") && pc.state === "peak", "a hunter near the squad builds to a swell (peak)");
  check(!evs.some((e) => e.kind === "held_breath"), "no held breath before the peak ends");
  threat(false); run(T9(120_000), () => evs.some((e) => e.kind === "held_breath"));
  const hb = evs.find((e) => e.kind === "held_breath")!;
  check(hb && hb.ms! >= HELD_BREATH.minMs && hb.ms! <= HELD_BREATH.maxMs, `after the peak a held_breath of ${hb?.ms} ms (20-30 s) is announced`);
  check(evs.filter((e) => e.kind === "lull").length === 1 && pc.relaxing && pc.holdingBreath, "the lull event fires with it and the squad is in RELAX holding its breath");
  check(caches.length === 1 && caches[0] === 2 && pc.stats.caches === 1, "exactly one small cache (2 pieces) is placed on the path");
  check(radios.includes("held_breath"), "Dispatch says so (honest radio id held_breath)");
  run(T9(hb.ms! - 1000)); check(pc.holdingBreath && !evs.some((e) => e.kind === "swell" && e.tick > hb.tick), "no swell inside the calm, even with a hunter back in range");
  threat(true); run(T9(2500)); check(pc.state === "relax", "RELAX still holds with a hunter back in range (nothing swells in the lull)");
  run(T9(120_000), () => pc.state === "build" || pc.state === "peak"); check(!pc.holdingBreath, "the calm ends");
  const swells0 = evs.filter((e) => e.kind === "swell").length, t0 = room.tick;
  run(T9(60_000), () => evs.some((e) => e.kind === "held_breath" && e.ms === 0) || evs.filter((e) => e.kind === "swell").length > swells0);
  const tell = evs.find((e) => e.kind === "held_breath" && e.ms === 0);
  check(tell && evs.filter((e) => e.kind === "swell").length === swells0, "the visible tell (held_breath ms 0) comes before any new swell");
  run(T9(60_000), () => evs.filter((e) => e.kind === "swell").length > swells0);
  const swell = evs.filter((e) => e.kind === "swell").at(-1)!;
  check(swell.tick - tell!.tick >= T9(HELD_BREATH.tellLeadMs) - 1 && swell.tick > t0, `the swell waits its lead after the tell (${((swell.tick - tell!.tick) * TICK_MS / 1000).toFixed(1)} s)`);
  check(evs.filter((e) => e.kind === "held_breath" && e.ms === 0).length === 1, "one tell per held breath");
}
{
  // the chase and the last quarter of the collapse never get a breather; Foreman present = no calm
  for (const [label, patch] of [["Foreman", { hasForeman: true }], ["collapse < 25%", { collapse: 100_000 }], ["collapse over", { collapse: 0 }]] as const) {
    const { room, pc, evs, caches, threat, run } = mkPacing();
    threat(true); run(T9(120_000), () => pc.state === "peak");
    if ("hasForeman" in patch) room.enemies.hasForeman = true; else room.collapseMsLeft = patch.collapse;
    threat(false); run(T9(120_000), () => pc.state === "relax" || pc.state === "build");
    check(!evs.some((e) => e.kind === "held_breath") && caches.length === 0 && !pc.holdingBreath, `no held breath during ${label}`);
  }
}
{
  // a false alarm armed before the peak never pays off inside the calm
  const { room, pc, spawns, evs, threat, run } = mkPacing();
  threat(true); run(T9(120_000), () => pc.state === "peak"); threat(false);
  run(T9(120_000), () => evs.some((e) => e.kind === "held_breath"));
  (pc as Json).falseAlarm = { at: room.tick, x: 1, z: 1, arch: "static_husk" };
  run(T9(5000)); check(pc.holdingBreath && spawns.length === 0, "the false-alarm payoff waits while the squad holds its breath");
  run(T9(40_000), () => !pc.holdingBreath && spawns.length > 0); check(spawns.length === 1, "...and lands afterwards");
}
{
  // fairness gates unchanged: the Occupant's pacing window logic is the same pure rule; a held breath never opens it early
  const { pc, evs, threat, run } = mkPacing();
  threat(true); run(T9(120_000), () => pc.state === "peak"); check(!pc.joltWindowOpen() && !joltWindow("peak", 0, 0), "never in PEAK");
  threat(false); run(T9(120_000), () => evs.some((e) => e.kind === "held_breath"));
  check(pc.state === "relax" && !pc.joltWindowOpen(), "a held breath is early RELAX: the Occupant window stays shut until late RELAX");
}

/** 20 seeded 10-minute sims: the numbness guard holds whatever the squad does (fights, loots or idles). */
function gap(ticks: number[], end: number): number {
  const xs = [0, ...ticks, end].sort((a, b) => a - b);
  let g = 0; for (let i = 1; i < xs.length; i++) g = Math.max(g, xs[i]! - xs[i - 1]!);
  return g;
}
function simulate(seed: number, nPlayers: number, scarePref = 0) {
  const real = Math.random, rng = mulberry32(seed * 7919 + 13);
  (Math as Json).random = rng;
  try {
    const m = mkPacing(nPlayers, { scarePref, lucidity: scarePref ? 50 : 100 });
    const pattern = seed % 5; // 0: nobody ever shows up, 1..4: hunters in bursts of growing length
    const lootAt: number[] = [];
    let on = false, next = 0;
    for (let i = 0; i < T9(600_000); i++) {
      if (pattern > 0 && i >= next) { on = !on; next = i + T9(on ? 15_000 + rng() * 45_000 * pattern : 20_000 + rng() * 150_000 / pattern); m.threat(on); }
      if (rng() < 0.0004) { m.players[0].stats.lootValue += 40; lootAt.push(m.room.tick); } // the squad picks something up now and then
      m.run(1);
    }
    const end = m.room.tick;
    const decisions = [...m.evs.filter((e) => e.kind === "swell").map((e) => e.tick), ...m.cacheAt, ...m.spawns, ...lootAt];
    const cues = [...m.evs.map((e) => e.tick), ...m.audio, ...m.fxs.filter((f) => f.kind === "heard" || f.kind === "shock_tick").map((f) => f.tick)];
    return { ...m, end, decisionGap: gap(decisions, end), cueGap: gap(cues, end) };
  } finally { (Math as Json).random = real; }
}
{
  let maxDec = 0, maxCue = 0, holds = 0, watchdogs = 0, tellsOk = true, swellsAfterHeld = 0, soloHolds = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const nP = seed % 3 === 0 ? 3 : 1; // party and solo alike
    const m = simulate(seed, nP);
    maxCue = Math.max(maxCue, m.cueGap); maxDec = Math.max(maxDec, m.decisionGap);
    holds += m.pc.stats.heldBreaths; watchdogs += m.pc.stats.watchdogCaches + m.pc.stats.watchdogCues; if (nP === 1) soloHolds += m.pc.stats.heldBreaths;
    // every swell after a held breath was announced by a tell at least tellLead earlier
    let pending = false, tellAt = -1;
    for (const e of m.evs) {
      if (e.kind === "held_breath" && (e.ms ?? 0) > 0) pending = true;
      else if (e.kind === "held_breath") { pending = false; tellAt = e.tick; }
      else if (e.kind === "swell") { if (pending) tellsOk = false; if (tellAt >= 0) { swellsAfterHeld++; if (e.tick - tellAt < T9(HELD_BREATH.tellLeadMs) - 1) tellsOk = false; tellAt = -1; } }
    }
    check(m.caches.length === m.pc.stats.caches && m.pc.stats.caches <= HELD_BREATH.maxCaches, `seed ${seed} (${nP} player${nP > 1 ? "s" : ""}): caches within the floor cap (${m.pc.stats.caches}), longest gaps ${(m.decisionGap * TICK_MS / 1000).toFixed(0)} s decision / ${(m.cueGap * TICK_MS / 1000).toFixed(0)} s cue`);
  }
  check(maxCue <= HELD_BREATH.cueMaxMs / TICK_MS && maxCue > 0, `over 20 seeded 10-minute sims no stretch went ${HELD_BREATH.cueMaxMs / 1000} s without a cue (longest ${(maxCue * TICK_MS / 1000).toFixed(0)} s)`);
  check(maxDec <= HELD_BREATH.decisionMaxMs / TICK_MS && maxDec > 0, `...and none went ${HELD_BREATH.decisionMaxMs / 1000} s without a decision (longest ${(maxDec * TICK_MS / 1000).toFixed(0)} s)`);
  check(holds >= 10 && soloHolds >= 3, `held breaths happened in solo and party sims (${holds}, ${soloHolds} solo)`);
  check(watchdogs >= 5, `the numbness guard actually fired in the quiet sims (${watchdogs} times)`);
  check(tellsOk && swellsAfterHeld >= 3, `every swell after a held breath came after its tell (${swellsAfterHeld} checked)`);
}
{
  // Scares: Off players get no per-player startle from the held-breath machinery (only broadcast events and shared cues); solo and party see the same single timer
  const solo = simulate(3, 1, 2), party = simulate(3, 4, 2);
  check(!solo.fxs.some((f) => f.kind === "shock_tick") && !party.fxs.some((f) => f.kind === "shock_tick"), "Scares Off: held breath, tell and watchdog send no shock_tick to anyone");
  check(party.evs.filter((e) => e.kind === "held_breath" && (e.ms ?? 0) > 0).length === party.pc.stats.heldBreaths && solo.evs.filter((e) => e.kind === "held_breath" && (e.ms ?? 0) > 0).length === solo.pc.stats.heldBreaths, "one squad-wide held_breath broadcast per calm, not one per player");
  check(party.fxs.filter((f) => f.to).every((f) => f.kind !== "held_breath"), "no per-player held-breath fx exists");
}

console.log("soul tests (A0 + A8 + A9) passed");
