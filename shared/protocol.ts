import type { CharacterConfig, EnemyId, InventorySlot, Vec3 } from "./types";
import type { RunMode } from "./constants";
import type { JournalData, ProfileData, RunStats } from "./achievements";

/** WS contract between client and server. Any change here MUST update server handlers and client/src/net/wsClient.ts. */
export type RealityScope = "shared" | "private";
export type RunPhase = "hub" | "run" | "ended";
export type ActionKind = "primary" | "secondary" | "interact" | "ping" | "reality_check" | "use";
export type FxKind =
  | "hit" | "hurt" | "shatter" | "static_shriek" | "flash" | "pickup" | "down" | "revive"
  | "gunshot" | "swing" | "flare_burst" | "break_barricade" | "banked" | "foreman_roar" | "dust_pop" | "drop"
  // fun & fear batch (additive): 1.5s blackout, "that noise was heard", chalk note, minor shock, glimpse dissolve
  | "blackout" | "heard" | "chalk_note" | "shock_tick" | "glimpse_fade";

/** Dread card as shown in a draft / HUD strip (full defs live in shared/constants CARDS). */
export interface CardView { id: string; name: string; desc: string; boon?: boolean }
/** Per-floor contract as shown to clients (defs + seeded picking live in shared/contracts.ts). */
export interface ContractView { id: string; name: string; desc: string; target: number; reward: number; squad?: boolean }
/** One line of the end-of-run Testimony timeline. */
export interface TestimonyEntry { tMs: number; floor: number; kind: string; text: string; playerId?: string; score?: number }
export interface Superlative { id: string; title: string; playerId: string; name: string; detail: string }
/** Private per-viewer feature override ("rooms that change"). Only ever sent to the viewer it applies to. */
export interface GhostFeature { id: string; kind?: ItemKind; state?: number; hidden?: boolean; pos?: Vec3 }

export interface LobbyPlayer { id: string; name: string; character: CharacterConfig; connected: boolean; ready?: boolean }
export type ItemKind =
  | "loot" | "tool" | "crate" | "barricade" | "flare"
  // floor content (features): blockers first
  | "door" | "crack" | "rubble"
  | "ore" | "key" | "fuse" | "panel" | "hazard" | "ward" | "decoy" | "smoke";
/** Kinds that physically block movement (the client feeds these to its prediction blocker). */
export const BLOCKER_KINDS: ReadonlySet<string> = new Set(["barricade", "door", "crack", "rubble"]);
export const isBlockerKind = (k: string): boolean => BLOCKER_KINDS.has(k);
export interface ItemView {
  id: string; itemId: string; pos: Vec3; kind: ItemKind; fake?: boolean; value?: number;
  /** kind-specific phase: hazard (0 armed, 1 warning, 2 spent), ore tier, door lock index, ... */
  state?: number;
  /** ore veins seen through the rock thanks to the Ore Scanner */
  scan?: boolean;
  /** yaw (radians) of the wall face for wall-mounted things (ore) */
  face?: number;
}
/** Per-viewer item list delta. Ids only ever refer to items already in that viewer's own list. */
export interface ItemDelta { add?: ItemView[]; upd?: ItemView[]; del?: string[] }
export type StatusTag = "gas" | "masked" | "flooded" | "lamp" | "warded" | "blackout" | "smoke";
export type EventKind = "blackout" | "whisper_storm" | "power_flicker" | "mini_boss" | "ambush" | "tremor" | "lull" | "swell";

// ───────────── Client -> Server ─────────────
export type ClientMsg =
  | { t: "join"; roomCode: string; name: string; character: CharacterConfig; token?: string; sessionToken?: string /* account session; omitted = guest */; public?: boolean /* only honoured when this join creates the room */; newbie?: boolean /* client hint: first run, enables tutorial beats */ }
  | { t: "chat"; preset?: number /* index into shared QUICK_CHAT */; text?: string /* <=120 chars, filtered server-side */ }
  | { t: "ready"; ready: boolean }                   // lobby ready-up
  | { t: "kick"; id: string }                        // host only, lobby only
  | { t: "mute"; id: string; muted: boolean }        // per-listener chat mute
  | { t: "room_opts"; public: boolean }              // host only: list room in the public browser
  | { t: "start"; mode?: RunMode; resume?: boolean; tier?: number /* 0..3 difficulty tier, gated by the host account's career */ } // host only (solo ok): hub -> run. mode defaults to "normal"; resume = continue the host's saved run
  | { t: "buy_upgrade"; id: string }                 // server-validated purchase (hub phase)
  | { t: "set_character"; character: CharacterConfig }
  | { t: "journal_sync"; journal: JournalData }       // account players: client-side journal progress (logs, c_* achievements) to persist
  | { t: "input"; seq: number; dt: number; move: [number, number]; yaw: number; pitch: number; headlamp: boolean; crouch: boolean; sprint: boolean }
  | { t: "action"; kind: ActionKind; slot: number; dir: [number, number, number]; targetId?: string }
  | { t: "hotbar"; slot: number }
  /** Drop one inventory slot as a normal world item in front of the player. from defaults to "hotbar". */
  | { t: "drop"; slot: number; from?: "hotbar" | "pack" }
  | { t: "elevator"; choice: "bank" | "push" | "extract" | "recall"; targetId?: string /* recall: dead mate to bring back */ }
  | { t: "card_vote"; id: string }                   // vote for a Dread Card during the post-floor draft
  | { t: "return_hub" }                              // after run_end
  | { t: "ping_keepalive"; ts: number };

// ───────────── Server -> Client ─────────────
export type ServerMsg =
  | { t: "joined"; id: string; token: string; roomCode: string; hostId: string }
  | { t: "profile"; cash: number; upgrades: Record<string, number>; character: CharacterConfig | null; hasRunSave: boolean; resumeFloor?: number; resumeMode?: RunMode; username?: string; /** persisted career: stats, achievements, bestiary (accounts only) */ career?: ProfileData; journal?: JournalData }
  | { t: "lobby"; phase: RunPhase; hostId: string; players: LobbyPlayer[]; public?: boolean }
  | { t: "chat"; from: string; name: string; text: string; preset?: number; ts: number } /* player-authored text only, NEVER game state */
  | { t: "floor_init"; floor: number; seed: number /* runSeed: client calls generateLevel(seed, floor) */; biome: string; gridW: number; gridH: number; spawn: Vec3; collapseTotalMs: number; hasElevator: boolean; mode: RunMode; dailyId?: string; /** deepest campaign floor: elevator only extracts */ final: boolean; breaker: boolean; miniBoss?: EnemyId; theme?: string; title?: string; contracts?: ContractView[]; cards?: string[] /* active card ids */; tier?: number }
  | {
      t: "snapshot";
      tick: number;
      ackSeq: number;
      collapse: number; // 1 -> 0 remaining fraction of structural collapse meter
      self: {
        hp: number; maxHp: number; stamina: number; lucidity: number; pos: Vec3;
        state: "alive" | "down" | "dead"; bleedMs?: number;
        sel: number; hotbar: InventorySlot[]; pack: InventorySlot[]; packCap: number;
        carried: number; banked: number;
        prompt?: string; // contextual interact hint (e.g. "Loot Quartz", "Revive Sam")
        status?: StatusTag[]; // gas / masked / flooded / lamp boost / chalk ward ... (HUD strip)
        blurMs?: number; // rx_pills blur
        noise?: number; // 0..1 how loud you currently are (HUD ear meter)
        lamp?: number; // 0..1 headlamp battery
      };
      hudOverride?: { fakeAmmo?: number; fakeTeammateHp?: Record<string, number>; breathingWallIntensity?: number; fakeTeammateState?: Record<string, "down"> };
      players: Array<{ id: string; pos: Vec3; yaw: number; pitch: number; headlamp: boolean; crouch: boolean; state: "alive" | "down" | "dead"; distortion?: number }>;
      entities: Array<{ id: string; archetype: EnemyId; scope: RealityScope; pos: Vec3; yaw: number; anim: string; frame: number; hp?: number; maxHp?: number; boss?: boolean; disguise?: string /* mimic: player id it imitates */; alert?: number /* 0..1 */; staggered?: boolean }>;
      /** Full item list when `itemsFull`; otherwise empty and the delta below applies (wsClient rebuilds the full list). */
      items: ItemView[];
      /** private per-viewer feature overrides (never broadcast) */
      ghostFeatures?: GhostFeature[];
      itemsFull?: boolean;
      itemsD?: ItemDelta;
    }
  | { t: "fx"; kind: FxKind; pos?: Vec3; value?: number; text?: string }
  | { t: "hallucination_audio"; soundId: string; offset: Vec3; pitch: number; durationMs: number }
  | { t: "reality_result"; targetPos: Vec3; outcome: "real" | "dissolved" | "spread" }
  | { t: "elevator_state"; open: boolean; floor: number; banked: number; carried: number; multiplier: number; countdownMs?: number; kind?: "hoist" | "last_call"; recallCost?: number; recallable?: boolean }
  | { t: "cards_offer"; floor: number; offers: CardView[]; deadlineMs: number; votes?: Record<string, string>; picked?: string }
  | { t: "contract_progress"; id: string; progress: number; target: number }
  | { t: "contract_done"; id: string; name: string; reward: number }
  | { t: "run_end"; reason: "extract" | "wipe"; floor: number; earned: number; banked: number; carried: number; mode?: RunMode; dailyId?: string; stats?: RunStats; achievements?: string[]; bestiary?: EnemyId[]; testimony?: TestimonyEntry[]; superlatives?: Superlative[]; cards?: string[]; contractsDone?: string[]; killer?: string }
  | { t: "floor_state"; keys: string[]; fuses: number /* held */; fusesInserted?: number; fusesNeeded: number; breaker: boolean; powered: boolean; secretsFound: number; secretsTotal: number; oreLeft: number }
  | { t: "event"; kind: EventKind; ms: number; text: string; pos?: Vec3 }
  | { t: "achievement"; id: string; name: string; description: string }
  | { t: "bestiary"; id: EnemyId; how: "seen" | "killed" }
  | { t: "notice"; text: string }
  | { t: "pong_keepalive"; ts: number };
