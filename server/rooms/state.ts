import type { WebSocket } from "ws";
import { emptyMeta, type AccountMeta } from "../accounts/store";
import {
  BASE_PACK, HOTBAR_SLOTS, ITEMS, UPGRADES, MAX_LUCIDITY, ItemDeltaEncoder, emptyRunStats, packValue, slotValue as sharedSlotValue, type InvState,
  type CharacterConfig, type EnemyId, type InventorySlot, type RunMode, type RunStats, type ScarePref, type ServerMsg, type StatusTag,
} from "@stratum/shared";

export type PlayerState = "alive" | "down" | "dead";
export type SnapshotMsg = Extract<ServerMsg, { t: "snapshot" }>;
export type SnapshotEntity = SnapshotMsg["entities"][number];
export type SnapshotPlayer = SnapshotMsg["players"][number];

export const EMPTY_SLOT = (): InventorySlot => ({ itemId: "", count: 0 });

export interface QueuedInput {
  seq: number; dt: number; move: [number, number]; yaw: number; pitch: number;
  headlamp: boolean; crouch: boolean; sprint: boolean; lampLow?: boolean;
}

export interface Channel {
  kind: "medkit" | "revive" | "charge";
  targetId: string; // player id (self id for self-heal)
  totalMs: number;
  remainingMs: number;
  itemSlot: number; // hotbar slot to consume for medkit (-1 none)
}

/** Server-side world item (loot, tool pickup, dead-player crate, flare). */
export interface WorldItem {
  id: string;
  itemId: string;
  kind: "loot" | "tool" | "crate" | "flare" | "key" | "fuse" | "note";
  x: number; y: number; z: number;
  value?: number;
  count?: number; // tool stack / ammo count
  contents?: InventorySlot[]; // crate
  ownerHint?: string;
  /** Overrides the interaction prompt (private fake exits). */
  label?: string;
  /** Memorial echo crate: the dead miner's player id and echo record id (claimed on recovery). */
  echoOf?: { playerId: string; echoId: string };
  /** Player-dropped item: the dropper can't re-grab it until `noPickupUntil` (tick). Everyone else can at once. */
  droppedBy?: string;
  noPickupUntil?: number;
}

export interface Barricade {
  id: string;
  cx: number; cy: number;
  hp: number;
  roomIndex: number;
}

export interface LightZone {
  id: string;
  x: number; z: number;
  radius: number;
  calmPerSec: number;
  expiresTick: number;
  kind: "road_flare" | "flare_shot";
}

export interface NoiseEvent {
  x: number; z: number;
  radius: number;
  tick: number;
  sourceId: string; // player id, or "" for environment
  kind: string;
}

/**
 * Per-player play-style accumulators sampled at 4 Hz by server/systems/adaptation.ts (squad memory). Zeroed every run.
 * `totalMs` is the sampled alive time so ratios are lamp/total, hide/total, ...
 */
export interface StyleAccum { totalMs: number; lampOnMs: number; hideMs: number; loudSum: number; loudN: number; isoMs: number; flares: number }
export const emptyStyleAccum = (): StyleAccum => ({ totalMs: 0, lampOnMs: 0, hideMs: 0, loudSum: 0, loudN: 0, isoMs: 0, flares: 0 });

export interface Player {
  id: string;
  name: string;
  character: CharacterConfig;
  token: string;
  ws: WebSocket | null;
  connected: boolean;
  disconnectedAt: number; // ms epoch
  upgrades: Record<string, number>;
  /** Account id ("" = guest). `meta` is the account's persistent meta (or a throwaway guest profile); server-owned. */
  accountId: string;
  /** guest whose wallet is saved under their browser id */
  guestSaved?: boolean;
  meta: AccountMeta;

  x: number; z: number; yaw: number; pitch: number;
  hp: number; maxHp: number;
  stamina: number; staminaDelayMs: number; exhausted: boolean;
  /** 0..100. Field exposed for later systems (split reality). */
  lucidity: number;
  state: PlayerState;
  bleedMs: number;

  hotbar: InventorySlot[];
  sel: number;
  pack: InventorySlot[];
  /** Depth C3: workbench mod per weapon itemId, this run */
  mods: Record<string, import("@stratum/shared").ModId>;
  banked: number;

  headlamp: boolean; crouch: boolean; sprint: boolean; moving: boolean;
  /** light model v1: lamp on LOW */ lampLow: boolean;
  /** Lamp Eater: 0..1 light being eaten, and the tick until which the lamp is snuffed out */ lampDim: number; snuffUntilTick: number;
  /** The Weight: cannot walk while tick < pinnedUntilTick. Shadowcaster: beam wash-out 0..1, valid while tick < exposedUntilTick. */
  pinnedUntilTick?: number; exposure?: number; exposedUntilTick?: number;
  ackSeq: number; lastQueuedSeq: number;
  inputQueue: QueuedInput[];
  moveBudget: number;

  nextActionTick: number;
  /** ticks this client's picture runs behind the server (smoothed; 0 until it says). Only ever used within the caps in systems/lag.ts */
  viewLag: number;
  /** a swing that arrived a beat before the cooldown ended (network jitter): performed when it does (systems/combat.ts) */
  queuedAction: { slot: number; itemId: string; msg: { kind: import("@stratum/shared").ActionKind; slot: number; dir: [number, number, number] } } | null;
  nextDropTick: number;
  channel: Channel | null;
  pillsMs: number;
  blurMs: number;
  watchUntilTick: number;
  /** Remaining bleed damage-over-time (spiral hound bite), ms. */
  bleedDotMs: number;
  bleedAcc: number;
  stepNoiseMs: number;
  inElevator: boolean;
  prompt: string;
  lastMsgAt: number;
  /** per-viewer item delta encoder (server side of the item sync) */
  itemEnc: ItemDeltaEncoder;
  /** run stats for this miner (emitted in run_end) and the one-shot sets that keep events from repeating */
  stats: RunStats;
  achieved: Set<string>;
  seenArch: Set<EnemyId>;
  killedArch: Set<EnemyId>;
  /** headlamp overcharge (spare battery), ms */
  lampMs: number;
  /** transient environment flags, refreshed every tick by FloorState.update */
  inGas: boolean; inFlood: boolean; inWard: boolean; inSmoke: boolean; status: StatusTag[];
  gasAcc: number;
  /** current noise radius this tick (A's combat.noteNoise writes it), decays; drives snapshot self.noise */
  noiseNow: number;
  /** epoch ms until which this player is a clasp-verified mate (mimics can't imitate them) */
  verifiedUntil: number;
  /** Truth Dividend: tick until which this player is Grounded (stamina regen boosted, lamp holds charge) */
  groundedUntilTick: number;
  /** headlamp battery 0..1 */
  lamp: number;
  /** client hint from the join message: first run */
  newbie: boolean;
  /** completed runs the client says this browser has (guests only; shared/rollout.ts) */
  careerRuns?: number;
  // ── enemies / depth batch (P0 contract; owning packages read and write these, never add Player fields themselves) ──
  /** scare setting from `prefs` / join (0 full, 1 soft, 2 off); persists across runs of this connection */
  scarePref: ScarePref;
  /** Occupant jolts this player took this run, and the tick of the last one (cooldowns) */
  joltsSeen: number; lastJoltTick: number;
  /** play-style samples for the adaptation system */
  style: StyleAccum;
  /** movement slow (server only, consumed in processInputs): multiplier = 1 - slowK while tick < slowUntilTick */
  slowUntilTick: number; slowK: number;
  /** tick of the last HP damage taken (set by GameRoom.damagePlayer; Occupant / pacing quiet windows) */
  lastDamageTick: number;
  /** C1: brief post-Second-Wind invulnerability tick deadline (solo only). */
  invulnUntilTick?: number;
  /** C1: floor number where Solo Second-Wind was already spent (survives resume, re-arms on floor+1). */
  secondWindUsedFloor?: number;
  /** J: Last Stand Scars carried this run (0..2); cleared on new run/extract. */
  lastStandScars?: number;
  /** per-message-type rate limits (tick of the next accepted message) */
  nextPrefsTick: number; nextTradeTick: number; nextLoadoutTick: number;
}

export function sanitizeUpgrades(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of UPGRADES) {
    const v = raw && typeof raw === "object" ? (raw as Record<string, unknown>)[u.id] : 0;
    const n = typeof v === "number" && Number.isFinite(v) ? Math.floor(v) : 0;
    out[u.id] = Math.max(0, Math.min(u.costs.length, n));
  }
  return out;
}

export function maxHpFor(p: Pick<Player, "character">): number {
  return p.character.trait === "quiet_step" ? 90 : 100;
}

export function packCapFor(p: Pick<Player, "character" | "upgrades">, delta = 0): number {
  return Math.max(1, BASE_PACK + (p.upgrades.backpack ?? 0) * 2 + (p.upgrades.harness ?? 0) + (p.character.trait === "hauler" ? 2 : 0) + delta);
}

/** Upgrade-derived multipliers (all server-authoritative). */
export const lucidityDrainMult = (p: Pick<Player, "upgrades">): number => 1 - 0.08 * (p.upgrades.lucidity_res ?? 0);
export const sprintCostMult = (p: Pick<Player, "upgrades">): number => 1 - 0.12 * (p.upgrades.stamina ?? 0);
export const staminaRegenMult = (p: Pick<Player, "upgrades">): number => 1 + 0.1 * (p.upgrades.stamina ?? 0);
export const medHeal = (p: Pick<Player, "upgrades">): number => 55 + 8 * (p.upgrades.med_eff ?? 0);
export const medChannelMs = (p: Pick<Player, "upgrades">, base: number): number => base * (1 - 0.1 * (p.upgrades.med_eff ?? 0));
export const pingRange = (p: Pick<Player, "upgrades">): number => 40 + 15 * (p.upgrades.ping_range ?? 0);
export const scannerRange = (p: Pick<Player, "upgrades">): number => ((p.upgrades.ore_scanner ?? 0) > 0 ? 8 + 8 * (p.upgrades.ore_scanner ?? 0) : 0);

export function startingHotbar(p: Pick<Player, "upgrades">): InventorySlot[] {
  const bar: InventorySlot[] = [];
  for (let i = 0; i < HOTBAR_SLOTS; i++) bar.push(EMPTY_SLOT());
  bar[0] = { itemId: "pickaxe", count: 1 };
  const g = p.upgrades.grounding_kit ?? 0;
  if (g >= 1) bar[1] = { itemId: "rx_pills", count: 1 };
  if (g >= 2) bar[2] = { itemId: "road_flare", count: 1 };
  // Starting Kit upgrade: extras go into whatever hotbar room is left
  const k = p.upgrades.kit_slots ?? 0;
  const extras: Array<[string, number]> = [];
  if (k >= 1) extras.push(["med_kit", 1]);
  if (k >= 2) extras.push(["gas_mask", 45], ["noise_maker", 1]);
  if (k >= 3) extras.push(["chalk_ward", 2], ["battery", 1]);
  for (const [id, n] of extras) {
    const at = bar.findIndex((b) => !b.itemId);
    if (at >= 0) bar[at] = { itemId: id, count: n };
  }
  return bar;
}

/** Cash value of a whole pack slot (all units in it). See shared/inventory.ts for the stacking rules. */
export const slotValue = sharedSlotValue;

/** Working view of a player's inventory for the shared pure rules (shared/inventory.ts). Write it back with `applyInv`. */
export function invView(p: Pick<Player, "hotbar" | "pack" | "character" | "upgrades">, capDelta = 0): InvState { return { hotbar: p.hotbar, pack: p.pack, cap: packCapFor(p, capDelta) }; }
export function applyInv(p: Pick<Player, "hotbar" | "pack">, v: InvState): void { p.hotbar = v.hotbar; p.pack = v.pack; }

export function carriedValue(p: Pick<Player, "pack">): number {
  return packValue(p.pack);
}

export function resetPlayerForRun(p: Player): void {
  p.maxHp = maxHpFor(p);
  p.hp = p.maxHp;
  p.stamina = 100; p.staminaDelayMs = 0; p.exhausted = false;
  p.lucidity = MAX_LUCIDITY;
  p.state = "alive"; p.bleedMs = 0;
  p.hotbar = startingHotbar(p);
  p.sel = 0;
  p.pack = [];
  p.banked = 0;
  p.mods = {};
  p.channel = null; p.pillsMs = 0; p.blurMs = 0; p.watchUntilTick = 0; p.bleedDotMs = 0; p.bleedAcc = 0;
  p.inputQueue = []; p.moveBudget = 0.1; p.queuedAction = null;
  p.lastQueuedSeq = 0; p.ackSeq = 0; // the client builds a new Prediction for a new run, numbering inputs from 1 again
  p.inElevator = false; p.prompt = "";
  p.lampMs = 0; p.inGas = p.inFlood = p.inWard = p.inSmoke = false; p.status = []; p.gasAcc = 0;
  p.noiseNow = 0; p.verifiedUntil = 0; p.groundedUntilTick = 0; p.lamp = 1; p.lampDim = 0; p.snuffUntilTick = 0; p.pinnedUntilTick = 0; p.exposedUntilTick = 0; p.exposure = 0;
  p.seenArch = new Set(); p.killedArch = new Set(); p.achieved = new Set();
  p.joltsSeen = 0; p.lastJoltTick = -1e9; p.style = emptyStyleAccum(); p.slowUntilTick = 0; p.slowK = 0; p.lastDamageTick = -1e9; p.invulnUntilTick = 0; p.secondWindUsedFloor = 0; p.lastStandScars = 0;
}

export function beginRunStats(p: Player, mode: RunMode, dailyId?: string): void {
  p.stats = emptyRunStats(mode, dailyId);
  p.achieved.clear(); p.seenArch.clear(); p.killedArch.clear();
}

let playerCounter = 0;
export function createPlayer(init: {
  name: string; character: CharacterConfig; token: string; ws: WebSocket; upgrades: Record<string, number>;
}): Player {
  const p: Player = {
    id: `p${++playerCounter}${Math.random().toString(36).slice(2, 6)}`,
    name: init.name, character: init.character, token: init.token,
    ws: init.ws, connected: true, disconnectedAt: 0, upgrades: init.upgrades,
    accountId: "", meta: emptyMeta(),
    x: 0, z: 0, yaw: 0, pitch: 0, hp: 100, maxHp: 100,
    stamina: 100, staminaDelayMs: 0, exhausted: false,
    lucidity: MAX_LUCIDITY, state: "alive", bleedMs: 0,
    hotbar: [], sel: 0, pack: [], banked: 0, mods: {},
    headlamp: true, crouch: false, sprint: false, moving: false, lampLow: false, lampDim: 0, snuffUntilTick: 0,
    ackSeq: 0, lastQueuedSeq: 0, inputQueue: [], moveBudget: 0.1,
    nextActionTick: 0, viewLag: 0, queuedAction: null, nextDropTick: 0, channel: null, pillsMs: 0, blurMs: 0, watchUntilTick: 0, bleedDotMs: 0, bleedAcc: 0,
    stepNoiseMs: 0, inElevator: false, prompt: "", lastMsgAt: Date.now(),
    itemEnc: new ItemDeltaEncoder(), stats: emptyRunStats(), achieved: new Set(), seenArch: new Set(), killedArch: new Set(),
    lampMs: 0, inGas: false, inFlood: false, inWard: false, inSmoke: false, status: [], gasAcc: 0,
    noiseNow: 0, verifiedUntil: 0, groundedUntilTick: 0, lamp: 1, newbie: false,
    scarePref: 0, joltsSeen: 0, lastJoltTick: -1e9, style: emptyStyleAccum(), slowUntilTick: 0, slowK: 0, lastDamageTick: -1e9,
    nextPrefsTick: 0, nextTradeTick: 0, nextLoadoutTick: 0,
  };
  resetPlayerForRun(p);
  return p;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
