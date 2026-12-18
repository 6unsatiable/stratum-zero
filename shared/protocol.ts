import type { CharacterConfig, EnemyId, InventorySlot } from "./types";

export type RealityScope = "shared" | "private";

// Client -> Server
export type ClientMsg =
  | { t: "join"; roomCode: string; name: string; character: CharacterConfig }
  | { t: "input"; seq: number; dt: number; move: [number, number]; yaw: number; pitch: number; headlamp: boolean; crouch: boolean; sprint: boolean }
  | { t: "action"; kind: "primary" | "secondary" | "interact" | "ping" | "reality_check"; slot: number; dir: [number, number, number]; targetId?: string }
  | { t: "elevator"; choice: "bank" | "push" | "extract" }
  | { t: "ping_keepalive"; ts: number };

// Server -> Client (tailored per socket every 50 ms)
export type ServerMsg =
  | { t: "floor_init"; floor: number; seed: number; biome: string; gridW: number; gridH: number; spawn: [number, number, number] }
  | {
      t: "snapshot";
      tick: number;
      ackSeq: number;
      self: { hp: number; stamina: number; lucidity: number; pos: [number, number, number]; inv: InventorySlot[] };
      hudOverride?: { fakeAmmo?: number; fakeTeammateHp?: Record<string, number>; breathingWallIntensity?: number };
      players: Array<{ id: string; pos: [number, number, number]; yaw: number; pitch: number; headlamp: boolean; state: "alive" | "down" | "dead"; distortion?: number }>;
      entities: Array<{ id: string; archetype: EnemyId; scope: RealityScope; pos: [number, number, number]; yaw: number; anim: string; frame: number }>;
      items: Array<{ id: string; itemId: string; pos: [number, number, number]; fake?: boolean }>;
    }
  | { t: "hallucination_audio"; soundId: string; offset: [number, number, number]; pitch: number; durationMs: number }
  | { t: "reality_result"; targetPos: [number, number, number]; outcome: "real" | "dissolved" | "spread" }
  | { t: "pong_keepalive"; ts: number };
