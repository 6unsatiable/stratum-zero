import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { promises as fsp } from "node:fs";
import { join } from "node:path";
import { ECHO_MAX_VALUE, sanitizeScareMemory, type ScareMemory, GRUDGE_SETTLED_KEPT, sanitizeGrudge, capEchoLootValue, emptyJournal, emptyProfile, migrateProfile, pruneEchoes, type CharacterConfig, type EchoRecord, type Grudge, type InventorySlot, type JournalData, type LoadoutView, type ProfileData, type RunMode } from "@stratum/shared";

/** Zero-dependency JSON file store for accounts + sessions. Atomic (tmp+rename), debounced, flushed on exit/SIGTERM. */

export interface AccountMeta {
  cash: number;
  upgrades: Record<string, number>;
  character: CharacterConfig | null;
  /** Reserved for future persistent item stash. */
  stash: InventorySlot[];
  /** Career stats, achievements, bestiary: folded in by applyRunResult at the end of every run (server-authoritative). */
  profile: ProfileData;
  /** Client-reported collectibles (mine logs, "c_*" achievements and counters). Cosmetic, shape-validated only. */
  journal: JournalData;
  /** Equipped loadout (rank-gated by server/accounts/progression `setLoadout`); absent until first set. */
  loadout?: LoadoutView;
  /** SOUL B1: Recent deaths for the Hub Memorial Wall (14-day TTL, value capped at 180, max 24). */
  echoes?: EchoRecord[];
  /** P2 daily descent: deepest floor reached on one UTC day's shared mine (only today's entry is ever shown). */
  dailyBest?: { id: string; floor: number };
  /** the monster that got you, and the names of those you have put down (shared/grudge.ts) */
  grudge?: Grudge;
  settled?: string[];
  /** scares already met and once-ever moments already had (shared/scareMemory.ts) */
  scares?: ScareMemory;
}

export interface RunSave {
  runId: string; runSeed: number; floor: number;
  mode?: RunMode; dailyId?: string;
  hp: number; lucidity: number;
  hotbar: InventorySlot[]; pack: InventorySlot[];
  banked: number; carried: number;
  /** Depth C3 workbench mods */
  mods?: Record<string, string>;
  /** Dread Card ids the squad took this run (restored on Resume so a resumed run is not easier than the one that was left) */
  cards?: string[]; tier?: number; mutators?: string[];
  /** Fraction (0..1) of the floor's collapse timer still left when the run was last saved. Resume keeps it (no timer reset by leaving and coming back). */
  collapseLeft?: number;
  /** elevator shaft chosen for this floor ("safe" | "deep") */
  shaft?: string;
  /** Dark Run dial (1..3) the run was started with; restored on resume like the Dread tier. */
  darkRun?: number;
  /** C1: floor number (1..999) on which Solo Second-Wind was spent; restored on resume so abandon->resume cannot re-arm it. */
  secondWindUsedFloor?: number;
  /** J: Last Stand Scars carried this run (0..2); each stacks -15% max HP and escalates loot drop cost. */
  lastStandScars?: number;
  savedAt: number;
}

/** Sanitise persisted secondWindUsedFloor: finite integer 1..999, else undefined. Never throws. */
export function sanitizeSecondWindFloor(raw: unknown): number | undefined {
  if (typeof raw !== "number" || !Number.isFinite(raw) || !Number.isInteger(raw)) return undefined;
  if (raw < 1 || raw > 999) return undefined;
  return raw;
}

/** Sanitise persisted lastStandScars: finite integer 0..2, else 0. Never throws. */
export function sanitizeLastStandScars(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || !Number.isInteger(raw)) return 0;
  if (raw < 0) return 0;
  return Math.min(2, raw);
}

export interface Account {
  id: string;
  username: string;
  passHash: string | null;
  keyHash: string;
  meta: AccountMeta;
  run?: RunSave;
  createdAt: number;
}

interface SessionRec { accountId: string; exp: number }
/** A guest's wallet, keyed by the hash of the random id their browser holds. */
interface GuestRec { meta: AccountMeta; seen: number }
interface FileShape { version: 1; accounts: Record<string, Account>; sessions: Record<string, SessionRec>; guests?: Record<string, GuestRec> }

export const GUEST_TTL_MS = 180 * 24 * 3600_000;
const GUESTS_MAX = 20_000;
/** Only guests with something to lose are written to disk. */
const worthKeeping = (m: AccountMeta) => m.cash > 0 || Object.values(m.upgrades).some((v) => v > 0);

export const SESSION_TTL_MS = 30 * 24 * 3600_000;
export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

const scrypt = (pw: string, salt: Buffer): Promise<Buffer> =>
  new Promise((res, rej) => scryptCb(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("hex")}$${(await scrypt(pw, salt)).toString("hex")}`;
}

export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  // Always burn a scrypt run so unknown users / key-only accounts are not distinguishable by timing.
  const parts = stored?.split("$");
  if (!parts || parts.length !== 3 || parts[0] !== "scrypt") { await scrypt(pw, Buffer.alloc(16)); return false; }
  const want = Buffer.from(parts[2]!, "hex");
  const got = await scrypt(pw, Buffer.from(parts[1]!, "hex"));
  return want.length === got.length && timingSafeEqual(want, got);
}

export function newAccountKey(): string { return `sz-${randomBytes(24).toString("base64url")}`; }
export function newSessionToken(): string { return randomBytes(32).toString("base64url"); }

export const MAX_STORED_ECHOES = 24;

/** Strictly sanitize persisted echoes: drop malformed/corrupt/expired records, cap value & length. Never throws. */
export function sanitizeEchoes(raw: unknown, nowMs = Date.now()): EchoRecord[] {
  if (!Array.isArray(raw)) return [];
  const clean: EchoRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== "string" || !r.id || typeof r.name !== "string" || !r.name) continue;
    if (typeof r.floor !== "number" || !Number.isFinite(r.floor) || r.floor < 1) continue;
    if (typeof r.cause !== "string" || !r.cause) continue;
    if (typeof r.ts !== "number" || !Number.isFinite(r.ts) || r.ts <= 0) continue;
    const rec: EchoRecord = {
      id: r.id.slice(0, 64),
      name: r.name.slice(0, 24),
      floor: Math.max(1, Math.round(r.floor)),
      cause: r.cause.slice(0, 32),
      ts: r.ts,
    };
    if (typeof r.topItem === "string" && r.topItem) rec.topItem = r.topItem.slice(0, 40);
    if (typeof r.value === "number" && Number.isFinite(r.value)) rec.value = Math.min(ECHO_MAX_VALUE, capEchoLootValue(r.value));
    if (r.claimed === true) rec.claimed = true;
    clean.push(rec);
  }
  return pruneEchoes(clean, nowMs).slice(0, MAX_STORED_ECHOES);
}

export function emptyMeta(): AccountMeta { return { cash: 0, upgrades: {}, character: null, stash: [], profile: emptyProfile(), journal: emptyJournal(), echoes: [] }; }

/** Fill in anything an older / damaged save lacks so the rest of the server can rely on the Account shape. Throws if the record is unusable (no id / username / key). */
function repairAccount(a: Account | null | undefined): Account {
  if (!a || typeof a !== "object" || typeof a.id !== "string" || !a.id || typeof a.username !== "string" || !a.username || typeof a.keyHash !== "string") throw new Error("missing id / username / keyHash");
  if (!a.meta || typeof a.meta !== "object") a.meta = emptyMeta();
  const m = a.meta;
  if (typeof m.cash !== "number" || !Number.isFinite(m.cash)) m.cash = 0;
  if (!m.upgrades || typeof m.upgrades !== "object" || Array.isArray(m.upgrades)) m.upgrades = {};
  if (!Array.isArray(m.stash)) m.stash = [];
  if (m.character === undefined) m.character = null;
  if (!m.profile || typeof m.profile !== "object" || Array.isArray(m.profile)) m.profile = emptyProfile();
  else m.profile = { ...emptyProfile(), ...m.profile, ...(typeof m.profile.xp === "number" && Number.isFinite(m.profile.xp) ? {} : { xp: undefined }) }; // pre-0.4 careers lack the newer counters; NaN/null xp falls back to the runs-based migration
  if (!m.journal || typeof m.journal !== "object" || Array.isArray(m.journal)) m.journal = emptyJournal();
  else m.journal = { ...emptyJournal(), ...m.journal };
  m.echoes = sanitizeEchoes(m.echoes);
  m.grudge = sanitizeGrudge(m.grudge);
  if (m.scares !== undefined) m.scares = sanitizeScareMemory(m.scares);
  if (m.settled !== undefined) m.settled = Array.isArray(m.settled) ? m.settled.filter((n): n is string => typeof n === "string").slice(0, GRUDGE_SETTLED_KEPT) : [];
  const db = m.dailyBest as unknown;
  if (db && typeof db === "object" && typeof (db as { id?: unknown }).id === "string" && /^[\w-]{1,20}$/.test((db as { id: string }).id) && Number.isFinite((db as { floor?: unknown }).floor)) {
    m.dailyBest = { id: (db as { id: string }).id, floor: Math.max(1, Math.min(99, Math.round((db as { floor: number }).floor))) };
  } else delete m.dailyBest;
  if (a.run && (typeof a.run !== "object" || Array.isArray(a.run) || !Array.isArray(a.run.hotbar) || !Array.isArray(a.run.pack) || typeof a.run.floor !== "number" || !Number.isFinite(a.run.floor) || a.run.floor < 1 || typeof a.run.runSeed !== "number" || !Number.isFinite(a.run.runSeed))) delete a.run; // an unreadable checkpoint is dropped, never allowed to break join/resume
  return a;
}

export class AccountStore {
  private accounts = new Map<string, Account>();
  private byName = new Map<string, string>();
  private byKey = new Map<string, string>();
  private sessions = new Map<string, SessionRec>();
  private guests = new Map<string, GuestRec>();
  private timer: NodeJS.Timeout | null = null;
  private writing: Promise<void> = Promise.resolve();
  private dirty = false;
  /** Bumped by every synchronous (shutdown) write so a slower in-flight async write never renames a staler snapshot over it. */
  private syncGen = 0;
  private lastBakAt = 0;
  readonly file: string;

  constructor(readonly dir: string, private debounceMs = 750) {
    mkdirSync(dir, { recursive: true });
    this.file = join(dir, "accounts.json");
    this.load();
    liveStores.add(this);
    installExitHooks();
  }

  private load() {
    if (!existsSync(this.file)) return;
    const parseObj = (path: string): FileShape => {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("root is not an object");
      // every file the server writes has an accounts object: without one, loading would look empty and the next write would wipe everyone
      const acc = (parsed as FileShape).accounts;
      if (!acc || typeof acc !== "object" || Array.isArray(acc)) throw new Error("no accounts object");
      return parsed as FileShape;
    };
    let raw: FileShape;
    try { raw = parseObj(this.file); }
    catch (err) {
      // A torn / corrupt / non-object main file: fall back to the last good rotation copy (kept by writeFile below) instead of taking every account offline.
      const bak = `${this.file}.bak`;
      try { raw = parseObj(bak); }
      catch { throw new Error(`accounts file ${this.file} is corrupt: ${(err as Error).message}`); }
      try { copyFileSync(this.file, `${this.file}.corrupt-${Date.now()}`); } catch { /* keep the evidence if we can */ }
      this.lastBakAt = Date.now(); // never rotate the damaged file over the good .bak
      console.error(`[accounts] ${this.file} is corrupt (${(err as Error).message}); restored from ${bak}`);
    }
    // One malformed record (hand-edited, half-written by an old version) must never take every other account's sign-in down: repair what can be
    // repaired, set aside what cannot (kept next to the file for forensics) and carry on.
    const rejected: unknown[] = [];
    for (const a of Object.values(raw.accounts)) {
      try { this.index(repairAccount(a)); }
      catch (err) { rejected.push(a); console.error(`[accounts] skipped an unreadable account record (${(err as Error).message})`); }
    }
    if (rejected.length) { try { writeFileSync(`${this.file}.rejected-${Date.now()}.json`, JSON.stringify(rejected)); } catch { /* best effort */ } }
    const now = Date.now();
    const rawSessions = raw.sessions && typeof raw.sessions === "object" && !Array.isArray(raw.sessions) ? raw.sessions : {};
    for (const [k, s] of Object.entries(rawSessions)) {
      if (!s || typeof s !== "object" || typeof s.exp !== "number" || typeof s.accountId !== "string") continue;
      if (s.exp > now && this.accounts.has(s.accountId)) this.sessions.set(k, s);
    }
    const rawGuests = raw.guests && typeof raw.guests === "object" && !Array.isArray(raw.guests) ? raw.guests : {};
    for (const [k, g] of Object.entries(rawGuests)) {
      if (!g || typeof g !== "object" || !g.meta || typeof g.seen !== "number" || !(now - g.seen < GUEST_TTL_MS)) continue;
      try { this.guests.set(k, { seen: g.seen, meta: repairAccount({ id: "g", username: "g", keyHash: "", passHash: null, createdAt: 0, meta: g.meta }).meta }); }
      catch (err) { console.error(`[accounts] skipped an unreadable guest record (${(err as Error).message})`); }
    }
  }

  /** The one live wallet for this guest (every seat shares it, so nothing is overwritten); written once it holds something. */
  guest(hash: string): AccountMeta {
    let g = this.guests.get(hash);
    if (g) this.guests.delete(hash); // re-insert: the map stays ordered by last use
    else g = { meta: emptyMeta(), seen: 0 };
    g.seen = Date.now();
    this.guests.set(hash, g);
    if (this.guests.size > GUESTS_MAX) {
      const spare = [...this.guests].find(([, r]) => !worthKeeping(r.meta))?.[0] ?? this.guests.keys().next().value;
      if (spare !== undefined) this.guests.delete(spare);
    }
    return g.meta;
  }
  /** A guest signed up and the account took the wallet over. */
  dropGuest(meta: AccountMeta) {
    for (const [k, g] of this.guests) if (g.meta === meta) { this.guests.delete(k); this.touch(); }
  }

  private index(a: Account) {
    a.meta.profile ??= emptyProfile(); a.meta.journal ??= emptyJournal(); // accounts saved before careers were persisted
    migrateProfile(a.meta.profile); // pre-rank saves: xp = runs * 250
    this.accounts.set(a.id, a);
    this.byName.set(a.username.toLowerCase(), a.id);
    this.byKey.set(a.keyHash, a.id);
  }

  get(id: string): Account | undefined { return this.accounts.get(id); }
  findByName(name: string): Account | undefined { const id = this.byName.get(name.toLowerCase()); return id ? this.accounts.get(id) : undefined; }
  findByKeyHash(h: string): Account | undefined { const id = this.byKey.get(h); return id ? this.accounts.get(id) : undefined; }
  get size() { return this.accounts.size; }

  create(username: string, passHash: string | null, keyHash: string): Account | null {
    if (this.byName.has(username.toLowerCase())) return null;
    const a: Account = { id: randomUUID(), username, passHash, keyHash, meta: emptyMeta(), createdAt: Date.now() };
    this.index(a);
    this.touch();
    return a;
  }

  /** Today's shared-mine board: public names and depth only, deepest first (max `n`). */
  dailyBoard(dayId: string, n = 10): Array<{ name: string; floor: number }> {
    const rows: Array<{ name: string; floor: number }> = [];
    for (const a of this.accounts.values()) if (a.meta.dailyBest?.id === dayId) rows.push({ name: a.username, floor: a.meta.dailyBest.floor });
    return rows.sort((x, y) => y.floor - x.floor || x.name.localeCompare(y.name)).slice(0, n);
  }

  /** Remove throwaway accounts created by deploy/smoke-test.sh (name prefix "smoke_") once they are older than maxAgeMs. */
  pruneSmokeAccounts(maxAgeMs = 600_000): number {
    const now = Date.now();
    let n = 0;
    for (const a of [...this.accounts.values()]) {
      if (!a.username.toLowerCase().startsWith("smoke_") || now - a.createdAt < maxAgeMs) continue;
      // never delete a real player who happens to use the prefix: only key-only accounts with zero progress
      if (a.passHash !== null || a.run || JSON.stringify(a.meta) !== JSON.stringify(emptyMeta())) continue;
      this.accounts.delete(a.id); this.byName.delete(a.username.toLowerCase()); this.byKey.delete(a.keyHash);
      for (const [k, s] of this.sessions) if (s.accountId === a.id) this.sessions.delete(k);
      n++;
    }
    if (n) this.touch();
    return n;
  }

  createSession(accountId: string): string {
    const token = newSessionToken();
    this.sessions.set(sha256(token), { accountId, exp: Date.now() + SESSION_TTL_MS });
    if (this.sessions.size > 5000) this.pruneSessions();
    this.touch();
    return token;
  }

  sessionAccount(token: string): Account | undefined {
    if (typeof token !== "string" || token.length < 20 || token.length > 128) return undefined;
    const rec = this.sessions.get(sha256(token));
    if (!rec) return undefined;
    if (rec.exp <= Date.now()) { this.sessions.delete(sha256(token)); this.touch(); return undefined; }
    return this.accounts.get(rec.accountId);
  }

  destroySession(token: string) { if (this.sessions.delete(sha256(token))) this.touch(); }

  private pruneSessions() {
    const now = Date.now();
    for (const [k, s] of this.sessions) if (s.exp <= now) this.sessions.delete(k);
  }

  /** Mark state changed; schedules a debounced atomic write. */
  touch() {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, this.debounceMs);
    this.timer.unref?.();
  }

  private serialize(): string {
    const accounts: Record<string, Account> = {};
    for (const [id, a] of this.accounts) accounts[id] = a;
    const sessions: Record<string, SessionRec> = {};
    for (const [k, s] of this.sessions) sessions[k] = s;
    const guests: Record<string, GuestRec> = {};
    for (const [k, g] of this.guests) if (worthKeeping(g.meta)) guests[k] = g;
    return JSON.stringify({ version: 1, accounts, sessions, guests } satisfies FileShape);
  }

  /** Async atomic write (tmp + rename); writes are serialized. */
  flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.writing = this.writing.then(async () => {
      if (!this.dirty) return;
      this.dirty = false;
      const tmp = `${this.file}.${process.pid}.tmp`;
      const gen = this.syncGen;
      try {
        await fsp.writeFile(tmp, this.serialize(), { mode: 0o600 });
        if (gen !== this.syncGen) { await fsp.rm(tmp, { force: true }); return; } // a newer sync snapshot already landed
        this.rotateBackup();
        await fsp.rename(tmp, this.file);
      }
      catch (err) { this.dirty = true; console.error("[accounts] write failed", err); }
    });
    return this.writing;
  }

  /** Keep the previous good file as accounts.json.bak (at most every 5 min, only if it parses-looking non-empty) so a torn write is recoverable. */
  private rotateBackup() {
    const now = Date.now();
    if (now - this.lastBakAt < 300_000 || !existsSync(this.file)) return;
    try { copyFileSync(this.file, `${this.file}.bak.tmp`); renameSync(`${this.file}.bak.tmp`, `${this.file}.bak`); this.lastBakAt = now; }
    catch { /* best effort */ }
  }

  /** Synchronous flush for shutdown. */
  flushSync() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.dirty) return;
    this.dirty = false;
    const tmp = `${this.file}.${process.pid}.sync.tmp`;
    this.syncGen++;
    try { writeFileSync(tmp, this.serialize(), { mode: 0o600 }); renameSync(tmp, this.file); }
    catch (err) { this.dirty = true; console.error("[accounts] sync write failed", err); }
  }

  close() { this.flushSync(); liveStores.delete(this); }
}

const liveStores = new Set<AccountStore>();
let hooked = false;
function installExitHooks() {
  if (hooked) return;
  hooked = true;
  // 'exit' fires on process.exit() (used by the SIGTERM/SIGINT shutdown path) and on normal exit.
  process.on("exit", () => { for (const s of liveStores) s.flushSync(); });
  const onSig = (sig: NodeJS.Signals) => () => {
    for (const s of liveStores) s.flushSync();
    // Preserve default termination if nothing else handles the signal.
    if (process.listenerCount(sig) <= 1) process.exit(0);
  };
  process.on("SIGTERM", onSig("SIGTERM"));
  process.on("SIGINT", onSig("SIGINT"));
}

let defaultStore: AccountStore | null = null;
export function getStore(): AccountStore {
  return (defaultStore ??= new AccountStore(process.env.DATA_DIR ?? "./data"));
}
export function setDefaultStore(s: AccountStore | null) { defaultStore = s; }

/** Flush the default store if one was ever opened (guest-only servers never create the data dir). */
export function flushDefaultStore(): Promise<void> { return defaultStore ? defaultStore.flush() : Promise.resolve(); }
