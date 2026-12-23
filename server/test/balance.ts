import "./seed.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR ??= mkdtempSync(join(tmpdir(), "stratum-balance-"));
/**
 * Squad balance sim (in-process, real GameRoom + real enemy AI, bots drive the real message path; no network, no wall clock):
 * 1..4 scripted miners tour every room of floors 6-8 and head for the exit, fighting what they meet (revolver with a few rounds, pickaxe
 * when it gets close, med kit when it is quiet). Reports per squad size: wipe rate, downs, hp lost and clear time, so enemy counts / hp can be
 * tuned until a 2-4 squad is challenged without being steamrolled or unfairly wiped.
 *   npx tsx server/test/balance.ts [--floors 6,7,8] [--seeds 8] [--max-ticks N] [--quiet]
 * `--dodge` gives the bots a player's habits (0.25 s reaction): step out of a wind-up or lunge, back off between swings, sprint away and
 * heal when badly hurt, and revive a downed mate once nothing is close. Use it when judging how hard a floor is.
 * Default bots are deliberately simple (no revives, no cover use, no door/barricade logic, 12 rounds + 2 med kits for the squad's first fights):
 * read the numbers as RELATIVE between squad sizes and floors, not as an absolute difficulty claim.
 */
import { Cell, TICK_MS, bfs, hasLineOfSight, isWalkable, worldToCell, CELL_SIZE, type CharacterConfig, type ServerMsg } from "@stratum/shared";
import { GameRoom } from "../rooms/GameRoom";
import { tryPickup } from "../systems/loot";
import type { Player } from "../rooms/state";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1]! : d; };
const FLOORS = arg("--floors", "6,7,8").split(",").map(Number);
const SEEDS = Number(arg("--seeds", "8"));
const MAX_TICKS = Number(arg("--max-ticks", "0")); // 0 = floor collapse time + 90 s
const QUIET = process.argv.includes("--quiet");
const DODGE = process.argv.includes("--dodge");
const JOB = arg("--job", ""); // "" = the job the floor rolls; fuses | generator | core pins it (set-piece floors and floor 1 included)
const SQUADS = arg("--squads", "1,2,3,4").split(",").map(Number);
const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
class FakeWs { readyState = 1; OPEN = 1; send(_s: string) { /* sink */ } close() { this.readyState = 3; } terminate() { this.readyState = 3; } }

// tiny deterministic rng for bot aim noise (never touches the room's own randomness)
let rs = 0x9e3779b9;
const rnd = () => { rs = (rs + 0x6d2b79f5) | 0; let t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

interface Result { wipe: boolean; reached: boolean; downs: number; hpLost: number; deaths: number; ticks: number; kills: number; foreman: boolean }

function simulate(floor: number, squad: number, seed: number): Result {
  const room = new GameRoom(`BAL${floor}${squad}${seed}`);
  const bots: Player[] = [];
  for (let i = 0; i < squad; i++) {
    const p = room.join(new FakeWs() as never, { roomCode: room.code, name: `Bot${i}`, character: { ...CHAR } });
    if (!p) throw new Error("join failed");
    bots.push(p);
  }
  (room as any).runSeed = seed;
  room.handleMessage(bots[0]!, { t: "start", mode: "normal" });
  (room as any).runSeed = seed;
  room.world.jobOverride = (JOB || null) as typeof room.world.jobOverride;
  room.testJumpToFloor(floor);
  // what a squad usually has by floor 6: a revolver with a few rounds each is optimistic, so 12 rounds split + 2 med kits for the squad
  const rounds = [6, 6, 0, 0];
  for (const [i, p] of bots.entries()) {
    if (rounds[i]) p.hotbar[1] = { itemId: "rusty_revolver", count: rounds[i]! };
    if (i < 2) p.hotbar[2] = { itemId: "med_kit", count: 1 };
  }
  const level = room.level;
  const [ex, ey] = [level.exit.x, level.exit.y];
  // tour: every room, nearest first from spawn, then the exit
  const rooms = level.rooms.map((r) => [Math.floor(r.x + r.w / 2), Math.floor(r.y + r.h / 2)] as [number, number]).filter(([x, y]) => isWalkable(level, x, y));
  const route: Array<[number, number]> = [];
  let cur: [number, number] = [level.spawn.x, level.spawn.y];
  // a real floor asks for a fuse, the breaker panel and the lift, plus whatever loot is on the way: visit TOUR rooms (seeded sample), then the exit
  const TOUR = Number(process.env.BAL_TOUR ?? 2); // loot rooms on top of the job itself
  const pick = [...rooms].sort((a, b) => ((a[0] * 73856093) ^ (a[1] * 19349663) ^ seed) % 1013 - ((b[0] * 73856093) ^ (b[1] * 19349663) ^ seed) % 1013).slice(0, TOUR);
  const left = pick;
  while (left.length) {
    let bi = 0, bd = Infinity;
    for (const [i, r] of left.entries()) { const d = Math.abs(r[0] - cur[0]) + Math.abs(r[1] - cur[1]); if (d < bd) { bd = d; bi = i; } }
    cur = left.splice(bi, 1)[0]!; route.push(cur);
  }
  // after the loot rooms: the floor's job (keys and doors first), then the lift
  const world = room.world as any, feat = level.features!;
  const panel = feat.panel ? [feat.panel.cx, feat.panel.cy] as [number, number] : null;
  const [px, pz] = panel ? [(panel[0] + 0.5) * CELL_SIZE, (panel[1] + 0.5) * CELL_SIZE] : [0, 0];
  const questItems = () => [...room.items.values()].filter((i) => i.kind === "fuse" || i.kind === "key");
  const lockedDoorFor = (cx: number, cy: number) => [...world.doors.values()].find((d: any) => level.rooms.some((r) => cx >= r.x && cx < r.x + r.w && cy >= r.y && cy < r.y + r.h && d.cx >= r.x - 1 && d.cx <= r.x + r.w && d.cy >= r.y - 1 && d.cy <= r.y + r.h)) as { lock: string; cx: number; cy: number } | undefined;
  /** where the squad is headed: the tour, then whatever the job still needs, then the lift */
  let tour = 0;
  const goal = (): { cell: [number, number]; act: "go" | "key" | "door" | "item" | "panel" | "exit" } => {
    if (tour < route.length) return { cell: route[tour]!, act: "go" };
    if (!world.powered && panel) {
      if (room.world.job === "generator") return { cell: panel, act: "panel" };
      const want = questItems().find((i) => i.kind === "fuse");
      if (want) {
        const cell = worldToCell(want.x, want.z);
        const door = lockedDoorFor(cell[0], cell[1]);
        if (door) {
          if (world.keys.has(door.lock)) return { cell: [door.cx, door.cy], act: "door" };
          const key = questItems().find((i) => i.kind === "key");
          if (key) return { cell: worldToCell(key.x, key.z), act: "key" };
        }
        return { cell, act: "item" };
      }
      return { cell: panel, act: "panel" };
    }
    return { cell: [ex, ey], act: "exit" };
  };
  /** do what the goal asks if this miner is close enough */
  const act = (p: Player) => {
    const g = goal();
    const gx = (g.cell[0] + 0.5) * CELL_SIZE, gz = (g.cell[1] + 0.5) * CELL_SIZE;
    if (g.act === "go") { if (Math.hypot(gx - p.x, gz - p.z) < CELL_SIZE * 0.8) tour++; }
    else if (g.act === "key" || g.act === "item") {
      const it = questItems().find((i) => (g.act === "key" ? i.kind === "key" : i.kind === "fuse") && Math.hypot(i.x - p.x, i.z - p.z) < 2.2);
      if (it) tryPickup(room, p, it);
    } else if (g.act === "door") {
      const d = lockedDoorFor(...worldToCell((questItems().find((i) => i.kind === "fuse")?.x ?? 0), (questItems().find((i) => i.kind === "fuse")?.z ?? 0)));
      if (d && world.rectDist(p, d.cx, d.cy) <= 1.6) world.unlock(p, d.lock);
    } else if (g.act === "panel" && Math.hypot(px - p.x, pz - p.z) < 2.4) {
      if (room.world.job === "generator") { if (!world.genOn) world.startGenerator(p); }
      else if (world.fusesHeld > 0 && (room.world.job !== "core" || world.carrier?.id === p.id)) world.insertFuse(p);
    }
  };
  const fields = new Map<number, Int32Array>();
  // path around whatever is shut right now (locked doors, cracked walls, rubble); redone when one of them opens
  let shut = "";
  const field = (t: [number, number]) => {
    const now = `${world.doors.size},${world.cracks.size},${world.rubble.size}`;
    if (now !== shut) { shut = now; fields.clear(); }
    const k = t[1] * level.w + t[0];
    let f = fields.get(k);
    if (!f) {
      const cells = level.cells.slice() as typeof level.cells;
      for (let y = 0; y < level.h; y++) for (let x = 0; x < level.w; x++) if (world.blocks(x, y) && (x !== t[0] || y !== t[1])) cells[y * level.w + x] = Cell.Wall;
      f = bfs({ w: level.w, h: level.h, cells }, t[0], t[1]);
      if (f[level.spawn.y * level.w + level.spawn.x]! < 0) f = bfs(level, t[0], t[1]);
      fields.set(k, f);
    }
    return f;
  };

  const st = bots.map(() => ({ ignore: new Map<string, number>(), mark: "", stale: 0, unstick: 0, seq: 0, stuck: 0, lx: 0, lz: 0, down: false, react: 0, healing: 0, threat: 0, bx: 0, bz: 0, strafe: 1 }));
  const res: Result = { wipe: false, reached: false, downs: 0, hpLost: 0, deaths: 0, ticks: 0, kills: 0, foreman: false };
  const limit = MAX_TICKS || Math.ceil((room.collapseTotalMs + 90_000) / TICK_MS);
  const hp0 = bots.map((p) => p.maxHp);
  const enemies0 = room.enemies.getHittable().length;
  for (let t = 0; t < limit && room.phase === "run"; t++) {
    for (const [i, p] of bots.entries()) {
      const s = st[i]!;
      if (p.state === "down" && !s.down) { s.down = true; res.downs++; }
      if (p.state === "alive") s.down = false;
      let move: [number, number] = [0, 0], yaw = p.yaw, sprint = false;
      if (p.state === "alive" && !p.channel) act(p);
      const walk = () => {
        const { cell: target, act: what } = goal();
        const [cx, cy] = worldToCell(p.x, p.z);
        const f = field(target);
        const here = cx === target[0] && cy === target[1];
        // standing by the running generator: hold the spot
        if (what === "panel" && world.genOn && Math.hypot(px - p.x, pz - p.z) < 5) return;
        let bx = cx, by = cy;
        if (!here) {
          let best = f[cy * level.w + cx]!;
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const v = f[(cy + dy) * level.w + cx + dx]; if (v !== undefined && v >= 0 && v < best) { best = v; bx = cx + dx; by = cy + dy; } }
        }
        const item = here && (what === "item" || what === "key") ? questItems().find((i) => { const c = worldToCell(i.x, i.z); return c[0] === cx && c[1] === cy; }) : undefined;
        const tx = item ? item.x : (bx + 0.5) * CELL_SIZE, tz = item ? item.z : (by + 0.5) * CELL_SIZE;
        yaw = Math.atan2(-(tx - p.x), -(tz - p.z));
        move = [0, 1];
        if (Math.hypot(p.x - s.lx, p.z - s.lz) < 0.02) {
          if (++s.stuck > 40) { s.stuck = 0; if (what === "go") tour++; else s.unstick = 20; }
        } else s.stuck = 0;
        if (s.unstick > 0) { s.unstick--; yaw += 1.4 * s.strafe; if (s.unstick === 0) s.strafe = -s.strafe; }
        s.lx = p.x; s.lz = p.z;
      };
      if (p.state === "alive" && DODGE) {
        const seen = room.enemies.getHittable().filter((e) => e.archetype !== "foreman" && !(room.tick < (s.ignore.get(e.id) ?? 0)) && Math.hypot(e.x - p.x, e.z - p.z) < 13 && hasLineOfSight(level, p.x, p.z, e.x, e.z))
          .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
        const foe = seen[0], d = foe ? Math.hypot(foe.x - p.x, foe.z - p.z) : Infinity;
        // a stand-off (nothing hurt on either side for 6 s): a player walks on
        if (foe && d < 9) {
          const mark = `${foe.id}:${foe.hp}:${p.hp}`;
          if (mark !== s.mark) { s.mark = mark; s.stale = 0; } else if (++s.stale > 120) { s.ignore.set(foe.id, room.tick + 200); s.stale = 0; }
        }
        const tell = seen.some((e) => /attack_tell|lunge/.test(e.anim) && Math.hypot(e.x - p.x, e.z - p.z) < 4);
        s.threat = tell ? s.threat + 1 : 0;
        const mate = bots.find((q) => q !== p && q.state === "down" && Math.hypot(q.x - p.x, q.z - p.z) < 14 && hasLineOfSight(level, p.x, p.z, q.x, q.z));
        const hurt = p.hp < p.maxHp * 0.4;
        // wedged against a wall while backing off: slide the other way
        const stuckBack = Math.hypot(p.x - s.bx, p.z - s.bz) < 0.03; s.bx = p.x; s.bz = p.z; if (stuckBack) s.strafe = -s.strafe;
        const face = (x: number, z: number) => Math.atan2(-(x - p.x), -(z - p.z));
        const rev = p.hotbar[1], useGun = rev?.itemId === "rusty_revolver" && rev.count > 0 && d > 2.6;
        const kit = p.hotbar.findIndex((h) => h.itemId === "med_kit" && h.count > 0);
        if (p.channel) { /* hands busy */ if (s.threat > 5) move = [s.strafe * 0.3, -1]; }
        else if (foe && d < 9) {
          yaw = face(foe.x, foe.z) + (rnd() - 0.5) * 0.09;
          p.sel = useGun ? 1 : 0;
          if (s.threat > 5) { move = [s.strafe * 0.5, -1]; sprint = true; }
          else if (hurt && d < 6) { move = [s.strafe * 0.4, -1]; sprint = true; }
          else if (p.nextActionTick > room.tick && d < 2.4) move = [s.strafe * 0.3, -1];
          else if (d > 2.1 && !useGun) move = [0, 0.8];
          if (s.react++ > 5 && (useGun || d < 2.4) && s.threat <= 5) room.handleMessage(p, { t: "action", kind: "primary", slot: p.sel, dir: [-Math.sin(yaw), 0, -Math.cos(yaw)] });
        } else {
          s.react = 0;
          if (p.hp < p.maxHp * 0.6 && kit >= 0 && d > 9) { p.sel = kit; room.handleMessage(p, { t: "action", kind: "use", slot: kit, dir: [0, 0, -1] }); }
          else if (mate) {
            yaw = face(mate.x, mate.z);
            if (Math.hypot(mate.x - p.x, mate.z - p.z) > 1.8) move = [0, 1];
            else room.handleMessage(p, { t: "action", kind: "interact", slot: p.sel, dir: [-Math.sin(yaw), 0, -Math.cos(yaw)] });
          }
        }
        if (!p.channel && !(foe && d < 9) && !mate && move[1] === 0) walk();
      } else if (p.state === "alive") {
        // nearest visible killable enemy
        let tgt: { e: ReturnType<typeof room.enemies.getHittable>[number]; d: number } | null = null;
        for (const e of room.enemies.getHittable()) {
          if (e.archetype === "foreman") continue;
          const d = Math.hypot(e.x - p.x, e.z - p.z);
          if (d < 13 && (!tgt || d < tgt.d) && hasLineOfSight(level, p.x, p.z, e.x, e.z)) tgt = { e, d };
        }
        const near = tgt && tgt.d < 9;
        if (tgt && near) {
          s.react = Math.max(s.react, 0);
          const aimYaw = Math.atan2(-(tgt.e.x - p.x), -(tgt.e.z - p.z));
          yaw = aimYaw + (rnd() - 0.5) * 0.09; // ~ +-2.5 degrees of human aim noise
          const rev = p.hotbar[1];
          const useGun = rev?.itemId === "rusty_revolver" && rev.count > 0 && tgt.d > 2.6;
          p.sel = useGun ? 1 : 0;
          if (tgt.d > 2.2 && !useGun) move = [0, 0.4]; // close in a little to swing
          const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
          if (s.react++ > 5 && (useGun || tgt.d < 2.4)) room.handleMessage(p, { t: "action", kind: "primary", slot: p.sel, dir: [dx, 0, dz] });
        } else {
          s.react = 0;
          // heal when quiet and hurt
          const kit = p.hotbar.findIndex((h) => h.itemId === "med_kit" && h.count > 0);
          if (p.hp < p.maxHp * 0.55 && kit >= 0 && !tgt) { p.sel = kit; if (!p.channel) room.handleMessage(p, { t: "action", kind: "use", slot: kit, dir: [0, 0, -1] }); }
          else if (!p.channel) walk();
        }
      }
      room.handleMessage(p, { t: "input", seq: ++s.seq, dt: TICK_MS / 1000, move, yaw, pitch: 0, headlamp: true, crouch: false, sprint });
    }
    (room as any).step();
    if (process.env.BAL_TRACE === String(seed) && t % 300 === 0) { const p = bots[0]!; const g = goal(); console.log("   t", t, "at", worldToCell(p.x, p.z).join(), p.x.toFixed(1), p.z.toFixed(1), g.act, g.cell.join(), "doors", world.doors.size, "rubble", world.rubble.size, "near", room.enemies.getHittable().filter((e) => Math.hypot(e.x - p.x, e.z - p.z) < 9).map((e) => e.archetype).join()); }
    res.ticks = t + 1;
    if (bots.every((p) => p.state !== "alive" || (room.inExit(p) && goal().act === "exit")) && bots.some((p) => p.state === "alive")) { res.reached = true; break; }
    if (room.enemies.hasForeman) { res.foreman = true; break; } // the chase is a separate pressure: this sim measures the floor's roaming threats
  }
  if (room.phase !== "run") { res.wipe = true; }
  res.hpLost = bots.reduce((a, p, i) => a + Math.max(0, hp0[i]! - Math.max(0, p.hp)) / hp0[i]!, 0) / squad;
  res.deaths = bots.filter((p) => p.state === "dead").length;
  res.kills = enemies0 - room.enemies.getHittable().length;
  if (process.env.BAL_DEBUG) console.log(`   [dbg floor ${floor} squad ${squad} seed ${seed}] ticks ${res.ticks}/${limit} goal ${goal().act} tour ${tour}/${route.length} job ${room.world.job} powered ${world.powered} states ${bots.map((p) => p.state + ":" + Math.round(p.hp)).join(" ")} phase ${room.phase}`);
  room.dispose();
  return res;
}

const rows: string[] = [];
let fail = 0;
console.log(`job: ${JOB || "as rolled"}`);
console.log(`squad balance sim: floors ${FLOORS.join(",")} x squad 1-4 x ${SEEDS} seeds (revolver 6+6 rounds, 2 med kits for the squad)`);
console.log("floor squad  enemies  wipe%  downs/run  hp lost%  kills  foreman%  reached%");
const summary = new Map<string, { wipe: number; hp: number; n: number }>();
for (const floor of FLOORS) {
  for (const squad of SQUADS) {
    const rs_: Result[] = [];
    let count = 0;
    for (let s = 0; s < SEEDS; s++) {
      const r = simulate(floor, squad, 1000 + s * 7919);
      rs_.push(r);
    }
    const avg = (f: (r: Result) => number) => rs_.reduce((a, r) => a + f(r), 0) / rs_.length;
    // enemy count the room actually spawned (same for every seed of this floor/squad: counts, not positions)
    const probe = new GameRoom(`PROBE${floor}${squad}`);
    for (let i = 0; i < squad; i++) probe.join(new FakeWs() as never, { roomCode: probe.code, name: `P${i}`, character: { ...CHAR } });
    probe.handleMessage([...probe.players.values()][0]!, { t: "start", mode: "normal" }); probe.testJumpToFloor(floor);
    count = probe.enemies.getHittable().length; probe.dispose();
    const line = `${String(floor).padStart(5)} ${String(squad).padStart(5)}  ${String(count).padStart(7)}  ${(avg((r) => +r.wipe) * 100).toFixed(0).padStart(5)}  ${avg((r) => r.downs).toFixed(2).padStart(9)}  ${(avg((r) => r.hpLost) * 100).toFixed(0).padStart(8)}  ${avg((r) => r.kills).toFixed(1).padStart(5)}  ${(avg((r) => +r.foreman) * 100).toFixed(0).padStart(8)}  ${(avg((r) => +r.reached) * 100).toFixed(0).padStart(8)}`;
    rows.push(line); console.log(line);
    summary.set(`${floor}/${squad}`, { wipe: avg((r) => +r.wipe), hp: avg((r) => r.hpLost), n: rs_.length });
  }
}
// Acceptance bands (relative, see header): a 2-4 squad must be challenged (not trivial: loses real hp on average) yet not unfairly wiped
// (wipe rate at most 35%), and a bigger squad must not be FAR easier per head than a pair (hp lost within 0.5x of the 2-squad's).
if (!QUIET) console.log("\nbands: 2-4 squads -> wipe <= 35%, mean hp lost >= 15%; 4-squad hp lost >= 0.5x the 2-squad's");
for (const floor of FLOORS) {
  for (const squad of [2, 3, 4]) {
    if (![2, 3, 4].every((n) => SQUADS.includes(n))) break;
    const s = summary.get(`${floor}/${squad}`)!;
    if (s.wipe > 0.35) { console.error(`  FAIL floor ${floor} squad ${squad}: wipe ${(s.wipe * 100).toFixed(0)}% > 35% (unfair)`); fail++; }
    if (s.hp < 0.15) { console.error(`  FAIL floor ${floor} squad ${squad}: hp lost ${(s.hp * 100).toFixed(0)}% < 15% (trivial)`); fail++; }
  }
  if (![2, 4].every((n) => SQUADS.includes(n))) continue;
  const two = summary.get(`${floor}/2`)!, four = summary.get(`${floor}/4`)!;
  if (four.hp < two.hp * 0.5) { console.error(`  FAIL floor ${floor}: 4-squad hp lost ${(four.hp * 100).toFixed(0)}% < half of the 2-squad's ${(two.hp * 100).toFixed(0)}% (large squads are a walkover)`); fail++; }
}
console.log(fail ? `${fail} balance band violation(s)` : "balance ok");
process.exit(fail ? 1 : 0);
