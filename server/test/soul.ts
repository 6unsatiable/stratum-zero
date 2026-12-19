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
import { ShadowTall, StaticHusk } from "../systems/enemyAI";
import { ClaspRing, CLASP_COOLDOWN_MS, CLASP_RING_MS } from "../systems/clasp";
import { GameRoom } from "../rooms/GameRoom";
import { createPlayer } from "../rooms/state";
import { emptyRunStats, superlatives, REALITY_VERIFY_LUCIDITY, TRUTH, type CharacterConfig } from "@stratum/shared";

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
  p.lamp = 1; p.groundedUntilTick = room.tick + 1000; (room as Json).step(); const held = p.lamp;
  p.lamp = 1; p.groundedUntilTick = 0; (room as Json).step();
  check(held === 1 && p.lamp < 1, "Grounded: the lamp does not drain; normally it does");
  check(TRUTH.groundedMs === 2000 && TRUTH.regenMult === 3 && TRUTH.verifiedMs === 8000, "Truth Dividend constants");
}

console.log("soul tests (A0 + A8) passed");
