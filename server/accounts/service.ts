import { UPGRADES, sanitizeCharacterConfig, MAX_LUCIDITY, applyRunResult, pruneEchoes, type CharacterConfig, type EchoRecord, type InventorySlot, type RunMode, type RunStats, type ServerMsg } from "@stratum/shared";
import { applyProgression, progressionFields, traitAllowed } from "./progression";
import {
  AccountStore, emptyMeta, getStore, hashPassword, newAccountKey, sanitizeEchoes, sanitizeLastStandScars, sanitizeSecondWindFloor, sha256, verifyPassword,
  type Account, type AccountMeta, type RunSave,
} from "./store";
import type { Player } from "../rooms/state";

/** Account logic shared by the HTTP API and the game room. Keeps GameRoom edits tiny. */

export const USERNAME_RE = /^[A-Za-z0-9_.-]{3,20}$/;
/** Sanitise a character and enforce the server-side cosmetic unlock tiers (premium items need the "cosmetics" upgrade). */
function sanitizeCharacter(raw: unknown, upgrades: Record<string, number>): CharacterConfig {
  return sanitizeCharacterConfig(raw, upgrades);
}

export type ProfileMsg = Extract<ServerMsg, { t: "profile" }>;

export interface AuthResult { ok: true; sessionToken: string; accountKey?: string; username: string; profile: ProfileMsg }
export type AuthFail = { ok: false; status: number; error: string };

const GENERIC = "Invalid credentials";

/** Guest metas are throwaway, but a reconnect with the same join token should keep its cash/upgrades. */
const GUEST_META_MAX = 500;
const GUEST_META_TTL_MS = 24 * 60 * 60 * 1000;

export class AccountService {
  private readonly src: AccountStore | (() => AccountStore);
  /** Accepts a store or a lazy getter: guest-only servers (and tests) never touch the data directory. */
  constructor(store: AccountStore | (() => AccountStore)) { this.src = store; }
  get store(): AccountStore { return typeof this.src === "function" ? this.src() : this.src; }

  /** Bounded, TTL'd in-memory guest profiles keyed by join token (insertion order == recency order). */
  private readonly guestMetas = new Map<string, { meta: AccountMeta; at: number }>();

  private pruneGuests(now = Date.now()) {
    for (const [k, v] of this.guestMetas) {
      if (now - v.at > GUEST_META_TTL_MS) this.guestMetas.delete(k);
    }
  }

  /** Look up (and touch) the guest meta remembered for a join token, if any. */
  guestMeta(token?: string): AccountMeta | undefined {
    if (!token) return undefined;
    const now = Date.now();
    this.pruneGuests(now);
    const e = this.guestMetas.get(token);
    if (!e) return undefined;
    this.guestMetas.delete(token); // re-insert to mark as most-recently-used
    e.at = now;
    this.guestMetas.set(token, e);
    return e.meta;
  }

  private rememberGuest(token: string, meta: AccountMeta) {
    const now = Date.now();
    this.pruneGuests(now);
    this.guestMetas.delete(token);
    this.guestMetas.set(token, { meta, at: now });
    while (this.guestMetas.size > GUEST_META_MAX) {
      const oldest = this.guestMetas.keys().next();
      if (oldest.done) break;
      this.guestMetas.delete(oldest.value);
    }
  }

  profileOf(meta: AccountMeta, run: RunSave | undefined, username?: string): ProfileMsg {
    const m: ProfileMsg = { t: "profile", cash: meta.cash, upgrades: { ...meta.upgrades }, character: meta.character, hasRunSave: !!run };
    if (run) { m.resumeFloor = run.floor; m.resumeMode = run.mode ?? "normal"; }
    if (username) { m.username = username; m.career = meta.profile; m.journal = meta.journal; m.echoes = pruneEchoes(meta.echoes ?? [], Date.now()); Object.assign(m, progressionFields(meta, true)); }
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
  buyUpgrade(meta: AccountMeta, id: string, persist = true): "ok" | "unknown" | "maxed" | "poor" {
    const u = UPGRADES.find((x) => x.id === id);
    if (!u) return "unknown";
    const lv = meta.upgrades[id] ?? 0;
    const cost = u.costs[lv];
    if (cost === undefined) return "maxed";
    if (meta.cash < cost) return "poor";
    meta.cash -= cost; meta.upgrades[id] = lv + 1;
    if (persist) this.store.touch();
    return "ok";
  }

  setCharacter(meta: AccountMeta, raw: unknown, persist = true) {
    const ch = sanitizeCharacter(raw, meta.upgrades);
    if (!traitAllowed(meta.profile, ch.trait)) ch.trait = meta.character && traitAllowed(meta.profile, meta.character.trait) ? meta.character.trait : "skeptic"; // trait unlocks are enforced server-side
    meta.character = ch;
    if (persist) this.store.touch();
  }

  // ───── room integration ─────
  /** Bind an in-room player to an account (or a throwaway guest profile, remembered per join token). */
  bind(p: Player, a: Account | undefined, token?: string) {
    if (a && !a.meta.character) a.meta.character = p.character;
    if (a) { p.accountId = a.id; p.meta = a.meta; p.upgrades = a.meta.upgrades; if (a.meta.character) p.character = sanitizeCharacter(a.meta.character, a.meta.upgrades); }
    else {
      p.accountId = "";
      const stored = this.guestMeta(token);
      p.meta = stored ?? emptyMeta();
      p.upgrades = p.meta.upgrades;
      if (token && !stored) this.rememberGuest(token, p.meta);
    }
    for (const u of UPGRADES) p.meta.upgrades[u.id] ??= 0;
    // the character in a `join` is only shape-checked: apply the same server-side trait + cosmetic unlock gates `set_character` uses
    if (!traitAllowed(p.meta.profile, p.character.trait)) p.character = { ...p.character, trait: "skeptic" };
    p.character = sanitizeCharacter(p.character, p.meta.upgrades);
    if (a && a.meta.character && JSON.stringify(a.meta.character) !== JSON.stringify(p.character)) { a.meta.character = p.character; this.store.touch(); }
  }

  runOf(p: Player): RunSave | undefined { return p.accountId ? this.store.get(p.accountId)?.run : undefined; }
  profileFor(p: Player): ProfileMsg {
    return this.profileOf(p.meta, this.runOf(p), p.accountId ? this.store.get(p.accountId)?.username : undefined);
  }

  /** Snapshot a player's run progress for later resume. */
  checkpoint(p: Player, runId: string, runSeed: number, floor: number, carried: number, mode: RunMode = "normal", dailyId?: string, cards: readonly string[] = [], tier = 0, mutators: readonly string[] = [], collapseLeft = 1) {
    if (!p.accountId) return;
    const a = this.store.get(p.accountId);
    if (!a) return;
    const copy = (l: InventorySlot[]) => l.map((s) => (s.value === undefined ? { itemId: s.itemId, count: s.count } : { itemId: s.itemId, count: s.count, value: s.value }));
    const swf = sanitizeSecondWindFloor(p.secondWindUsedFloor);
    const scars = sanitizeLastStandScars(p.lastStandScars);
    a.run = { runId, runSeed, floor, mode, dailyId, hp: Math.round(p.hp), lucidity: Math.round(p.lucidity), hotbar: copy(p.hotbar), pack: copy(p.pack), banked: p.banked, carried, cards: cards.length ? [...cards] : undefined, tier: tier || undefined, mutators: mutators.length ? [...mutators] : undefined, collapseLeft: collapseLeft < 1 ? Math.round(Math.max(0, collapseLeft) * 1000) / 1000 : undefined, ...(swf !== undefined ? { secondWindUsedFloor: swf } : {}), ...(scars > 0 ? { lastStandScars: scars } : {}), savedAt: Date.now() };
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
    p.secondWindUsedFloor = sanitizeSecondWindFloor(r.secondWindUsedFloor) ?? 0;
    p.lastStandScars = sanitizeLastStandScars(r.lastStandScars);
    return true;
  }

  /**
   * Run finished (extract/wipe): credit cash, clear the run save and (accounts only) fold the run's stats into the persisted career.
   * Returns the achievement ids this run newly unlocked for the account (including cumulative "meta" ones like Veteran).
   */
  settle(p: Player, earned: number, stats?: RunStats): string[] {
    p.meta.cash = Math.min(1e9, p.meta.cash + Math.max(0, Math.round(earned)));
    let marks: string[] = [];
    if (p.accountId) {
      const a = this.store.get(p.accountId);
      if (a) delete a.run;
      if (stats) {
        const res = applyRunResult(p.meta.profile, stats);
        p.meta.profile = res.profile;
        marks = res.newAchievements.map((x) => x.id);
        p.meta.cash = Math.min(1e9, p.meta.cash + applyProgression(p, stats, marks, earned)); // xp / rank / unlocks / streak; achievement cash
      }
      this.store.touch();
    }
    return marks;
  }

  /** Persist the client's journal blob (already shape-sanitised by the protocol validator). */
  setJournal(p: Player, journal: AccountMeta["journal"]) {
    if (!p.accountId) return;
    p.meta.journal = journal;
    this.store.touch();
  }

  /** SOUL B1: Record a death Echo for signed-in accounts (never guests). Value capped, 14-day TTL enforced. */
  recordEcho(p: Player, entry: EchoRecord, nowMs = Date.now()): EchoRecord | null {
    if (!p.accountId) return null;
    const clean = sanitizeEchoes([entry, ...(p.meta.echoes ?? [])], nowMs);
    p.meta.echoes = clean;
    this.store.touch();
    return clean[0] ?? null;
  }
}

let svc: AccountService | null = null;
export function accounts(): AccountService { return (svc ??= new AccountService(getStore)); }
export function setAccountService(s: AccountService | null) { svc = s; }
