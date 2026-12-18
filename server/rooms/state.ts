import type { WebSocket } from "ws";
import { emptyMeta, type AccountMeta } from "../accounts/store";
import {
  BASE_PACK, HOTBAR_SLOTS, ITEMS, UPGRADES, MAX_LUCIDITY,
  type CharacterConfig, type InventorySlot, type ServerMsg,
} from "@stratum/shared";

export type PlayerState = "alive" | "down" | "dead";
export type SnapshotMsg = Extract<ServerMsg, { t: "snapshot" }>;
export type SnapshotEntity = SnapshotMsg["entities"][number];
export type SnapshotPlayer = SnapshotMsg["players"][number];

export const EMPTY_SLOT = (): InventorySlot => ({ itemId: "", count: 0 });

export interface QueuedInput {
  seq: number; dt: number; move: [number, number]; yaw: number; pitch: number;
  headlamp: boolean; crouch: boolean; sprint: boolean;
}

export interface Channel {
  kind: "medkit" | "revive";
  targetId: string; // player id (self id for self-heal)
  totalMs: number;
  remainingMs: number;
  itemSlot: number; // hotbar slot to consume for medkit (-1 none)
}

/** Server-side world item (loot, tool pickup, dead-player crate, flare). */
export interface WorldItem {
  id: string;
  itemId: string;
  kind: "loot" | "tool" | "crate" | "flare";
  x: number; y: number; z: number;
  value?: number;
  count?: number; // tool stack / ammo count
  contents?: InventorySlot[]; // crate
  ownerHint?: string;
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
  banked: number;

  headlamp: boolean; crouch: boolean; sprint: boolean; moving: boolean;
  ackSeq: number; lastQueuedSeq: number;
  inputQueue: QueuedInput[];
  moveBudget: number;

  nextActionTick: number;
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

export function packCapFor(p: Pick<Player, "character" | "upgrades">): number {
  return BASE_PACK + (p.upgrades.backpack ?? 0) * 2 + (p.character.trait === "hauler" ? 2 : 0);
}

export function startingHotbar(p: Pick<Player, "upgrades">): InventorySlot[] {
  const bar: InventorySlot[] = [];
  for (let i = 0; i < HOTBAR_SLOTS; i++) bar.push(EMPTY_SLOT());
  bar[0] = { itemId: "pickaxe", count: 1 };
  const g = p.upgrades.grounding_kit ?? 0;
  if (g >= 1) bar[1] = { itemId: "rx_pills", count: 1 };
  if (g >= 2) bar[2] = { itemId: "road_flare", count: 1 };
  return bar;
}

export function carriedValue(p: Pick<Player, "pack">): number {
  let v = 0;
  for (const s of p.pack) v += ITEMS[s.itemId]?.value ?? 0;
  return v;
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
  p.channel = null; p.pillsMs = 0; p.blurMs = 0; p.watchUntilTick = 0; p.bleedDotMs = 0; p.bleedAcc = 0;
  p.inputQueue = []; p.moveBudget = 0.1;
  p.inElevator = false; p.prompt = "";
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
    hotbar: [], sel: 0, pack: [], banked: 0,
    headlamp: true, crouch: false, sprint: false, moving: false,
    ackSeq: 0, lastQueuedSeq: 0, inputQueue: [], moveBudget: 0.1,
    nextActionTick: 0, channel: null, pillsMs: 0, blurMs: 0, watchUntilTick: 0, bleedDotMs: 0, bleedAcc: 0,
    stepNoiseMs: 0, inElevator: false, prompt: "", lastMsgAt: Date.now(),
  };
  resetPlayerForRun(p);
  return p;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
