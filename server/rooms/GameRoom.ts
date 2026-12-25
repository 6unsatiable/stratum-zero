import { modStats } from "../systems/mods";
import { SetPieceFight } from "../systems/setPiece";
import { Objectives } from "../systems/objectives";
import { ARRIVALS, isQuietFloor, withheldKinds, isWalkable, propCollidersAt, setSiteCollider, DARK_RUN_MAX_LEVEL, STOPS, darkRun, startFloors } from "@stratum/shared";
import { applyShaft, shaftById, shaftCache, shaftViews } from "../systems/shaft";
import type { ShaftOption } from "@stratum/shared";
import { CollapseChase } from "../systems/collapseChase.js";
import { resetNewWeapons, updateNewWeapons } from "../systems/newWeapons";
import { ChalkBoard } from "../systems/chalk.js";
import { randomUUID } from "node:crypto";
import type { WebSocket } from "ws";
import {
  CELL_SIZE, RECONNECT_GRACE_MS, WIPE_SALVAGE, greedFor, TICK_MS, biomeForFloor, collapseMsForFloor, dailyId, dailySeed, generateLevel, hasFreightElevator,
  hasLineOfSight, isFinalFloor, needsBreaker, pushMultiplier, solidAt, spawnWorldPos, stepPlayer, tuningFor, worldToCell, CARD_BY_ID, CARD_DRAFT_MS, SOLO_DRAFT_MS, LOOT_MULT_CAP, offerCards, pickFloorRule, themeFor, MAX_TIER,
  type FloorRuleCard,
  DEFAULT_MUTATOR_FLAGS, epochFor, epochRules, mutatorFlagsFor, type EpochRules, type FloorTuning, mutatorScoreMult, profileRank,
  type ClientMsg, type MutatorFlags, type FxKind, type InventorySlot, type Level, type LobbyPlayer, type RunMode, type RunPhase, type ServerMsg, type Vec3,
  inSafeZone, midrunSafeCells, packHasLoot, type ItemView, type Room, TRUTH,
  buildRollCall, edgeStatusForLucidity,
  mulberry32, pickEventRoomForFloor, resolveEventRoomChoice, type EventRoomDef,
  LAST_STAND_LAMP_CAP, LAST_STAND_LINE, LAST_STAND_MAX_SCARS, LAST_STAND_NOISE_RADIUS_M,
  SOLO_SECOND_WIND_HP_FRAC, SOLO_SECOND_WIND_INVULN_S, SOLO_SECOND_WIND_LUCIDITY_MIN,
  canTriggerSoloSecondWind, floorQuotaFor, lastStandLabel, lastStandLootDropFrac, lastStandMaxHpMult,
  SALUTE_LUCIDITY, SALUTE_RANGE, newSaluteState, registerSalute, reviveReward,
  carriesVerb, parsePingHint, HEAVY_SPRINT_COST, LOUD_SPRINT_NOISE, FRAGILE_MIN_DAMAGE, ITEMS,
} from "@stratum/shared";
import {
  EMPTY_SLOT, carriedValue, createPlayer, packCapFor, pingRange, resetPlayerForRun, round2, sprintCostMult, staminaRegenMult,
  type Barricade, type LightZone, type NoiseEvent, type Player, type SnapshotEntity, type SnapshotMsg, type WorldItem,
} from "./state";
import { accounts } from "../accounts/service";
import { allowedTier, beginRun, bindJoin, checkpointAll, checkpointOne, handleProfileMsg, releaseSeat, sendProfile, settleRun } from "../accounts/roomHooks";
import { maxHpFor } from "./state";
import { Hallucination, EnemyManager } from "../systems/enemyAI";
import { handleInventoryMsg } from "../systems/inventory";
import { placeMemorialEchoes } from "../systems/echoes";
import { GrudgeSystem } from "../systems/grudge";
import { leaveMark, placeStrangerChalk } from "../systems/strangerChalk";
import { bankCarried, dropCrate, dropItem, dropLootFracCrate, crackFragile, pickupLocked, extractPayout, populateFloor, promptForItem, tryPickup, PICKUP_RANGE } from "../systems/loot";
import { runQueuedAction } from "../systems/combat";
import { recordTrails, settleStrikes } from "../systems/lag";
import { Companion } from "../systems/companion";
import { cancelChannel, handleAction, noteNoise, startHandRevive, updateStatus } from "../systems/combat";
import { LucidityManager } from "../systems/lucidity";
import { SplitReality } from "../systems/splitReality";
import { FloorState, type FeatureInteract } from "../systems/floorState";
import { Director } from "../systems/director";
import { RunMeta } from "../systems/runMeta";
import { OccupantSystem } from "../systems/occupant";
import { MidrunRuntime } from "../systems/midrun";
import { RoomPause } from "../systems/roomPause";
import { SoulHook } from "../systems/soulHook";
import { ClaspRing } from "../systems/clasp";
import { resolveRunMutators, roomTuning, startMutators, tickMutators } from "../systems/mutatorRuntime";
import { endFloorEvolution, evoInfoFor, prepareFloorEvolution, resetEvolution, sampleEvolution } from "../systems/evolution";
import { runRewardsFor, setLoadout } from "../accounts/progression";
import { netStats } from "../ops/metrics";
import { runStats } from "../ops/runStats";
import { canStart, handleSocial, isSocialMsg, lobbyExtras, lobbyPlayerExtras } from "../social/rooms";

export const MAX_PLAYERS = 4;
/** Minimum ticks (50 ms each) between messages of a kind, per player. Not listed = only the per-socket cap applies. */
export const MSG_GAP_TICKS: Readonly<Record<string, number>> = {
  ping: 6, set_character: 4, journal_sync: 20, buy_upgrade: 2, ready: 4, room_opts: 4, kick: 10, mute: 4,
  card_vote: 2, shaft_vote: 2, return_hub: 10, voice_level: 4, start: 10, elevator: 4, set_loadout: 2,
  inv_move: 2, inv_split: 2, inv_sort: 6, // inventory screen: 10 moves/s, 3 sorts/s per player

};
const TICK_S = TICK_MS / 1000;
/** seconds of movement a player may have in hand */
const MOVE_BANK_S = 0.4;
/** unsent bytes at which snapshots are skipped: about three seconds of play. Queuing more only shows the player an older world. */
const SNAPSHOT_BACKLOG = 40 * 1024;
/** Window in which a second PUSH / EXTRACT / lift press confirms a squad-dragging descent, and the double-tap debounce on the same player. */
export const LEAVE_CONFIRM_MS = 6000;
const LEAVE_DEBOUNCE_TICKS = 8;
const BLEED_OUT_MS = 45_000;
const ITEM_VIEW_RANGE = 40;
/** Benchmark/escape hatch: STRATUM_FULL_ITEMS=1 sends the whole item list every snapshot (the pre-delta behaviour). */
const FULL_ITEMS = process.env.STRATUM_FULL_ITEMS === "1";

export interface JoinRequest { roomCode: string; name: string; character: Player["character"]; token?: string; sessionToken?: string; guestId?: string; newbie?: boolean; scare?: 0 | 1 | 2; career?: number; device?: "phone" | "desktop"; auto?: boolean; visit?: { back: boolean; ranToday: boolean; runs: number }; via?: "invite" | "daily" }

/**
 * Authoritative game room. Public fields are intentionally accessible: systems (combat, loot, enemyAI and future
 * split-reality/lucidity stages) operate directly on this state.
 */
/** A resumed floor never restarts with less collapse time than this (a chase in progress is paused, not skipped). */
export const RESUME_GRACE_MS = 30_000;

export class GameRoom {
  tick = 0;
  phase: RunPhase = "hub";
  hostId = "";
  readonly players = new Map<string, Player>();

  runSeed = 0;
  runId = "";
  floor = 1;
  level!: Level;
  readonly items = new Map<string, WorldItem>();
  readonly barricades = new Map<number, Barricade>();
  zones: LightZone[] = [];
  /** Noise events for AI to consume. Pruned after NOISE_TTL_TICKS. */
  noises: NoiseEvent[] = [];
  readonly enemies = new EnemyManager();
  readonly lucidity = new LucidityManager(this);
  readonly split = new SplitReality(this);
  readonly world = new FloorState(this);
  readonly director = new Director(this);
  readonly meta = new RunMeta(this);
  /** Soul hook: radio lines / Grounded / Verified (systems/soulHook.ts). */
  readonly soul = new SoulHook(this);
  readonly companion = new Companion(this);
  /** P4: the Occupant jump-scare entity + dens. P17: trader / bench / altar runtime. */
  readonly occupant = new OccupantSystem(this);
  readonly midrun = new MidrunRuntime(this);
  mode: RunMode = "normal";
  dailyId: string | undefined;
  collapseTotalMs = 0;
  collapseMsLeft = 0;
  private greedWarned = false;
  elevatorOpen = false;
  /** Dread Cards taken this run, difficulty tier, and the open draft (if any) */
  cards: string[] = [];
  tier = 0;
  /** Run mutator ids (validated against the host's rank at start), the pre-folded runtime flags every system reads, weekly-contract flag. */
  mutators: string[] = [];
  mutatorFlags: MutatorFlags = { ...DEFAULT_MUTATOR_FLAGS };
  weekly = false;
  draft: { offers: string[]; votes: Map<string, string>; deadlineTick: number } | null = null;
  /** Depth C1: the open safe-or-deep vote, and the shaft that led to the current floor (null: no choice was offered). */
  shaftDraft: { votes: Map<string, string>; deadlineTick: number } | null = null;
  shaft: ShaftOption | null = null;
  /** Depth C7: Dark Run dial for this run (0 = off, shared/darkRun.ts). */
  darkRun = 0;
  readonly objectives = new Objectives(this);
  readonly setPiece = new SetPieceFight(this);
  readonly grudge = new GrudgeSystem(this);
  /** Resume: fraction of the floor's collapse timer left when the host's run was saved (applied once by the next startFloor). */
  /** A squad-dragging descend/extract armed by one player and waiting for a confirming second press (see requestLeave). */
  private leaveReq: { kind: "push" | "extract" | "descend"; byId: string; armedTick: number; untilTick: number } | null = null;
  private resumeCollapse: number | null = null;
  /** Epoch rules of the current floor (set per floor by startMutators; read by enemyAI / lucidity / mutatorRuntime). */
  epoch: EpochRules = epochRules(1);
  /** F.1: Active deterministic Event Room for this floor (zero layout-hash change, once-per-room reward guard). */
  activeEventRoom: { def: EventRoomDef; x: number; z: number; resolved: boolean } | null = null;
  /** C6: Active deterministic Floor Rule Card for the current floor (null on floor 1 or baseline rolls). */
  activeFloorRule: FloorRuleCard | null = null;
  /** KI-004: Salvage quota target fixed at floor start (connected roster count frozen until next floor). */
  floorQuotaTarget = 0;
  private tuningMemo: { key: string; t: FloorTuning } | null = null;
  /** The floor's full tuning (table + cards + tier + mutators + beat + epoch mix/scaling + floor rule lootMult). */
  get tuning(): FloorTuning {
    const ruleId = this.activeFloorRule?.id ?? "";
    const key = `${this.floor}|${this.cards.join(",")}|${this.tier}|${this.mutators.join(",")}|${ruleId}|${this.shaft?.id ?? ""}|${this.darkRun}`;
    if (this.tuningMemo?.key !== key) {
      const base = roomTuning(this.floor, this.cards, this.tier, this.mutators);
      const r = this.activeFloorRule;
      const ruled = r && r.lootMult !== 1
        ? { ...base, lootMult: Math.min(LOOT_MULT_CAP, Math.round(base.lootMult * r.lootMult * 100) / 100) }
        : base;
      const shafted = this.shaft ? applyShaft(ruled, this.shaft, LOOT_MULT_CAP) : ruled;
      const t = this.darkRun ? { ...shafted, lootMult: Math.min(LOOT_MULT_CAP, Math.round(shafted.lootMult * darkRun(this.darkRun).lootMult * 100) / 100) } : shafted;
      this.tuningMemo = { key, t };
    }
    return this.tuningMemo.t;
  }
  onEmpty: (() => void) | null = null;
  /** Tick cost telemetry (EMA + max since last read) for the load tests. */
  stepAvgMs = 0;
  stepMaxMs = 0;
  /** Ops telemetry: consecutive/total tick exceptions and the last time the loop ran (watchdog, server/ops). */
  tickErrStreak = 0;
  tickErrors = 0;
  lastLoopAt = Date.now();
  readonly createdAt = Date.now();

  /** Room-wide pause (systems/roomPause.ts): while on, loop() never calls step(), so the whole simulation is frozen. */
  readonly pause = new RoomPause(this);
  readonly chalk = new ChalkBoard();
  readonly chase = new CollapseChase();
  private idCounter = 0;
  private timer: NodeJS.Timeout | null = null;
  private lastTime = Date.now();
  private acc = 0;
  private elevatorDirty = true;
  private disposed = false;

  constructor(readonly code: string) {
    this.timer = setInterval(() => this.loop(), TICK_MS / 2);
  }

  // ───────────── Lifecycle ─────────────
  /** Drop the real time that passed while paused so the sim does not try to catch up. */
  resyncClock() { this.lastTime = Date.now(); this.acc = 0; }

  private loop() {
    const now = Date.now();
    this.pause.update();
    if (this.pause.on) { // frozen: no simulation, no snapshots; sockets, chat, keepalives, leave/disconnect and the reconnect grace keep working
      this.lastTime = now; this.acc = 0;
      this.housekeep(now);
      this.lastLoopAt = now;
      return;
    }
    this.acc += Math.min(now - this.lastTime, 250);
    this.lastTime = now;
    let steps = 0;
    while (this.acc >= TICK_MS && steps < 4) {
      this.acc -= TICK_MS;
      steps++;
      const t0 = performance.now();
      try { this.step(); this.tickErrStreak = 0; } catch (err) { this.tickErrStreak++; this.tickErrors++; console.error(`[room ${this.code}] tick error`, err); }
      const ms = performance.now() - t0;
      this.stepAvgMs += (ms - this.stepAvgMs) * 0.05; if (ms > this.stepMaxMs) this.stepMaxMs = ms;
    }
    if (steps === 4) this.acc = 0;
    this.lastLoopAt = now;
  }

  dispose() {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** chalk_state is per viewer: the shared board plus that viewer's own private fakes (never anyone else's). */
  sendChalk(p: Player): void { this.send(p, { t: "chalk_state", marks: [...this.chalk.list(), ...this.split.chalkFor(p)] }); }
  broadcastChalk(): void { for (const p of this.players.values()) this.sendChalk(p); }
  nextId(prefix: string): string { return `${prefix}${++this.idCounter}`; }
  get isEmpty(): boolean { return this.players.size === 0; }

  // ───────────── Join / leave ─────────────
  /** Returns the Player on success; null if rejected (socket is told why and closed). */
  /** Monsters this floor goes without: not arrived for this squad yet, or a quiet floor. Today's mine is the same for everyone. */
  private withheldArrivals(): Set<string> {
    if (isQuietFloor(this.runSeed, this.floor)) return new Set(Object.keys(ARRIVALS));
    if (this.mode === "daily") return new Set();
    return withheldKinds([...this.players.values()].map((p) => ({
      // a guest says how many runs this browser has seen; one that says nothing (an older page) is taken for a veteran
      runs: Math.max(p.meta.profile.runs, p.accountId ? 0 : p.careerRuns ?? Infinity),
      seen: Object.keys(p.meta.profile.bestiary),
    })));
  }

  join(ws: WebSocket, req: JoinRequest): Player | null {
    // Reconnect by token
    if (req.token) {
      const existing = [...this.players.values()].find((p) => p.token === req.token);
      if (existing) {
        if (existing.ws && existing.ws !== ws) { try { existing.ws.close(4000, "replaced"); } catch { /* ignore */ } }
        existing.ws = ws; existing.connected = true; existing.disconnectedAt = 0; existing.lastMsgAt = Date.now();
        runStats.reconnected(existing);
        existing.lastQueuedSeq = 0; existing.inputQueue = []; // a reloaded page counts its inputs from 1 again; a kept one counts on, which passes too
        if (req.scare !== undefined) this.setScare(existing, req.scare);
        this.send(existing, { t: "joined", id: existing.id, token: existing.token, roomCode: this.code, hostId: this.hostId });
        sendProfile(this, existing);
        this.broadcastLobby();
        if (this.phase === "run") {
          this.sendFloorInit(existing);
          this.sendChalk(existing); // floor_init starts the client with an empty wall
          if (this.draft) this.sendOffer(undefined, existing);
          if (this.shaftDraft) this.sendShaftOffer(undefined, existing);
          if (this.pause.on) { this.pause.sendTo(existing); this.send(existing, this.buildSnapshot(existing)); } // no snapshot is coming while frozen: hand over the frozen world
        }
        return existing;
      }
    }
    if (this.players.size >= MAX_PLAYERS) { this.reject(ws, "Room is full"); return null; }
    if (this.phase !== "hub") { this.reject(ws, "Run in progress"); return null; }
    const p = createPlayer({ name: req.name, character: req.character, token: randomUUID(), ws, upgrades: {} });
    p.newbie = req.newbie === true;
    p.careerRuns = req.career;
    if (req.scare !== undefined) p.scarePref = req.scare;
    const bound = bindJoin(this, p, req.sessionToken, req.guestId);
    if (!bound.ok) { this.reject(ws, bound.reason); return null; }
    this.players.set(p.id, p);
    runStats.joined(p, req);
    if (!this.hostId || !this.players.has(this.hostId)) this.hostId = p.id;
    this.send(p, { t: "joined", id: p.id, token: p.token, roomCode: this.code, hostId: this.hostId });
    sendProfile(this, p);
    this.broadcastLobby();
    return p;
  }

  /** Switching to Scares Off clears what is already haunting you. Low lucidity can still form new ones, as before. */
  private setScare(p: Player, scare: Player["scarePref"]) {
    if (scare >= 2 && p.scarePref < 2) for (const e of this.enemies.privateOf(p.id)) if (e instanceof Hallucination) e.fade(this);
    p.scarePref = scare;
  }

  private reject(ws: WebSocket, text: string) {
    try {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ t: "notice", text } satisfies ServerMsg));
      ws.close(1008, text);
    } catch { /* ignore */ }
  }

  handleDisconnect(p: Player, ws: WebSocket) {
    if (p.ws !== ws) return; // stale socket (already replaced by a reconnect)
    p.ws = null; p.connected = false; p.disconnectedAt = Date.now();
    this.pause.onGone(p);
    checkpointOne(this, p);
    p.inputQueue = []; p.sprint = false;
    // a host who dropped must not stall the lobby: hand the room to someone who is still here
    if (this.hostId === p.id && this.phase !== "run") this.reassignHost();
    this.broadcastLobby();
  }

  /** Deliberate leave (close code 4001): no reconnect grace. */
  handleLeave(p: Player, ws: WebSocket) {
    if (p.ws !== ws) return;
    p.ws = null; p.connected = false;
    this.removePlayer(p, true);
  }

  /**
   * Free a slot permanently (grace expired, or `left` = a deliberate leave). Loot must end up in exactly one place: a miner who
   * chooses to leave a team drops their pack for it; one who only lost connection (or leaves nobody behind) keeps it in their run save.
   * Already down = already dying, so dropping the connection does not dodge it.
   */
  removePlayer(p: Player, left = false) {
    this.pause.onGone(p);
    if (this.phase === "run" && p.state === "down") this.killPlayer(p, "the dark"); // records the memorial echo + drops the crate
    else if (this.phase === "run" && p.state === "alive" && left && [...this.players.values()].some((q) => q !== p && q.state !== "dead")) {
      const had = p.pack.length > 0;
      dropCrate(this, p);
      if (had) this.broadcastNotice(`${p.name} left. Their pack is on the ground.`);
    }
    checkpointOne(this, p); // after any drop, so the save never holds what is on the floor
    if (this.phase === "run") runStats.ended(p, left ? "quit" : "gone", this.floor);
    else runStats.leftLobby(p);
    this.players.delete(p.id);
    releaseSeat(p);
    if (this.hostId === p.id) this.reassignHost();
    this.broadcastLobby();
  }

  private reassignHost() {
    const next = [...this.players.values()].find((q) => q.connected) ?? [...this.players.values()][0];
    this.hostId = next ? next.id : "";
  }

  // ───────────── Messaging ─────────────
  send(p: Player, msg: ServerMsg) {
    const ws = p.ws;
    if (!ws || ws.readyState !== ws.OPEN) return;
    if (ws.bufferedAmount > SNAPSHOT_BACKLOG && msg.t === "snapshot") { p.itemEnc.invalidate(); return; } // drop snapshots for slow consumers (the next one resyncs items in full)
    try { const raw = JSON.stringify(msg); ws.send(raw); netStats.add(msg.t === "snapshot", raw.length); } catch { /* ignore */ }
  }

  broadcast(msg: ServerMsg) { for (const p of this.players.values()) this.send(p, msg); }
  notice(p: Player, text: string) { this.send(p, { t: "notice", text }); }
  broadcastNotice(text: string) { this.broadcast({ t: "notice", text }); }

  fx(p: Player, kind: FxKind, pos?: Vec3, value?: number, text?: string) { this.send(p, { t: "fx", kind, pos, value, text }); }
  fxAll(kind: FxKind, pos?: Vec3, value?: number, text?: string) { this.broadcast({ t: "fx", kind, pos, value, text }); }

  private lobbyPlayers(): LobbyPlayer[] {
    return [...this.players.values()].map((p) => ({ id: p.id, name: p.name, character: p.character, connected: p.connected, ...lobbyPlayerExtras(this, p) }));
  }
  broadcastLobby() { this.broadcast({ t: "lobby", phase: this.phase, hostId: this.hostId, players: this.lobbyPlayers(), ...lobbyExtras(this), mutators: this.mutators.length ? [...this.mutators] : undefined }); }

  // ───────────── Client messages ─────────────
  /** Per-player min ticks between low-frequency messages. The socket limiter only caps total volume (200/s); these keep each broadcast / persist / profile-resend amplifier honest. */
  private readonly msgGate = new WeakMap<Player, Map<string, number>>();
  /** True if `key` may run now for this player (and arms its cooldown). Dropped silently otherwise. */
  gate(p: Player, key: string): boolean {
    const gap = MSG_GAP_TICKS[key];
    if (!gap) return true;
    let m = this.msgGate.get(p);
    if (!m) { m = new Map(); this.msgGate.set(p, m); }
    if (this.tick < (m.get(key) ?? 0)) return false;
    m.set(key, this.tick + gap);
    return true;
  }

  handleMessage(p: Player, msg: ClientMsg) {
    p.lastMsgAt = Date.now();
    if (!this.gate(p, msg.t === "action" && msg.kind === "ping" ? "ping" : msg.t)) return;
    if (isSocialMsg(msg)) { handleSocial(this, p, msg); return; }
    if (this.pause.on) { // frozen world: nothing may change it (pings, picks, drops, trades, votes, lift buttons); input is queued, closing a trade panel is harmless
      if (msg.t === "action" || msg.t === "hotbar" || msg.t === "drop" || msg.t === "inv_move" || msg.t === "inv_split" || msg.t === "inv_sort" || msg.t === "elevator" || msg.t === "card_vote" || msg.t === "shaft_vote" || (msg.t === "trade" && msg.op !== "close")) return;
    }
    switch (msg.t) {
      case "ping_keepalive": this.send(p, { t: "pong_keepalive", ts: msg.ts }); return;
      case "pause": this.pause.handle(p, msg.on); return;
      case "voice_signal": { // voice chat (player opt-in; STRATUM_VOICE=0 kills it): relay only inside this room, never inspect or store
        if (process.env.STRATUM_VOICE === "0") return;
        const t = this.players.get(msg.to);
        if (t && t !== p && t.connected) this.send(t, { t: "voice_signal", from: p.id, data: msg.data });
        return;
      }
      case "voice_level": { // talking is noise: quiet speech ~6 m, shouting ~24 m (the dead make none)
        if (process.env.STRATUM_VOICE === "0" || this.phase !== "run" || p.state !== "alive" || msg.level < 0.12) return;
        noteNoise(this, p, 6 + msg.level * 18, "voice");
        return;
      }
      case "haunt": this.handleHaunt(p, msg.kind, msg.targetId); return;
      case "chalk_mark": {
        if (this.phase !== "run" || p.state !== "alive" || this.pause.on) return;
        const m = this.chalk.place(p.id, p.x, p.z, this.tick, msg.kind, msg.x, msg.z, msg.face);
        if (!m) return;
        this.broadcastChalk();
        this.fxAll("chalk_mark", [m.x, 1.2, m.z]);
        return;
      }
      case "start": this.handleStart(p, msg.mode, msg.resume === true, msg.tier ?? 0, msg.mutators, msg.weekly === true, msg.darkRun ?? 0, msg.startFloor ?? 1); return;
      case "buy_upgrade": case "set_character": case "journal_sync": handleProfileMsg(this, p, msg); return;
      case "return_hub": this.handleReturnHub(); return;
      case "input": this.handleInput(p, msg); return;
      case "hotbar":
        if (this.phase === "run" && p.state === "alive") {
          const slot = Math.max(0, Math.min(p.hotbar.length - 1, msg.slot));
          if (p.sel !== slot) p.queuedAction = null;
          if (p.sel !== slot && (p.channel?.kind === "medkit" || p.channel?.kind === "charge")) cancelChannel(this, p, "Interrupted");
          p.sel = slot;
        }
        return;
      case "action": this.handleActionMsg(p, msg); return;
      case "elevator": this.handleElevator(p, msg.choice, msg.targetId); return;
      case "card_vote": this.handleCardVote(p, msg.id); return;
      case "shaft_vote": this.handleShaftVote(p, msg.id); return;
      case "drop": if (this.phase === "run") dropItem(this, p, msg.slot, msg.from ?? "hotbar", msg.count); return;
      case "inv_move": case "inv_split": case "inv_sort": if (this.phase === "run") handleInventoryMsg(this, p, msg); return;
      case "prefs":
        if (this.pause.on || this.tick >= p.nextPrefsTick) { p.nextPrefsTick = this.tick + 10; this.setScare(p, msg.scare); } // 2/s (the tick is frozen while the room is paused, so the limit is off then: the pause menu is where the Scares setting is changed); affects the Occupant gate + jolt intensity (enemies.md 6.2)
        return;
      case "trade":
        if (this.phase === "run" && p.state === "alive" && this.tick >= p.nextTradeTick) { p.nextTradeTick = this.tick + 3; this.midrun.handleTrade(p, msg); } // 6/s
        else if (msg.op === "close") this.midrun.closeFor(p);
        return;
      case "set_loadout":
        if (this.phase === "hub" && p.accountId && this.tick >= p.nextLoadoutTick) { p.nextLoadoutTick = this.tick + 10; setLoadout(p, msg.perks, msg.startItem); sendProfile(this, p); }
        return;
      case "join": return; // already joined
    }
  }

  private readonly hauntAt = new WeakMap<Player, number>();
  /** Dead-miner role: a dead/downed player can only nudge one living teammate: a lamp flicker or a faint knock. Private to the target, no ids, 20 s cooldown. */
  private handleHaunt(p: Player, kind: "flicker" | "knock", targetId: string) {
    if (this.phase !== "run" || p.state === "alive" || this.pause.on) return;
    const t = this.players.get(targetId);
    if (!t || t === p || t.state !== "alive" || !t.connected) return;
    if (this.tick < (this.hauntAt.get(p) ?? 0)) return;
    this.hauntAt.set(p, this.tick + Math.ceil(20_000 / TICK_MS));
    if (kind === "flicker") this.fx(t, "haunt_flicker");
    else { const a = t.yaw + Math.PI * (0.6 + Math.random() * 0.8); this.fx(t, "haunt_knock", [round2(t.x + Math.sin(a) * 3), 1.2, round2(t.z - Math.cos(a) * 3)]); }
  }

  private handleInput(p: Player, msg: Extract<ClientMsg, { t: "input" }>) {
    if (this.phase !== "run") return;
    if (msg.seq <= p.lastQueuedSeq) return;
    p.lastQueuedSeq = msg.seq;
    if (msg.seen !== undefined) p.viewLag += (Math.max(0, Math.min(20, this.tick - msg.seen)) - p.viewLag) * 0.1;
    if (p.inputQueue.length >= 40) p.inputQueue.shift();
    p.inputQueue.push({
      seq: msg.seq, dt: msg.dt, move: msg.move, yaw: msg.yaw, pitch: msg.pitch,
      headlamp: msg.headlamp, crouch: msg.crouch, sprint: msg.sprint, lampLow: msg.lampLow === true,
    });
  }

  private handleStart(p: Player, mode: RunMode = "normal", resume = false, tier = 0, mutators: readonly string[] = [], weekly = false, dark = 0, stop = 1) {
    if (p.id !== this.hostId) { this.notice(p, "Only the host can start the run"); return; }
    if (this.phase !== "hub") return;
    if (!canStart(this, p)) return;
    this.cards = []; this.draft = null; this.shaftDraft = null; this.shaft = null; this.objectives.resetRun();
    this.weekly = !resume && weekly && mode === "daily";
    this.grudge.startRun();
    beginRun(this, p, mode, resume, this.weekly); // mode/seed/floor (or the host's saved run), restored players (+ loadout start item), per-run stats
    this.weekly = this.weekly && this.mode === "daily";
    const saved = resume ? accounts().runOf(p) : undefined; // a resumed run keeps the Dread tier, Dark Run dial and mutators it was started with
    this.resumeCollapse = saved?.collapseLeft ?? null; // leaving and coming back keeps the collapse timer (and so the Foreman) instead of resetting it
    this.tier = saved ? Math.max(0, Math.min(3, saved.tier ?? 0)) : allowedTier(p, tier, this.mode, this.weekly);
    // run mutators: unknown / locked (host account rank) / conflicting ids are dropped; daily/weekly runs use the day's fixed set (P6 seam)
    this.mutators = resolveRunMutators(this, saved ? saved.mutators ?? [] : mutators, p.accountId ? profileRank(p.meta.profile) : 0);
    this.mutatorFlags = mutatorFlagsFor(this.mutators);
    // One Pick: a loadout shovel would be a second melee weapon from the first second; the pickaxe stays
    if (this.mutatorFlags.singleMelee && !saved) for (const q of this.players.values()) {
      if (q.hotbar.some((s) => s.itemId === "pickaxe")) q.hotbar = q.hotbar.map((s) => (s.itemId !== "pickaxe" && ITEMS[s.itemId]?.category === "melee" ? EMPTY_SLOT() : s));
    }
    if (this.mutatorFlags.hotbarSlots > 0) {
      for (const q of this.players.values()) {
        // anything past the last slot (Starting Kit, loadout item) rides in the pack instead of vanishing
        for (const s of q.hotbar.splice(this.mutatorFlags.hotbarSlots)) if (s.itemId) q.pack.push(s);
        q.sel = Math.max(0, Math.min(q.hotbar.length - 1, q.sel));
      }
    }
    this.darkRun = this.mode === "daily" ? 0 : Math.max(0, Math.min(DARK_RUN_MAX_LEVEL, saved ? saved.darkRun ?? 0 : dark));
    // Depth C4: a campaign may start at an elevator stop the host has already reached
    const from = !saved && this.mode === "normal" && p.accountId && startFloors(STOPS.filter((f) => f <= p.meta.profile.bestFloor)).includes(stop) ? stop : 1;
    if (from > 1) { this.floor = from; for (const q of this.players.values()) q.stats.startFloor = from; }
    for (const q of this.players.values()) { q.stats.tier = this.tier; /* beginRun stamped the PREVIOUS run's tier: Dread achievements and the maxTier unlock gate read this */ q.stats.mutators = [...this.mutators]; q.stats.squadSize = this.players.size; q.stats.weekly = this.weekly || undefined; }
    this.shaft = saved?.shaft ? shaftById(this.runSeed, this.floor, saved.shaft) : null;
    resetEvolution(this);
    this.phase = "run";
    this.split.resetRun(); this.companion.reset();
    try { this.startFloor(); }
    catch (err) { this.phase = "hub"; this.items.clear(); this.enemies.clear(); this.broadcastLobby(); throw err; } // a failed floor build leaves the lobby usable (the ws handler tells the host), not a half-started run that fails every tick
    runStats.started(this.players.values(), this.mode, this.floor, resume, this.weekly);
    this.broadcastLobby();
  }

  markSecondWindUsed(p: Player) { p.secondWindUsedFloor = this.floor; }
  private handleReturnHub() {
    if (this.phase !== "ended") return;
    this.phase = "hub";
    this.items.clear(); this.barricades.clear(); this.zones = []; this.noises = [];
    this.enemies.clear(); this.split.resetRun(); this.companion.reset(); this.lucidity.reset();
    this.occupant.reset(); this.midrun.reset(); resetEvolution(this);
    this.activeEventRoom = null; this.activeFloorRule = null;
    this.mutators = []; this.mutatorFlags = { ...DEFAULT_MUTATOR_FLAGS }; this.weekly = false;
    this.world.deploy = [];
    for (const q of [...this.players.values()]) {
      resetPlayerForRun(q);
      if (!q.connected) this.removePlayer(q);
    }
    this.broadcastLobby();
  }

  private handleActionMsg(p: Player, msg: Extract<ClientMsg, { t: "action" }>) {
    if (this.phase !== "run" || p.state !== "alive") return;
    switch (msg.kind) {
      case "interact": this.handleInteract(p); return;
      case "ping": {
        const hint = parsePingHint(msg.targetId);
        const t = Math.min(hint.dist, this.rayDistance(p.x, p.z, msg.dir[0] || 1e-6, msg.dir[2], pingRange(p), false));
        const l = Math.hypot(msg.dir[0], msg.dir[2]) || 1;
        this.fxAll("flash", [round2(p.x + (msg.dir[0] / l) * t), 1, round2(p.z + (msg.dir[2] / l) * t)], 0, `ping:${p.id}:${hint.kind}`);
        return;
      }
      case "reality_check": this.handleRealityCheck(p, msg.dir); return;
      case "radio": this.companion.ask(p, msg.dir); return;
      default: handleAction(this, p, msg);
    }
  }

  /** 12m reality-check ray; resolution (real / dissolved / spread) lives in systems/splitReality.ts. */
  protected handleRealityCheck(p: Player, dir: [number, number, number]) {
    this.split.realityCheck(p, dir);
  }

  // ───────────── Floors ─────────────
  private startFloor() {
    this.pause.onFloorStart();
    resetNewWeapons(this);
    this.chalk.reset();
    this.chase.reset(this.runSeed, this.floor);
    this.split.clearFakeChalk();
    this.broadcastChalk();
    this.activeFloorRule = pickFloorRule(this.runSeed, this.floor);
    const connectedCount = Math.max(1, [...this.players.values()].filter((q) => q.connected).length);
    // a leaner shaft asks for less: the quota never exceeds what its loot can pay
    this.floorQuotaTarget = Math.round(floorQuotaFor(this.floor, connectedCount).target * Math.min(1, this.shaft?.lootMult ?? 1));
    this.level = generateLevel(this.runSeed, this.floor);
    this.items.clear(); this.barricades.clear();
    const content = populateFloor(this.level, this.runSeed, this.floor, this.tuning);
    for (const it of content.items) this.items.set(it.id, it);
    const cache = this.shaft?.cache ? shaftCache(this.level, this.runSeed, this.floor, this.tuning.lootMult) : null;
    if (cache) this.items.set(cache.id, cache);
    for (const b of content.barricades) this.barricades.set(b.cy * this.level.w + b.cx, b);
    this.world.load(this.level, this.runSeed, this.floor);
    this.zones = []; this.noises = [];
    this.objectives.startFloor(); // depth C2: before floor_init, which carries its message
    const secretRooms = (this.level.features?.secrets ?? []).map((s) => this.level.rooms[s.room]!);
    prepareFloorEvolution(this); // P3 seam: stash spawn context (runSeed, mode, rank, style) for spawnForFloor
    const safeCells = midrunSafeCells(this.level); // no hostile spawns within 14 m of the trader / bench
    this.enemies.spawnForFloor(this.level, this.floor, this.players.size, (x, y) => secretRooms.some((r) => x >= r.x - 1 && x <= r.x + r.w && y >= r.y - 1 && y <= r.y + r.h) || inSafeZone(safeCells, (x + 0.5) * CELL_SIZE, (y + 0.5) * CELL_SIZE), this.tuning, this.withheldArrivals());
    this.setPiece.startFloor(this.objectives.reachableRoomCells());
    this.grudge.startFloor(this.objectives.reachableRoomCells());
    placeStrangerChalk(this);
    this.broadcastChalk();
    this.split.reset(); this.lucidity.reset();
    this.occupant.reset(); this.midrun.reset();
    this.occupant.onFloorStart(); this.midrun.onFloorStart(); // P4 / P17
    this.collapseTotalMs = this.tuning.collapseMin * 60_000;
    this.collapseMsLeft = this.collapseTotalMs;
    if (this.resumeCollapse !== null) { // resumed floor: the timer picks up where the save left it, with a short grace so the Foreman is not on you at once
      this.collapseMsLeft = Math.min(this.collapseTotalMs, Math.max(RESUME_GRACE_MS, Math.round(this.collapseTotalMs * this.resumeCollapse)));
      this.resumeCollapse = null;
    }
    this.elevatorOpen = false; this.elevatorDirty = true; this.leaveReq = null; this.greedWarned = false;
    this.director.reset(); this.soul.reset();
    startMutators(this); // P6
    // Depth C7: the lamp dies sooner on a Dark Run (startMutators rebuilt the flags, so this never compounds)
    if (this.darkRun) this.mutatorFlags = { ...this.mutatorFlags, lampDrainMult: this.mutatorFlags.lampDrainMult / darkRun(this.darkRun).lampMult };
    if (this.activeFloorRule) {
      const r = this.activeFloorRule;
      this.mutatorFlags = {
        ...this.mutatorFlags,
        noiseMult: this.mutatorFlags.noiseMult * r.noiseMult,
        lampDrainMult: this.mutatorFlags.lampDrainMult * r.lampDrainMult,
        lucidityDrainMult: this.mutatorFlags.lucidityDrainMult * r.lucidityDrainMult,
      };
    }
    this.meta.floorReached(this.floor);

    const [sx, , sz] = spawnWorldPos(this.level);
    const offsets: Array<[number, number]> = [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]];
    let i = 0;
    this.placeEventRoom();
    for (const p of this.players.values()) {
      const [ox, oz] = offsets[i++ % offsets.length]!;
      p.x = sx + ox; p.z = sz + oz; p.yaw = 0; p.pitch = 0;
      if (p.state === "down") { p.state = "alive"; p.hp = Math.min(p.maxHp, 25); p.bleedMs = 0; }
      p.stamina = 100; p.exhausted = false; p.channel = null;
      p.inputQueue = []; p.inElevator = false; p.moveBudget = 0.1;
      p.lampMs = 0; p.gasAcc = 0; p.lamp = 1;
      p.bleedDotMs = 0; p.bleedAcc = 0; p.blurMs = 0; p.lampDim = 0;
      p.snuffUntilTick = 0; p.pinnedUntilTick = 0; p.exposedUntilTick = 0; p.exposure = 0; p.slowUntilTick = 0; p.slowK = 0;
      const bonus = this.tuning.playerHp;
      const baseMax = maxHpFor(p) + bonus;
      p.maxHp = Math.max(25, Math.round(baseMax * lastStandMaxHpMult(p.lastStandScars ?? 0)));
      p.hp = Math.min(p.maxHp, p.hp + (p.hp >= baseMax ? bonus : 0));
      this.sendFloorInit(p);
    }
    if (this.enemies.apex) this.broadcastNotice("Something enormous walks this floor. It is not hiding.");
    if (this.activeFloorRule) this.broadcastNotice(`${this.activeFloorRule.name}: ${this.activeFloorRule.tagline}`);
    if (this.activeEventRoom) this.broadcastNotice(`A lantern is still burning somewhere: ${this.activeEventRoom.def.title}.`);
    placeMemorialEchoes(this);
    checkpointAll(this);
  }

  /** F.1: Place at most one deterministic Event Room in an interior walkable room without changing levelGen hashes. */
  private placeEventRoom() {
    this.activeEventRoom = null;
    setSiteCollider(this.level, null); // a reused level must not count the old site as furniture
    const def = pickEventRoomForFloor(this.runSeed, this.floor);
    if (!def || !this.level.rooms.length) return;
    const [sx, , sz] = spawnWorldPos(this.level);
    // never in or beside the exit room: its prompt outranks the exit prompt, so E would trigger the event instead of the elevator
    const ex = this.exitRoom();
    const exX = (ex.x + ex.w * 0.5) * CELL_SIZE, exZ = (ex.y + ex.h * 0.5) * CELL_SIZE;
    const candidates = this.level.rooms.filter((r) => {
      if (r.kind === "exit") return false;
      // measure from where the event is actually placed (cell centre), not the room's exact centre: the half-cell snap could otherwise pull it inside the margin
      const rx = (Math.floor(r.x + r.w * 0.5) + 0.5) * CELL_SIZE;
      const rz = (Math.floor(r.y + r.h * 0.5) + 0.5) * CELL_SIZE;
      return Math.hypot(rx - sx, rz - sz) > 6 && Math.hypot(rx - exX, rz - exZ) > 10;
    });
    if (!candidates.length) return; // no safe room on this floor: skip the event rather than block the exit
    const pool = candidates;
    const rng = mulberry32((this.runSeed ^ Math.imul(this.floor, 0x9e3779b1)) >>> 0);
    const pick = pool[Math.floor(rng() * pool.length)]!;
    // the middle of the room, or the nearest cell to it that no table, machine or pillar already stands in
    const mx = Math.floor(pick.x + pick.w * 0.5), my = Math.floor(pick.y + pick.h * 0.5);
    let cx = mx, cy = my, best = Infinity;
    for (let y = pick.y; y < pick.y + pick.h; y++) for (let x = pick.x; x < pick.x + pick.w; x++) {
      const d = Math.hypot(x - mx, y - my), wx = (x + 0.5) * CELL_SIZE, wz = (y + 0.5) * CELL_SIZE;
      if (Math.hypot(wx - sx, wz - sz) <= 6 || Math.hypot(wx - exX, wz - exZ) <= 10) continue; // the same clearances the room was picked by
      if (d < best && isWalkable(this.level, x, y) && !this.blockFn(x, y) && !propCollidersAt(this.level, x, y)) { best = d; cx = x; cy = y; }
    }
    this.activeEventRoom = { def, x: (cx + 0.5) * CELL_SIZE, z: (cy + 0.5) * CELL_SIZE, resolved: false };
    setSiteCollider(this.level, this.activeEventRoom);
  }

  /** F.1: Server-authoritative once-per-room Event Room interaction (capped reward, noise, collapse, lucidity). */
  resolveActiveEventRoom(p: Player, choiceIdx: 0 | 1 = 0): boolean {
    const er = this.activeEventRoom;
    if (!er || er.resolved || p.state !== "alive") return false;
    const rawChoice = er.def.choices[choiceIdx];
    const choice = resolveEventRoomChoice(er.def.kind, rawChoice.id);
    if (!choice) return false;
    er.resolved = true;
    this.sendFloorState();
    const cash = Math.min(120, Math.max(0, Math.round(choice.rewardCash)));
    if (cash > 0) p.banked += cash;
    if (choice.noiseM > 0) this.emitNoise(er.x, er.z, choice.noiseM, p.id, "event_room");
    if (choice.collapseDeltaS !== 0) {
      this.collapseMsLeft = Math.max(0, Math.min(this.collapseTotalMs, this.collapseMsLeft + choice.collapseDeltaS * 1000));
    }
    if (choice.lucidityDelta > 0) this.lucidity.restore(p, choice.lucidityDelta);
    else if (choice.lucidityDelta < 0) this.lucidity.drain(p, -choice.lucidityDelta);
    this.fxAll("flash", [er.x, 1.2, er.z], cash, er.def.kind);
    this.broadcastNotice(`${er.def.title} — ${choice.line}${cash > 0 ? ` (+$${cash})` : ""}`);
    checkpointAll(this);
    return true;
  }

  private sendFloorInit(p: Player) {
    const [sx, sy, sz] = spawnWorldPos(this.level);
    const theme = themeFor(this.runSeed, this.floor);
    this.send(p, {
      t: "floor_init", floor: this.floor, seed: this.runSeed, biome: biomeForFloor(this.floor),
      gridW: this.level.w, gridH: this.level.h, spawn: [sx, sy, sz],
      collapseTotalMs: this.collapseTotalMs, hasElevator: hasFreightElevator(this.floor),
      mode: this.mode, dailyId: this.dailyId, final: isFinalFloor(this.floor, this.mode), breaker: needsBreaker(this.floor),
      miniBoss: this.tuning.miniBoss ?? undefined, shaft: this.shaft?.id, darkRun: this.darkRun || undefined,
      theme: theme.id, title: theme.title, contracts: this.meta.contractViews(), cards: [...this.cards], tier: this.tier || undefined,
      evo: evoInfoFor(this), epoch: epochFor(this.floor) || undefined, mutators: this.mutators.length ? [...this.mutators] : undefined,
      quotaTarget: this.floorQuotaTarget || undefined,
    });
    p.itemEnc.invalidate();
    this.sendFloorState(p);
    const objective = this.objectives.message();
    if (objective) this.send(p, objective);
  }

  private sendFloorState(p?: Player) {
    const w = this.world;
    const msg: ServerMsg = {
      t: "floor_state", keys: [...w.keys], fuses: w.fusesHeld, fusesInserted: w.fusesInserted, fusesNeeded: w.fusesNeeded, breaker: w.breaker, powered: w.powered,
      job: w.job, genPct: w.genOn ? w.genPct : undefined, genStalled: w.genStalled || undefined, coreAt: w.coreAt ?? undefined,
      secretsFound: w.secretsFound, secretsTotal: this.level.features?.secrets.length ?? 0, oreLeft: w.oreLeft,
      site: this.activeEventRoom ? { kind: this.activeEventRoom.def.kind, x: this.activeEventRoom.x, z: this.activeEventRoom.z, done: this.activeEventRoom.resolved } : undefined,
    };
    if (p) this.send(p, msg); else this.broadcast(msg);
  }

  /** Test hooks (STRATUM_TEST only). */
  testAdvance() { if (this.phase === "run") this.advance(); }
  testEnd(reason: "extract" | "wipe") { this.endRun(reason); }

  /** Test hook: jump straight to a floor of the current run (STRATUM_TEST only). */
  testJumpToFloor(floor: number) {
    if (this.phase !== "run") return;
    this.floor = Math.max(1, floor);
    this.shaft = null; this.shaftDraft = null;
    this.startFloor();
  }

  /** Salute verb ("Raise lamp", quick-chat preset): two lamps raised close together steady both a little. Run phase, alive only. */
  private readonly saluteState = newSaluteState();
  salute(p: Player) {
    if (this.phase !== "run" || p.state !== "alive") return;
    const now = this.pause.gameNow();
    const near = [...this.players.values()].filter((o) => o !== p && o.state === "alive" && Math.hypot(o.x - p.x, o.z - p.z) <= SALUTE_RANGE).map((o) => o.id);
    const out = registerSalute(this.saluteState, p.id, near, now);
    if (!out.accepted) return;
    for (const id of out.steadied) {
      const q = this.players.get(id); if (!q) continue;
      q.lucidity = Math.min(100, q.lucidity + SALUTE_LUCIDITY);
      q.stats.salutes = (q.stats.salutes ?? 0) + 1;
      this.fx(q, "flash", [q.x, 1.5, q.z], 0, "salute");
    }
    if (out.steadied.length) this.meta.note("salute", `${p.name} raised a lamp and was answered.`, 4, p.id);
  }

  /** Handshake: +6 lucidity each, a 60s verified ring (mimics can't wear a verified mate), 40s cooldown per pair. */
  private readonly claspRing = new ClaspRing();
  private claspReady(a: Player, b: Player) { return this.claspRing.ready(a.id, b.id, this.tick); }
  private clasp(a: Player, b: Player) {
    if (!this.claspReady(a, b) || b.state !== "alive") return;
    const until = this.claspRing.start(a.id, b.id, this.tick, this.pause.gameNow()); // game clock: paused time does not burn the ring
    for (const q of [a, b]) {
      q.verifiedUntil = until; q.lucidity = Math.min(100, q.lucidity + 6);
      q.stats.clasps = (q.stats.clasps ?? 0) + 1;
      this.fx(q, "flash", [q.x, 1.5, q.z], 0, "clasp");
    }
    this.meta.note("clasp", `${a.name} and ${b.name} clasped hands.`, 5, a.id);
    this.split.resolveTwoRoomsClasp(a, b);
  }

  /** Odd-floor exit and elevator push both end up here: Dread Card draft first, then the next floor. */
  private advance() {
    if (this.draft || this.shaftDraft) return;
    const offers = offerCards(this.runSeed, this.floor, this.cards);
    if (offers.length === 0) { this.offerShaft(); return; }
    for (const q of this.players.values()) this.msgGate.get(q)?.delete("card_vote"); // a vote from the previous draft must not rate-limit the first vote of this one
    this.draft = { offers, votes: new Map(), deadlineTick: this.tick + this.draftTicks() };
    this.sendOffer();
  }

  /** A lone miner has nobody to keep waiting, so they get time to read. */
  private draftTicks() { return Math.ceil((this.players.size > 1 ? CARD_DRAFT_MS : SOLO_DRAFT_MS) / TICK_MS); }

  private sendOffer(picked?: string, only?: Player) {
    const d = this.draft;
    const views = (d?.offers ?? []).map((id) => { const c = CARD_BY_ID.get(id)!; return { id, name: c.name, desc: c.desc, boon: c.boon }; });
    const votes: Record<string, string> = {};
    if (d) for (const [k, v] of d.votes) votes[k] = v;
    const left = d ? Math.max(0, (d.deadlineTick - this.tick) * TICK_MS) : 0;
    const msg: ServerMsg = { t: "cards_offer", floor: this.floor, offers: views, deadlineMs: left, votes, picked };
    if (only) this.send(only, msg); else this.broadcast(msg);
  }

  private handleCardVote(p: Player, id: string) {
    const d = this.draft;
    if (!d || this.phase !== "run" || p.state === "dead" || !d.offers.includes(id)) return;
    d.votes.set(p.id, id);
    this.sendOffer();
    if (this.allVoted(d.votes)) this.resolveDraft();
  }

  /** Majority of living voters; host breaks ties; no votes -> first offer. */
  private tallyVotes(offers: string[], votes: Map<string, string>): string {
    const tally = new Map<string, number>();
    for (const [pid, id] of votes) if (this.players.get(pid)?.state !== "dead") tally.set(id, (tally.get(id) ?? 0) + 1);
    let top = 0;
    for (const n of tally.values()) top = Math.max(top, n);
    const leaders = offers.filter((id) => (tally.get(id) ?? 0) === top);
    const hostVote = votes.get(this.hostId);
    return (top === 0 ? offers[0] : leaders.includes(hostVote ?? "") ? hostVote : leaders[0])!;
  }

  private allVoted(votes: Map<string, string>) {
    return [...this.players.values()].filter((q) => q.connected && q.state !== "dead").every((q) => votes.has(q.id));
  }

  private resolveDraft() {
    const d = this.draft;
    if (!d) return;
    const pick = this.tallyVotes(d.offers, d.votes);
    this.sendOffer(pick);
    this.draft = null;
    this.cards.push(pick);
    for (const q of this.players.values()) { (q.stats.cards ??= []).push(pick); }
    this.meta.note("card", `The squad took "${CARD_BY_ID.get(pick)?.name}".`, 6);
    this.offerShaft();
  }

  // ── Depth C1: safe-or-deep shaft vote, after the card draft ──
  private offerShaft() {
    if (shaftViews(this.runSeed, this.floor).length < 2) { this.shaft = null; this.descend(); return; }
    for (const q of this.players.values()) this.msgGate.get(q)?.delete("shaft_vote");
    this.shaftDraft = { votes: new Map(), deadlineTick: this.tick + this.draftTicks() };
    this.sendShaftOffer();
  }

  private sendShaftOffer(picked?: string, only?: Player) {
    const d = this.shaftDraft;
    if (!d) return;
    const left = Math.max(0, (d.deadlineTick - this.tick) * TICK_MS);
    const msg: ServerMsg = { t: "shaft_offer", floor: this.floor, options: shaftViews(this.runSeed, this.floor), deadlineMs: left, votes: Object.fromEntries(d.votes), picked };
    if (only) this.send(only, msg); else this.broadcast(msg);
  }

  private handleShaftVote(p: Player, id: string) {
    const d = this.shaftDraft;
    if (!d || this.phase !== "run" || p.state === "dead" || !shaftById(this.runSeed, this.floor, id)) return;
    d.votes.set(p.id, id);
    this.sendShaftOffer();
    if (this.allVoted(d.votes)) this.resolveShaft();
  }

  private resolveShaft() {
    const d = this.shaftDraft;
    if (!d) return;
    const pick = this.tallyVotes(shaftViews(this.runSeed, this.floor).map((o) => o.id), d.votes);
    this.sendShaftOffer(pick);
    this.shaftDraft = null;
    this.shaft = shaftById(this.runSeed, this.floor, pick);
    this.descend();
  }

  private descend() {
    endFloorEvolution(this);
    this.floor++;
    this.startFloor();
    if (this.shaft) this.broadcastNotice(`The ${this.shaft.id} shaft`); // the floor card already names the floor
  }

  private endRun(reason: "extract" | "wipe") {
    this.pause.forceOff();
    if (this.phase !== "run") return;
    const mult = pushMultiplier(this.floor);
    endFloorEvolution(this);
    this.leaveReq = null;
    this.phase = "ended";
    const scoreMult = this.mutators.length ? mutatorScoreMult(this.mutators) : 1;
    for (const p of this.players.values()) {
      if (reason === "wipe" && p.state === "down") this.grudge?.noteDeath(p);
      if (reason === "extract" && p.state === "alive") leaveMark(p, this.floor, "out");
      // extract: the pack that comes home; wipe: the unbanked haul that stays in the mine (incl. a dropped death crate)
      let carried = carriedValue(p);
      if (reason === "wipe") {
        // echo crates are an earlier run's haul: never paid again
        for (const it of this.items.values()) if (it.kind === "crate" && !it.echoOf && it.ownerHint === p.name) carried += it.value ?? 0;
      }
      const salvaged = reason === "wipe" ? Math.floor(carried * WIPE_SALVAGE) : 0;
      // the returning killer gets a cut of what is really gone: never the salvage, never what came home
      let lost = carried - salvaged;
      if (reason === "extract") {
        lost = 0;
        for (const it of this.items.values()) if (it.kind === "crate" && !it.echoOf && it.ownerHint === p.name) lost += it.value ?? 0;
      }
      this.grudge?.takeLoot(p, lost);
      const base = reason === "extract" ? extractPayout(p, mult) : p.banked;
      const scored = Math.round(base * scoreMult); // mutator score multiplier (1 without mutators); xp gets the same factor in accounts/progression
      const earned = reason === "extract" ? scored : base; // a wipe only pays what was already banked, the multiplier is leaderboard-only there
      const stats = this.meta.finish(p, reason === "extract", earned, this.floor);
      runStats.ended(p, p.connected ? reason : "gone", this.floor);
      const careerMarks = settleRun(this, p, earned + salvaged, stats); // salvage is cash only: stats and scores count what was really got out // credits cash, folds the run into the account's career, clears the run save
      sendProfile(this, p); // before run_end, so the summary screen already sees the new stash
      this.send(p, {
        t: "run_end", reason, floor: this.floor, earned: earned + salvaged, salvaged: salvaged || undefined, banked: p.banked, carried, mode: this.mode, dailyId: this.dailyId,
        stats, rewards: runRewardsFor(p), score: scoreMult > 1 ? scored : undefined,
        mutators: this.mutators.length ? [...this.mutators] : undefined, weekly: this.weekly || undefined,
        achievements: [...new Set([...this.meta.achievementIds(p), ...careerMarks])], ...this.meta.testimony(), sightings: this.meta.sightingsOut(), cards: [...this.cards], contractsDone: this.meta.contracts.filter((c) => c.done).map((c) => c.view.id), bestiary: [...new Set([...stats.seen, ...Object.keys(stats.kills) as typeof stats.seen])],
      });
    }
    this.enemies.clear(); this.split.reset();
    this.occupant.reset(); this.midrun.reset();
    this.broadcastLobby();
  }

  // ───────────── World helpers (used by systems) ─────────────
  readonly blockFn = (cx: number, cy: number): boolean => this.barricades.has(cy * this.level.w + cx) || this.world.blocks(cx, cy);

  lineClear(ax: number, az: number, bx: number, bz: number, ignoreBarricades: boolean): boolean {
    return hasLineOfSight(this.level, ax, az, bx, bz, ignoreBarricades ? undefined : this.blockFn);
  }

  /** Distance along a 2D ray until a wall/barricade (or `max`). */
  rayDistance(ox: number, oz: number, dx: number, dz: number, max: number, ignoreBarricades: boolean): number {
    const l = Math.hypot(dx, dz) || 1;
    const ux = dx / l, uz = dz / l;
    for (let t = 0.2; t <= max; t += 0.2) {
      const [cx, cy] = worldToCell(ox + ux * t, oz + uz * t);
      if (solidAt(this.level, cx, cy, ignoreBarricades ? undefined : this.blockFn)) return Math.max(0, t - 0.2);
    }
    return max;
  }

  emitNoise(x: number, z: number, radius: number, sourceId: string, kind: string) {
    if (radius <= 0) return;
    this.noises.push({ x, z, radius, tick: this.tick, sourceId, kind });
    if (this.noises.length > 200) this.noises.splice(0, this.noises.length - 200);
  }

  addZone(x: number, z: number, radius: number, calmPerSec: number, ms: number, kind: LightZone["kind"]) {
    this.zones.push({ id: this.nextId("z"), x, z, radius, calmPerSec, expiresTick: this.tick + Math.ceil(ms / TICK_MS), kind });
  }

  breakBarricadeAt(cx: number, cy: number, _byForeman: boolean) {
    const key = cy * this.level.w + cx;
    if (!this.barricades.has(key)) return;
    this.barricades.delete(key);
    this.fxAll("break_barricade", [(cx + 0.5) * CELL_SIZE, 1, (cy + 0.5) * CELL_SIZE]);
    this.fxAll("dust_pop", [(cx + 0.5) * CELL_SIZE, 1, (cy + 0.5) * CELL_SIZE]);
  }

  // ───────────── Player health ─────────────
  damagePlayer(p: Player, dmg: number, fromX: number, fromZ: number, knock = 0, cause?: string) {
    if (p.state === "dead" || this.phase !== "run" || this.draft || this.shaftDraft) return;
    if (p.invulnUntilTick !== undefined && this.tick < p.invulnUntilTick) return;
    if (p.channel) cancelChannel(this, p, "Interrupted");
    if (p.state === "down") { this.killPlayer(p, cause); return; }
    p.hp -= dmg;
    if (dmg > 0) p.lastDamageTick = this.tick;
    p.stats.damageTaken += dmg;
    this.fx(p, "hurt", [p.x, 1, p.z], dmg, cause === "gas" || cause === "bleed" ? cause : undefined);
    // a survived hit cracks fragile loot (a lethal one is already paid for by the dropped crate)
    if (p.hp > 0 && dmg >= FRAGILE_MIN_DAMAGE) {
      const cracked = crackFragile(p.pack);
      if (cracked.length) this.notice(p, `Something cracked: ${cracked.map((id) => ITEMS[id]?.name ?? id).join(", ")}`);
    }
    if (knock > 0) {
      const dx = p.x - fromX, dz = p.z - fromZ;
      const l = Math.hypot(dx, dz) || 1;
      for (let i = 0; i < 4; i++) {
        [p.x, p.z] = this.pushOut(p.x + (dx / l) * (knock / 4), p.z + (dz / l) * (knock / 4));
      }
    }
    if (p.hp <= 0) {
      // enemies pass their own position; anything else names itself
      runStats.felled(p, cause ?? this.enemies?.enemies.find((e) => e.x === fromX && e.z === fromZ)?.archetype ?? "unknown", this.floor);
      this.grudge?.noteDowned(p, fromX, fromZ); this.downPlayer(p);
    }
  }

  private pushOut(x: number, z: number): [number, number] {
    // stepPlayer with zero movement runs collision resolution only.
    return stepPlayer(this.level, x, z, { move: [0, 0], yaw: 0, sprint: false, crouch: false }, 0, 1, this.blockFn);
  }

  private downPlayer(p: Player) {
    // Solo rule: only connected, non-dead players count (a duo with one disconnected/dead is still deliberate).
    const activeCount = [...this.players.values()].filter((q) => q.connected && q.state !== "dead").length;
    const scarsBefore = p.lastStandScars ?? 0;
    if (!this.mutatorFlags?.noRevives && canTriggerSoloSecondWind({
      isSolo: activeCount === 1,
      usedThisFloor: p.secondWindUsedFloor === this.floor,
      wasAlive: p.state === "alive",
      hpAfterHit: p.hp,
      scars: scarsBefore,
      paused: this.pause.on,
    })) {
      const dropFrac = lastStandLootDropFrac(scarsBefore);
      const droppedVal = dropLootFracCrate(this, p, dropFrac);
      const nextScars = Math.min(LAST_STAND_MAX_SCARS, scarsBefore + 1);
      p.secondWindUsedFloor = this.floor;
      p.lastStandScars = nextScars;
      const scarredMax = Math.max(25, Math.round((maxHpFor(p) + this.tuning.playerHp) * lastStandMaxHpMult(nextScars)));
      p.maxHp = Math.max(1, Math.round(scarredMax * (this.mutatorFlags?.startHpMult ?? 1)));
      p.hp = Math.max(1, Math.round(p.maxHp * SOLO_SECOND_WIND_HP_FRAC));
      p.lucidity = Math.max(p.lucidity, SOLO_SECOND_WIND_LUCIDITY_MIN);
      p.lamp = Math.min(p.lamp, LAST_STAND_LAMP_CAP);
      p.bleedDotMs = 0;
      p.status = [];
      p.invulnUntilTick = this.tick + Math.ceil((SOLO_SECOND_WIND_INVULN_S * 1000) / TICK_MS);
      this.emitNoise(p.x, p.z, LAST_STAND_NOISE_RADIUS_M, p.id, "last_stand");
      this.fx(p, "revive", [p.x, 1, p.z], p.hp, "last_stand");
      this.fxAll("heard", [p.x, 0.5, p.z], LAST_STAND_NOISE_RADIUS_M, "last_stand");
      this.fx(p, "shock_tick", [p.x, 1, p.z], 1, "last_stand_lamp");
      this.notice(p, LAST_STAND_LINE);
      const lootCost = droppedVal > 0 ? `-$${droppedVal} dropped` : "loot spared";
      this.notice(p, `LAST STAND: ${lootCost}, ${lastStandLabel(nextScars)}`);
      return;
    }
    p.hp = 0; p.state = "down"; p.bleedMs = BLEED_OUT_MS; p.channel = null; p.pillsMs = 0; p.bleedDotMs = 0;
    p.stats.downs++;
    p.inputQueue = [];
    this.fxAll("down", [p.x, 0.5, p.z]);
    if (this.players.size > 1) this.broadcastNotice(`${p.name} is down!`); // alone, this would name you as a second miner
  }

  killPlayer(p: Player, cause = "the shaft") {
    if (p.state === "dead") return;
    p.state = "dead"; p.hp = 0; p.bleedMs = 0; p.channel = null; p.inputQueue = [];
    p.stats.deaths++;
    const topItem = p.pack[0]?.itemId;
    const val = carriedValue(p);
    leaveMark(p, this.floor, "died", this.grudge?.killerOf(p));
    this.grudge?.noteDeath(p);
    accounts().recordEcho(p, {
      id: randomUUID(), name: p.name, floor: this.floor, cause,
      ts: Date.now(), ...(topItem ? { topItem } : {}), value: this.grudge?.holdsLootOf(p) ? 0 : val, // the killer has it: no echo crate too
    });
    dropCrate(this, p);
    checkpointOne(this, p); // saved at once: a restart before the next floor must not hand the dropped pack back
    this.fxAll("down", [p.x, 0.5, p.z], 1);
    this.broadcastNotice(`${p.name} has died.`);
  }

  reviveDowned(target: Player, hp: number, by: Player | null) {
    if (target.state !== "down" || this.mutatorFlags.noRevives) return;
    target.state = "alive"; target.hp = Math.max(1, hp); target.bleedMs = 0;
    this.grudge?.revived(target);
    target.lucidity = Math.max(target.lucidity, 30);
    this.fxAll("revive", [target.x, 1, target.z], hp);
    if (by) {
      by.stats.revives++;
      const rw = reviveReward(this.saluteState, by.id, target.id, this.pause.gameNow());
      if (rw && by !== target) { this.lucidity.restore(by, rw.lucidity); by.banked += rw.cash; this.notice(by, `You pulled ${target.name} back. +${rw.cash} banked, steadier.`); this.fx(by, "flash", [by.x, 1.5, by.z], 0, "salute"); }
    }
    if (by) this.broadcastNotice(`${by.name} stabilised ${target.name}.`);
  }

  // ───────────── Interaction / elevator ─────────────
  private exitRoom(): Room { return this.level.rooms.find((r) => r.kind === "exit")!; }
  inExit(p: Player): boolean {
    const r = this.exitRoom();
    const [cx, cy] = worldToCell(p.x, p.z);
    return cx >= r.x && cx < r.x + r.w && cy >= r.y && cy < r.y + r.h;
  }

  private findInteract(p: Player, dir?: [number, number, number]):
    | { kind: "item"; item: WorldItem } | { kind: "revive"; target: Player } | { kind: "clasp"; target: Player } | { kind: "feature"; feat: FeatureInteract } | { kind: "exit" } | null {
    // a downed teammate beats the stall prompt (a hunter walking into the trader's room must not make a revive impossible)
    if (!this.mutatorFlags.noRevives) {
      for (const o of this.players.values()) if (o !== p && o.state === "down" && Math.hypot(o.x - p.x, o.z - p.z) < 2.4) return { kind: "revive", target: o };
    }
    const atStall = this.midrun.interactFor(p, 2.0); // standing at the trader / bench / altar outranks loose pickups
    if (atStall) return { kind: "feature", feat: atStall };
    let best: WorldItem | null = null, bs = Infinity;
    const fx = dir ? dir[0] : -Math.sin(p.yaw), fz = dir ? dir[2] : -Math.cos(p.yaw);
    const fl = Math.hypot(fx, fz) || 1;
    for (const it of this.items.values()) {
      if (it.kind === "flare" || pickupLocked(this, p, it) || (it.kind === "note" && this.midrun.hasRead(p, it))) continue;
      const dx = it.x - p.x, dz = it.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > PICKUP_RANGE) continue;
      const align = d > 0.01 ? (dx * fx + dz * fz) / (d * fl) : 1;
      const score = d - 0.7 * align;
      if (score < bs) { bs = score; best = it; }
    }
    for (const it of this.split.fakeItemsFor(p)) {
      const dx = it.x - p.x, dz = it.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > PICKUP_RANGE) continue;
      const align = d > 0.01 ? (dx * fx + dz * fz) / (d * fl) : 1;
      const score = d - 0.7 * align;
      if (score < bs) { bs = score; best = it; }
    }
    if (best) return { kind: "item", item: best };
    if (!this.mutatorFlags.noRevives) {
      for (const o of this.players.values()) {
        if (o !== p && o.state === "down" && Math.hypot(o.x - p.x, o.z - p.z) < 2.4) return { kind: "revive", target: o };
      }
    }
    const feat = this.midrun.interactFor(p) ?? this.world.interactFor(p); // P17: trader / bench / altar prompts first
    if (feat) return { kind: "feature", feat };
    if (this.activeEventRoom && !this.activeEventRoom.resolved && Math.hypot(p.x - this.activeEventRoom.x, p.z - this.activeEventRoom.z) <= 3.0) {
      const er = this.activeEventRoom;
      const c0 = er.def.choices[0], c1 = er.def.choices[1];
      const useAlt = p.crouch;
      return {
        kind: "feature",
        feat: {
          prompt: `${er.def.title}: ${useAlt ? c1.label : c0.label} (crouch for "${c1.label}")`,
          run: () => { this.resolveActiveEventRoom(p, useAlt ? 1 : 0); },
        },
      };
    }
    // the exit/elevator panel outranks a handshake: a squad gathers in the exit room, and the descend key must not be eaten by "Clasp hands"
    if (this.inExit(p)) return { kind: "exit" };
    for (const o of this.players.values()) {
      if (o !== p && o.state === "alive" && Math.hypot(o.x - p.x, o.z - p.z) < 1.8 && this.claspReady(p, o)) return { kind: "clasp", target: o };
    }
    return null;
  }

  /** Prompt for a breakable blocker (barricade, rubble, cracked wall) the player is standing next to; "" when none is close. */
  private blockerHint(p: Player): string {
    const near = (cx: number, cy: number) => {
      const minX = cx * CELL_SIZE, minZ = cy * CELL_SIZE;
      return Math.hypot(Math.max(minX, Math.min(p.x, minX + CELL_SIZE)) - p.x, Math.max(minZ, Math.min(p.z, minZ + CELL_SIZE)) - p.z) < 2.4;
    };
    let what = "";
    for (const b of this.barricades.values()) if (near(b.cx, b.cy)) { what = "Barricade"; break; }
    if (!what) what = this.world.blockerNear(near);
    if (!what) return "";
    const has = p.hotbar.some((s) => (s.itemId === "pickaxe" || s.itemId === "sledgehammer") && s.count > 0);
    return has ? `${what}: Break (pickaxe)` : `${what}: needs a pickaxe`;
  }

  private promptFor(p: Player): string {
    if (p.state !== "alive") return "";
    if (p.channel) return p.channel.kind === "medkit" ? "Applying med kit..." : p.channel.kind === "charge" ? "Winding up..." : "Stabilising...";
    const t = this.findInteract(p);
    if (!t) return this.blockerHint(p);
    if (t.kind === "item") return promptForItem(t.item, this.players.size === 1 ? p.name : undefined);
    if (t.kind === "revive") return `Revive ${t.target.name}`;
    if (t.kind === "clasp") return `Clasp hands with ${t.target.name}`;
    if (t.kind === "feature") return t.feat.prompt;
    if (hasFreightElevator(this.floor)) {
      if (this.elevatorOpen) return "Use the Freight Elevator panel";
      if (!this.world.powered) return `Elevator dead: ${this.world.lockedReason()}`;
      if (this.tick < this.world.powerReadyTick) return "Elevator power surging...";
      return "Power the Freight Elevator";
    }
    if (!this.world.powered) return `Exit LOCKED: ${this.world.lockedReason()}`;
    return `Descend to floor ${this.floor + 1}`;
  }

  private handleInteract(p: Player) {
    if (p.channel) return;
    const t = this.findInteract(p);
    if (!t) return;
    if (t.kind === "item") {
      if (this.split.tryOpenFake(p, t.item)) return;
      tryPickup(this, p, t.item);
      return;
    }
    if (t.kind === "revive") {
      if (!startHandRevive(this, p, t.target)) return;
      this.notice(p, `Stabilising ${t.target.name}...`);
      return;
    }
    if (t.kind === "feature") { t.feat.run(); return; }
    if (t.kind === "clasp") { this.clasp(p, t.target); return; }
    if (hasFreightElevator(this.floor)) {
      if (!this.elevatorOpen) {
        if (!this.world.powered) { this.notice(p, `No power: ${this.world.lockedReason()}.`); return; }
        if (this.tick < this.world.powerReadyTick) { this.notice(p, "The power is still surging. Hold on."); return; }
        this.elevatorOpen = true;
        this.fxAll("flash", [p.x, 1.5, p.z], 0, "elevator_power");
        this.broadcastNotice("Elevator powered.");
      }
      this.elevatorDirty = true;
    } else {
      if (!this.world.powered) { this.notice(p, `Exit LOCKED: ${this.world.lockedReason()}.`); return; }
      this.requestLeave(p, "descend", () => this.advance());
    }
  }

  /**
   * Descend / push / extract drags the WHOLE squad (also teammates away from the exit or downed). With teammates still in the run the first
   * press only arms a warning window (everyone is told who, what and who is not aboard); a second press by the same player (after a short
   * debounce) or by another miner standing in the exit confirms. A solo miner is never asked.
   */
  private requestLeave(p: Player, kind: "push" | "extract" | "descend", go: () => void) {
    const others = [...this.players.values()].filter((q) => q !== p && q.state !== "dead");
    if (others.length === 0) { go(); return; }
    const r = this.leaveReq;
    if (r && r.kind === kind && r.byId === p.id && this.tick < r.armedTick + LEAVE_DEBOUNCE_TICKS) return; // double-tap of the arming press
    if (r && r.kind === kind && this.tick < r.untilTick) {
      this.leaveReq = null;
      this.broadcast({ t: "leave_pending", kind, by: p.name, byId: p.id, ms: 0, away: [] });
      go();
      return;
    }
    this.leaveReq = { kind, byId: p.id, armedTick: this.tick, untilTick: this.tick + Math.ceil(LEAVE_CONFIRM_MS / TICK_MS) };
    const away = others.filter((q) => !this.inExit(q) || q.state !== "alive").map((q) => q.name);
    const hasPhantom = this.enemies.enemies.some((e) => (e.archetype === "mimic" || e.archetype === "hollow_miner") && e.scope === "shared" && !e.removed && e.hp > 0);
    const rcPlayers = [...this.players.values()].map((q) => ({ id: q.id, name: q.name, alive: q.state !== "dead" }));
    const rc = buildRollCall(rcPlayers, hasPhantom, (this.floor * 7919) ^ this.tick);
    this.broadcast({
      t: "leave_pending", kind, by: p.name, byId: p.id, ms: LEAVE_CONFIRM_MS, away,
      rollCall: { expected: rc.expectedCount, counted: rc.countedCount, hasPhantom },
    });
  }

  private clearLeaveReq() {
    if (!this.leaveReq) return;
    this.leaveReq = null;
    this.broadcast({ t: "leave_pending", kind: "push", by: "", byId: "", ms: 0, away: [] });
  }

  private handleElevator(p: Player, choice: "bank" | "push" | "extract" | "recall", _targetId?: string) {
    if (this.phase !== "run" || p.state !== "alive") return;
    if (choice === "recall") { this.notice(p, "Recall is not available yet"); return; }
    if (!hasFreightElevator(this.floor) || !this.elevatorOpen || !this.inExit(p)) return;
    const mult = pushMultiplier(this.floor);
    if (choice === "bank") {
      let any = false;
      for (const q of this.players.values()) {
        if (q.state !== "alive" || !this.inExit(q) || !packHasLoot(q.pack)) continue;
        const v = bankCarried(q, mult);
        any = true;
        this.fx(q, "banked", [q.x, 1, q.z], v, `+${v} banked`);
      }
      if (!any) this.notice(p, "Nothing to bank");
      this.elevatorDirty = true;
      checkpointAll(this);
    } else if (choice === "push") {
      if (isFinalFloor(this.floor, this.mode)) { this.notice(p, "The mine ends here. Extract."); return; }
      this.requestLeave(p, "push", () => { checkpointAll(this); this.advance(); });
    } else {
      this.requestLeave(p, "extract", () => this.endRun("extract"));
    }
  }

  private sendElevatorStates() {
    if (!hasFreightElevator(this.floor)) return;
    const periodic = this.tick % 10 === 0;
    const mult = pushMultiplier(this.floor);
    for (const p of this.players.values()) {
      const inside = p.state === "alive" && this.inExit(p);
      if (inside && (this.elevatorDirty || periodic || !p.inElevator)) {
        this.send(p, { t: "elevator_state", open: this.elevatorOpen, floor: this.floor, banked: p.banked, carried: carriedValue(p), multiplier: mult });
      } else if (!inside && p.inElevator) {
        this.send(p, { t: "elevator_state", open: false, floor: this.floor, banked: p.banked, carried: carriedValue(p), multiplier: mult });
      }
      p.inElevator = inside;
    }
    this.elevatorDirty = false;
  }

  // ───────────── Simulation ─────────────
  /** Real-time upkeep that must run even while the world is frozen: reconnect grace, idle sockets, empty room, host hand-over. False = the room is gone. */
  private housekeep(now: number): boolean {
    for (const p of [...this.players.values()]) {
      if (!p.connected && now - p.disconnectedAt > RECONNECT_GRACE_MS) this.removePlayer(p);
      else if (p.connected && now - p.lastMsgAt > 75_000) { try { p.ws?.terminate(); } catch { /* ignore */ } }
    }
    if (this.players.size === 0) {
      if (!this.disposed) { this.dispose(); this.onEmpty?.(); }
      return false;
    }
    if (this.hostId === "" || !this.players.has(this.hostId)) { this.reassignHost(); this.broadcastLobby(); }
    return true;
  }

  private step() {
    this.tick++;
    const drainLamp = this.phase === "run" && !this.draft && !this.shaftDraft;
    for (const q of this.players.values()) {
      q.noiseNow *= 0.9; if (q.noiseNow < 0.05) q.noiseNow = 0;
      if (drainLamp && q.headlamp && q.state === "alive" && this.tick >= q.groundedUntilTick) q.lamp = Math.max(0, q.lamp - TICK_MS / (7 * 60_000)); // Grounded (Truth Dividend): the lamp holds its charge
    }
    if (!this.housekeep(Date.now())) return;
    if (this.phase !== "run") return;

    // The card / shaft vote covers the screen: the floor being left is frozen until it resolves (nobody can fight back).
    const voting = !!(this.draft || this.shaftDraft);
    for (const p of this.players.values()) {
      this.processInputs(p);
      if (voting) continue;
      runQueuedAction(this, p);
      updateStatus(this, p, TICK_S);
      this.updateVitals(p);
    }

    this.zones = this.zones.filter((z) => z.expiresTick > this.tick);
    this.noises = this.noises.filter((n) => this.tick - n.tick <= 40);

    if (this.leaveReq && this.tick >= this.leaveReq.untilTick) this.clearLeaveReq();
    if (this.draft && this.tick >= this.draft.deadlineTick) this.resolveDraft();
    if (this.shaftDraft && this.tick >= this.shaftDraft.deadlineTick) this.resolveShaft();
    if (!this.draft && !this.shaftDraft) {
      // P2 closing clock: from floor 6 the mine settles faster around the greediest miner (up to +50% drain)
      let greedLevel = 0;
      if (this.floor >= 6) for (const q of this.players.values()) if (q.state === "alive") greedLevel = Math.max(greedLevel, greedFor(carriedValue(q), this.floor).level);
      this.collapseMsLeft = Math.max(0, this.collapseMsLeft - TICK_MS * (1 + 0.5 * greedLevel));
      if (greedLevel >= 0.5 && !this.greedWarned) { this.greedWarned = true; this.broadcastNotice("Your haul is bringing the mine down faster."); }
    }
    if (!this.draft && !this.shaftDraft) {
      if (this.collapseMsLeft <= 0 && !this.enemies.hasForeman) this.enemies.spawnForeman(this);
      this.world.update();
      updateNewWeapons(this);
      this.director.update();
      tickMutators(this, TICK_S);
      this.enemies.update(this, TICK_S);
      settleStrikes(this);
      recordTrails(this);
      this.setPiece.update(TICK_S);
      this.occupant.update(TICK_S);
      this.midrun.update(TICK_S);
      sampleEvolution(this, TICK_S);
      this.lucidity.update(TICK_S);
      this.split.update();
      this.companion.update();
      this.meta.update();
    }
    if (this.world.dirty) { this.world.dirty = false; this.sendFloorState(); }

    this.sendElevatorStates();

    // Wipe: everyone dead or down.
    let anyAlive = false;
    for (const p of this.players.values()) if (p.state === "alive") { anyAlive = true; break; }
    if (!anyAlive) { this.endRun("wipe"); return; }

    for (const p of this.players.values()) {
      p.prompt = this.promptFor(p);
      if (p.connected) this.send(p, this.buildSnapshot(p));
    }
  }

  private processInputs(p: Player) {
    // the bank covers a short burst of late inputs; collision still applies to every step
    p.moveBudget = Math.min(MOVE_BANK_S, p.moveBudget + TICK_S * 1.3);
    let processed = false, moved = false;
    const greed = greedFor(carriedValue(p), this.floor);
    const mult = (this.tick < (p.pinnedUntilTick ?? 0) ? 0 : 1) * (p.channel ? 0.35 : 1) * (this.tick < p.slowUntilTick ? 1 - p.slowK : 1) * greed.speedMult; // slow: server-only (Occupant jolt); the client reconciles
    const heavy = carriesVerb(p.pack, "heavy") ? HEAVY_SPRINT_COST : 1, loud = carriesVerb(p.pack, "loud") ? LOUD_SPRINT_NOISE : 1;
    while (p.inputQueue.length) {
      const inp = p.inputQueue.shift()!;
      processed = true;
      p.ackSeq = inp.seq;
      p.yaw = inp.yaw; p.pitch = inp.pitch; p.lampLow = inp.lampLow === true;
      p.headlamp = inp.headlamp && this.tick >= p.snuffUntilTick; // Lamp Eater: a snuffed lamp stays out
      if (p.state !== "alive") continue;
      p.crouch = inp.crouch;
      const dt = Math.min(inp.dt, p.moveBudget);
      if (dt <= 0) continue;
      p.moveBudget -= dt;
      const wantsMove = Math.hypot(inp.move[0], inp.move[1]) > 0.1;
      const sprint = inp.sprint && !inp.crouch && wantsMove && !p.exhausted && p.stamina > 0;
      p.sprint = sprint;
      if (sprint) {
        p.stamina = Math.max(0, p.stamina - 22 * dt * sprintCostMult(p) * heavy);
        p.staminaDelayMs = 700;
        if (p.stamina <= 0) p.exhausted = true;
      } else this.regenStamina(p, dt);
      const [nx, nz] = stepPlayer(this.level, p.x, p.z, { move: inp.move, yaw: inp.yaw, sprint, crouch: inp.crouch }, dt, mult, this.blockFn);
      if (Math.hypot(nx - p.x, nz - p.z) > 1e-4) {
        moved = true;
        p.stepNoiseMs += dt * 1000;
        if (!inp.crouch && p.stepNoiseMs >= 450) {
          p.stepNoiseMs = 0;
          let r = sprint ? 9 * loud : 3.5;
          r *= 1 - 0.18 * (p.upgrades.boots ?? 0);
          if (p.character.trait === "quiet_step") r *= 0.6;
          r *= this.world.noiseMultAt(nx, nz) * greed.noiseMult;
          this.emitNoise(nx, nz, r, p.id, sprint ? "sprint" : "step");
        }
      }
      p.x = nx; p.z = nz;
    }
    if (!processed && p.state === "alive") this.regenStamina(p, TICK_S);
    p.moving = moved;
  }

  private regenStamina(p: Player, dt: number) {
    const grounded = this.tick < p.groundedUntilTick; // Truth Dividend: no regen delay and triple regen while Grounded
    if (grounded) p.staminaDelayMs = 0;
    if (p.staminaDelayMs > 0) { p.staminaDelayMs -= dt * 1000; return; }
    p.stamina = Math.min(100, p.stamina + 15 * dt * staminaRegenMult(p) * (grounded ? TRUTH.regenMult : 1));
    if (p.exhausted && p.stamina >= 25) p.exhausted = false;
  }

  /** Bleed-out, lucidity drains/recovery. */
  private updateVitals(p: Player) {
    if (p.state === "down") {
      p.bleedMs -= TICK_MS;
      if (p.bleedMs <= 0) this.killPlayer(p);
      return;
    }
    if (p.state !== "alive") return;
    // Lucidity drain/recovery, hallucinations and lies run in systems/lucidity.ts (after enemy updates).
  }

  // ───────────── Snapshots (per-viewer) ─────────────
  /**
   * Hook for the split-reality stage: entities visible to this viewer. Must never include another player's
   * private entities. Currently returns the shared set.
   */
  protected buildEntitiesFor(viewer: Player): SnapshotEntity[] {
    return this.split.entitiesFor(viewer);
  }

  /** Hook for the split-reality stage: world items (loot, tools, crates, barricades, flares) this viewer sees. */
  protected buildItemsFor(viewer: Player): ItemView[] {
    const out: ItemView[] = [];
    const near = (x: number, z: number) => Math.abs(x - viewer.x) < ITEM_VIEW_RANGE && Math.abs(z - viewer.z) < ITEM_VIEW_RANGE;
    for (const it of this.items.values()) {
      if (!near(it.x, it.z)) continue;
      out.push({
        id: it.id, itemId: it.itemId, kind: it.kind === "flare" ? "flare" : it.kind,
        pos: [round2(it.x), round2(it.y), round2(it.z)], value: it.value, ...(it.count !== undefined && it.count > 1 && (it.kind === "loot" || it.kind === "tool") ? { n: it.count } : {}),
      });
    }
    for (const b of this.barricades.values()) {
      const x = (b.cx + 0.5) * CELL_SIZE, z = (b.cy + 0.5) * CELL_SIZE;
      if (near(x, z)) out.push({ id: b.id, itemId: "barricade", kind: "barricade", pos: [x, 0, z] });
    }
    for (const z of this.zones) {
      if (near(z.x, z.z)) out.push({ id: z.id, itemId: z.kind === "road_flare" ? "road_flare" : "flare_gun", kind: "flare", pos: [round2(z.x), 0.2, round2(z.z)], value: Math.max(0, z.expiresTick - this.tick) });
    }
    for (const v of this.world.views(viewer, near)) out.push(v);
    for (const v of this.midrun.views(viewer, near)) out.push(v); // P17 stalls (public: the trader shop is shared)
    for (const v of this.split.itemsFor(viewer)) out.push(v);
    return out;
  }

  private slots(list: InventorySlot[], len?: number): InventorySlot[] {
    const out = list.map((s) => ({ itemId: s.itemId, count: s.count }));
    while (len !== undefined && out.length < len) out.push(EMPTY_SLOT());
    return out;
  }

  private buildSnapshot(p: Player): SnapshotMsg {
    const self: SnapshotMsg["self"] = {
      hp: Math.round(p.hp), maxHp: p.maxHp, stamina: Math.round(p.stamina), lucidity: round2(p.lucidity),
      pos: [round2(p.x), 0, round2(p.z)], state: p.state, sel: p.sel,
      hotbar: this.slots(p.hotbar, p.hotbar.length).map((s) => { const cd = s.itemId ? modStats(p, s.itemId).cooldown : 1; return cd === 1 ? s : { ...s, cd }; }), pack: this.slots(p.pack), packCap: packCapFor(p, this.mutatorFlags.packCapDelta),
      carried: carriedValue(p), banked: p.banked,
    };
    if (p.state === "down") self.bleedMs = Math.round(p.bleedMs);
    if (p.prompt) self.prompt = p.prompt;
    if (p.blurMs > 0) self.blurMs = Math.round(p.blurMs);
    if (p.status.length) self.status = p.status;
    self.noise = round2(Math.min(1, p.noiseNow / 14)); self.lamp = round2(p.lamp);
    if (p.lampDim > 0.02) self.lampDim = round2(p.lampDim);
    if (this.tick < p.snuffUntilTick) self.lampOut = 1;
    if (this.tick < (p.pinnedUntilTick ?? 0)) self.pinned = 1;
    if (this.tick < (p.exposedUntilTick ?? 0) && (p.exposure ?? 0) > 0) self.exposure = round2(p.exposure!);
    if (edgeStatusForLucidity(p.lucidity) === "edge") self.edge = "edge";
    const others: SnapshotMsg["players"] = [];
    for (const o of this.players.values()) {
      if (o === p) continue;
      const pl: SnapshotMsg["players"][number] = { id: o.id, pos: [round2(o.x), 0, round2(o.z)], yaw: round2(o.yaw), pitch: round2(o.pitch), headlamp: o.headlamp, crouch: o.crouch, state: o.state };
      const held = o.hotbar[o.sel]?.itemId;
      if (held) pl.held = held;
      const dist = this.lucidity.distortionFor(p, o);
      if (dist !== undefined) pl.distortion = dist;
      if (this.claspRing.handprint(p.id, o.id, this.pause.gameNow())) pl.hand = 1; // A8: only the two who clasped see the handprint
      others.push(pl);
    }
    const snap: SnapshotMsg = {
      t: "snapshot", tick: this.tick, ackSeq: p.ackSeq,
      collapse: round2(this.collapseTotalMs > 0 ? this.collapseMsLeft / this.collapseTotalMs : 0),
      self, players: others, entities: this.buildEntitiesFor(p), ...p.itemEnc.encode(this.tick, this.buildItemsFor(p), FULL_ITEMS),
    };
    const hud = this.lucidity.hudOverrideFor(p);
    if (hud) snap.hudOverride = hud;
    const gf = this.split.ghostFeaturesFor(p);
    if (gf.length) snap.ghostFeatures = gf;
    return snap;
  }
}
