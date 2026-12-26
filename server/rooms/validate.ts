import { CHALK_KINDS, HOTBAR_SLOTS, MAX_MUTATORS, sanitizeCharacterConfig, RUN_MODES, sanitizeJournal, type CharacterConfig, type ClientMsg, type ActionKind, type InvPos, type RunMode, type ScarePref } from "@stratum/shared";

const isObj = (o: unknown): o is Record<string, unknown> => typeof o === "object" && o !== null && !Array.isArray(o);
const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const int = (v: unknown, lo: number, hi: number, d: number): number => {
  if (typeof v !== "number" || !Number.isFinite(v)) return d;
  return clamp(Math.floor(v), lo, hi);
};
const hex = (v: unknown, d: string): string => (typeof v === "string" && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : d);
const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);

const ID_RE = /^[a-z0-9_]{1,32}$/;
/** Shape-only: <= `max` unique lowercase ids. Rank / unlock / conflict checks happen server-side in GameRoom (needs the account). */
export function sanitizeIdList(v: unknown, max: number): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v.slice(0, 16)) if (typeof x === "string" && ID_RE.test(x) && !out.includes(x)) { out.push(x); if (out.length >= max) break; }
  return out;
}
/** Strict inventory slot reference: { z: "hotbar" | "pack", i: integer 0..63 }. Anything else rejects the whole message. */
const invPos = (v: unknown): InvPos | null => {
  if (!isObj(v) || (v.z !== "hotbar" && v.z !== "pack")) return null;
  return typeof v.i === "number" && Number.isInteger(v.i) && v.i >= 0 && v.i <= 63 ? { z: v.z, i: v.i } : null;
};
/** Optional stack count: absent -> undefined; a positive integer <= 999 -> itself; anything else -> null (reject). */
const optCount = (v: unknown): number | undefined | null => {
  if (v === undefined) return undefined;
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 999 ? v : null;
};
const optItem = (v: unknown): string | undefined | null => (v === undefined ? undefined : typeof v === "string" && ID_RE.test(v) ? v : null);
export const scarePref = (v: unknown): ScarePref => int(v, 0, 2, 0) as ScarePref;
export const TRADE_OPS = ["buy", "sell", "craft", "repair", "close"] as const;

export const ACTION_KINDS: readonly ActionKind[] = ["primary", "secondary", "interact", "ping", "reality_check", "radio", "use"];

export function sanitizeName(v: unknown): string {
  const s = typeof v === "string" ? v.replace(/[^\p{L}\p{N} _.\-]/gu, "").trim().slice(0, 16) : "";
  return s || "Miner";
}

export function sanitizeRoomCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toUpperCase();
  return /^[A-Z0-9_-]{1,16}$/.test(s) ? s : null;
}

/** Shape-only validation (unlock tiers are enforced where the account's upgrades are known: accounts/service.ts). */
export function sanitizeCharacter(raw: unknown): CharacterConfig { return sanitizeCharacterConfig(raw, null); }

/** Validate and normalise an untrusted client message. Returns null if unusable. */
export function parseClientMsg(o: unknown): ClientMsg | null {
  if (!isObj(o) || typeof o.t !== "string") return null;
  switch (o.t) {
    case "join": {
      const roomCode = sanitizeRoomCode(o.roomCode);
      if (!roomCode) return null;
      return {
        t: "join", roomCode, name: sanitizeName(o.name), character: sanitizeCharacter(o.character),
        token: typeof o.token === "string" && o.token.length <= 64 ? o.token : undefined,
        sessionToken: typeof o.sessionToken === "string" && o.sessionToken.length <= 128 ? o.sessionToken : undefined,
        public: o.public === true ? true : undefined,
        guestId: typeof o.guestId === "string" && /^[a-f0-9]{32,64}$/.test(o.guestId) ? o.guestId : undefined,
        newbie: o.newbie === true ? true : undefined,
        career: typeof o.career === "number" && o.career >= 0 ? Math.min(999, Math.floor(o.career)) : undefined,
        scare: o.scare === undefined ? undefined : scarePref(o.scare),
        device: o.device === "phone" || o.device === "desktop" ? o.device : undefined,
        auto: o.auto === true ? true : undefined,
        visit: isObj(o.visit) ? { back: o.visit.back === true, ranToday: o.visit.ranToday === true, runs: typeof o.visit.runs === "number" && o.visit.runs > 0 ? Math.min(99, Math.floor(o.visit.runs)) : 0 } : undefined,
        via: o.via === "invite" || o.via === "daily" ? o.via : undefined,
      };
    }
    case "chat": {
      const preset = typeof o.preset === "number" ? int(o.preset, 0, 63, -1) : -1;
      const text = typeof o.text === "string" ? o.text.slice(0, 240) : undefined;
      if (preset < 0 && !text) return null;
      return { t: "chat", preset: preset >= 0 ? preset : undefined, text: preset >= 0 ? undefined : text };
    }
    case "ready": return { t: "ready", ready: o.ready === true };
    case "kick": return typeof o.id === "string" ? { t: "kick", id: o.id.slice(0, 40) } : null;
    case "mute": return typeof o.id === "string" ? { t: "mute", id: o.id.slice(0, 40), muted: o.muted === true } : null;
    case "room_opts": return { t: "room_opts", public: o.public === true };
    case "start": {
      const mode = RUN_MODES.includes(o.mode as RunMode) ? (o.mode as RunMode) : undefined;
      const mutators = sanitizeIdList(o.mutators, MAX_MUTATORS);
      return {
        t: "start", mode, resume: o.resume === true, tier: int(o.tier, 0, 3, 0),
        mutators: mutators.length ? mutators : undefined,
        weekly: o.weekly === true && mode === "daily" ? true : undefined,
        darkRun: o.darkRun === undefined ? undefined : int(o.darkRun, 0, 3, 0),
        startFloor: o.startFloor === undefined ? undefined : int(o.startFloor, 1, 99, 1),
      };
    }
    case "buy_upgrade": return typeof o.id === "string" && o.id.length <= 32 ? { t: "buy_upgrade", id: o.id } : null;
    case "set_character": return { t: "set_character", character: sanitizeCharacter(o.character) };
    case "journal_sync": return { t: "journal_sync", journal: sanitizeJournal(o.journal) };
    case "return_hub": return { t: "return_hub" };
    case "input": {
      const mv = Array.isArray(o.move) ? o.move : [0, 0];
      return {
        t: "input",
        seq: int(o.seq, 0, 2_000_000_000, 0),
        dt: clamp(num(o.dt, 0), 0, 0.1),
        move: [clamp(num(mv[0]), -1, 1), clamp(num(mv[1]), -1, 1)],
        yaw: num(o.yaw) % (Math.PI * 200),
        pitch: clamp(num(o.pitch), -1.55, 1.55),
        headlamp: o.headlamp === true, crouch: o.crouch === true, sprint: o.sprint === true, lampLow: o.lampLow === true,
        ...(typeof o.seen === "number" ? { seen: int(o.seen, 0, 2_000_000_000, 0) } : {}),
      };
    }
    case "action": {
      if (!ACTION_KINDS.includes(o.kind as ActionKind)) return null;
      const d = Array.isArray(o.dir) ? o.dir : [0, 0, -1];
      let dir: [number, number, number] = [num(d[0]), num(d[1]), num(d[2], -1)];
      const l = Math.hypot(...dir);
      dir = l > 1e-6 ? [dir[0] / l, dir[1] / l, dir[2] / l] : [0, 0, -1];
      return {
        t: "action", kind: o.kind as ActionKind, slot: int(o.slot, -1, HOTBAR_SLOTS - 1, -1), dir,
        targetId: typeof o.targetId === "string" ? o.targetId.slice(0, 40) : undefined,
      };
    }
    case "hotbar": return { t: "hotbar", slot: int(o.slot, 0, HOTBAR_SLOTS - 1, 0) };
    case "drop": {
      const slot = int(o.slot, -1, 63, -1);
      if (slot < 0) return null;
      const count = optCount(o.count);
      if (count === null) return null;
      return { t: "drop", slot, from: o.from === "pack" ? "pack" : "hotbar", count };
    }
    case "inv_move": {
      const from = invPos(o.from), to = invPos(o.to), count = optCount(o.count), item = optItem(o.item);
      if (!from || !to || count === null || item === null) return null;
      return { t: "inv_move", from, to, count, item };
    }
    case "inv_split": {
      const from = invPos(o.from), count = optCount(o.count), item = optItem(o.item);
      if (!from || count === null || item === null) return null;
      return { t: "inv_split", from, count, item };
    }
    case "inv_sort": return { t: "inv_sort" };
    case "prefs": return { t: "prefs", scare: scarePref(o.scare) };
    case "trade": {
      const op = TRADE_OPS.find((x) => x === o.op);
      if (!op) return null;
      const id = typeof o.id === "string" && /^[a-z0-9_:.-]{1,40}$/.test(o.id) ? o.id : op === "close" ? "" : null;
      return id === null ? null : { t: "trade", op, id };
    }
    case "set_loadout": {
      const start = typeof o.startItem === "string" && ID_RE.test(o.startItem) ? o.startItem : null;
      return { t: "set_loadout", perks: sanitizeIdList(o.perks, 3), startItem: start };
    }
    case "elevator": {
      const c = o.choice;
      if (c === "recall") return { t: "elevator", choice: c, targetId: typeof o.targetId === "string" ? o.targetId.slice(0, 40) : undefined };
      return c === "bank" || c === "push" || c === "extract" ? { t: "elevator", choice: c } : null;
    }
    case "shaft_vote": return o.id === "safe" || o.id === "deep" ? { t: "shaft_vote", id: o.id } : null;
    case "card_vote": return typeof o.id === "string" && /^[a-z0-9_]{1,24}$/.test(o.id) ? { t: "card_vote", id: o.id } : null;
    case "chalk_mark": {
      const kind = CHALK_KINDS.find((k) => k === o.kind);
      const face = typeof o.face === "number" && Number.isInteger(o.face) && o.face >= 0 && o.face <= 3 ? o.face : -1;
      if (!kind || face < 0 || typeof o.x !== "number" || typeof o.z !== "number" || !Number.isFinite(o.x) || !Number.isFinite(o.z)) return null;
      return { t: "chalk_mark", kind, x: o.x, z: o.z, face };
    }
    case "voice_signal": {
      const d = o.data as Record<string, unknown> | null;
      if (typeof o.to !== "string" || o.to.length > 40 || !d || typeof d !== "object") return null;
      const gen = typeof d.gen === "number" && Number.isInteger(d.gen) && d.gen >= 0 && d.gen <= 1e9 ? d.gen : undefined;
      if (d.kind === "bye") return { t: "voice_signal", to: o.to, data: gen !== undefined ? { kind: "bye", gen } : { kind: "bye" } };
      if (d.kind === "echo") return typeof d.on === "boolean" ? { t: "voice_signal", to: o.to, data: { kind: "echo", on: d.on } } : null;
      if ((d.kind === "offer" || d.kind === "answer") && typeof d.sdp === "string" && d.sdp.length <= 12000) return { t: "voice_signal", to: o.to, data: gen !== undefined ? { kind: d.kind, sdp: d.sdp, gen } : { kind: d.kind, sdp: d.sdp } };
      if (d.kind === "ice" && typeof d.candidate === "string" && d.candidate.length <= 600) {
        const mid = typeof d.sdpMid === "string" && d.sdpMid.length <= 40 ? d.sdpMid : null, idx = typeof d.sdpMLineIndex === "number" && Number.isInteger(d.sdpMLineIndex) && d.sdpMLineIndex >= 0 && d.sdpMLineIndex < 16 ? d.sdpMLineIndex : null;
        return { t: "voice_signal", to: o.to, data: gen !== undefined ? { kind: "ice", candidate: d.candidate, sdpMid: mid, sdpMLineIndex: idx, gen } : { kind: "ice", candidate: d.candidate, sdpMid: mid, sdpMLineIndex: idx } };
      }
      return null;
    }
    case "voice_level": return typeof o.level === "number" && Number.isFinite(o.level) ? { t: "voice_level", level: Math.max(0, Math.min(1, o.level)) } : null;
    case "haunt": return (o.kind === "flicker" || o.kind === "knock") && typeof o.targetId === "string" && o.targetId.length <= 40 ? { t: "haunt", kind: o.kind, targetId: o.targetId } : null;
    case "pause": return typeof o.on === "boolean" ? { t: "pause", on: o.on } : null;
    case "ping_keepalive": return { t: "ping_keepalive", ts: num(o.ts) };
    default: return null;
  }
}
