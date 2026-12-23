import type { IncomingMessage, ServerResponse } from "node:http";
import type { GameRoom } from "./GameRoom";
import type { PrivateArchetype } from "../systems/splitReality";
import { type OnceId, CELL_SIZE, ITEMS, isWalkable, packAdd, veinWorld, worldToCell } from "@stratum/shared";
import { carriedValue, packCapFor } from "./state";
import { addToHotbar } from "../systems/loot";
import { buildMods, ELITE } from "../systems/mutations";
import { sendProfile } from "../accounts/roomHooks";

/**
 * Test-only control plane, mounted by server/index.ts ONLY when STRATUM_TEST=1.
 *   GET /__test/state?room=CODE                      -> players, private entity ids, fake crate ids (ground truth for leak tests)
 *   GET /__test/lucidity?room&player&value[&pin=1]   -> set lucidity (pin freezes automatic drain / hallucinations)
 *   GET /__test/spawn?room&owner&arch&x&z[&inert=1]  -> spawn a private hallucination for `owner`
 *   GET /__test/fakecrate?room&owner&x&z             -> spawn a fake loot crate for `owner`
 *   GET /__test/audio?room&owner                     -> emit a hallucination_audio cue to `owner`
 *   GET /__test/clear?room                           -> remove every private entity
 *   GET /__test/watch?room&player[&ticks=40]         -> pocket watch active for N ticks
 *   GET /__test/teleport?room&player&x&z&yaw         -> place a player
 *   GET /__test/scare?room&player[&dud=1&skip=N]            -> arm the nearest den, open the pacing gate, stand the player in front of it
 *   GET /__test/occ?room                              -> armed dens, their state, and the gate reason currently blocking a jolt
 *   GET /__test/hp?room&player&value                 -> set hp (0 downs the player through the normal damage path)
 *   GET /__test/give?room&player&item[&count]        -> loot into the pack / tool into the hotbar
 *   GET /__test/midrun?room                          -> trader / bench / altar stalls, trader stock, wall notes, open panels (P17)
 *   GET /__test/bank?room&player&value               -> set banked run cash
 *   GET /__test/collapse?room&ms                     -> set the remaining collapse timer (ms)
 *   GET /__test/enemies?room[&clear=1]               -> list (and optionally remove) shared enemies with positions
 *   GET /__test/spawnshared?room&arch&x&z[&yaw&mu=1,2&el=1] -> add a shared enemy (static_husk, spiral_hound, ...), optionally mutated / elite
 *   GET /__test/verify?room&player                   -> clasp-verified ring for 60 s of game time (pause tests)
 *   GET /__test/info?room                            -> floor, exit pos, spawn pos, collapse, tick timing
 *   GET /__test/world?room                           -> floor features runtime: ore, doors, cracks, rubble, hazards, keys/fuses, panel
 *   GET /__test/power?room                           -> restore breaker power on the current floor
 *   GET /__test/jump?room&floor=N                    -> jump the running room to floor N
 *   GET /__test/event?room&kind=blackout|whisper_storm|breaker -> fire a scripted event now
 *   GET /__test/upgrade?room&player&id&level         -> set an upgrade level on the (server-owned) player profile
 *   GET /__test/xp?room&player&value                  -> set the player's career xp (rank follows) and resend the profile (rank-gated UI checks)
 *   GET /__test/nearbarricade?room&player             -> stand the player in the open cell next to the nearest barricade, facing it (break-hint checks)
 *   GET /__test/stats?room&player                    -> that player's RunStats
 */
export function handleTestRequest(rooms: Map<string, GameRoom>, req: IncomingMessage, res: ServerResponse): boolean {
  if (!req.url || !req.url.startsWith("/__test/")) return false;
  const url = new URL(req.url, "http://localhost");
  const cmd = url.pathname.slice("/__test/".length);
  const q = (k: string) => url.searchParams.get(k) ?? "";
  const num = (k: string, d = 0) => { const v = Number(q(k)); return Number.isFinite(v) && q(k) !== "" ? v : d; };
  const room = rooms.get(q("room").toUpperCase());
  const out = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); return true; };
  if (!room) return out(404, { error: "no such room" });
  const player = (k: string) => room.players.get(q(k));

  switch (cmd) {
    case "upgrade": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      p.upgrades[q("id")] = num("level", 1);
      return out(200, { upgrades: p.upgrades });
    }
    case "xp": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      p.meta.profile.xp = Math.max(0, num("value", 0));
      sendProfile(room, p);
      return out(200, { xp: p.meta.profile.xp });
    }
    case "nearbarricade": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      let best: { cx: number; cy: number } | null = null, bd = Infinity;
      for (const b of room.barricades.values()) { const d = Math.hypot((b.cx + 0.5) * CELL_SIZE - p.x, (b.cy + 0.5) * CELL_SIZE - p.z); if (d < bd) { bd = d; best = b; } }
      if (!best) return out(404, { error: "no barricade on this floor" });
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = best.cx + dx, ny = best.cy + dy;
        if (room.blockFn(nx, ny) || !isWalkable(room.level, nx, ny)) continue;
        p.x = (nx + 0.5) * CELL_SIZE - dx * 0.5; p.z = (ny + 0.5) * CELL_SIZE - dy * 0.5; p.yaw = Math.atan2(dx, dy);
        for (const it of [...room.items.values()]) if (Math.hypot(it.x - p.x, it.z - p.z) < 3) room.items.delete(it.id); // loose loot in reach would own the prompt instead of the break hint
        return out(200, { x: p.x, z: p.z, barricade: best });
      }
      return out(404, { error: "no open neighbour" });
    }
    case "state": {
      const priv: Record<string, Array<{ id: string; archetype: string; x: number; z: number }>> = {};
      for (const e of room.enemies.enemies) {
        if (e.scope !== "private" || e.removed) continue;
        (priv[e.ownerId] ??= []).push({ id: e.id, archetype: e.archetype, x: e.x, z: e.z });
      }
      const fakes: Record<string, string[]> = {};
      for (const p of room.players.values()) fakes[p.id] = room.split.fakeItemsFor(p).map((f) => f.id);
      return out(200, {
        tick: room.tick, phase: room.phase, priv, fakes,
        players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, lucidity: p.lucidity, x: p.x, z: p.z, yaw: p.yaw, state: p.state, crouch: p.crouch, hp: p.hp, scarePref: p.scarePref })),
        shared: room.enemies.enemies.filter((e) => e.scope === "shared").map((e) => ({ id: e.id, archetype: e.archetype })),
      });
    }
    case "lucidity": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      room.lucidity.testSet(p, num("value", 100), q("pin") === "1");
      return out(200, { lucidity: p.lucidity });
    }
    case "spawn": {
      const o = player("owner");
      if (!o) return out(404, { error: "no owner" });
      const e = room.split.spawnPrivate(o, q("arch") as PrivateArchetype, { x: num("x", o.x), z: num("z", o.z), yaw: num("yaw") });
      if (!e) return out(500, { error: "spawn failed" });
      e.inert = q("inert") === "1";
      return out(200, { id: e.id });
    }
    case "fakecrate": {
      const o = player("owner");
      if (!o) return out(404, { error: "no owner" });
      const c = room.split.addFakeCrate(o, [num("x", o.x), num("z", o.z)]);
      return out(200, { id: c?.id ?? null });
    }
    case "forcescare": { // private scares (server/systems/scares.ts), for screenshots
      const o = player("owner");
      if (!o) return out(404, { error: "no owner" });
      if (q("kind") === "once") { room.split.scares.playOnce(o, q("id") as OnceId); return out(200, { ok: true }); }
      if (q("kind") === "room") return out(200, { ok: room.split.scares.forceRoom(o), ghost: room.split.scares.ghostFor(o) });
      const e = room.split.scares.spawnBeckoner(o, o, { x: num("x", o.x), z: num("z", o.z) });
      return out(200, { ok: !!e });
    }
    case "audio": {
      const o = player("owner");
      if (!o) return out(404, { error: "no owner" });
      room.split.audio(o, "whisper", [2, 0.5, -3], 1, 1500);
      return out(200, {});
    }
    case "clear": {
      for (const e of room.enemies.enemies) if (e.scope === "private" || q("all") === "1") e.removed = true;
      return out(200, {});
    }
    case "watch": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      p.watchUntilTick = room.tick + num("ticks", 40);
      return out(200, {});
    }
    case "scare": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      const r = room.occupant.forceScareForTest(p, q("dud") === "1", num("skip", 0), (q("kind") || "locker") as "locker" | "vent" | "doorway" | "deadend");
      return r ? out(200, { ...r, px: p.x, pz: p.z, pyaw: p.yaw }) : out(404, { error: "no den" });
    }
    case "occ": { // armed dens + the gate reason that currently blocks a jolt at (x, z)
      const dens = room.occupant.armedDens();
      return out(200, { dens, gate: dens.map((d) => room.occupant.gateReason(d.x, d.z)), fired: room.occupant.firedThisRun, tick: room.tick, dbg: (room.occupant as unknown as { armed: Array<{ holdUntil: number; tells: number; tellLeft: number }> }).armed.map((a) => ({ hold: a.holdUntil, tells: a.tells, left: a.tellLeft })), pw: [...room.players.values()].map((p) => ({ st: p.state, x: p.x, z: p.z, yaw: p.yaw, sp: p.scarePref })) });
    }
    case "teleport": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      p.x = num("x", p.x); p.z = num("z", p.z); p.yaw = num("yaw", p.yaw);
      return out(200, {});
    }
    case "hp": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      const v = num("value", 100);
      if (v <= 0) { room.markSecondWindUsed(p); room.damagePlayer(p, p.hp + 1, p.x, p.z); } else { p.hp = Math.min(p.maxHp, v); p.bleedDotMs = 0; } // a heal also stops hound-bite bleed
      return out(200, { hp: p.hp, state: p.state });
    }
    case "give": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      const id = q("item"), def = ITEMS[id];
      if (!def) return out(400, { error: "unknown item" });
      const n = Math.max(1, num("count", 1));
      if (def.category === "loot") packAdd(p.pack, packCapFor(p), id, n, q("value") ? num("value", 0) : undefined); // stacks like a real pickup (value = TOTAL for n units, default base value each)
      else addToHotbar(p, id, n);
      return out(200, { pack: p.pack.length, units: p.pack.reduce((a, s) => a + s.count, 0) });
    }
    case "clearinv": { // empty the pack and every hotbar slot but the pickaxe
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      p.pack = []; p.hotbar = p.hotbar.map((s, i) => (i === 0 ? s : { itemId: "", count: 0 }));
      return out(200, {});
    }
    case "pack": { // the server-side inventory (exact slot values), for the inventory test
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      return out(200, { pack: p.pack, hotbar: p.hotbar, cap: packCapFor(p), carried: carriedValue(p), banked: p.banked, sel: p.sel });
    }
    case "midrun": return out(200, room.midrun.debug());
    case "bank": { // set banked run cash
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      p.banked = Math.max(0, num("value", 0));
      return out(200, { banked: p.banked });
    }
    case "collapse": {
      room.collapseMsLeft = Math.max(0, num("ms", 0));
      return out(200, { collapseMsLeft: room.collapseMsLeft });
    }
    case "enemies": {
      if (q("clear") === "1") for (const e of room.enemies.enemies) if (e.scope === "shared") e.removed = true;
      return out(200, room.enemies.enemies.filter((e) => !e.removed).map((e) => ({ id: e.id, archetype: e.archetype, scope: e.scope, x: e.x, z: e.z, hp: e.hp })));
    }
    case "strike": { // a real lethal blow from the given enemy (e2e: deaths that must name their killer)
      const p = player("player"), e = room.enemies.enemies.find((x) => x.id === q("enemy"));
      if (!p || !e) return out(404, { error: "no player or enemy" });
      room.damagePlayer(p, 9999, e.x, e.z);
      return out(200, { state: p.state });
    }
    case "smite": { // that player kills that enemy (e2e: kill rewards)
      const p = player("player"), e = room.enemies.enemies.find((x) => x.id === q("enemy"));
      if (!p || !e) return out(404, { error: "no player or enemy" });
      e.lastHitBy = p.id; e.hp = 0;
      return out(200, { ok: true });
    }
    case "spawnshared": {
      const o = [...room.players.values()][0];
      const arch = q("arch");
      const e = room.enemies.make(arch as never, 1, 1);
      e.x = num("x", o?.x ?? 0); e.z = num("z", o?.z ?? 0);
      e.yaw = num("yaw", e.yaw);
      if (q("apex") === "1") { // the real apex (Matron Static / Alpha Spiral) with its pups, for visual QA
        const ctx = { runSeed: room.runSeed, mode: room.mode, rank: 0, daily: false, floor: Math.max(room.floor, 7), tier: 2 as const };
        const ae = room.enemies.spawnApex(arch === "spiral_hound" ? "spiral_hound" : "static_husk", worldToCell(e.x, e.z), ctx, 1, 1, room.level);
        ae.x = e.x; ae.z = e.z; ae.yaw = e.yaw;
        return out(200, { id: ae.id, hp: ae.hp, muts: ae.muts });
      }
      const mu = q("mu").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < 31), el = num("el", 0);
      if (mu.length || el) { // forced mutation / elite for visual QA (`mu=1,2&el=1`)
        e.muts = mu; e.elite = el === 2 ? 2 : el === 1 ? 1 : 0; e.evolved = true;
        e.mods = buildMods(mu, e.elite);
        e.hp *= e.mods.hpK; e.maxHp *= e.mods.hpK; if (e.elite) e.radius *= ELITE.radius;
      }
      room.enemies.add(e);
      return out(200, { id: e.id });
    }
    case "info": {
      const ex = room.level.exit, sp = room.level.spawn;
      return out(200, {
        stepAvgMs: room.stepAvgMs, stepMaxMs: (() => { const m = room.stepMaxMs; if (q("reset") === "1") room.stepMaxMs = 0; return m; })(),
        floor: room.floor, phase: room.phase, tick: room.tick, collapseMsLeft: room.collapseMsLeft, elevatorOpen: room.elevatorOpen,
        exit: [(ex.x + 0.5) * 4, (ex.y + 0.5) * 4], spawn: [(sp.x + 0.5) * 4, (sp.y + 0.5) * 4], enemies: room.enemies.enemies.length,
        paused: room.pause.on, gameNow: room.pause.gameNow(),
        players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, x: p.x, z: p.z, hp: p.hp, state: p.state, banked: p.banked, pack: p.pack.length, connected: p.connected, lamp: p.lamp, lucidity: p.lucidity, bleedMs: p.bleedMs, verifiedLeft: p.verifiedUntil ? p.verifiedUntil - room.pause.gameNow() : 0 })),
      });
    }
    case "verify": { // clasp-verified ring for 60 s of GAME time (wall-clock deadline that a pause must not burn)
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      p.verifiedUntil = room.pause.gameNow() + 60_000;
      return out(200, { ok: true });
    }
    case "power": {
      room.world.powered = true; room.world.powerReadyTick = 0;
      return out(200, { powered: true });
    }
    case "world": {
      const w = room.world, W = room.level.w;
      const cell = (k: number) => ({ cx: k % W, cy: (k / W) | 0, x: ((k % W) + 0.5) * CELL_SIZE, z: (((k / W) | 0) + 0.5) * CELL_SIZE });
      const cc = (cx: number, cy: number) => ({ cx, cy, x: (cx + 0.5) * CELL_SIZE, z: (cy + 0.5) * CELL_SIZE });
      return out(200, {
        floor: room.floor, mode: room.mode, seed: room.runSeed,
        ore: [...w.ore.values()].map((o) => ({ id: o.v.id, hp: o.hp, tier: o.v.tier, cx: o.v.cx, cy: o.v.cy, ...(({ x, z }) => ({ x, z }))(veinWorld(o.v)), px: (o.v.cx + 0.5) * CELL_SIZE, pz: (o.v.cy + 0.5) * CELL_SIZE })),
        barricades: [...room.barricades.values()].map((b) => ({ id: b.id, hp: b.hp, ...cc(b.cx, b.cy) })),
        doors: [...w.doors.values()].map((d) => ({ id: d.id, lock: d.lock, ...cc(d.cx, d.cy) })),
        cracks: [...w.cracks].map(([k, c]) => ({ id: c.id, hp: c.hp, ...cell(k) })),
        rubble: [...w.rubble].map(([k, r]) => ({ id: r.id, hp: r.hp, ...cell(k) })),
        caveIns: w.caveIns.map((c) => ({ id: c.h.id, state: c.state, ...cc(c.h.cx, c.h.cy) })),
        gas: w.gas.map((g) => ({ id: g.id, ...cc(g.cx, g.cy) })),
        timber: w.timber.map((t) => ({ id: t.h.id, sprung: t.sprung, ...cc(t.h.cx, t.h.cy) })),
        job: w.job, keys: [...w.keys], fusesHeld: w.fusesHeld, fusesInserted: w.fusesInserted, fusesNeeded: w.fusesNeeded, powered: w.powered, breaker: w.breaker,
        panel: w.features.panel ? cc(w.features.panel.cx, w.features.panel.cy) : null,
        ambush: w.features.ambush, secretRooms: w.features.secrets.map((s) => room.level.rooms[s.room]),
        quest: [...room.items.values()].filter((i) => i.kind === "key" || i.kind === "fuse").map((i) => ({ id: i.id, itemId: i.itemId, kind: i.kind, x: i.x, z: i.z })),
        loot: [...room.items.values()].filter((i) => i.kind === "loot").map((i) => ({ id: i.id, itemId: i.itemId, x: i.x, z: i.z, value: i.value })),
      });
    }
    case "advance": { room.testAdvance(); return out(200, { draft: !!room.draft, cards: room.cards }); }
    case "wipe": { room.testEnd(q("reason") === "extract" ? "extract" : "wipe"); return out(200, { phase: room.phase }); }
    case "progress": return out(200, { floor: room.floor, cards: room.cards, tier: room.tier, draft: room.draft ? { offers: room.draft.offers, votes: room.draft.votes.size } : null, contracts: room.meta.contracts.map((c) => ({ id: c.view.id, done: c.done })), log: room.meta.log.length });
    case "jump": { room.world.jobOverride = (q("job") || null) as typeof room.world.jobOverride; room.testJumpToFloor(num("floor", 1)); return out(200, { floor: room.floor }); }
    case "gen": { const w = room.world; w.genTicks = Math.max(w.genTicks, w.genNeed - num("left", 10)); return out(200, { genTicks: w.genTicks, genNeed: w.genNeed }); }
    case "event": {
      const k = q("kind");
      if (k === "blackout") room.director.startBlackout();
      else if (k === "whisper_storm") room.director.startStorm();
      else if (k === "breaker") room.director.onBreakerRestored();
      else return out(400, { error: "unknown event" });
      return out(200, {});
    }
    case "stats": {
      const p = player("player");
      return p ? out(200, p.stats) : out(404, { error: "no player" });
    }
    default: return out(404, { error: "unknown command" });
  }
}
