import { ACHIEVEMENTS as SERVER_ACHIEVEMENTS, NOTE_BY_ID, type EnemyId, type JournalData as ServerJournal, type ProfileData } from "@stratum/shared";
import { ACH_BY_ID, ACHIEVEMENTS, BEASTS, MINE_LOGS, type BeastEntry } from "./lore";

/**
 * Journal: bestiary discoveries, recovered mine logs, achievements. Guests: persisted in localStorage. Signed in: the data
 * is built from the server profile (career achievements/bestiary + the account's journal blob) and edits are synced back
 * to the account instead of localStorage (`bindServer` / `unbind`).
 * The server may also push `{ t: "achievement" }` / `{ t: "bestiary" }` messages once the content agent adds them to the
 * protocol; `onServerMsg` accepts them structurally (no type dependency) and merges them in.
 */
export interface SeenRec { count: number; first: number; floor: number; kills?: number; /** mutation idxs seen or killed */ muts?: number[]; /** apex kills */ apex?: number }

/**
 * Mutation display table, mirroring the wire ids of enemies.md 3.3 (idx = wire id, append-only). Display copy only: behaviour is
 * server-side. TODO(P1): once shared/evolution `MUTATIONS` is exported, derive this from it.
 */
export interface MutationInfo { idx: number; id: string; name: string; arch: EnemyId[]; minFloor: number; blurb: string }
export const MUTATION_INFO: readonly MutationInfo[] = [
  { idx: 1, id: "slag", name: "Slag", arch: ["static_husk"], minFloor: 4, blurb: "Ember seams, a furnace crackle. Tougher and slower; barely flinches. Back off and keep moving." },
  { idx: 2, id: "howler", name: "Howler", arch: ["static_husk", "spiral_hound"], minFloor: 5, blurb: "Throws its head back and shrieks, pulling the nearest walkers to the sound. Stagger it before it finishes." },
  { idx: 3, id: "lampwise", name: "Lampwise", arch: ["static_husk", "grinning_man"], minFloor: 6, blurb: "Learns your lamp. After two scares it stops flinching from the light and goes around it." },
  { idx: 4, id: "flanker", name: "Flanker", arch: ["spiral_hound"], minFloor: 4, blurb: "Hounds that split and come at you from two directions. Hold a corridor with one way in." },
  { idx: 5, id: "sniffer", name: "Sniffer", arch: ["spiral_hound"], minFloor: 5, blurb: "Checks the places you hide. Its growl comes sooner; do not use the same hiding spot twice." },
  { idx: 6, id: "ashen", name: "Ashen", arch: ["spiral_hound"], minFloor: 8, blurb: "Smoke-dark and fast, always growls first. Fragile if you can land a hit." },
  { idx: 7, id: "patient", name: "Patient", arch: ["mimic"], minFloor: 4, blurb: "Silent stalker that waits for you to be alone. Stay within sight of the squad." },
  { idx: 8, id: "ceilingborn", name: "Ceilingborn", arch: ["mimic"], minFloor: 6, blurb: "Crawls the ceiling and drops. Listen for skittering overhead." },
  { idx: 9, id: "hollow", name: "Hollow", arch: ["grinning_man"], minFloor: 4, blurb: "Freezes while watched, sprints when not. Never turn your back on it." },
  { idx: 10, id: "gaunt", name: "Gaunt", arch: ["shadow_tall"], minFloor: 5, blurb: "Thin and quick, hunts only the lamp-lit and the standing. Crouch and douse your lamp." },
  { idx: 11, id: "fluent", name: "Fluent", arch: ["mimic"], minFloor: 7, blurb: "Imitates a squadmate's ping to lure you. Confirm with your squad before you follow a mark." },
];
export const mutationsFor = (arch: EnemyId): MutationInfo[] => MUTATION_INFO.filter((m) => m.arch.includes(arch));
/** Variant row for a bestiary card: how many of the creature's mutations have been seen, with chalk-tag data ("?" for locked ones). */
export function variantSummary(arch: EnemyId, seen: readonly number[] | undefined): { found: number; total: number; tags: Array<{ idx: number; label: string; blurb: string; known: boolean }> } {
  const set = new Set(seen ?? []);
  const all = mutationsFor(arch);
  const tags = all.map((m) => { const known = set.has(m.idx); return { idx: m.idx, label: known ? m.name : "?", blurb: known ? m.blurb : "Not yet seen.", known }; });
  return { found: tags.filter((t) => t.known).length, total: all.length, tags };
}
/** One-line flavour shown when the evolution tier changes (floor_init.evo). Tier 0 is silent. */
export const EVO_FLAVOUR: readonly (string | null)[] = [null, "The dark is learning.", "They remember where you hide.", "Nothing here is new to them.", "Endless."];
export function evoNotice(tier: number, prev: number | undefined): string | null {
  if (!Number.isInteger(tier) || tier < 1 || tier > 4 || tier === prev) return null;
  return EVO_FLAVOUR[tier] ?? null;
}

/** The Occupant has no card in lore.ts (not ours to edit), so the journal carries its own. Shown after the base bestiary. */
export const OCCUPANT_BEAST: BeastEntry = {
  id: "occupant", name: "The Occupant", alias: "The Tenant", reality: "Shared",
  motif: "A pale, over-long figure folded into a locker or a ceiling vent. No eyes. A hairline mouth. Gloves too white for this mine.",
  lore: [
    "Someone scratched a tally inside the locker door. It stops mid-row. The last row is wet.",
    "It does not hurt you. The ones who came back all said the same: it only wanted to be seen, and it waited until they were certain they were alone.",
    "Whatever it guards is real. Take it, and leave before your heart settles.",
  ],
  counter: ["It never takes your health. The fright is the point, and something always waits inside the den.", "A faint scratching means a den is near. Back off and it stays shut.", "Set Scares to Soft or Off in Settings > Access and it will not lunge, or will not wake at all."],
  hint: "Scratching behind a locker or vent? Something is in there. It will not hurt you.",
  danger: 2,
  tell: "Faint scratching and a breath from a locker, vent or doorway, a second before it opens.",
};
export const JOURNAL_BEASTS: readonly BeastEntry[] = [...BEASTS, OCCUPANT_BEAST];

/** S10 Wren's Ground Truth notebook: notes written down in the dark that turned out to be right. */
export interface GroundTruthEntry {
  id: string;
  label: string;
  note: string;
  /** Short hint shown while locked. */
  hint: string;
}
export const GROUND_TRUTH_ENTRIES: readonly GroundTruthEntry[] = [
  { id: "gt_hum", label: "The Wrong Hum", note: "I wrote that the hum was wrong. It was.", hint: "Dissolve a false sign with a Reality Check." },
  { id: "gt_door", label: "Two Rooms", note: "I marked a door that was not on the crew map. Someone else tried the handle too.", hint: "Steady a teammate's false sight or spot two fakes in one shift." },
  { id: "gt_crate", label: "High Stencil", note: "The stencil on that crate sat a finger too high. I stopped my hand in time.", hint: "Survive or spot a false supply crate." },
  { id: "gt_count", label: "Fourth Lamp", note: "I counted four lamps in a three-person shift. Good thing I checked the fourth.", hint: "Spot three or more fakes in a single shift." },
  { id: "gt_clasp", label: "Two Pairs of Eyes", note: "When I held their hand, the extra wall went quiet. Two pairs of eyes beat one.", hint: "Clasp hands with a squadmate during a shift." },
  { id: "gt_foreman", label: "Cold Bend", note: "The air went cold two bends before the roar. My pencil shook before my knees did.", hint: "Cross paths with The Foreman." },
  { id: "gt_depth", label: "Early Echo", note: "Below floor three the echoes answer half a beat early. I stopped trusting the first voice.", hint: "Reach floor 3 or deeper." },
  { id: "gt_collapse", label: "Three Ticks", note: "The timber ticked in threes before the ceiling moved. We ran on the second tick.", hint: "Extract after the collapse timer hits zero." },
];
const GT_IDS = new Set(GROUND_TRUTH_ENTRIES.map((g) => g.id));

interface JournalData {
  seen: Partial<Record<EnemyId, SeenRec>>;
  logs: string[];
  /** wall notes found (P17) */
  notes: string[];
  /** Ground Truth notebook entries unlocked (S10) */
  groundTruth: string[];
  ach: Record<string, { at: number }>;
  progress: Record<string, number>;
}
const KEY = "stratum-zero/journal/v1";
const BEAST_IDS = new Set<string>([...BEASTS.map((b) => b.id), "occupant"]);
const cleanMuts = (v: unknown): number[] | undefined => Array.isArray(v) ? [...new Set(v.filter((x): x is number => Number.isInteger(x) && x >= 1 && x <= 30))].sort((a, b) => a - b) : undefined;

function load(): JournalData {
  const d: JournalData = { seen: {}, logs: [], notes: [], groundTruth: [], ach: {}, progress: {} };
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return d;
    const raw = parsed as Partial<JournalData>;
    if (raw.seen && typeof raw.seen === "object") for (const [k, v] of Object.entries(raw.seen)) if (BEAST_IDS.has(k) && v && typeof v.count === "number") d.seen[k as EnemyId] = { count: v.count, first: Number(v.first) || 0, floor: Number(v.floor) || 1, kills: typeof v.kills === "number" ? v.kills : undefined, muts: cleanMuts(v.muts), apex: typeof v.apex === "number" && v.apex > 0 ? v.apex : undefined };
    if (Array.isArray(raw.logs)) d.logs = raw.logs.filter((x): x is string => typeof x === "string" && MINE_LOGS.some((l) => l.id === x));
    if (Array.isArray(raw.notes)) d.notes = raw.notes.filter((x): x is string => typeof x === "string" && NOTE_BY_ID.has(x));
    if (Array.isArray(raw.groundTruth)) d.groundTruth = raw.groundTruth.filter((x): x is string => typeof x === "string" && GT_IDS.has(x));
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
  /** Names of everything unlocked since beginRun(), for the death card (the play screen need not announce them). */
  runUnlocks: string[] = [];
  private announce(n: UnlockNotice) {
    this.runUnlocks.push(n.kind === "log" ? n.title : n.name);
    this.onNotice?.(n);
  }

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
    const blob: ServerJournal = { logs: [...d.logs], notes: [...d.notes], ach: {}, progress: { ...d.progress }, seen: {} };
    for (const [id, v] of Object.entries(d.ach)) if (id.startsWith("c_")) blob.ach[id] = v.at;
    for (const [id, r] of Object.entries(d.seen)) if (r) blob.seen[id] = { count: r.count, first: r.first, floor: r.floor };
    if (this.persist(blob)) this.dirty = false;
  }

  /** Switch to the signed-in account's journal. First bind replaces the local data; later binds merge so unsynced edits survive. */
  bindServer(career: ProfileData, blob?: ServerJournal) {
    const fresh: JournalData = { seen: {}, logs: [...(blob?.logs ?? [])].filter((x) => MINE_LOGS.some((l) => l.id === x)), notes: [...(blob?.notes ?? [])].filter((x) => NOTE_BY_ID.has(x)), groundTruth: [...this.data.groundTruth], ach: {}, progress: { ...(blob?.progress ?? {}) } };
    for (const [id, e] of Object.entries(career.bestiary)) {
      if (!e || !BEAST_IDS.has(id) || !(e.seen || e.kills > 0)) continue;
      const j = blob?.seen[id];
      fresh.seen[id as EnemyId] = { count: Math.max(1, j?.count ?? 1), first: j?.first ?? 0, floor: j?.floor ?? 1, kills: e.kills > 0 ? e.kills : undefined, muts: cleanMuts(e.muts), apex: e.apex && e.apex > 0 ? e.apex : undefined };
    }
    for (const [id, j] of Object.entries(blob?.seen ?? {})) if (BEAST_IDS.has(id) && !fresh.seen[id as EnemyId]) fresh.seen[id as EnemyId] = { count: Math.max(1, j.count), first: j.first, floor: j.floor };
    for (const id of career.achievements) fresh.ach[id] = { at: 0 };
    for (const [id, at] of Object.entries(blob?.ach ?? {})) fresh.ach[id] = { at };
    if (this.bound) {
      const cur = this.data;
      for (const l of cur.logs) if (!fresh.logs.includes(l)) fresh.logs.push(l);
      for (const n of cur.notes) if (!fresh.notes.includes(n)) fresh.notes.push(n);
      for (const [k, v] of Object.entries(cur.ach)) fresh.ach[k] ??= v;
      for (const [k, v] of Object.entries(cur.progress)) fresh.progress[k] = Math.max(fresh.progress[k] ?? 0, v);
      for (const [k, r] of Object.entries(cur.seen)) { const f = fresh.seen[k as EnemyId]; if (!f && r) fresh.seen[k as EnemyId] = r; else if (f && r) { f.count = Math.max(f.count, r.count); f.kills = Math.max(f.kills ?? 0, r.kills ?? 0) || undefined; f.muts = cleanMuts([...(f.muts ?? []), ...(r.muts ?? [])]); f.apex = Math.max(f.apex ?? 0, r.apex ?? 0) || undefined; } }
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

  private knownBeforeRun = new Set<EnemyId>();
  private revealedThisRun = new Set<EnemyId>();

  /** Snapshot already-known archetypes at run start so brand-new creatures stay unnamed until first hit (B08). */
  beginRun() {
    this.runUnlocks = [];
    this.knownBeforeRun = new Set(Object.keys(this.data.seen) as EnemyId[]);
    this.revealedThisRun.clear();
  }
  /** Reveal an archetype's name/bar in the current run (called on first hit or kill). */
  reveal(id: EnemyId) { this.revealedThisRun.add(id); }
  /** True if the player already knew this archetype before this run, or has hit/killed it this run. */
  isRevealed(id: EnemyId): boolean { return this.knownBeforeRun.has(id) || this.revealedThisRun.has(id); }

  hasSeen(id: EnemyId) { return !!this.data.seen[id]; }
  seenCount() { return Object.keys(this.data.seen).length; }
  hasLog(id: string) { return this.data.logs.includes(id); }
  hasNote(id: string) { return this.data.notes.includes(id); }
  /** A wall note was read in the mine: add it to the journal (once). */
  noteFound(id: string): boolean {
    if (!NOTE_BY_ID.has(id) || this.hasNote(id)) return false;
    this.data.notes.push(id); this.save(); return true;
  }
  /** Ground Truth notebook (S10): true if unlocked directly or implied by an already-earned career achievement. */
  hasGroundTruth(id: string): boolean {
    if (this.data.groundTruth.includes(id)) return true;
    if (id === "gt_hum" && this.hasAch("c_shatter")) return true;
    if (id === "gt_crate" && this.hasAch("c_fake_crate")) return true;
    if (id === "gt_foreman" && this.hasAch("c_foreman")) return true;
    if (id === "gt_depth" && this.hasAch("c_floor_3")) return true;
    return false;
  }
  /** Unlock a Ground Truth entry once. Returns true if newly recorded. */
  noteGroundTruth(id: string): boolean {
    if (!GT_IDS.has(id) || this.data.groundTruth.includes(id)) return false;
    this.data.groundTruth.push(id); this.save(); return true;
  }
  /** Credit Ground Truth entries retroactively from a finished run's observations. */
  recordRunGroundTruth(run: { floor: number; extracted: boolean; collapsed: boolean; foremanSeen: boolean; fakesSpotted?: number; anchored?: number; clasps?: number }): string[] {
    const added: string[] = [];
    const credit = (id: string) => { if (this.noteGroundTruth(id)) added.push(id); };
    const spotted = run.fakesSpotted ?? 0;
    const anchored = run.anchored ?? 0;
    if (spotted >= 1) credit("gt_hum");
    if (spotted >= 2 || anchored >= 1) credit("gt_door");
    if (spotted >= 3) credit("gt_count");
    if ((run.clasps ?? 0) >= 1) credit("gt_clasp");
    if (run.foremanSeen) credit("gt_foreman");
    if (run.floor >= 3) credit("gt_depth");
    if (run.extracted && run.collapsed) credit("gt_collapse");
    return added;
  }
  groundTruthCount() { return GROUND_TRUTH_ENTRIES.filter((g) => this.hasGroundTruth(g.id)).length; }
  hasAch(id: string) { return !!this.data.ach[id]; }
  progress(id: string) { return this.data.progress[id] ?? 0; }

  /** new to the field guide and not yet shown its first sight (the run tracker records a creature before the miner has looked at it) */
  readonly unsighted = new Set<EnemyId>();
  noteSeen(id: EnemyId, floor: number) {
    const cur = this.data.seen[id];
    if (cur) { cur.count++; if (cur.count % 25 !== 0) return; this.save(); return; } // cheap: persist rarely
    this.data.seen[id] = { count: 1, first: Date.now(), floor };
    this.unsighted.add(id);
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
    this.announce({ kind: "log", id: next.id, title: next.title });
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
    if (announce && def) this.announce({ kind: "achievement", id, name: def.name, desc: def.desc });
    this.save();
  }

  /** Record a mutation idx seen or killed on an archetype (`bestiary.mut`). Unknown / out-of-range idxs are ignored. */
  noteMutation(id: EnemyId, mut: number) {
    if (!Number.isInteger(mut) || mut < 1 || mut > 30) return;
    const r = this.data.seen[id] ?? (this.data.seen[id] = { count: 1, first: Date.now(), floor: 1 });
    if (r.muts?.includes(mut)) return;
    r.muts = cleanMuts([...(r.muts ?? []), mut]); this.save();
  }
  /** Mutations known for an archetype (sorted idxs). */
  mutationsSeen(id: EnemyId): number[] { return this.data.seen[id]?.muts ?? []; }

  /** Record a creature kill reported by the server (`bestiary` message with how: "killed"). */
  noteKill(id: EnemyId) {
    this.reveal(id);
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
      if (typeof o.mut === "number") this.noteMutation(id as EnemyId, o.mut);
    }
  }

  total() { return ACHIEVEMENTS.length + SERVER_ACHIEVEMENTS.length; }
  unlockedCount() { return [...ACHIEVEMENTS, ...SERVER_ACHIEVEMENTS].filter((a) => this.hasAch(a.id)).length; }
  /** Forget everything (debug / settings "reset journal"). */
  reset() { this.data = { seen: {}, logs: [], notes: [], groundTruth: [], ach: {}, progress: {} }; this.save(); }
}
export const journal = new Journal();
