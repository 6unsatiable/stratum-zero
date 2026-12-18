import { UPGRADES, MAX_LUCIDITY, type CharacterConfig, type InventorySlot, type ServerMsg } from "@stratum/shared";
import {
  AccountStore, emptyMeta, getStore, hashPassword, newAccountKey, sha256, verifyPassword,
  type Account, type AccountMeta, type RunSave,
} from "./store";
import { sanitizeCharacter as sanitizeRaw } from "../rooms/validate";
import type { Player } from "../rooms/state";

/** Account logic shared by the HTTP API and the game room. Keeps GameRoom edits tiny. */

export const USERNAME_RE = /^[A-Za-z0-9_.-]{3,20}$/;
/** Sanitise a character and enforce the server-side cosmetic unlock (items >= 2 need the "cosmetics" upgrade). */
function sanitizeCharacter(raw: unknown, upgrades: Record<string, number>): CharacterConfig {
  const c = sanitizeRaw(raw);
  if ((upgrades.cosmetics ?? 0) < 1) { if (c.helmet >= 2) c.helmet = 0; if (c.outerwear >= 2) c.outerwear = 0; if (c.charm >= 2) c.charm = 0; }
  return c;
}

export type ProfileMsg = Extract<ServerMsg, { t: "profile" }>;

export interface AuthResult { ok: true; sessionToken: string; accountKey?: string; username: string; profile: ProfileMsg }
export type AuthFail = { ok: false; status: number; error: string };

const GENERIC = "Invalid credentials";

export class AccountService {
  constructor(readonly store: AccountStore) {}

  profileOf(meta: AccountMeta, run: RunSave | undefined, username?: string): ProfileMsg {
    const m: ProfileMsg = { t: "profile", cash: meta.cash, upgrades: { ...meta.upgrades }, character: meta.character, hasRunSave: !!run };
    if (run) m.resumeFloor = run.floor;
    if (username) m.username = username;
    return m;
  }
  profile(a: Account): ProfileMsg { return this.profileOf(a.meta, a.run, a.username); }

  async register(username: unknown, password: unknown): Promise<AuthResult | AuthFail> {
    if (typeof username !== "string" || !USERNAME_RE.test(username)) return { ok: false, status: 400, error: "Username must be 3-20 letters, digits, _ . -" };
    if (password !== undefined && password !== null && password !== "") {
      if (typeof password !== "string" || password.length < 8 || password.length > 128) return { ok: false, status: 400, error: "Password must be 8-128 characters" };
    }
    const passHash = typeof password === "string" && password ? await hashPassword(password) : null;
    const accountKey = newAccountKey();
    const a = this.store.create(username, passHash, sha256(accountKey));
    if (!a) return { ok: false, status: 409, error: "Username taken" };
    return { ok: true, sessionToken: this.store.createSession(a.id), accountKey, username: a.username, profile: this.profile(a) };
  }

  async login(username: unknown, password: unknown): Promise<AuthResult | AuthFail> {
    const a = typeof username === "string" ? this.store.findByName(username) : undefined;
    const ok = await verifyPassword(typeof password === "string" ? password.slice(0, 128) : "", a?.passHash ?? null);
    if (!a || !ok) return { ok: false, status: 401, error: GENERIC };
    return { ok: true, sessionToken: this.store.createSession(a.id), username: a.username, profile: this.profile(a) };
  }

  keyLogin(key: unknown): AuthResult | AuthFail {
    const a = typeof key === "string" && key.length <= 128 ? this.store.findByKeyHash(sha256(key.trim())) : undefined;
    if (!a) return { ok: false, status: 401, error: GENERIC };
    return { ok: true, sessionToken: this.store.createSession(a.id), username: a.username, profile: this.profile(a) };
  }

  accountFor(token: unknown): Account | undefined { return typeof token === "string" ? this.store.sessionAccount(token) : undefined; }

  // ───── profile mutations (server-authoritative; used by HTTP and WS) ─────
  buyUpgrade(meta: AccountMeta, id: string): "ok" | "unknown" | "maxed" | "poor" {
    const u = UPGRADES.find((x) => x.id === id);
    if (!u) return "unknown";
    const lv = meta.upgrades[id] ?? 0;
    const cost = u.costs[lv];
    if (cost === undefined) return "maxed";
    if (meta.cash < cost) return "poor";
    meta.cash -= cost; meta.upgrades[id] = lv + 1;
    this.store.touch();
    return "ok";
  }

  setCharacter(meta: AccountMeta, raw: unknown) {
    meta.character = sanitizeCharacter(raw, meta.upgrades);
    this.store.touch();
  }

  // ───── room integration ─────
  /** Bind an in-room player to an account (or a throwaway guest profile). */
  bind(p: Player, a: Account | undefined) {
    if (a && !a.meta.character) a.meta.character = p.character;
    if (a) { p.accountId = a.id; p.meta = a.meta; p.upgrades = a.meta.upgrades; if (a.meta.character) p.character = sanitizeCharacter(a.meta.character, a.meta.upgrades); }
    else { p.accountId = ""; p.meta = emptyMeta(); p.upgrades = p.meta.upgrades; }
    for (const u of UPGRADES) p.meta.upgrades[u.id] ??= 0;
  }

  runOf(p: Player): RunSave | undefined { return p.accountId ? this.store.get(p.accountId)?.run : undefined; }
  profileFor(p: Player): ProfileMsg {
    return this.profileOf(p.meta, this.runOf(p), p.accountId ? this.store.get(p.accountId)?.username : undefined);
  }

  /** Snapshot a player's run progress for later resume. */
  checkpoint(p: Player, runId: string, runSeed: number, floor: number, carried: number) {
    if (!p.accountId) return;
    const a = this.store.get(p.accountId);
    if (!a) return;
    const copy = (l: InventorySlot[]) => l.map((s) => ({ itemId: s.itemId, count: s.count }));
    a.run = { runId, runSeed, floor, hp: Math.round(p.hp), lucidity: Math.round(p.lucidity), hotbar: copy(p.hotbar), pack: copy(p.pack), banked: p.banked, carried, savedAt: Date.now() };
    this.store.touch();
  }

  /** Restore saved vitals/inventory if the account's save matches this run. Returns true if restored. */
  restore(p: Player, runId: string): boolean {
    const r = this.runOf(p);
    if (!r || r.runId !== runId) return false;
    p.hotbar = r.hotbar.map((s) => ({ ...s }));
    p.pack = r.pack.map((s) => ({ ...s }));
    p.banked = r.banked;
    p.hp = Math.min(p.maxHp, r.hp > 0 ? r.hp : 25);
    p.lucidity = Math.max(0, Math.min(MAX_LUCIDITY, r.lucidity));
    p.state = "alive"; p.bleedMs = 0;
    return true;
  }

  /** Run finished (extract/wipe): credit cash and clear the run save. */
  settle(p: Player, earned: number) {
    p.meta.cash = Math.min(1e9, p.meta.cash + Math.max(0, Math.round(earned)));
    if (p.accountId) { const a = this.store.get(p.accountId); if (a) delete a.run; }
    this.store.touch();
  }
}

let svc: AccountService | null = null;
export function accounts(): AccountService { return (svc ??= new AccountService(getStore())); }
export function setAccountService(s: AccountService | null) { svc = s; }
