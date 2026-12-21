/**
 * P2 memorial echoes: a signed-in miner who died on floor N leaves a capped "Last Pack" crate on
 * floor N of their later runs. Recovering it pays once (claimed echoes never respawn).
 * Placement is seeded (shared/rng.ts) and never inside the spawn or exit rooms.
 */
import { CELL_SIZE, ECHO_MAX_PER_FLOOR, ECHO_MIN_SPAWN_M, capEchoLootValue, mulberry32, spawnWorldPos, type EchoRecord } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import type { WorldItem } from "../rooms/state";

/** Pure: which unclaimed echoes (one account list per player) belong on this floor, capped. */
export function echoesForFloor(lists: ReadonlyArray<{ playerId: string; echoes: readonly EchoRecord[] | undefined }>, floor: number): Array<{ playerId: string; echo: EchoRecord }> {
  const out: Array<{ playerId: string; echo: EchoRecord }> = [];
  for (const l of lists) {
    const e = (l.echoes ?? []).filter((x) => x.floor === floor && !x.claimed).sort((a, b) => b.ts - a.ts)[0];
    if (e) out.push({ playerId: l.playerId, echo: e });
  }
  return out.slice(0, ECHO_MAX_PER_FLOOR);
}

export function placeMemorialEchoes(room: GameRoom): void {
  const picks = echoesForFloor([...room.players.values()].filter((p) => p.connected && p.accountId).map((p) => ({ playerId: p.id, echoes: p.meta.echoes })), room.floor);
  if (!picks.length || !room.level.rooms.length) return;
  const [sx, , sz] = spawnWorldPos(room.level);
  const rooms = room.level.rooms.filter((r) => {
    if (r.kind === "exit") return false;
    const cx = (r.x + r.w / 2) * CELL_SIZE, cz = (r.y + r.h / 2) * CELL_SIZE;
    return Math.hypot(cx - sx, cz - sz) >= ECHO_MIN_SPAWN_M;
  });
  if (!rooms.length) return;
  const rng = mulberry32((room.runSeed ^ Math.imul(room.floor, 0x2545f491)) >>> 0);
  for (const { playerId, echo } of picks) {
    const r = rooms[Math.floor(rng() * rooms.length)]!;
    const value = capEchoLootValue(echo.value ?? 0);
    if (value <= 0) continue;
    const cx = Math.floor(r.x + r.w / 2), cy = Math.floor(r.y + r.h / 2);
    const crate: WorldItem = {
      id: room.nextId("e"), itemId: "crate", kind: "crate", x: (cx + 0.5) * CELL_SIZE, y: 0.3, z: (cy + 0.5) * CELL_SIZE,
      contents: [{ itemId: "scrap_copper", count: 1, value }], value, ownerHint: `${echo.name}'s echo`,
      echoOf: { playerId, echoId: echo.id },
    };
    room.items.set(crate.id, crate);
    room.broadcastNotice(`A brass plate hums somewhere below: ${echo.name} died here.`);
  }
}
