import type { CharacterConfig, EnemyId, InventorySlot, Vec3 } from "./types";

/** WS contract between client and server. Any change here MUST update server handlers and client/src/net/wsClient.ts. */
export type RealityScope = "shared" | "private";
export type RunPhase = "hub" | "run" | "ended";
export type ActionKind = "primary" | "secondary" | "interact" | "ping" | "reality_check" | "use";
export type FxKind =
  | "hit" | "hurt" | "shatter" | "static_shriek" | "flash" | "pickup" | "down" | "revive"
  | "gunshot" | "swing" | "flare_burst" | "break_barricade" | "banked" | "foreman_roar" | "dust_pop";

export interface LobbyPlayer { id: string; name: string; character: CharacterConfig; connected: boolean }
export interface ItemView { id: string; itemId: string; pos: Vec3; kind: "loot" | "tool" | "crate" | "barricade" | "flare"; fake?: boolean; value?: number }

// ───────────── Client -> Server ─────────────
export type ClientMsg =
  | { t: "join"; roomCode: string; name: string; character: CharacterConfig; token?: string; sessionToken?: string /* account session; omitted = guest */ }
  | { t: "start"; resume?: boolean }                // host only (solo ok): hub -> run (resume = continue the host's saved run)
  | { t: "buy_upgrade"; id: string }                 // server-validated purchase (hub phase)
  | { t: "set_character"; character: CharacterConfig }
  | { t: "input"; seq: number; dt: number; move: [number, number]; yaw: number; pitch: number; headlamp: boolean; crouch: boolean; sprint: boolean }
  | { t: "action"; kind: ActionKind; slot: number; dir: [number, number, number]; targetId?: string }
  | { t: "hotbar"; slot: number }
  | { t: "elevator"; choice: "bank" | "push" | "extract" }
  | { t: "return_hub" }                              // after run_end
  | { t: "ping_keepalive"; ts: number };

// ───────────── Server -> Client ─────────────
export type ServerMsg =
  | { t: "joined"; id: string; token: string; roomCode: string; hostId: string }
  | { t: "profile"; cash: number; upgrades: Record<string, number>; character: CharacterConfig | null; hasRunSave: boolean; resumeFloor?: number; username?: string }
  | { t: "lobby"; phase: RunPhase; hostId: string; players: LobbyPlayer[] }
  | { t: "floor_init"; floor: number; seed: number /* runSeed: client calls generateLevel(seed, floor) */; biome: string; gridW: number; gridH: number; spawn: Vec3; collapseTotalMs: number; hasElevator: boolean }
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
        blurMs?: number; // rx_pills blur
      };
      hudOverride?: { fakeAmmo?: number; fakeTeammateHp?: Record<string, number>; breathingWallIntensity?: number };
      players: Array<{ id: string; pos: Vec3; yaw: number; pitch: number; headlamp: boolean; crouch: boolean; state: "alive" | "down" | "dead"; distortion?: number }>;
      entities: Array<{ id: string; archetype: EnemyId; scope: RealityScope; pos: Vec3; yaw: number; anim: string; frame: number; hp?: number; maxHp?: number; disguise?: string /* mimic: player id it imitates */; alert?: number /* 0..1 */; staggered?: boolean }>;
      items: ItemView[];
    }
  | { t: "fx"; kind: FxKind; pos?: Vec3; value?: number; text?: string }
  | { t: "hallucination_audio"; soundId: string; offset: Vec3; pitch: number; durationMs: number }
  | { t: "reality_result"; targetPos: Vec3; outcome: "real" | "dissolved" | "spread" }
  | { t: "elevator_state"; open: boolean; floor: number; banked: number; carried: number; multiplier: number }
  | { t: "run_end"; reason: "extract" | "wipe"; floor: number; earned: number; banked: number; carried: number }
  | { t: "notice"; text: string }
  | { t: "pong_keepalive"; ts: number };
