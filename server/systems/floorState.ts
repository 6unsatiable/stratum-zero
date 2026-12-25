import {
  CAVE_IN_DAMAGE, CAVE_IN_RADIUS, CAVE_IN_WARN_MS, CELL_SIZE, CORE_NOISE, GENERATOR_NOISE, GENERATOR_REACH, floorJob, generatorSeconds, CRACK_HP, FLOOD_NOISE_MULT, GAS_DPS, GAS_LUCIDITY_DPS, GAS_RADIUS, ITEMS,
  LOCK_COLORS, ORE_HP, RUBBLE_HP, TICK_MS, TIMBER_NOISE, cellWorld, floorSeed, fusesNeeded, isFlooded, keyItemFor, mulberry32, needsBreaker,
  rngInt, rngPick, tuningFor, veinWorld, worldToCell,
  type FloorFeatures, type FloorJob, type Hazard, type ItemView, type Level, type LockColor, type OreVein, type StatusTag,
} from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { round2, scannerRange, type Player, type WorldItem } from "../rooms/state";
import { findPath, floodFrom } from "./pathing";

/**
 * Runtime state for everything FloorFeatures describes: ore veins, locked doors + keys, breaker fuses/panel, cracked walls,
 * cave-in tiles, gas pockets, loose timber, the long-hall ambush, and player-deployed zones (chalk ward, smoke, decoy).
 * Static layout comes from shared/features.ts (deterministic); this class owns the mutable half and the server rules.
 */
export interface Deployable {
  id: string; kind: "ward" | "smoke" | "decoy"; x: number; z: number; r: number; expireTick: number; nextTick: number; owner: string;
}

const secToTicks = (s: number) => Math.round((s * 1000) / TICK_MS);
const WARD_R = 4.2, WARD_S = 45, SMOKE_R = 5, SMOKE_S = 12, DECOY_S = 8;
const LOCK_LABEL: Record<LockColor, string> = { rust: "Rust", brass: "Brass" };

export interface FeatureInteract { prompt: string; run: () => void }

export class FloorState {
  features!: FloorFeatures;
  level!: Level;
  readonly ore = new Map<string, { v: OreVein; hp: number }>();
  readonly doors = new Map<number, { id: string; lock: LockColor; cx: number; cy: number }>();
  readonly cracks = new Map<number, { id: string; hp: number; secretId: string }>();
  readonly rubble = new Map<number, { id: string; hp: number }>();
  caveIns: Array<{ h: Hazard; state: 0 | 1 | 2; fallTick: number }> = [];
  gas: Hazard[] = [];
  timber: Array<{ h: Hazard; sprung: boolean }> = [];
  deploy: Deployable[] = [];
  keys = new Set<LockColor>();
  fusesHeld = 0;
  fusesInserted = 0;
  fusesNeeded = 0;
  breaker = false;
  powered = true;
  /** how this floor's power is restored (shared/floorJobs.ts) */
  job: FloorJob = "fuses";
  /** test hook: pins the job of the floors loaded from now on */
  jobOverride: FloorJob | null = null;
  genTicks = 0;
  genNeed = 0;
  genOn = false;
  /** the generator is running with nobody close enough to tend it */
  genStalled = false;
  /** who holds the power core, and where it was last carried to */
  private carrier: { id: string; x: number; z: number } | null = null;
  /** where the core lies (null while carried, or on other jobs): shared knowledge, the guide arrow points at it */
  coreAt: [number, number] | null = null;
  /** elevator cannot be opened before this tick (power-flicker set piece) */
  powerReadyTick = 0;
  ambushDone = false;
  secretsFound = 0;
  /** floor_state must be re-sent */
  dirty = true;
  private idN = 0;

  constructor(private readonly room: GameRoom) {}

  private key(cx: number, cy: number) { return cy * this.level.w + cx; }
  private nid(p: string) { return `fx_${p}${++this.idN}`; }

  /** Cell blocked by a door, an unbroken crack or fallen rubble. */
  blocks(cx: number, cy: number): boolean {
    const k = cy * this.level.w + cx;
    return this.doors.has(k) || this.cracks.has(k) || this.rubble.has(k);
  }

  get oreLeft(): number { return this.ore.size; }

  // ───────────── Load ─────────────
  load(level: Level, runSeed: number, floor: number): void {
    this.level = level;
    const f = (this.features = level.features!);
    this.ore.clear(); this.doors.clear(); this.cracks.clear(); this.rubble.clear();
    this.deploy = []; this.keys.clear(); this.secretsFound = 0; this.ambushDone = false; this.fusesHeld = 0; this.fusesInserted = 0;
    this.idN = 0;
    for (const o of f.ore) this.ore.set(o.id, { v: o, hp: ORE_HP * (o.tier === 3 ? 1.5 : o.tier === 2 ? 1.2 : 1) });
    for (const d of f.doors) this.doors.set(this.key(d.cx, d.cy), { id: d.id, lock: d.lock, cx: d.cx, cy: d.cy });
    for (const s of f.secrets) this.cracks.set(this.key(s.cx, s.cy), { id: `fx_c${s.id}`, hp: CRACK_HP, secretId: s.id });
    this.caveIns = f.hazards.filter((h) => h.kind === "cave_in").map((h) => ({ h, state: 0 as const, fallTick: 0 }));
    this.gas = f.hazards.filter((h) => h.kind === "gas");
    this.timber = f.hazards.filter((h) => h.kind === "timber").map((h) => ({ h, sprung: false }));
    this.breaker = needsBreaker(floor);
    this.job = this.breaker ? this.jobOverride ?? floorJob(runSeed, floor) : "fuses";
    this.genTicks = 0; this.genOn = false; this.genStalled = false; this.genNeed = secToTicks(generatorSeconds(floor));
    this.carrier = null;
    // the core sits where the last fuse would: behind the locked door when the floor has one
    const cs = this.job === "core" ? f.fuses[0] : undefined;
    this.coreAt = cs ? cellWorld(cs.cx, cs.cy) : null;
    this.fusesNeeded = !this.breaker || this.job === "generator" ? 0 : this.job === "core" ? 1 : f.fuses.length;
    this.powered = !this.breaker;
    this.powerReadyTick = 0;
    this.dirty = true;
    this.populate(floorSeed(runSeed, floor), floor);
  }

  /**
   * Held Breath (A9): a small cache a few cells ahead of the squad on the way to the exit (the "something to do" in the calm). `pieces` small
   * loot items, value scaled by the floor's loot tuning. Shared and real: everybody sees it. Returns false when no spot exists.
   */
  placeHeldCache(from: Player[], pieces = 2): boolean {
    const room = this.room, lvl = this.level;
    if (!from.length || !lvl?.exit) return false;
    let mx = 0, mz = 0;
    for (const p of from) { mx += p.x; mz += p.z; }
    const [sx, sy] = worldToCell(mx / from.length, mz / from.length);
    const path = findPath(lvl, sx, sy, lvl.exit.x, lvl.exit.y, room.blockFn);
    let cell: [number, number] | undefined;
    if (path.length >= 5) cell = path[Math.min(path.length - 2, 3 + Math.floor(Math.random() * 4))]; // 3-6 cells ahead (12-24 m), never the exit itself
    if (!cell) {
      const f = floodFrom(lvl, sx, sy, room.blockFn), c: number[] = [];
      for (let i = 0; i < f.dist.length; i++) { const d = f.dist[i]!; if (d >= 3 && d <= 6) c.push(i); }
      if (!c.length) return false;
      const i = c[Math.floor(Math.random() * c.length)]!;
      cell = [i % lvl.w, (i / lvl.w) | 0];
    }
    const t = room.tuning;
    const ids = ["scrap_copper", "scrap_copper", "quartz_cluster"] as const;
    for (let k = 0; k < pieces; k++) {
      const id = ids[Math.floor(Math.random() * ids.length)]!, a = Math.random() * Math.PI * 2, [cx, cz] = cellWorld(cell[0], cell[1]);
      this.spawnItem({ itemId: id, kind: "loot", value: Math.round((ITEMS[id]!.value ?? 0) * t.lootMult), x: cx + Math.cos(a) * 0.7, y: 0.35, z: cz + Math.sin(a) * 0.7 });
    }
    this.dirty = true;
    return true;
  }

  private spawnItem(it: Omit<WorldItem, "id">): void {
    const w: WorldItem = { id: this.room.nextId("w"), ...it };
    this.room.items.set(w.id, w);
  }

  /** Keys, fuses, secret-room treasure and per-variant extras. Seeded: the same run seed lays out the same floor. */
  private populate(seed: number, floor: number): void {
    const rng = mulberry32((seed ^ 0xfeed1e55) >>> 0);
    const f = this.features, t = tuningFor(floor);
    const jit = () => 0.25 + rng() * 0.5;
    const lootAt = (cx: number, cy: number, id: string, mult = 1) =>
      this.spawnItem({ itemId: id, kind: "loot", value: Math.round((ITEMS[id]!.value ?? 0) * t.lootMult * mult), x: (cx + jit()) * CELL_SIZE, y: 0.35, z: (cy + jit()) * CELL_SIZE });
    const toolAt = (cx: number, cy: number, id: string, count: number) =>
      this.spawnItem({ itemId: id, kind: "tool", count, x: (cx + jit()) * CELL_SIZE, y: 0.35, z: (cy + jit()) * CELL_SIZE });
    for (const k of f.keys) { const [x, z] = cellWorld(k.cx, k.cy); this.spawnItem({ itemId: keyItemFor(k.lock), kind: "key", x, y: 0.4, z }); }
    if (this.job === "fuses") for (const fu of f.fuses) { const [x, z] = cellWorld(fu.cx, fu.cy); this.spawnItem({ itemId: "fuse", kind: "fuse", x, y: 0.4, z }); }
    else if (this.coreAt) this.spawnItem({ itemId: "power_core", kind: "fuse", x: this.coreAt[0], y: 0.4, z: this.coreAt[1] });
    const gearPool: Array<[string, number, number]> = [
      ["noise_maker", 2, 1], ["smoke_flare", 1, 1], ["battery", 1, 1], ["chalk_ward", 1, 1], ["gas_mask", 45, 1],
      ["sledgehammer", 1, 1], ["blast_charge", 2, 1], ["med_kit", 1, 1], ["rx_pills", 1, 1],
    ];
    const gear = () => rngPick(rng, gearPool);
    const goodLoot = ["quartz_cluster", "survey_compass", "mine_log", "gem_geode"];
    // secret rooms: a proper stash
    for (const s of f.secrets) {
      const r = this.level.rooms[s.room]!;
      for (let i = 0; i < 3; i++) lootAt(r.x + rngInt(rng, 0, r.w - 1), r.y + rngInt(rng, 0, r.h - 1), rngPick(rng, goodLoot), 1.15);
      const [id, n] = gear();
      toolAt(r.x + rngInt(rng, 0, r.w - 1), r.y + rngInt(rng, 0, r.h - 1), id, n);
    }
    this.level.rooms.forEach((r, i) => {
      const v = f.variants[i];
      if (r.kind !== "loot" || !v || v === "plain") return;
      const cx = () => r.x + rngInt(rng, 0, r.w - 1), cy = () => r.y + rngInt(rng, 0, r.h - 1);
      switch (v) {
        case "machine_shop": for (let k = 0; k < 2; k++) { const [id, n] = gear(); toolAt(cx(), cy(), id, n); } break;
        case "shrine": lootAt(cx(), cy(), "shrine_idol"); if (rng() < 0.5) lootAt(cx(), cy(), "obsidian_eye"); break;
        case "pump_room": { const [id, n] = gear(); toolAt(cx(), cy(), id, n); lootAt(cx(), cy(), "ore_chunk"); break; }
        case "flooded_sump": lootAt(cx(), cy(), "gem_geode", 0.9); lootAt(cx(), cy(), "quartz_cluster"); break;
        case "collapsed_hall": lootAt(cx(), cy(), "survey_compass"); lootAt(cx(), cy(), "scrap_copper"); break;
        default: break;
      }
    });
  }

  // ───────────── Queries used by other systems ─────────────
  wardAt(x: number, z: number): boolean {
    for (const d of this.deploy) if (d.kind === "ward" && Math.hypot(d.x - x, d.z - z) <= d.r) return true;
    return false;
  }
  smokeAt(x: number, z: number): boolean {
    for (const d of this.deploy) if (d.kind === "smoke" && Math.hypot(d.x - x, d.z - z) <= d.r) return true;
    return false;
  }
  private variantAt(cx: number, cy: number) {
    const i = this.level.rooms.findIndex((r) => cx >= r.x && cx < r.x + r.w && cy >= r.y && cy < r.y + r.h);
    return i >= 0 ? this.features.variants[i] : undefined;
  }
  /** True for cells inside (or in the cracked doorway of) a secret room: nothing may spawn there. */
  inSecretRoom(cx: number, cy: number): boolean {
    for (const sr of this.features.secrets) {
      const r = this.level.rooms[sr.room]!;
      if ((cx >= r.x && cx < r.x + r.w && cy >= r.y && cy < r.y + r.h) || (cx === sr.cx && cy === sr.cy)) return true;
    }
    return false;
  }
  /** Multiplier for footstep noise at a spot (flooded sections muffle). */
  noiseMultAt(x: number, z: number): number {
    const [cx, cy] = worldToCell(x, z);
    return isFlooded(this.level, cx, cy) ? FLOOD_NOISE_MULT : 1;
  }

  // ───────────── Interactions ─────────────
  interactFor(p: Player): FeatureInteract | null {
    for (const d of this.doors.values()) {
      if (this.rectDist(p, d.cx, d.cy) > 1.7) continue;
      const have = this.keys.has(d.lock);
      return {
        prompt: have ? `Unlock the ${LOCK_LABEL[d.lock]} door` : `Locked: needs the ${LOCK_LABEL[d.lock]} key`,
        run: () => (have ? this.unlock(p, d.lock) : this.room.notice(p, `The ${LOCK_LABEL[d.lock]} door is locked. Find the key.`)),
      };
    }
    const pn = this.features.panel;
    const [pnx, pnz] = pn ? cellWorld(pn.cx, pn.cy) : [0, 0];
    if (pn && this.breaker && Math.hypot(pnx - p.x, pnz - p.z) < 2.6) {
      const need = this.fusesNeeded - this.fusesInserted;
      if (this.powered) return { prompt: "Breaker restored", run: () => this.room.notice(p, "The breaker hums. The elevator has power.") };
      if (this.job === "generator") {
        if (!this.genOn) return { prompt: "Start the generator (loud)", run: () => this.startGenerator(p) };
        return { prompt: `Generator running (${this.genPct}%)`, run: () => this.room.notice(p, "It is running. Stay close or it stalls.") };
      }
      if (this.job === "core") {
        const mine = this.carrier?.id === p.id;
        return { prompt: mine ? "Seat the power core" : "Breaker panel: needs the power core", run: () => (mine ? this.insertFuse(p) : this.room.notice(p, "The panel is empty. Bring it the power core.")) };
      }
      return {
        prompt: this.fusesHeld > 0 ? `Insert fuse (${this.fusesInserted}/${this.fusesNeeded})` : `Breaker panel: ${need} fuse${need > 1 ? "s" : ""} missing`,
        run: () => this.insertFuse(p),
      };
    }
    return null;
  }

  /** Name of a breakable world blocker (rubble / cracked wall) whose cell satisfies `near`, else "". */
  blockerNear(near: (cx: number, cy: number) => boolean): string {
    for (const k of this.rubble.keys()) if (near(k % this.level.w, (k / this.level.w) | 0)) return "Rubble";
    for (const k of this.cracks.keys()) if (near(k % this.level.w, (k / this.level.w) | 0)) return "Cracked wall";
    return "";
  }

  private rectDist(p: Player, cx: number, cy: number): number {
    const minX = cx * CELL_SIZE, minZ = cy * CELL_SIZE;
    const nx = Math.max(minX, Math.min(p.x, minX + CELL_SIZE)), nz = Math.max(minZ, Math.min(p.z, minZ + CELL_SIZE));
    return Math.hypot(nx - p.x, nz - p.z);
  }

  private unlock(p: Player, lock: LockColor): void {
    let first: [number, number] | null = null;
    for (const [k, d] of [...this.doors]) {
      if (d.lock !== lock) continue;
      this.doors.delete(k);
      const [x, z] = cellWorld(d.cx, d.cy);
      first ??= [x, z];
      this.room.fxAll("dust_pop", [x, 1, z], 0, "feat:unlock");
    }
    this.keys.delete(lock);
    p.stats.doorsUnlocked++;
    this.dirty = true;
    if (first) this.room.fxAll("flash", [first[0], 1.4, first[1]], 0, "feat:unlock");
    this.room.broadcastNotice(`${p.name} unlocked the ${LOCK_LABEL[lock]} door.`);
  }

  /** Picking up a quest item. Returns true if the world item should be removed. */
  pickupQuest(p: Player, it: WorldItem): boolean {
    if (it.kind === "key") {
      const lock = LOCK_COLORS.find((c) => keyItemFor(c) === it.itemId);
      if (!lock) return true;
      this.keys.add(lock);
      this.room.fx(p, "pickup", [it.x, it.y, it.z], 0, `${LOCK_LABEL[lock]} Key`);
      this.room.broadcastNotice(`${p.name} found the ${LOCK_LABEL[lock]} key.`);
    } else if (it.itemId === "power_core") {
      this.carrier = { id: p.id, x: p.x, z: p.z };
      this.coreAt = null;
      this.fusesHeld = 1;
      this.room.fx(p, "pickup", [it.x, it.y, it.z], 0, "Power Core");
      this.room.broadcastNotice(this.room.players.size > 1 ? `${p.name} has the power core. It hums, and they can hear it.` : "The core hums in your arms. They can hear it.");
    } else {
      this.fusesHeld++;
      this.room.fx(p, "pickup", [it.x, it.y, it.z], 0, "Breaker Fuse");
      if (this.room.players.size > 1) this.room.broadcastNotice(`${p.name} found a breaker fuse (${this.fusesHeld + this.fusesInserted}/${this.fusesNeeded}).`);
    }
    this.dirty = true;
    return true;
  }

  private insertFuse(p: Player): void {
    if (this.fusesHeld <= 0) { this.room.notice(p, "You need a fuse. Search the mine."); return; }
    this.carrier = null;
    this.fusesHeld--; this.fusesInserted++;
    p.stats.fusesInserted++;
    const pn = this.features.panel!;
    const [x, z] = cellWorld(pn.cx, pn.cy);
    this.room.fxAll("flash", [x, 1.3, z], 0, "feat:fuse");
    this.dirty = true;
    if (this.fusesInserted >= this.fusesNeeded) {
      this.powered = true;
      this.room.director.onBreakerRestored();
    } // the objective line counts seated fuses
  }

  /** Why the exit is dead, for prompts and notices. */
  lockedReason(): string {
    if (this.job === "generator") return this.genOn ? `the generator is at ${this.genPct}%` : "start the generator at the breaker";
    if (this.job === "core") return "the breaker needs the power core";
    return `restore the breaker (${this.fusesInserted}/${this.fusesNeeded} fuses)`;
  }

  get genPct(): number { return this.genNeed ? Math.min(100, Math.floor((this.genTicks / this.genNeed) * 100)) : 0; }

  private startGenerator(p: Player): void {
    if (this.genOn || this.powered) return;
    this.genOn = true;
    p.stats.fusesInserted++; // counts as restoring power for marks and contracts
    this.dirty = true;
    this.room.broadcastNotice("The generator catches. Stay close until it charges. Everything can hear it.");
    this.room.director.onGeneratorStart();
  }

  private updateGenerator(alive: Player[]): void {
    const pn = this.features.panel;
    if (!this.genOn || this.powered || !pn) return;
    const room = this.room, [x, z] = cellWorld(pn.cx, pn.cy);
    const tended = alive.some((p) => Math.hypot(p.x - x, p.z - z) <= GENERATOR_REACH);
    if (tended === this.genStalled) { this.genStalled = !tended; this.dirty = true; }
    if (!tended) return;
    const before = this.genPct;
    this.genTicks++;
    if (this.genPct !== before && this.genPct % 5 === 0) this.dirty = true;
    if (room.tick % secToTicks(2) === 0) {
      room.emitNoise(x, z, GENERATOR_NOISE, "", "generator");
      room.fxAll("dust_pop", [x, 1.6, z], 0, "feat:generator");
    }
    if (this.genTicks >= this.genNeed) {
      this.powered = true;
      this.dirty = true;
      room.director.onBreakerRestored();
    }
  }

  /** The core gives its carrier away, and falls where they fall. */
  private updateCore(): void {
    const c = this.carrier;
    if (!c) return;
    const room = this.room, p = room.players.get(c.id);
    if (p && p.state === "alive" && p.connected) {
      c.x = p.x; c.z = p.z;
      if (room.tick % secToTicks(2.5) === 0) room.emitNoise(p.x, p.z, CORE_NOISE, p.id, "core");
      return;
    }
    this.carrier = null;
    this.fusesHeld = 0;
    this.coreAt = [c.x, c.z];
    this.spawnItem({ itemId: "power_core", kind: "fuse", x: c.x, y: 0.4, z: c.z });
    this.dirty = true;
    room.broadcastNotice("The power core was dropped.");
  }

  // ───────────── Mining / smashing ─────────────
  /** Melee swing with pickaxe/sledgehammer against the world. `heavy` = secondary swing. */
  melee(p: Player, toolId: string, aim: [number, number], range: number, cosLimit: number, damage: number): void {
    const sledge = toolId === "sledgehammer";
    let best: { v: OreVein; hp: number; d: number } | null = null;
    for (const o of this.ore.values()) {
      const w = veinWorld(o.v);
      const dx = w.x - p.x, dz = w.z - p.z, d = Math.hypot(dx, dz);
      if (d > range + 1.0) continue;
      if (d > 0.01 && (dx * aim[0] + dz * aim[1]) / d < cosLimit - 0.15) continue;
      if (!best || d < best.d) best = { v: o.v, hp: o.hp, d };
    }
    if (best) {
      const o = this.ore.get(best.v.id)!;
      o.hp -= damage * (sledge ? 1.15 : 1);
      const w = veinWorld(o.v);
      this.room.fxAll("hit", [w.x, 1.3, w.z], damage, "ore");
      if (o.hp <= 0) this.breakOre(p, o.v);
    }
    const hitCell = (map: Map<number, { hp: number }>, mult: number, onBreak: (k: number) => void) => {
      for (const [k, c] of [...map]) {
        const cx = k % this.level.w, cy = (k / this.level.w) | 0;
        const minX = cx * CELL_SIZE, minZ = cy * CELL_SIZE;
        const nx = Math.max(minX, Math.min(p.x, minX + CELL_SIZE)), nz = Math.max(minZ, Math.min(p.z, minZ + CELL_SIZE));
        const dx = nx - p.x, dz = nz - p.z, d = Math.hypot(dx, dz);
        if (d > range + 0.3) continue;
        if (d > 0.01 && (dx * aim[0] + dz * aim[1]) / d < cosLimit) continue;
        c.hp -= damage * mult;
        this.room.fxAll("hit", [nx, 1.2, nz], damage, "barricade");
        if (c.hp <= 0) onBreak(k);
      }
    };
    hitCell(this.cracks, sledge ? 2 : 1, (k) => this.breakCrack(p, k));
    hitCell(this.rubble, sledge ? 2 : 1, (k) => this.clearRubble(k));
  }

  private breakOre(p: Player, v: OreVein): void {
    this.ore.delete(v.id);
    p.stats.oreMined++;
    const t = this.room.tuning;
    const w = veinWorld(v);
    const [cx, cz] = cellWorld(v.cx, v.cy);
    this.room.fxAll("dust_pop", [w.x, 1.2, w.z], 0, "feat:ore_break");
    const drops: string[] = v.tier === 1 ? ["ore_chunk"] : v.tier === 2 ? ["ore_chunk", "ore_chunk", Math.random() < 0.5 ? "gem_geode" : "quartz_cluster"] : ["gem_geode", "ore_chunk", "survey_compass"];
    if (v.tier === 1 && Math.random() < 0.5) drops.push("ore_chunk");
    for (const id of drops) {
      const a = Math.random() * Math.PI * 2;
      this.spawnItem({ itemId: id, kind: "loot", value: Math.round((ITEMS[id]!.value ?? 0) * t.lootMult), x: cx + Math.cos(a) * 0.9, y: 0.35, z: cz + Math.sin(a) * 0.9 });
    }
    this.dirty = true;
  }

  private breakCrack(p: Player, k: number): void {
    const c = this.cracks.get(k);
    if (!c) return;
    this.cracks.delete(k);
    this.secretsFound++; p.stats.secretsFound++;
    const cx = k % this.level.w, cy = (k / this.level.w) | 0;
    const [x, z] = cellWorld(cx, cy);
    this.room.fxAll("break_barricade", [x, 1, z], 0, "feat:secret");
    this.room.fxAll("dust_pop", [x, 1, z]);
    this.room.broadcastNotice(`${p.name} cracked open a hidden room.`);
    this.dirty = true;
  }

  private clearRubble(k: number): void {
    if (!this.rubble.delete(k)) return;
    const cx = k % this.level.w, cy = (k / this.level.w) | 0;
    const [x, z] = cellWorld(cx, cy);
    this.room.fxAll("break_barricade", [x, 1, z], 0, "feat:rubble");
    this.dirty = true;
  }

  /** Blast charge: smashes everything breakable in a cone, mines ore, cracks walls. */
  blastWorld(p: Player, aim: [number, number], range: number, cosLimit: number): void {
    const inCone = (x: number, z: number, slack = 0) => {
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      return d <= range + slack && (d < 0.4 || (dx * aim[0] + dz * aim[1]) / d >= cosLimit);
    };
    for (const k of [...this.rubble.keys()]) { const [x, z] = cellWorld(k % this.level.w, (k / this.level.w) | 0); if (inCone(x, z, 1.2)) this.clearRubble(k); }
    for (const k of [...this.cracks.keys()]) { const [x, z] = cellWorld(k % this.level.w, (k / this.level.w) | 0); if (inCone(x, z, 1.2)) this.breakCrack(p, k); }
    for (const b of [...this.room.barricades.values()]) { const [x, z] = cellWorld(b.cx, b.cy); if (inCone(x, z, 1.2)) this.room.breakBarricadeAt(b.cx, b.cy, false); }
    for (const o of [...this.ore.values()]) { const w = veinWorld(o.v); if (inCone(w.x, w.z, 0.8)) this.breakOre(p, o.v); }
  }

  /** An all-round blast centred away from the thrower (dynamite). */
  blastAt(p: Player, x: number, z: number, range: number): void {
    this.blastWorld(Object.assign(Object.create(p) as Player, { x, z }), [1, 0], range, -1);
  }

  /** A fired crossbow bolt, left where it landed. Returns the world item id. */
  dropBolt(x: number, z: number): string {
    const before = new Set(this.room.items.keys());
    this.spawnItem({ itemId: "rebar_crossbow", kind: "tool", count: 1, x, y: 0.3, z });
    return [...this.room.items.keys()].find((k) => !before.has(k)) ?? "";
  }

  // ───────────── Deployables ─────────────
  place(p: Player, kind: Deployable["kind"], x: number, z: number): Deployable {
    const same = this.deploy.filter((d) => d.kind === kind);
    if (same.length >= 6) this.deploy.splice(this.deploy.indexOf(same[0]!), 1);
    const secs = kind === "ward" ? WARD_S : kind === "smoke" ? SMOKE_S : DECOY_S;
    const d: Deployable = {
      id: this.nid(kind[0]!), kind, x, z, r: kind === "ward" ? WARD_R : kind === "smoke" ? SMOKE_R : 0.5,
      expireTick: this.room.tick + secToTicks(secs), nextTick: this.room.tick, owner: p.id,
    };
    this.deploy.push(d);
    return d;
  }

  // ───────────── Tick ─────────────
  update(): void {
    const room = this.room, tick = room.tick;
    this.deploy = this.deploy.filter((d) => d.expireTick > tick);
    for (const d of this.deploy) {
      if (d.kind === "decoy" && tick >= d.nextTick) { d.nextTick = tick + 20; room.emitNoise(d.x, d.z, 30, d.owner, "decoy"); }
    }
    const alive = room.enemies.alive;
    for (const p of alive) {
      const [cx, cy] = worldToCell(p.x, p.z);
      p.inFlood = isFlooded(this.level, cx, cy);
      p.inWard = this.wardAt(p.x, p.z);
      p.inSmoke = this.smokeAt(p.x, p.z);
      p.lampMs = Math.max(0, p.lampMs - TICK_MS);
    }
    this.updateCaveIns(alive);
    this.updateGas(alive);
    this.updateTimber(alive);
    this.updateAmbush(alive);
    this.updateShrines(alive);
    this.updateGenerator(alive);
    this.updateCore();
    for (const p of room.players.values()) this.refreshStatus(p);
  }

  private updateCaveIns(alive: Player[]): void {
    const room = this.room, tick = room.tick;
    for (const c of this.caveIns) {
      const [x, z] = cellWorld(c.h.cx, c.h.cy);
      if (c.state === 0) {
        if (alive.some((p) => Math.hypot(p.x - x, p.z - z) < CAVE_IN_RADIUS + 2.2)) {
          c.state = 1; c.fallTick = tick + Math.round(CAVE_IN_WARN_MS / TICK_MS);
          room.fxAll("flash", [x, 2.4, z], CAVE_IN_WARN_MS, "feat:tremor");
          room.emitNoise(x, z, 12, "", "rumble");
        }
      } else if (c.state === 1 && tick >= c.fallTick) {
        c.state = 2;
        room.fxAll("dust_pop", [x, 1.5, z], 0, "feat:cave_in");
        room.emitNoise(x, z, 26, "", "cave_in");
        for (const p of alive) {
          if (Math.hypot(p.x - x, p.z - z) > CAVE_IN_RADIUS) continue;
          p.stats.hazardHits++;
          room.damagePlayer(p, CAVE_IN_DAMAGE, x, z, 1.2, "cave_in");
          room.lucidity.drain(p, 5);
        }
        for (const e of room.enemies.getHittable()) {
          if (Math.hypot(e.x - x, e.z - z) > CAVE_IN_RADIUS) continue;
          const killed = e.takeDamage(40, x, z, 0, room);
          room.fxAll("hit", [e.x, 1.2, e.z], 40);
          if (killed) room.fxAll("shatter", [e.x, 1.2, e.z]);
        }
        this.rubble.set(this.key(c.h.cx, c.h.cy), { id: this.nid("r"), hp: RUBBLE_HP });
        this.dirty = true;
      }
    }
  }

  private updateGas(alive: Player[]): void {
    const dt = TICK_MS / 1000;
    for (const p of alive) {
      let inside = false;
      for (const g of this.gas) { const [x, z] = cellWorld(g.cx, g.cy); if (Math.hypot(p.x - x, p.z - z) < GAS_RADIUS) { inside = true; break; } }
      p.inGas = inside;
      if (!inside) { p.gasAcc = 0; continue; }
      const mask = p.hotbar.find((s) => s.itemId === "gas_mask" && s.count > 0);
      if (mask) {
        mask.count = Math.max(0, mask.count - dt);
        p.stats.gasMaskSeconds += dt;
        if (mask.count <= 0) { mask.itemId = ""; mask.count = 0; this.room.notice(p, "Your mask filter is spent."); }
        continue;
      }
      p.gasAcc += GAS_DPS * dt;
      this.room.lucidity.drain(p, GAS_LUCIDITY_DPS * dt);
      if (p.gasAcc >= 1.5) {
        const dmg = Math.floor(p.gasAcc); p.gasAcc -= dmg;
        p.stats.hazardHits++;
        this.room.damagePlayer(p, dmg, p.x, p.z, 0, "gas");
        this.room.fx(p, "hurt", [round2(p.x), 1, round2(p.z)], dmg, "gas");
      }
    }
  }

  private updateTimber(alive: Player[]): void {
    for (const t of this.timber) {
      if (t.sprung) continue;
      const [x, z] = cellWorld(t.h.cx, t.h.cy);
      for (const p of alive) {
        if (p.crouch || Math.hypot(p.x - x, p.z - z) > 1.7) continue;
        t.sprung = true;
        const mult = this.noiseMultAt(x, z);
        this.room.emitNoise(x, z, TIMBER_NOISE * (mult < 1 ? 0.6 : 1), p.id, "timber");
        this.room.fxAll("dust_pop", [x, 0.4, z], 0, "feat:timber");
        this.room.notice(p, "Rotten timber snaps underfoot!");
        this.dirty = true;
        break;
      }
    }
  }

  private updateAmbush(alive: Player[]): void {
    const a = this.features.ambush;
    if (!a || this.ambushDone) return;
    const [x, z] = cellWorld(a.tx, a.ty);
    if (!alive.some((p) => Math.hypot(p.x - x, p.z - z) < 2.4)) return;
    this.ambushDone = true;
    this.room.director.ambush(a);
  }

  private updateShrines(alive: Player[]): void {
    for (const p of alive) {
      const [cx, cy] = worldToCell(p.x, p.z);
      if (this.variantAt(cx, cy) === "shrine" && !p.inWard) this.room.lucidity.drain(p, 0.45 * (TICK_MS / 1000));
    }
  }

  private refreshStatus(p: Player): void {
    const s: StatusTag[] = [];
    const masked = p.hotbar.some((h) => h.itemId === "gas_mask" && h.count > 0);
    if (p.inGas) s.push(masked ? "masked" : "gas");
    if (p.inFlood) s.push("flooded");
    if (p.lampMs > 0) s.push("lamp");
    if (p.inWard) s.push("warded");
    if (p.inSmoke) s.push("smoke");
    if (this.room.director.blackoutActive) s.push("blackout");
    p.status = s;
  }

  // ───────────── Per-viewer views ─────────────
  views(viewer: Player, near: (x: number, z: number) => boolean): ItemView[] {
    const out: ItemView[] = [];
    const cellPos = (cx: number, cy: number, y = 0): [number, number, number] => { const [x, z] = cellWorld(cx, cy); return [x, y, z]; };
    for (const d of this.doors.values()) { const p = cellPos(d.cx, d.cy); if (near(p[0], p[2])) out.push({ id: d.id, itemId: `door_${d.lock}`, kind: "door", pos: p, state: LOCK_COLORS.indexOf(d.lock) }); }
    for (const [k, c] of this.cracks) { const p = cellPos(k % this.level.w, (k / this.level.w) | 0); if (near(p[0], p[2])) out.push({ id: c.id, itemId: "crack", kind: "crack", pos: p }); }
    for (const [k, r] of this.rubble) { const p = cellPos(k % this.level.w, (k / this.level.w) | 0); if (near(p[0], p[2])) out.push({ id: r.id, itemId: "rubble", kind: "rubble", pos: p }); }
    const scan = scannerRange(viewer);
    for (const { v } of this.ore.values()) {
      const w = veinWorld(v);
      if (!near(w.x, w.z)) continue;
      const iv: ItemView = { id: v.id, itemId: "ore_vein", kind: "ore", pos: [round2(w.x), 1.3, round2(w.z)], state: v.tier, face: round2(Math.atan2(w.nx, w.nz)) };
      const d = Math.hypot(w.x - viewer.x, w.z - viewer.z);
      if (scan > 0 && d <= scan && !this.room.lineClear(viewer.x, viewer.z, w.x - w.nx * 0.5, w.z - w.nz * 0.5, true)) iv.scan = true;
      out.push(iv);
    }
    for (const c of this.caveIns) {
      if (c.state === 2) continue;
      const p = cellPos(c.h.cx, c.h.cy);
      if (near(p[0], p[2])) out.push({ id: c.h.id, itemId: "cave_in", kind: "hazard", pos: p, state: c.state });
    }
    for (const g of this.gas) { const p = cellPos(g.cx, g.cy); if (near(p[0], p[2])) out.push({ id: g.id, itemId: "gas", kind: "hazard", pos: p, state: 0 }); }
    for (const t of this.timber) { const p = cellPos(t.h.cx, t.h.cy); if (near(p[0], p[2])) out.push({ id: t.h.id, itemId: "timber", kind: "hazard", pos: p, state: t.sprung ? 1 : 0 }); }
    const pn = this.features.panel;
    if (pn && this.breaker) { const p = cellPos(pn.cx, pn.cy); if (near(p[0], p[2])) out.push({ id: "fx_panel", itemId: "breaker_panel", kind: "panel", pos: p, state: this.fusesInserted }); }
    for (const d of this.deploy) {
      if (!near(d.x, d.z)) continue;
      out.push({ id: d.id, itemId: d.kind, kind: d.kind, pos: [round2(d.x), 0.1, round2(d.z)], value: Math.ceil((d.expireTick - this.room.tick) / 20) });
    }
    return out;
  }
}
