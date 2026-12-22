/**
 * Duel sim: one miner vs one monster in a real GameRoom (real AI, real message path, no network or wall clock).
 *   npx tsx server/test/duel.ts [--floor 6] [--seeds 6]
 * The bot stands, faces the monster and uses one weapon with unlimited ammo (walking into range first). It never dodges, so
 * read the table as RELATIVE: cell = seconds to kill / hp lost ("-" = not killed in 40 s, "x" = the miner went down).
 */
import "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR ??= mkdtempSync(join(tmpdir(), "stratum-duel-"));
import { CELL_SIZE, ITEMS, TICK_MS, isWalkable, type CharacterConfig } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1]! : d; };
const FLOOR = Number(arg("--floor", "6"));
const SEEDS = Number(arg("--seeds", "6"));
const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
class FakeWs { readyState = 1; OPEN = 1; send() { /* sink */ } close() { this.readyState = 3; } terminate() { this.readyState = 3; } }

const WEAPONS = ["pickaxe", "shovel", "sledgehammer", "sledge_charged", "pipe_wrench", "rusty_revolver", "rivet_gun", "nail_gun", "rebar_crossbow", "blast_charge", "dynamite", "arc_prod"];
const ENEMIES = ["static_husk", "spiral_hound", "grinning_man", "lamp_eater", "tessellate", "tick_heap", "weight", "shadowcaster", "surveyor"] as const;
const START: Record<string, number> = { tick_heap: 2.2, weight: 2 };

function duel(row: string, arch: (typeof ENEMIES)[number], seed: number): { t: number; hp: number; down: boolean } {
  const charged = row === "sledge_charged", weapon = charged ? "sledgehammer" : row;
  const room = new GameRoom(`D${seed}`);
  const p = room.join(new FakeWs() as never, { roomCode: room.code, name: "Bot", character: { ...CHAR } })!;
  (room as any).runSeed = 1000 + seed * 7919;
  room.handleMessage(p, { t: "start", mode: "normal" });
  room.testJumpToFloor(FLOOR);
  const level = room.level;
  // longest straight open run on the floor: the duel lane
  let best = { x: 0, y: 0, len: 0 };
  for (let y = 1; y < level.h - 1; y++) for (let x = 1, len = 0; x < level.w - 1; x++) {
    len = isWalkable(level, x, y) && isWalkable(level, x, y - 1) && !room.blockFn(x, y) ? len + 1 : 0;
    if (len > best.len) best = { x: x - len + 1, y, len };
  }
  const size = CELL_SIZE;
  p.x = (best.x + 0.5) * size; p.z = (best.y + 0.5) * size;
  const e = room.enemies.make(arch, room.tuning.hpMult, room.tuning.dmgMult);
  const dist = START[arch] ?? Math.min(8, (best.len - 1) * size);
  e.x = p.x + dist; e.z = p.z;
  room.enemies.enemies.length = 0;
  room.enemies.enemies.push(e);
  room.items.clear();
  const def = ITEMS[weapon]!;
  const melee = def.category === "melee" || weapon === "arc_prod";
  const hp0 = p.hp;
  let seq = 0, out = { t: -1, hp: 0, down: false };
  for (let t = 0; t < 40_000 / TICK_MS; t++) {
    p.hotbar[0] = { itemId: weapon, count: 99 }; p.sel = 0;
    p.lucidity = 100;
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz);
    const dir: [number, number, number] = d > 0.05 ? [dx / d, 0, dz / d] : [1, 0, 0];
    const yaw = Math.atan2(-dir[0], -dir[2]);
    const reach = melee ? (def.range ?? 2) + e.radius - 0.2 : weapon === "blast_charge" ? 5 : def.range ?? 12;
    const move: [number, number] = d > reach && arch !== "weight" ? [0, 0.6] : [0, 0];
    room.handleMessage(p, { t: "input", seq: ++seq, dt: TICK_MS / 1000, move, yaw, pitch: 0, headlamp: true, crouch: false, sprint: false });
    // dynamite: don't throw at your own feet
    if (d <= reach && (weapon !== "dynamite" || d > 4.2 || e.staggerMs > 0)) room.handleMessage(p, { t: "action", kind: charged ? "secondary" : "primary", slot: 0, dir });
    (room as any).step();
    if (p.state !== "alive") { out = { t: -1, hp: hp0, down: true }; break; }
    out.hp = Math.max(out.hp, hp0 - p.hp);
    if (e.hp <= 0) { out.t = ((t + 1) * TICK_MS) / 1000; break; }
  }
  room.dispose();
  return out;
}

console.log(`duels, floor ${FLOOR}, ${SEEDS} seeds: seconds to kill / hp lost`);
console.log(["weapon", ...ENEMIES].map((s) => s.slice(0, 12).padEnd(13)).join(""));
for (const w of WEAPONS) {
  const cells = ENEMIES.map((a) => {
    const rs = Array.from({ length: SEEDS }, (_, s) => duel(w, a, s));
    const killed = rs.filter((r) => r.t >= 0);
    const avg = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / (xs.length || 1);
    const downs = rs.filter((r) => r.down).length;
    return `${killed.length ? avg(killed.map((r) => r.t)).toFixed(1) : "-"}/${avg(rs.map((r) => r.hp)).toFixed(0)}${downs ? ` x${downs}` : ""}${killed.length && killed.length < SEEDS ? ` (${killed.length})` : ""}`;
  });
  console.log([w, ...cells].map((s) => s.slice(0, 12).padEnd(13)).join(""));
}
process.exit(0);
