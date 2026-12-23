import { sanitizeMods } from "../systems/mods";
import { UPGRADES, sanitizeCharacterConfig, MAX_LUCIDITY, applyRunResult, pruneEchoes, type CharacterConfig, type EchoRecord, type InventorySlot, type RunMode, type RunStats, type ServerMsg } from "@stratum/shared";
import { applyProgression, progressionFields, traitAllowed } from "./progression";
import {
  AccountStore, emptyMeta, getStore, hashPassword, newAccountKey, sanitizeEchoes, sanitizeLastStandScars, sanitizeSecondWindFloor, sha256, verifyPassword,
  type Account, type AccountMeta, type RunSave,
} from "./store";
import type { Player } from "../rooms/state";

/** Account logic shared by the HTTP API and the game room. Keeps GameRoom edits tiny. */

export const USERNAME_RE = /^[A-Za-z0-9_.-]{3,20}$/;
/** Guest-account upgrade: cash a guest may carry into a freshly registered account (clamped, never more). */
export const GUEST_CASH_CAP = 5000;
/** How many guest profiles are remembered by join token at once (oldest evicted first). */
const GUEST_META_MAX = 2000;

/** Sanitise a character and enforce the server-side cosmetic unlock tiers (premium items need the "cosmetics" upgrade). */
function sanitizeCharacter(raw: unknown, upgrades: Record<string, number>, achievements?: readonly string[]): CharacterConfig {
  return sanitizeCharacterConfig(raw, upgrades, achievements ?? null);
}

export type ProfileMsg = Extract<ServerMsg, { t: "profile" }>;

export interface AuthResult { ok: true; sessionToken: string; accountKey?: string; username: string; profile: ProfileMsg }
export type AuthFail = { ok: false; status: number; error: string };

const GENERIC = "Invalid credentials";
/** The random id a guest's browser keeps; anything else is ignored. */
const GUEST_ID_RE = /^[a-f0-9]{32,64}$/;

export class AccountService {
  private readonly src: AccountStore | (() => AccountStore);
  /** Guest profiles remembered by their join token so a later register can adopt them (guest-account upgrade). */
  private readonly guestMeta = new Map<string, AccountMeta>();
  /** Accepts a store or a lazy getter: guest-only servers (and tests) never touch the data directory. */
  constructor(store: AccountStore | (() => AccountStore)) { this.src = store; }
  get store(): AccountStore { return typeof this.src === "function" ? this.src() : this.src; }

  profileOf(meta: AccountMeta, run: RunSave | undefined, username?: string): ProfileMsg {
    const m: ProfileMsg = { t: "profile", cash: meta.cash, upgrades: { ...meta.upgrades }, character: meta.character, hasRunSave: !!run };
    if (meta.grudge) m.grudge = meta.grudge;
    if (meta.settled?.length) m.settled = meta.settled;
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

  /**
   * Register a new account, adopting the guest profile remembered under `guestKey` (the guest's join token) when it is valid.
   * Cash is clamped to GUEST_CASH_CAP; upgrades, career profile, journal and character carry over (character through the same
   * sanitize + trait gate `setCharacter` uses). A missing or unknown key simply creates a normal empty account. The key is
   * consumed on success, so it can never be reused.
   */
  async registerFromGuest(username: unknown, password: unknown, guestKey: unknown, guestId?: unknown): Promise<AuthResult | AuthFail> {
    const r = await this.register(username, password);
    if (!r.ok) return r; // username taken / bad input: the guest key is left untouched
    const key = typeof guestKey === "string" ? guestKey.slice(0, 128) : "";
    const saved = this.guestWallet(guestId);
    const g = (key ? this.takeGuest(key) : undefined) ?? (saved && (saved.cash > 0 || Object.keys(saved.upgrades).length) ? saved : undefined);
    if (!g) return r; // bogus or missing key: normal empty account
    const a = this.store.findByName(r.username);
    if (!a) return r;
    this.store.dropGuest(g); // one wallet: it now lives on the account only
    if (saved) this.store.dropGuest(saved);
    const meta = a.meta;
    meta.cash = Math.min(GUEST_CASH_CAP, Math.max(0, Math.round(g.cash)));
    meta.upgrades = { ...g.upgrades };
    meta.profile = { ...g.profile };
    meta.journal = { ...g.journal };
    meta.grudge = g.grudge; meta.settled = g.settled;
    if (g.character) this.setCharacter(meta, g.character, false);
    this.store.touch();
    r.profile = this.profile(a);
    return r;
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

  // ───── guest profile memory (guest-account upgrade) ─────
  /** Remember a guest's live meta object under its join token (bounded; oldest evicted first). */
  rememberGuest(token: string, meta: AccountMeta) {
    if (!token) return;
    this.guestMeta.delete(token);
    this.guestMeta.set(token, meta);
    while (this.guestMeta.size > GUEST_META_MAX) {
      const oldest = this.guestMeta.keys().next().value;
      if (oldest === undefined) break;
      this.guestMeta.delete(oldest);
    }
  }
  /** One-shot: returns and forgets the guest meta remembered under this key. */
  takeGuest(token: string): AccountMeta | undefined {
    const m = this.guestMeta.get(token);
    if (m) this.guestMeta.delete(token);
    return m;
  }

  /** The saved wallet for this browser's guest id (created empty on first sight). Undefined without a usable id or store. */
  guestWallet(guestId: unknown): AccountMeta | undefined {
    if (typeof guestId !== "string" || !GUEST_ID_RE.test(guestId)) return undefined;
    try { return this.store.guest(sha256(guestId)); }
    catch (err) { console.error("[accounts] guest wallet unavailable:", (err as Error).message); return undefined; }
  }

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
    const ch = sanitizeCharacter(raw, meta.upgrades, meta.profile.achievements);
    if (!traitAllowed(meta.profile, ch.trait)) ch.trait = meta.character && traitAllowed(meta.profile, meta.character.trait) ? meta.character.trait : "skeptic"; // trait unlocks are enforced server-side
    meta.character = ch;
    if (persist) this.store.touch();
  }

  // ───── room integration ─────
  /** Bind an in-room player to an account (or a throwaway guest profile). `token` = the join token, used to remember the guest profile. */
  bind(p: Player, a: Account | undefined, token?: string, wallet?: AccountMeta) {
    if (a && !a.meta.character) a.meta.character = p.character;
    if (a) { p.accountId = a.id; p.meta = a.meta; p.upgrades = a.meta.upgrades; if (a.meta.character) p.character = sanitizeCharacter(a.meta.character, a.meta.upgrades, a.meta.profile.achievements); }
    else {
      const prev = token ? this.guestMeta.get(token) : undefined; // a guest rejoining keeps their grudge
      p.accountId = ""; p.meta = wallet ?? { ...emptyMeta(), grudge: prev?.grudge, settled: prev?.settled }; p.upgrades = p.meta.upgrades;
      p.guestSaved = !!wallet;
    }
    for (const u of UPGRADES) p.meta.upgrades[u.id] ??= 0;
    // the character in a `join` is only shape-checked: apply the same server-side trait + cosmetic unlock gates `set_character` uses
    if (!traitAllowed(p.meta.profile, p.character.trait)) p.character = { ...p.character, trait: "skeptic" };
    p.character = sanitizeCharacter(p.character, p.meta.upgrades, p.meta.profile.achievements);
    if (a && a.meta.character && JSON.stringify(a.meta.character) !== JSON.stringify(p.character)) { a.meta.character = p.character; this.store.touch(); }
    // guest: the sanitised character lives on p.character, so mirror it onto the remembered meta (register adopts it from there)
    if (!a) { p.meta.character = p.character; if (token) this.rememberGuest(token, p.meta); this.touch(p); }
  }

  runOf(p: Player): RunSave | undefined { return p.accountId ? this.store.get(p.accountId)?.run : undefined; }
  profileFor(p: Player): ProfileMsg {
    return this.profileOf(p.meta, this.runOf(p), p.accountId ? this.store.get(p.accountId)?.username : undefined);
  }

  /** Snapshot a player's run progress for later resume. */
  checkpoint(p: Player, runId: string, runSeed: number, floor: number, carried: number, mode: RunMode = "normal", dailyId?: string, cards: readonly string[] = [], tier = 0, mutators: readonly string[] = [], collapseLeft = 1, shaft?: string, darkRun = 0) {
    if (!p.accountId) return;
    const a = this.store.get(p.accountId);
    if (!a) return;
    const copy = (l: InventorySlot[]) => l.map((s) => (s.value === undefined ? { itemId: s.itemId, count: s.count } : { itemId: s.itemId, count: s.count, value: s.value }));
    const swf = sanitizeSecondWindFloor(p.secondWindUsedFloor);
    const scars = sanitizeLastStandScars(p.lastStandScars);
    a.run = { runId, runSeed, floor, mode, dailyId, hp: Math.round(p.hp), lucidity: Math.round(p.lucidity), hotbar: copy(p.hotbar), pack: copy(p.pack), banked: p.banked, carried, mods: Object.keys(p.mods).length ? { ...p.mods } : undefined, cards: cards.length ? [...cards] : undefined, tier: tier || undefined, mutators: mutators.length ? [...mutators] : undefined, collapseLeft: collapseLeft < 1 ? Math.round(Math.max(0, collapseLeft) * 1000) / 1000 : undefined, ...(swf !== undefined ? { secondWindUsedFloor: swf } : {}), ...(scars > 0 ? { lastStandScars: scars } : {}), ...(shaft ? { shaft } : {}), ...(darkRun > 0 ? { darkRun } : {}), savedAt: Date.now() };
    this.store.touch();
  }

  /** Restore saved vitals/inventory if the account's save matches this run. Returns true if restored. */
  restore(p: Player, runId: string): boolean {
    const r = this.runOf(p);
    if (!r || r.runId !== runId) return false;
    p.hotbar = r.hotbar.map((s) => ({ ...s }));
    p.pack = r.pack.map((s) => ({ ...s }));
    p.banked = r.banked;
    p.mods = sanitizeMods(r.mods);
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
    } else this.touch(p);
    return marks;
  }

  /** A player's meta changed (a guest without a saved wallet keeps it in memory only). */
  touch(p: Player): void { if (p.accountId || p.guestSaved) this.store.touch(); }

  /** Persist the client's journal blob (already shape-sanitised by the protocol validator). */
  setJournal(p: Player, journal: AccountMeta["journal"]) {
    if (!p.accountId) return;
    p.meta.journal = journal;
    this.store.touch();
  }

  /** Daily descent: remember the deepest floor of this account on that day's shared mine. */
  recordDaily(p: Player, dayId: string, floor: number): void {
    if (!p.accountId) return;
    const cur = p.meta.dailyBest;
    if (cur && cur.id === dayId && cur.floor >= floor) return;
    p.meta.dailyBest = { id: dayId, floor: Math.max(1, Math.min(99, Math.round(floor))) };
    this.store.touch();
  }

  dailyBoard(dayId: string, n = 10) { return this.store.dailyBoard(dayId, n); }

  /** Mark an echo's Last Pack as recovered so it cannot be farmed again. */
  claimEcho(p: Player, echoId: string): void {
    const e = p.meta.echoes?.find((x) => x.id === echoId);
    if (!p.accountId || !e || e.claimed) return;
    e.claimed = true;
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
