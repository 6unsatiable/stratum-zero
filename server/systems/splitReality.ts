import { type RadioTruth,
  CELL_SIZE, ITEMS, isWalkable, LOOT_IDS, REALITY_CHECK_RANGE, REALITY_VERIFY_LUCIDITY, REALITY_VERIFY_WINDOW_MS, TICK_MS, TRUTH, worldToCell,
  assignTwoRoomsFacades, canTriggerTwoRooms, facadeForViewer, resolveTwoRoomsCheck, resolveTwoRoomsClasp,
  PRIVATE_VOICE_CAUGHT_LUCIDITY, canFirePrivateVoice, pickPrivateVoice, pickRollCallLine, CHALK_KINDS, type ChalkMarkView,
  type GhostFeature, type ItemView, type PrivateVoiceLine, type PrivateVoiceScareMode, type TwoRoomsAssignment, type Vec3, pickChangedCell,
} from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { round2, type Player, type SnapshotEntity, type WorldItem } from "../rooms/state";
import { EyeCluster, ShadowTall, Whisperer, type Enemy } from "./enemyAI";
import { floodFrom } from "./pathing";
import { Scares } from "./scares";
import { DEG, gazeAngle } from "./perception";

/**
 * Split reality: the per-viewer visibility filter and everything that only one player is allowed to perceive.
 *
 * Invariant (docs/AGENTS.md #1): private entities, fake crates and hallucination audio are serialized ONLY to the
 * socket of their owner. Every private-world write in the server goes through this class (`entitiesFor`,
 * `itemsFor`, `audio`) or through `room.fx(owner, ...)` / `room.notice(owner, ...)`; nothing here calls broadcast.
 * Ids are opaque (random hex for entities, shared counter for crates) so their shape never reveals reality.
 */
export interface FakeCrate {
  id: string; ownerId: string; x: number; z: number; value: number; ownerHint: string; expireTick: number; falseExit?: boolean;
}

/** A chalk mark only its owner sees (private hallucination). Never stored on the shared ChalkBoard; sent only in the owner's chalk_state. */
export interface FakeChalk { id: string; ownerId: string; kind: ChalkMarkView["kind"]; x: number; z: number; face: number; expireTick: number }
const FAKE_CHALK_MAX = 2;
const FAKE_CHALK_EVERY_TICKS = 160;

export type PrivateArchetype = "shadow_tall" | "eye_cluster" | "whisperer";

const VERIFY_TICKS = Math.ceil(REALITY_VERIFY_WINDOW_MS / TICK_MS);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

const ENTITY_VIEW_RANGE = 48;
const SIGHT_LABEL: Record<PrivateArchetype, string> = { shadow_tall: "a tall shadow", eye_cluster: "a cluster of eyes", whisperer: "a small figure whispering" };

export class SplitReality {
  private fakes = new Map<string, FakeCrate>();
  private fakeChalk = new Map<string, FakeChalk>();
  private lastFakeChalkTick = -1e9;
  private contagionTick = 0;
  private twoRooms: TwoRoomsAssignment | null = null;
  private twoRoomsTriggeredThisRun = false;
  private privateVoiceLastMs = new Map<string, number>();
  private activePrivateVoice = new Map<string, PrivateVoiceLine>();
  private lastTwoRoomsAttemptTick = -1e9;
  private lastVoiceAttemptTick = -1e9;

  readonly scares: Scares;
  constructor(private readonly room: GameRoom) { this.scares = new Scares(room); }

  reset(): void { this.scares?.reset(); this.fakes.clear(); this.fakeChalk.clear(); this.lastFakeChalkTick = -1e9; this.contagionTick = 0; this.twoRooms = null; this.privateVoiceLastMs.clear(); this.activePrivateVoice.clear(); this.lastTwoRoomsAttemptTick = -1e9; this.lastVoiceAttemptTick = -1e9; }
  resetRun(): void { this.reset(); this.twoRoomsTriggeredThisRun = false; }

  private scareModeOf(p: Player): PrivateVoiceScareMode {
    return p.scarePref === 2 ? "off" : p.scarePref === 1 ? "soft" : "full";
  }

  private inBlockedWindow(p: Player): boolean {
    const tick = this.room.tick;
    return p.state !== "alive"
      || (tick - p.lastJoltTick) < 120
      || (tick - p.lastDamageTick) < 120
      || p.groundedUntilTick > tick;
  }

  private voiceSeed(p: Player): number {
    let h = (this.room.runSeed ^ Math.imul(this.room.floor, 2654435761) ^ Math.imul(this.room.tick, 2246822519)) >>> 0;
    for (let i = 0; i < p.id.length; i++) h = Math.imul(h ^ p.id.charCodeAt(i), 16777619) >>> 0;
    return h;
  }

  // ───────────── SOUL B2: Two Rooms (strictly per-viewer visual facade) ─────────────
  /**
   * Attempt to start a Two Rooms reality-split set piece on floor >= 4.
   * Visual-only: never modifies level collision or broadcasts both facades.
   */
  tryStartTwoRooms(cellX: number, cellY: number, secondsSinceBlockedEvent: number, scaresOffIds: ReadonlySet<string> = new Set()): "party" | "solo" | "none" {
    const players = [...this.room.players.values()].map((q) => ({
      id: q.id,
      lucidity: q.lucidity,
      alive: q.state === "alive",
      scaresOff: scaresOffIds.has(q.id),
    }));
    const check = canTriggerTwoRooms({
      floor: this.room.floor,
      alreadyTriggeredThisRun: this.twoRoomsTriggeredThisRun,
      secondsSinceBlockedEvent,
      players,
    });
    if (!check.ok) return "none";
    this.twoRoomsTriggeredThisRun = true;
    const a = check.eligibleIds[0]!;
    const b = check.eligibleIds[1] ?? `__solo_${a}`;
    this.twoRooms = assignTwoRoomsFacades(cellX, cellY, a, b, false);
    for (const id of [a, b]) {
      const q = this.room.players.get(id), f = q ? facadeForViewer(this.twoRooms, id, this.gameNowMs()) : null;
      if (q && f) this.room.meta?.sight(q, "room", f === "collapsed_tunnel" ? "a collapsed tunnel" : "an open hall");
    }
    return check.mode;
  }

  private gameNowMs(): number {
    return this.room.pause ? this.room.pause.gameNow() : this.room.tick * TICK_MS;
  }

  /** Strictly per-viewer private GhostFeature list for Two Rooms (never broadcast). */
  ghostFeaturesFor(viewer: Player, nowMs = this.gameNowMs()): GhostFeature[] {
    // a short-lived changed passage goes first: the client draws one facade, and Two Rooms can sit far out of sight for minutes
    const changed = this.scares.ghostFor(viewer);
    if (changed.length) return changed;
    const facade = this.twoRooms ? facadeForViewer(this.twoRooms, viewer.id, nowMs) : null;
    if (!this.twoRooms || !facade) return [];
    return [{
      id: `tr_${viewer.id}_${this.twoRooms.cellX}_${this.twoRooms.cellY}`,
      pos: [this.twoRooms.cellX * CELL_SIZE, 0, this.twoRooms.cellY * CELL_SIZE],
      facade,
    }];
  }

  /** Reality Check temporarily reveals truth (~3 s) for the checker only. */
  resolveTwoRoomsCheck(checker: Player, nowMs = this.gameNowMs()): void {
    if (!this.twoRooms) return;
    resolveTwoRoomsCheck(this.twoRooms, checker.id, nowMs);
  }

  /** Clasp permanently resolves Two Rooms for both paired players. */
  resolveTwoRoomsClasp(a: Player, b: Player): void {
    if (!this.twoRooms) return;
    resolveTwoRoomsClasp(this.twoRooms, a.id, b.id);
  }

  // ───────────── SOUL B5: Voices that lie (owner-only, never broadcast) ─────────────
  tryEmitPrivateVoice(
    viewer: Player,
    scareMode: PrivateVoiceScareMode,
    nowMs: number,
    inBlockedWindow: boolean,
    seed: number,
    name?: string
  ): PrivateVoiceLine | null {
    const lastMs = this.privateVoiceLastMs.get(viewer.id);
    const secondsSinceLast = lastMs === undefined ? Infinity : (nowMs - lastMs) / 1000;
    if (!canFirePrivateVoice({ lucidity: viewer.lucidity, scareMode, secondsSinceLast, inBlockedWindow })) {
      return null;
    }
    const line = pickPrivateVoice(scareMode, seed, name);
    if (!line) return null;
    this.privateVoiceLastMs.set(viewer.id, nowMs);
    this.activePrivateVoice.set(viewer.id, line);
    this.room.meta?.sight(viewer, "voice", line.kind === "lie" ? "a voice that was not there" : "a voice in the dark");
    // Strictly owner-only delivery via room.notice (never broadcast).
    this.room.notice(viewer, line.text);
    return line;
  }

  /** Resolving an active private voice pays +lucidity and a "Caught it" notice to the owner only. */
  resolvePrivateVoice(viewer: Player): boolean {
    const active = this.activePrivateVoice.get(viewer.id);
    if (!active) return false;
    this.activePrivateVoice.delete(viewer.id);
    if (active.kind === "lie") {
      this.room.lucidity.restore(viewer, PRIVATE_VOICE_CAUGHT_LUCIDITY);
      this.room.notice(viewer, "Caught it.");
    }
    return true;
  }

  // ───────────── Outbound private channel ─────────────
  /** Hallucination audio: the one and only emitter; sent to a single player. */
  audio(p: Player, soundId: string, offset: Vec3, pitch: number, durationMs: number): void {
    this.room.send(p, { t: "hallucination_audio", soundId, offset, pitch, durationMs });
  }

  // ───────────── Per-viewer snapshot filters ─────────────
  entitiesFor(viewer: Player): SnapshotEntity[] {
    const out: SnapshotEntity[] = [];
    const tick = this.room.tick;
    const hidden = this.room.occupant.hiddenIds(); // the Occupant before its reveal exists for nobody (P4)
    for (const e of this.room.enemies.enemies) {
      if (e.removed || hidden.has(e.id)) continue;
      // Leak rule: private hallucinations reach their owner only. ONE decided exception (dead-miner role): a dead or downed viewer sees other players' hallucinations, marked unreal.
      const spectatorSees = e.scope === "private" && e.ownerId !== viewer.id && viewer.state !== "alive";
      if (e.scope === "private" && e.ownerId !== viewer.id && !spectatorSees) continue;
      // Interest management: far-off entities are invisible anyway (fog/walls); the Foreman is always sent (collapse chase cues).
      if (e.archetype !== "foreman" && (Math.abs(e.x - viewer.x) > ENTITY_VIEW_RANGE || Math.abs(e.z - viewer.z) > ENTITY_VIEW_RANGE)) continue;
      const ent = e.toEntity(tick);
      if (spectatorSees) ent.unreal = true;
      out.push(ent);
    }
    return out;
  }

  /** Fake crates for a viewer. `fake` is only flagged while the pocket watch is active. */
  itemsFor(viewer: Player): ItemView[] {
    const out: ItemView[] = [];
    const watch = this.room.tick < viewer.watchUntilTick;
    for (const f of this.fakes.values()) {
      const spectatorSees = f.ownerId !== viewer.id && viewer.state !== "alive"; // dead-miner view: other players' fake crates, flagged fake
      if (f.ownerId !== viewer.id && !spectatorSees) continue;
      const v: ItemView = { id: f.id, itemId: "crate", kind: "crate", pos: [round2(f.x), 0.3, round2(f.z)], value: f.value };
      if (watch || spectatorSees) v.fake = true;
      out.push(v);
    }
    return out;
  }

  // ───────────── Fake crates ─────────────
  fakeCount(owner: Player): number {
    let n = 0;
    for (const f of this.fakes.values()) if (f.ownerId === owner.id) n++;
    return n;
  }

  /** Interactable pseudo-items for the owner; shaped exactly like a real dropped-pack WorldItem. */
  fakeItemsFor(p: Player): WorldItem[] {
    const out: WorldItem[] = [];
    for (const f of this.fakes.values()) {
      if (f.ownerId === p.id) out.push({ id: f.id, itemId: "crate", kind: "crate", x: f.x, y: 0.3, z: f.z, value: f.value, ownerHint: f.ownerHint, ...(f.falseExit ? { label: "Take the green-lit shaft" } : {}) });
    }
    return out;
  }

  addFakeCrate(owner: Player, at?: [number, number]): FakeCrate | null {
    const room = this.room;
    let x = 0, z = 0;
    if (at) [x, z] = at;
    else {
      const [cx, cy] = worldToCell(owner.x, owner.z);
      const f = floodFrom(room.level, cx, cy, room.blockFn);
      const cands: number[] = [];
      for (let i = 0; i < f.dist.length; i++) { const d = f.dist[i]!; if (d >= 2 && d <= 6) cands.push(i); }
      if (!cands.length) return null;
      const i = cands[Math.floor(Math.random() * cands.length)]!;
      x = ((i % room.level.w) + 0.2 + Math.random() * 0.6) * CELL_SIZE;
      z = (((i / room.level.w) | 0) + 0.2 + Math.random() * 0.6) * CELL_SIZE;
    }
    const mates = [...room.players.values()].filter((q) => q !== owner);
    const hint = mates.length ? mates[Math.floor(Math.random() * mates.length)]!.name : "Lost";
    let value = 0;
    for (let k = 0, n = 1 + Math.floor(Math.random() * 3); k < n; k++) value += ITEMS[LOOT_IDS[Math.floor(Math.random() * 3)]!]!.value ?? 0;
    const crate: FakeCrate = { id: room.nextId("c"), ownerId: owner.id, x, z, value, ownerHint: hint, expireTick: room.tick + Math.round(45_000 / TICK_MS) };
    this.fakes.set(crate.id, crate);
    room.meta.noteFake(owner, "a crate of ore", "crate");
    return crate;
  }

  /** If `item` is one of this player's fake crates, trigger the shriek and consume it. */
  tryOpenFake(p: Player, item: { id: string }): boolean {
    const f = this.fakes.get(item.id);
    if (!f || f.ownerId !== p.id) return false;
    this.fakes.delete(f.id);
    const room = this.room;
    if (f.falseExit) {
      this.audio(p, "static", [0, 1.2, 0], 0.7, 1000);
      room.lucidity.drain(p, 8);
      room.notice(p, pickRollCallLine("false_exit", room.tick ^ Math.floor(f.x)).text);
      return true;
    }
    room.fx(p, "static_shriek", [round2(f.x), 0.6, round2(f.z)], 0, "fake_crate");
    room.fx(p, "dust_pop", [round2(f.x), 0.5, round2(f.z)], 0, "graphite");
    this.audio(p, "static", [0, 1.2, 0], 0.9, 1200);
    room.lucidity.drain(p, 12);
    room.notice(p, "It crumbles into graphite dust. There was never anything there.");
    return true;
  }

  /**
   * P2 False Exit: once the real elevator is open, a shaky miner (lucidity 40-70, Scares not Off) sees a private green
   * lamp over a bricked shaft 8-16 m away. Using it only costs lucidity. Owner-only, one per player per floor.
   */
  private falseExitFloor = new Map<string, number>();
  tryFalseExit(owner: Player): boolean {
    const room = this.room;
    if (room.floor < 4 || !room.elevatorOpen || owner.scarePref === 2 || owner.lucidity < 40 || owner.lucidity > 70) return false;
    if (this.falseExitFloor.get(owner.id) === room.floor || this.fakeCount(owner) >= 2) return false;
    const [cx, cy] = worldToCell(owner.x, owner.z);
    const f = floodFrom(room.level, cx, cy, room.blockFn);
    const cands: number[] = [];
    for (let i = 0; i < f.dist.length; i++) { const d = f.dist[i]!; if (d >= 6 && d <= 12) cands.push(i); }
    if (!cands.length) return false;
    const i = cands[Math.floor(Math.random() * cands.length)]!;
    const crate: FakeCrate = {
      id: room.nextId("c"), ownerId: owner.id, falseExit: true, value: 0, ownerHint: "Green lamp",
      x: ((i % room.level.w) + 0.5) * CELL_SIZE, z: (((i / room.level.w) | 0) + 0.5) * CELL_SIZE, expireTick: room.tick + Math.round(60_000 / TICK_MS),
    };
    this.fakes.set(crate.id, crate);
    this.falseExitFloor.set(owner.id, room.floor);
    room.meta.noteFake(owner);
    room.notice(owner, "A green lamp glows down a side shaft. Another way out?");
    return true;
  }

  // ───────────── Fake chalk (owner-only wall marks) ─────────────
  /** The viewer's own fake marks, shaped exactly like shared ones minus `by`. */
  chalkFor(viewer: Player): ChalkMarkView[] {
    const out: ChalkMarkView[] = [];
    for (const f of this.fakeChalk.values()) if (f.ownerId === viewer.id) out.push({ id: f.id, kind: f.kind, x: f.x, z: f.z, face: f.face });
    return out;
  }

  /** Clear all fake marks (new floor). The caller resends chalk_state. */
  clearFakeChalk(): void { this.fakeChalk.clear(); }

  addFakeChalk(owner: Player): FakeChalk | null {
    const room = this.room;
    let n = 0;
    for (const f of this.fakeChalk.values()) if (f.ownerId === owner.id) n++;
    if (n >= FAKE_CHALK_MAX) return null;
    const [cx, cy] = worldToCell(owner.x, owner.z);
    const fl = floodFrom(room.level, cx, cy, room.blockFn);
    const cands: number[] = [];
    for (let i = 0; i < fl.dist.length; i++) { const d = fl.dist[i]!; if (d >= 1 && d <= 5) cands.push(i); }
    for (let tries = 0; tries < 12 && cands.length; tries++) {
      const i = cands[Math.floor(Math.random() * cands.length)]!;
      const x0 = i % room.level.w, y0 = (i / room.level.w) | 0;
      // wall side -> face normal points into the open cell (0 = +Z, 1 = -Z, 2 = +X, 3 = -X)
      const sides: Array<[number, number, number]> = [[0, -1, 0], [0, 1, 1], [-1, 0, 2], [1, 0, 3]];
      const open = sides.filter(([dx, dy]) => !isWalkable(room.level, x0 + dx, y0 + dy));
      if (!open.length) continue;
      const [dx, dy, face] = open[Math.floor(Math.random() * open.length)]!;
      const lat = rnd(-1, 1);
      const x = (x0 + 0.5) * CELL_SIZE + dx * (CELL_SIZE / 2 - 0.2) + (dx === 0 ? lat : 0);
      const z = (y0 + 0.5) * CELL_SIZE + dy * (CELL_SIZE / 2 - 0.2) + (dy === 0 ? lat : 0);
      const kind = CHALK_KINDS[Math.floor(Math.random() * CHALK_KINDS.length)]!;
      const f: FakeChalk = { id: `ch${room.nextId("")}`, ownerId: owner.id, kind, x: round2(x), z: round2(z), face, expireTick: room.tick + Math.round(60_000 / TICK_MS) };
      this.fakeChalk.set(f.id, f);
      room.sendChalk(owner);
      return f;
    }
    return null;
  }

  // ───────────── Private entity creation ─────────────
  privateCount(owner: Player): number { return this.room.enemies.privateOf(owner.id).length; }

  spawnPrivate(owner: Player, arch: PrivateArchetype, at?: { x: number; z: number; yaw?: number }): Enemy | null {
    const room = this.room;
    const id = room.enemies.newId();
    let e: Enemy;
    if (at) {
      e = this.build(arch, id, owner.id, at.x, at.z, at.yaw ?? 0);
    } else {
      const spot = this.pickSpot(owner, arch);
      if (!spot) return null;
      e = this.build(arch, id, owner.id, spot.x, spot.z, spot.yaw);
    }
    room.enemies.add(e);
    room.meta.noteFake(owner, SIGHT_LABEL[arch], "entity");
    return e;
  }

  private build(arch: PrivateArchetype, id: string, ownerId: string, x: number, z: number, yaw: number): Enemy {
    switch (arch) {
      case "eye_cluster": return new EyeCluster(id, ownerId, x, z, yaw);
      case "whisperer": return new Whisperer(id, ownerId, x, z);
      default: { const s = new ShadowTall(id, "private", ownerId); s.x = x; s.z = z; s.yaw = yaw; return s; }
    }
  }

  private pickSpot(owner: Player, arch: PrivateArchetype): { x: number; z: number; yaw: number } | null {
    const level = this.room.level;
    const [cx, cy] = worldToCell(owner.x, owner.z);
    const f = floodFrom(level, cx, cy, this.room.blockFn);
    const [lo, hi] = arch === "shadow_tall" ? [4, 9] : arch === "whisperer" ? [2, 4] : [1, 5];
    const cands: Array<[number, number, number]> = []; // x,y,score
    for (let i = 0; i < f.dist.length; i++) {
      const d = f.dist[i]!;
      if (d < lo || d > hi) continue;
      const x = i % level.w, y = (i / level.w) | 0;
      const wx = (x + 0.5) * CELL_SIZE, wz = (y + 0.5) * CELL_SIZE;
      // Prefer spawning just outside the owner's view so it is noticed in peripheral vision.
      const ang = gazeAngle(owner, wx, wz) / DEG;
      cands.push([x, y, arch === "eye_cluster" ? -Math.abs(ang - 35) : arch === "shadow_tall" ? Math.min(ang, 110) + Math.random() * 40 : Math.random()]);
    }
    if (!cands.length) return null;
    if (arch !== "eye_cluster") {
      cands.sort((a, b) => b[2] - a[2]);
      const [x, y] = cands[Math.floor(Math.random() * Math.min(5, cands.length))]!;
      return { x: (x + 0.5) * CELL_SIZE, z: (y + 0.5) * CELL_SIZE, yaw: 0 };
    }
    // Eye cluster: scratched onto a wall face that has a view of the owner.
    cands.sort((a, b) => b[2] - a[2]);
    for (const [x, y] of cands.slice(0, 24)) {
      const wx = (x + 0.5) * CELL_SIZE, wz = (y + 0.5) * CELL_SIZE;
      if (!this.room.lineClear(wx, wz, owner.x, owner.z, false)) continue;
      const dirs: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dz] of dirs.sort(() => Math.random() - 0.5)) {
        const nx = x + dx, ny = y + dz;
        if (isWalkable(level, nx, ny)) continue;
        // On the wall face: yaw looks away from the wall (forward = -dir).
        const px = wx + dx * (CELL_SIZE / 2 - 0.12), pz = wz + dz * (CELL_SIZE / 2 - 0.12);
        return { x: px, z: pz, yaw: Math.atan2(dx, dz) };
      }
    }
    return null;
  }

  /** Copy a hallucination into another player's private stream (contagion). */
  private clonePrivate(src: Enemy, to: Player): Enemy | null {
    if (to.scarePref >= 2) return null;
    src.infected.add(to.id);
    const arch = src.archetype as PrivateArchetype;
    // Wall-bound eyes keep their wall; roaming ones re-materialise at a fresh spot around the verifier.
    const c = this.spawnPrivate(to, arch, arch === "eye_cluster" ? { x: src.x, z: src.z, yaw: src.yaw } : undefined);
    // the copy remembers who has already had it, so two shaky miners cannot pass it back and forth forever
    if (c) for (const id of [src.ownerId, ...src.infected]) c.infected.add(id);
    return c;
  }

  // ───────────── What is really there (the solo radio) ─────────────
  /** Judge the nearest thing along `dir`, wider than a Reality Check: the radio is pointed, not aimed. Changes nothing. */
  truthAlong(p: Player, dir: [number, number, number]): RadioTruth {
    const room = this.room;
    let dx = dir[0], dz = dir[2], l = Math.hypot(dx, dz);
    if (l < 0.05) { dx = -Math.sin(p.yaw); dz = -Math.cos(p.yaw); l = 1; }
    const ux = dx / l, uz = dz / l;
    const wallT = room.rayDistance(p.x, p.z, ux, uz, REALITY_CHECK_RANGE, false);
    const hidden = room.occupant.hiddenIds();
    let best: RadioTruth = "nothing", bt = Infinity;
    const see = (x: number, z: number, half: number, truth: RadioTruth) => {
      const rx = x - p.x, rz = z - p.z, proj = rx * ux + rz * uz;
      if (proj < 0 || proj > wallT + 1 || proj >= bt || Math.abs(rx * uz - rz * ux) > half + 0.5) return;
      best = truth; bt = proj;
    };
    for (const e of room.enemies.enemies) {
      if (e.removed || hidden.has(e.id) || (e.scope === "private" && e.ownerId !== p.id)) continue;
      const [x, z] = e.markPos();
      see(x, z, e.checkRadius, e.scope === "private" ? "false" : "real");
    }
    for (const f of this.fakes.values()) if (f.ownerId === p.id) see(f.x, f.z, 0.6, "false");
    for (const f of this.fakeChalk.values()) if (f.ownerId === p.id) see(f.x, f.z, 0.6, "false");
    for (const g of this.scares.ghostFor(p)) see(g.pos![0], g.pos![2], 1.6, "false");
    if (best === "nothing" && this.scares.stalking(p)) return "steps";
    return best;
  }

  // ───────────── Reality check ─────────────
  realityCheck(p: Player, dir: [number, number, number]): void {
    const room = this.room;
    if (room.tick < p.nextActionTick) return;
    p.nextActionTick = room.tick + 12;
    this.resolveTwoRoomsCheck(p);
    this.resolvePrivateVoice(p);
    if (p.lucidity >= REALITY_VERIFY_LUCIDITY) { room.lucidity.clearLies?.(p); this.scares.onCheck(p); }
    let dx = dir[0], dz = dir[2];
    let l = Math.hypot(dx, dz);
    if (l < 0.05) { dx = -Math.sin(p.yaw); dz = -Math.cos(p.yaw); l = 1; }
    const ux = dx / l, uz = dz / l;
    const wallT = room.rayDistance(p.x, p.z, ux, uz, REALITY_CHECK_RANGE, false);
    const rayEnd: Vec3 = [round2(p.x + ux * wallT), 1, round2(p.z + uz * wallT)];

    let hit: Enemy | null = null, ht = Infinity;
    for (const e of room.enemies.enemies) {
      if (e.removed) continue;
      const [mx, mz] = e.markPos();
      const rx = mx - p.x, rz = mz - p.z;
      const proj = rx * ux + rz * uz;
      if (proj < 0 || proj > wallT + e.radius + 0.5) continue;
      if (Math.abs(rx * uz - rz * ux) > e.checkRadius) continue;
      if (proj < ht) { ht = proj; hit = e; }
    }
    const result = (to: Player, pos: Vec3, outcome: "real" | "dissolved" | "spread") => room.send(to, { t: "reality_result", targetPos: pos, outcome });

    // Fake chalk on the wall: only the owner has any, so this reveals nothing to anyone else.
    let fc: FakeChalk | null = null, ft = Infinity;
    for (const f of this.fakeChalk.values()) {
      if (f.ownerId !== p.id) continue;
      const rx = f.x - p.x, rz = f.z - p.z;
      const proj = rx * ux + rz * uz;
      if (proj < 0 || proj > wallT + 0.5 || Math.abs(rx * uz - rz * ux) > 0.9) continue;
      if (proj < ft) { ft = proj; fc = f; }
    }
    if (fc && ft < ht) {
      const pos: Vec3 = [fc.x, 1.35, fc.z];
      if (p.lucidity < REALITY_VERIFY_LUCIDITY) return result(p, pos, "real"); // too shaken to see through it
      this.fakeChalk.delete(fc.id);
      room.sendChalk(p);
      result(p, pos, "dissolved");
      room.fx(p, "chalk_dissolve", pos, 0, fc.id);
      room.lucidity.restore(p, 4);
      room.notice(p, "The chalk crumbles. You never wrote that.");
      return;
    }
    if (!hit) return result(p, rayEnd, "real");
    const [hx, hz] = hit.markPos();
    const hitPos: Vec3 = [round2(hx), 1, round2(hz)];
    if (hit.scope === "shared") {
      // physically there (even a mimic in costume): the check pays. The whole squad sees it marked (a shared fact: the thing is real and in everyone's snapshot).
      room.soul.squad("verified", hitPos, TRUTH.verifiedMs);
      return result(p, hitPos, "real");
    }

    // Private target. Whoever checked first leaves a mark; a different player checking within 4s resolves it.
    const now = room.tick;
    for (const [pid, t] of hit.checks) if (now - t > VERIFY_TICKS) hit.checks.delete(pid);
    let other: Player | null = null;
    for (const [pid] of hit.checks) {
      const q = room.players.get(pid);
      if (pid !== p.id && q && q.state === "alive") { other = q; break; }
    }
    hit.checks.set(p.id, now);
    const owner = room.players.get(hit.ownerId) ?? null;
    const isOwner = p.id === hit.ownerId;

    const alone = isOwner && ![...room.players.values()].some((q) => q !== p && q.state === "alive");
    if (!other && !(alone && p.lucidity >= REALITY_VERIFY_LUCIDITY)) {
      // A lone check cannot prove anything. To a non-owner this is indistinguishable from empty air: reveal no position.
      return result(p, isOwner ? hitPos : rayEnd, "real");
    }

    hit.checks.clear();
    const verifier = other ? (isOwner ? other : p) : p;
    if (verifier.lucidity >= REALITY_VERIFY_LUCIDITY) {
      hit.removed = true;
      room.meta.onDissolved(p, verifier, owner);
      if (owner) room.meta?.sightCaught(owner);
      if (verifier !== owner) room.meta.noteAnchor(verifier);
      const who = new Set<Player>([p, verifier]);
      if (owner) who.add(owner);
      if (other) who.add(other);
      // Truth Dividend: everyone who took part is Grounded (private fx to exactly those players; carries no entity id or position)
      const grounded = [...who].filter((q) => q.state === "alive");
      for (const q of grounded) q.groundedUntilTick = room.tick + Math.ceil(TRUTH.groundedMs / TICK_MS);
      room.soul.only(grounded, "grounded", undefined, TRUTH.groundedMs);
      for (const q of who) {
        result(q, hitPos, "dissolved");
        room.fx(q, "dust_pop", hitPos, 0, "dissolve");
        room.fx(q, "shatter", hitPos);
      }
      if (owner) {
        room.lucidity.restore(owner, 8);
        if (owner !== p) room.notice(owner, `${p.name} confirms it: nothing is there.`);
      }
    } else {
      // Verifier is too shaken: the delusion catches on and a copy appears in their private stream (unless Scares: Off).
      if (verifier.scarePref >= 2) {
        // a non-owner gets exactly what empty air gives (no notice either); the owner's answer is what it always was
        if (isOwner) result(p, hitPos, "spread");
        else result(p, rayEnd, "real");
      } else {
        if (owner && verifier !== owner) this.clonePrivate(hit, verifier);
        result(p, hitPos, "spread");
        room.fx(verifier, "static_shriek", hitPos, 0, "spread");
        room.notice(verifier, "Your grip slips. You see it too.");
      }
    }
  }

  // ───────────── Per-tick upkeep ─────────────
  update(): void {
    const room = this.room;
    this.scares.update();
    for (const f of [...this.fakes.values()]) {
      const o = room.players.get(f.ownerId);
      if (!o || o.state !== "alive" || room.tick >= f.expireTick || o.lucidity >= 70) this.fakes.delete(f.id);
    }
    for (const f of [...this.fakeChalk.values()]) {
      const o = room.players.get(f.ownerId);
      if (!o || o.state !== "alive" || room.tick >= f.expireTick || o.lucidity >= 70 || o.inWard) { this.fakeChalk.delete(f.id); if (o) room.sendChalk(o); }
    }
    if (room.phase === "run" && room.tick - this.lastFakeChalkTick >= FAKE_CHALK_EVERY_TICKS) {
      this.lastFakeChalkTick = room.tick;
      for (const q of room.players.values()) {
        if (q.state !== "alive" || q.scarePref === 2 || q.inWard || q.lucidity >= 55) continue;
        if (Math.random() < 0.35) this.addFakeChalk(q);
      }
    }
    // Private entities whose owner is gone/down vanish.
    for (const e of room.enemies.enemies) {
      if (e.scope !== "private" || e.removed) continue;
      const o = room.players.get(e.ownerId);
      if (!o || o.state !== "alive") e.removed = true;
    }
    // Passive contagion: eye clusters and whisperers can catch on in the minds of shaky teammates nearby.
    if (room.tick - this.contagionTick >= 20) {
      this.contagionTick = room.tick;
      for (const e of room.enemies.enemies) {
        if (!e.contagious || e.removed || e.scope !== "private") continue;
        const [mx, mz] = e.markPos();
        for (const q of room.enemies.alive) {
          if (q.id === e.ownerId || e.infected.has(q.id) || q.lucidity >= 45) continue;
          if (Math.hypot(q.x - mx, q.z - mz) > 7 || !room.lineClear(mx, mz, q.x, q.z, false)) continue;
          if (this.privateCount(q) >= 4 || Math.random() > 0.12) continue;
          // catching it is a scare like any other: it waits for the teammate's turn
          if (room.director?.pacing && !room.director.pacing.ready(q, "contagion")) continue;
          if (this.clonePrivate(e, q)) room.director?.pacing?.take(q, "contagion");
        }
      }
    }

    if (room.phase !== "run") return;
    const nowMs = this.gameNowMs();

    // SOUL B2: Two Rooms trigger check (floor >= 4, once per run, pauses safely via gameNowMs/tick, skips scaresOff).
    if (!this.twoRooms && !this.twoRoomsTriggeredThisRun && room.floor >= 4 && room.tick - this.lastTwoRoomsAttemptTick >= 200) {
      this.lastTwoRoomsAttemptTick = room.tick;
      const scaresOffIds = new Set<string>();
      let minBlockedSec = Infinity;
      const alive: Player[] = [];
      for (const q of room.players.values()) {
        if (q.scarePref === 2) scaresOffIds.add(q.id);
        if (q.state === "alive") {
          alive.push(q);
          const sinceTick = Math.min(room.tick - q.lastJoltTick, room.tick - q.lastDamageTick);
          const sinceSec = (sinceTick * TICK_MS) / 1000;
          if (sinceSec < minBlockedSec) minBlockedSec = sinceSec;
        }
      }
      if (alive.length > 0) {
        const p0 = alive[0]!;
        // a passage behind them, never the cell someone is standing in (that buried the player in their own rubble)
        const [px, py] = worldToCell(p0.x, p0.z);
        const clear = (x: number, y: number) => isWalkable(room.level, x, y) && alive.every((q) => { const [qx, qy] = worldToCell(q.x, q.z); return Math.hypot(qx - x, qy - y) >= 2; });
        let cell: readonly [number, number] | null | undefined;
        // between two of the squad if there is room there, else a tunnel behind, else any open cell off everyone
        if (alive.length >= 2) {
          const p1 = alive[1]!;
          const [mx, my] = worldToCell((p0.x + p1.x) * 0.5, (p0.z + p1.z) * 0.5);
          if (clear(mx, my)) cell = [mx, my];
        }
        cell ??= pickChangedCell(room.level, px, py, [-Math.sin(p0.yaw), -Math.cos(p0.yaw)], (room.runSeed ^ Math.imul(room.tick, 2654435761)) >>> 0, clear);
        for (let d = 2; !cell && d <= 3; d++) for (const [dx, dy] of [[0, d], [d, 0], [0, -d], [-d, 0]] as const) { if (!cell && clear(px + dx, py + dy)) cell = [px + dx, py + dy]; }
        const pacing = this.room.director?.pacing;
        // everyone who will see a facade must be free for one
        const free = !pacing || alive.map((q) => pacing.ready(q, "tworooms")).every(Boolean);
        if (cell && free && this.tryStartTwoRooms(cell[0], cell[1], minBlockedSec, scaresOffIds) !== "none") for (const q of alive) pacing?.take(q, "tworooms");
      }
    }

    // SOUL B5: Voices that lie trigger check (owner-only delivery via room.notice, respects scarePref & blocked windows).
    if (room.tick - this.lastVoiceAttemptTick >= 100) {
      this.lastVoiceAttemptTick = room.tick;
      const alive = [...room.players.values()].filter((q) => q.state === "alive");
      for (const q of alive) {
        if (q.scarePref === 2 || q.lucidity < 40 || q.lucidity > 70) continue;
        const mate = alive.find((o) => o !== q);
        // a voice that lies, or a lamp that is not there, waits its turn like any scare
        const pacing = room.director?.pacing;
        if (pacing && !pacing.ready(q, "voice")) continue;
        const spoke = this.tryEmitPrivateVoice(q, this.scareModeOf(q), nowMs, this.inBlockedWindow(q), this.voiceSeed(q), mate?.name);
        if (this.tryFalseExit(q) || spoke) pacing?.take(q, "voice");
        else pacing?.pass(q, "voice");
      }
    }
  }
}
