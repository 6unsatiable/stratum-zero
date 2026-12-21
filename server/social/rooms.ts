import type { WebSocket } from "ws";
import type { ClientMsg } from "@stratum/shared";
import type { GameRoom } from "../rooms/GameRoom";
import { MAX_PLAYERS } from "../rooms/GameRoom";
import type { Player } from "../rooms/state";
import { CHAT_MAX_LEN, ChatLimiter, QUICK_CHAT, filterText } from "./chat";
import { SALUTE_PRESET } from "@stratum/shared";

/** Per-room and per-player social state lives here (WeakMaps) so Player/GameRoom stay untouched by other sessions' edits. */
interface RoomMeta { isPublic: boolean; kickedIps: Map<string, number> }
interface PlayerMeta { ready: boolean; readyEpoch: number; muted: Set<string>; limiter: ChatLimiter; ip: string }

const roomMeta = new WeakMap<GameRoom, RoomMeta>();
const playerMeta = new WeakMap<Player, PlayerMeta>();
const KICK_BAN_MS = 5 * 60_000;

const rm = (r: GameRoom): RoomMeta => { let m = roomMeta.get(r); if (!m) { m = { isPublic: false, kickedIps: new Map() }; roomMeta.set(r, m); } return m; };
const pm = (p: Player): PlayerMeta => { let m = playerMeta.get(p); if (!m) { m = { ready: false, readyEpoch: -1, muted: new Set(), limiter: new ChatLimiter(), ip: "" }; playerMeta.set(p, m); } return m; };

export const isPublic = (r: GameRoom) => rm(r).isPublic;
export function setPublic(r: GameRoom, v: boolean) { rm(r).isPublic = v; }
export function setPlayerIp(p: Player, ip: string) { pm(p).ip = ip; }
export function isKicked(r: GameRoom, ip: string): boolean {
  const m = rm(r), until = m.kickedIps.get(ip);
  if (!until) return false;
  if (until < Date.now()) { m.kickedIps.delete(ip); return false; }
  return true;
}
/** Ready flags are only valid for the current lobby epoch (runSeed changes every run), so they reset automatically. */
export const isReady = (r: GameRoom, p: Player) => { const m = pm(p); return m.ready && m.readyEpoch === r.runSeed; };

/** Extra fields merged into the `lobby` message. */
export function lobbyExtras(r: GameRoom): { public: boolean } { return { public: isPublic(r) }; }
export function lobbyPlayerExtras(r: GameRoom, p: Player): { ready: boolean } { return { ready: isReady(r, p) }; }

/** Optional gate on the host's `start` (REQUIRE_READY=1). Returns false (and tells the host) when blocked. */
export function canStart(r: GameRoom, host: Player): boolean {
  if (process.env.REQUIRE_READY !== "1") return true;
  const waiting = [...r.players.values()].filter((q) => q.id !== host.id && q.connected && !isReady(r, q));
  if (!waiting.length) return true;
  r.notice(host, `Waiting for ${waiting.map((q) => q.name).join(", ")} to ready up`);
  return false;
}

export interface PublicRoomInfo { code: string; players: number; max: number; host: string }
/** Open public lobbies (hub phase, free slot, someone connected). */
export function listPublicRooms(rooms: Iterable<GameRoom>, limit = 50): PublicRoomInfo[] {
  const out: PublicRoomInfo[] = [];
  for (const r of rooms) {
    if (!isPublic(r) || r.phase !== "hub" || r.players.size === 0 || r.players.size >= MAX_PLAYERS) continue;
    if (![...r.players.values()].some((p) => p.connected)) continue;
    out.push({ code: r.code, players: r.players.size, max: MAX_PLAYERS, host: r.players.get(r.hostId)?.name ?? "" });
  }
  // fullest first: quick-match fills existing squads before starting new ones
  out.sort((a, b) => b.players - a.players);
  return out.slice(0, limit);
}

export function kickPlayer(r: GameRoom, p: Player, reason = "Removed by the host") {
  const ws: WebSocket | null = p.ws;
  const m = pm(p);
  if (m.ip) rm(r).kickedIps.set(m.ip, Date.now() + KICK_BAN_MS);
  if (ws) {
    try { ws.send(JSON.stringify({ t: "notice", text: reason })); ws.close(1008, reason); } catch { /* ignore */ }
  }
  p.ws = null; p.connected = false;
  r.removePlayer(p);
}

type SocialMsg = Extract<ClientMsg, { t: "chat" | "ready" | "kick" | "mute" | "room_opts" }>;
export const isSocialMsg = (m: ClientMsg): m is SocialMsg => m.t === "chat" || m.t === "ready" || m.t === "kick" || m.t === "mute" || m.t === "room_opts";

export function handleSocial(r: GameRoom, p: Player, msg: SocialMsg) {
  switch (msg.t) {
    case "chat": {
      const text = typeof msg.preset === "number" ? QUICK_CHAT[msg.preset] : msg.text ? filterText(msg.text.slice(0, CHAT_MAX_LEN * 2)) : "";
      if (!text) return;
      const meta = pm(p);
      if (!meta.limiter.allow(text)) { r.notice(p, "You are chatting too fast"); return; }
      const out = { t: "chat" as const, from: p.id, name: p.name, text, preset: typeof msg.preset === "number" ? msg.preset : undefined, ts: Date.now() };
      for (const q of r.players.values()) if (!pm(q).muted.has(p.id)) r.send(q, out);
      if (msg.preset === SALUTE_PRESET) r.salute(p);
      return;
    }
    case "ready": {
      if (r.phase !== "hub") return;
      const m = pm(p); m.ready = msg.ready; m.readyEpoch = r.runSeed;
      r.broadcastLobby();
      return;
    }
    case "kick": {
      if (p.id !== r.hostId) { r.notice(p, "Only the host can remove players"); return; }
      if (r.phase !== "hub") { r.notice(p, "Players can only be removed in the lobby"); return; }
      const t = r.players.get(msg.id);
      if (!t || t.id === p.id) return;
      kickPlayer(r, t);
      return;
    }
    case "mute": {
      if (msg.id === p.id || !r.players.has(msg.id)) return;
      const m = pm(p);
      if (msg.muted) { if (m.muted.size < 8) m.muted.add(msg.id); } else m.muted.delete(msg.id);
      return;
    }
    case "room_opts": {
      if (p.id !== r.hostId) return;
      setPublic(r, msg.public === true);
      r.broadcastLobby();
      return;
    }
  }
}
