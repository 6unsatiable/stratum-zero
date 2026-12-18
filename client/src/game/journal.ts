import { ACHIEVEMENTS as SERVER_ACHIEVEMENTS, type EnemyId, type JournalData as ServerJournal, type ProfileData } from "@stratum/shared";
import { ACH_BY_ID, ACHIEVEMENTS, BEASTS, MINE_LOGS } from "./lore";

/**
 * Journal: bestiary discoveries, recovered mine logs, achievements. Guests: persisted in localStorage. Signed in: the data
 * is built from the server profile (career achievements/bestiary + the account's journal blob) and edits are synced back
 * to the account instead of localStorage (`bindServer` / `unbind`).
 * The server may also push `{ t: "achievement" }` / `{ t: "bestiary" }` messages once the content agent adds them to the
 * protocol; `onServerMsg` accepts them structurally (no type dependency) and merges them in.
 */
export interface SeenRec { count: number; first: number; floor: number; kills?: number }
interface JournalData {
  seen: Partial<Record<EnemyId, SeenRec>>;
  logs: string[];
  ach: Record<string, { at: number }>;
  progress: Record<string, number>;
}
const KEY = "stratum-zero/journal/v1";
const BEAST_IDS = new Set<string>(BEASTS.map((b) => b.id));

function load(): JournalData {
  const d: JournalData = { seen: {}, logs: [], ach: {}, progress: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<JournalData>;
    if (raw.seen && typeof raw.seen === "object") for (const [k, v] of Object.entries(raw.seen)) if (BEAST_IDS.has(k) && v && typeof v.count === "number") d.seen[k as EnemyId] = { count: v.count, first: Number(v.first) || 0, floor: Number(v.floor) || 1, kills: typeof v.kills === "number" ? v.kills : undefined };
    if (Array.isArray(raw.logs)) d.logs = raw.logs.filter((x): x is string => typeof x === "string" && MINE_LOGS.some((l) => l.id === x));
    if (raw.ach && typeof raw.ach === "object") for (const [k, v] of Object.entries(raw.ach)) if (v && typeof v.at === "number") d.ach[k] = { at: v.at };
    if (raw.progress && typeof raw.progress === "object") for (const [k, v] of Object.entries(raw.progress)) if (typeof v === "number" && Number.isFinite(v)) d.progress[k] = v;
  } catch { /* corrupt -> empty journal */ }
  return d;
}

export type UnlockNotice = { kind: "achievement"; id: string; name: string; desc: string } | { kind: "beast"; id: EnemyId; name: string } | { kind: "log"; id: string; title: string };

class Journal {
  data: JournalData = load();
  private subs = new Set<() => void>();
  onNotice: ((n: UnlockNotice) => void) | null = null;

  /** true while the journal mirrors a signed-in account (localStorage is then left alone). */
  bound = false;
  /** Called (debounced) with the account journal blob after local edits while bound. Wired by the game to a `journal_sync` message. */
  persist: ((j: ServerJournal) => boolean) | null = null;
  private dirty = false; private syncTimer = 0;

  private save() {
    if (this.bound) this.queueSync();
    else { try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* private mode */ } }
    this.subs.forEach((f) => f());
  }
  private queueSync() {
    this.dirty = true;
    clearTimeout(this.syncTimer);
    this.syncTimer = window.setTimeout(() => this.flush(), 800);
  }
  /** Send pending edits (retried on the next profile bind if the socket was not open). */
  flush() {
    if (!this.bound || !this.dirty || !this.persist) return;
    const d = this.data;
    const blob: ServerJournal = { logs: [...d.logs], ach: {}, progress: { ...d.progress }, seen: {} };
    for (const [id, v] of Object.entries(d.ach)) if (id.startsWith("c_")) blob.ach[id] = v.at;
    for (const [id, r] of Object.entries(d.seen)) if (r) blob.seen[id] = { count: r.count, first: r.first, floor: r.floor };
    if (this.persist(blob)) this.dirty = false;
  }

  /** Switch to the signed-in account's journal. First bind replaces the local data; later binds merge so unsynced edits survive. */
  bindServer(career: ProfileData, blob?: ServerJournal) {
    const fresh: JournalData = { seen: {}, logs: [...(blob?.logs ?? [])].filter((x) => MINE_LOGS.some((l) => l.id === x)), ach: {}, progress: { ...(blob?.progress ?? {}) } };
    for (const [id, e] of Object.entries(career.bestiary)) {
      if (!e || !BEAST_IDS.has(id) || !(e.seen || e.kills > 0)) continue;
      const j = blob?.seen[id];
      fresh.seen[id as EnemyId] = { count: Math.max(1, j?.count ?? 1), first: j?.first ?? 0, floor: j?.floor ?? 1, kills: e.kills > 0 ? e.kills : undefined };
    }
    for (const [id, j] of Object.entries(blob?.seen ?? {})) if (BEAST_IDS.has(id) && !fresh.seen[id as EnemyId]) fresh.seen[id as EnemyId] = { count: Math.max(1, j.count), first: j.first, floor: j.floor };
    for (const id of career.achievements) fresh.ach[id] = { at: 0 };
    for (const [id, at] of Object.entries(blob?.ach ?? {})) fresh.ach[id] = { at };
    if (this.bound) {
      const cur = this.data;
      for (const l of cur.logs) if (!fresh.logs.includes(l)) fresh.logs.push(l);
      for (const [k, v] of Object.entries(cur.ach)) fresh.ach[k] ??= v;
      for (const [k, v] of Object.entries(cur.progress)) fresh.progress[k] = Math.max(fresh.progress[k] ?? 0, v);
      for (const [k, r] of Object.entries(cur.seen)) { const f = fresh.seen[k as EnemyId]; if (!f && r) fresh.seen[k as EnemyId] = r; else if (f && r) { f.count = Math.max(f.count, r.count); f.kills = Math.max(f.kills ?? 0, r.kills ?? 0) || undefined; } }
    }
    this.data = fresh; this.bound = true;
    this.subs.forEach((f) => f());
    this.flush();
  }
  /** Back to this device's own (guest) journal. */
  unbind() {
    if (!this.bound) return;
    clearTimeout(this.syncTimer); this.dirty = false; this.bound = false;
    this.data = load();
    this.subs.forEach((f) => f());
  }
  subscribe(f: () => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }

  hasSeen(id: EnemyId) { return !!this.data.seen[id]; }
  seenCount() { return Object.keys(this.data.seen).length; }
  hasLog(id: string) { return this.data.logs.includes(id); }
  hasAch(id: string) { return !!this.data.ach[id]; }
  progress(id: string) { return this.data.progress[id] ?? 0; }

  noteSeen(id: EnemyId, floor: number) {
    const cur = this.data.seen[id];
    if (cur) { cur.count++; if (cur.count % 25 !== 0) return; this.save(); return; } // cheap: persist rarely
    this.data.seen[id] = { count: 1, first: Date.now(), floor };
    // (no toast here: the server's `bestiary` message already raises the "discovered" notice in-game)
    this.setProgress("c_naturalist", this.seenCount());
    this.setProgress("c_bestiary", this.seenCount());
    this.save();
  }

  /** Recover the next unread mine log (deterministic order, so the story reads in sequence). */
  unlockLog(): string | null {
    const next = MINE_LOGS.find((l) => !this.hasLog(l.id));
    if (!next) return null;
    this.data.logs.push(next.id);
    this.onNotice?.({ kind: "log", id: next.id, title: next.title });
    this.setProgress("c_readers", this.data.logs.length); this.setProgress("c_archivist", this.data.logs.length);
    this.save();
    return next.id;
  }

  /** Set absolute progress toward an achievement; unlocks at its goal. */
  setProgress(id: string, value: number) {
    const def = ACH_BY_ID.get(id); if (!def || this.hasAch(id)) return;
    const v = Math.min(def.goal, Math.max(this.progress(id), value));
    if (v !== this.data.progress[id]) this.data.progress[id] = v;
    if (v >= def.goal) this.grant(id);
    else this.save();
  }
  /** Convenience for one-shot achievements. */
  award(id: string) { const def = ACH_BY_ID.get(id); if (def) this.setProgress(id, def.goal); }
  private grant(id: string, announce = true) {
    if (this.hasAch(id)) return;
    const def = ACH_BY_ID.get(id);
    this.data.ach[id] = { at: Date.now() };
    if (def) this.data.progress[id] = def.goal;
    if (announce && def) this.onNotice?.({ kind: "achievement", id, name: def.name, desc: def.desc });
    this.save();
  }

  /** Record a creature kill reported by the server (`bestiary` message with how: "killed"). */
  noteKill(id: EnemyId) {
    const r = this.data.seen[id] ?? (this.data.seen[id] = { count: 1, first: Date.now(), floor: 1 });
    r.kills = (r.kills ?? 0) + 1; this.save();
  }

  /**
   * Structural intake for server pushes (recording only: the in-game toasts for these come from the feature layer).
   *   { t: "achievement", id: string, name?: string, description?: string }
   *   { t: "bestiary", id: EnemyId, how?: "seen" | "killed", floor?: number }
   */
  onServerMsg(m: unknown) {
    if (!m || typeof m !== "object") return;
    const o = m as Record<string, unknown>;
    if (o.t === "achievement" && typeof o.id === "string") {
      if (!this.hasAch(o.id)) { this.data.ach[o.id] = { at: Date.now() }; this.save(); }
    } else if (o.t === "bestiary") {
      const id = (typeof o.archetype === "string" ? o.archetype : o.id) as string;
      if (!BEAST_IDS.has(id)) return;
      if (o.how === "killed") this.noteKill(id as EnemyId); else this.noteSeen(id as EnemyId, typeof o.floor === "number" ? o.floor : 1);
    }
  }

  total() { return ACHIEVEMENTS.length + SERVER_ACHIEVEMENTS.length; }
  unlockedCount() { return [...ACHIEVEMENTS, ...SERVER_ACHIEVEMENTS].filter((a) => this.hasAch(a.id)).length; }
  /** Forget everything (debug / settings "reset journal"). */
  reset() { this.data = { seen: {}, logs: [], ach: {}, progress: {} }; this.save(); }
}
export const journal = new Journal();
