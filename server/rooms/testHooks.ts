import type { IncomingMessage, ServerResponse } from "node:http";
import type { GameRoom } from "./GameRoom";
import type { PrivateArchetype } from "../systems/splitReality";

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
        players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, lucidity: p.lucidity, x: p.x, z: p.z, yaw: p.yaw, state: p.state })),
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
    case "audio": {
      const o = player("owner");
      if (!o) return out(404, { error: "no owner" });
      room.split.audio(o, "whisper", [2, 0.5, -3], 1, 1500);
      return out(200, {});
    }
    case "clear": {
      for (const e of room.enemies.enemies) if (e.scope === "private") e.removed = true;
      return out(200, {});
    }
    case "watch": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      p.watchUntilTick = room.tick + num("ticks", 40);
      return out(200, {});
    }
    case "teleport": {
      const p = player("player");
      if (!p) return out(404, { error: "no player" });
      p.x = num("x", p.x); p.z = num("z", p.z); p.yaw = num("yaw", p.yaw);
      return out(200, {});
    }
    default: return out(404, { error: "unknown command" });
  }
}
