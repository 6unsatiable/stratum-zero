import * as shared from "@stratum/shared";
import { UPGRADES, DEFAULT_CHARACTER, SKIN_TONES, COAT_COLORS, LAMP_TINTS, cosmeticLocked, sanitizeCharacterConfig, type CharacterConfig, type EchoRecord, type ProfileData, type QuestState, type StreakState, type LoadoutView } from "@stratum/shared";

// ───────── depth / progression helpers (pure, unit-tested in meta.test.ts) ─────────
/** Display shape of a mutator. `shared/mutators.ts` (P5) exports `MUTATORS` of this shape (a superset); until it lands the spec table below is used. */
export interface MutatorInfo { id: string; name: string; desc: string; scoreMult: number; unlockRank: number; conflicts?: string[] }
export const MAX_PICKED_MUTATORS = 3;
export const FALLBACK_MUTATORS: readonly MutatorInfo[] = [
  { id: "glass_lamp", name: "Glass Lamp", desc: "Lamp battery drains 2x; the beam burns 20% brighter.", scoreMult: 0.10, unlockRank: 2 },
  { id: "ghost_shift", name: "Ghost Shift", desc: "No hallucinations until floor 4, then 1.5x as many.", scoreMult: 0.05, unlockRank: 3 },
  { id: "one_pick", name: "One Pick", desc: "Only one melee weapon per run; pickaxe hits 30% harder.", scoreMult: 0.10, unlockRank: 4 },
  { id: "pay_day", name: "Pay Day", desc: "Loot is worth 1.5x, but picking it up makes noise.", scoreMult: 0.20, unlockRank: 5 },
  { id: "heavy_sleeper", name: "Heavy Sleeper", desc: "Lucidity drains 1.5x; pills restore 50% more.", scoreMult: 0.15, unlockRank: 6 },
  { id: "hunted", name: "Hunted", desc: "The Foreman starts the hunt at 60% collapse remaining.", scoreMult: 0.25, unlockRank: 8 },
];
/** Catalog actually shown: the shared registry when present, else the fallback. Read dynamically so this file builds before and after P5 lands. */
export function mutatorCatalog(): readonly MutatorInfo[] {
  const m = (shared as unknown as Record<string, unknown>).MUTATORS;
  if (Array.isArray(m) && m.length) {
    const ok = m.filter((x): x is MutatorInfo => !!x && typeof (x as MutatorInfo).id === "string" && typeof (x as MutatorInfo).scoreMult === "number");
    if (ok.length) return [...ok].sort((a, b) => a.unlockRank - b.unlockRank);
  }
  return FALLBACK_MUTATORS;
}
/** Score multiplier shown on the picker: 1 + sum, capped 3.0 (mirrors shared mutatorScoreMult). */
export function scoreMultOf(ids: readonly string[], cat: readonly MutatorInfo[] = mutatorCatalog()): number {
  let t = 0; for (const id of ids) t += cat.find((m) => m.id === id)?.scoreMult ?? 0;
  return Math.round(Math.min(3, 1 + t) * 100) / 100;
}
export type PickResult = { next: string[]; why: "" | "locked" | "conflict" | "full" | "unknown" };
/** Toggle one mutator in a pick list: enforces rank, conflicts (either direction) and the max-3 cap. Removing always works. */
export function togglePick(picked: readonly string[], id: string, rank: number, cat: readonly MutatorInfo[] = mutatorCatalog()): PickResult {
  if (picked.includes(id)) return { next: picked.filter((x) => x !== id), why: "" };
  const def = cat.find((m) => m.id === id);
  if (!def) return { next: [...picked], why: "unknown" };
  if (def.unlockRank > rank) return { next: [...picked], why: "locked" };
  const clash = picked.some((p) => def.conflicts?.includes(p) || cat.find((m) => m.id === p)?.conflicts?.includes(id));
  if (clash) return { next: [...picked], why: "conflict" };
  if (picked.length >= MAX_PICKED_MUTATORS) return { next: [...picked], why: "full" };
  return { next: [...picked, id], why: "" };
}
/** Drop picks that are no longer allowed (rank fell after a wipe, catalog changed). Keeps order. */
export function prunePicks(picked: readonly string[], rank: number, cat: readonly MutatorInfo[] = mutatorCatalog()): string[] {
  let out: string[] = [];
  for (const id of picked) { if (out.includes(id)) continue; const r = togglePick(out, id, rank, cat); if (!r.why) out = r.next; }
  return out;
}
const RANK_BANDS: Array<[number, string]> = [[0, "Greenhorn"], [3, "Digger"], [6, "Hand"], [10, "Timberman"], [15, "Shift Lead"], [20, "Deep Hand"], [30, "Foreman"], [40, "Veteran Foreman"], [50, "Lamplighter"], [60, "Stratum Zero"]];
export function rankTitle(rank: number): string {
  let t = RANK_BANDS[0]![1]; for (const [r, n] of RANK_BANDS) if (rank >= r) t = n; return t;
}
/** 0..1 fill of the xp bar. */
export const xpFill = (into: number, need: number): number => (need > 0 ? Math.max(0, Math.min(1, into / need)) : 0);
/** Rank-gate text for a Dread tier. Mirrors the server rule loosely (server is authoritative): I = rank 6 or one extraction, II = rank 12, III = rank 20, each also needing the previous tier cleared. */
export const TIER_RANK_GATE = [0, 6, 12, 20] as const;
export function tierGate(tier: number, rank: number, career: Pick<ProfileData, "extractions" | "maxTier"> | null): { ok: boolean; text: string } {
  if (tier <= 0) return { ok: true, text: "" };
  const t = Math.min(3, Math.floor(tier));
  const cleared = career ? (career.extractions > 0 ? Math.min(3, (career.maxTier ?? 0) + 1) : 0) : 0;
  const need = TIER_RANK_GATE[t]!;
  if (t === 1) return rank >= need || cleared >= 1 ? { ok: true, text: "" } : { ok: false, text: `Rank ${need} or one extraction` };
  if (rank < need) return { ok: false, text: `Rank ${need} required` };
  if (cleared < t) return { ok: false, text: `Extract on ${["", "Dread I", "Dread II"][t - 1]} first` };
  return { ok: true, text: "" };
}
/** Pretty name for an unlock id (UNLOCKS from P5 when present, else title-cased id). */
export function unlockName(id: string): string {
  const u = (shared as unknown as Record<string, unknown>).UNLOCKS;
  if (Array.isArray(u)) { const f = u.find((x) => x && (x as { id?: string }).id === id) as { name?: string } | undefined; if (f?.name) return f.name; }
  return id.replace(/[_:.-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
/** Unlocks reached at exactly this rank range, for the "next unlock" tease (P5 `unlockedAt`; absent -> null). */
export function nextUnlockTease(rank: number): { rank: number; name: string } | null {
  const arr = (shared as unknown as Record<string, unknown>).UNLOCKS;
  if (!Array.isArray(arr)) return null;
  let best: { rank: number; name: string } | null = null;
  for (const x of arr as Array<{ rank: number; name: string }>) if (typeof x?.rank === "number" && x.rank > rank && (!best || x.rank < best.rank)) best = { rank: x.rank, name: x.name };
  return best;
}
export interface Progress { rank: number; xp: number; xpInto: number; xpNeed: number; unlocks: string[]; quests: QuestState | null; streak: StreakState | null; loadout: LoadoutView | null }
export const NO_PROGRESS: Readonly<Progress> = Object.freeze({ rank: 0, xp: 0, xpInto: 0, xpNeed: 0, unlocks: [] as string[], quests: null, streak: null, loadout: null });

/** Persistent meta-progression + preferences, stored in localStorage. */
export interface Settings {
  /** mouse look multiplier (1 = default) */
  sensitivity: number;
  /** touch look multiplier */
  touchSensitivity: number;
  /** master volume 0..1 */
  volume: number;
  /** music / sfx bus volumes 0..1 and global mute (M key) */
  musicVolume: number; sfxVolume: number; muted: boolean;
  /** PS1 vertex snapping */
  jitter: boolean;
  /** internal render-target scale (fraction of viewport width) */
  /** replaces the old 0.25..0.7 `resScale`, whose saved value would keep existing players blurry */
  renderScale: number;
  subtitles: boolean;
  showStats: boolean;
}

export interface Meta {
  cash: number;
  upgrades: Record<string, number>;
  name: string;
  character: CharacterConfig;
  /** creator "locker": saved outfit slots (device-local, shape-validated; unlock tiers are re-checked on load) */
  outfits: Array<CharacterConfig | null>;
  settings: Settings;
  /** lifetime stats shown in the hub */
  stats: { runs: number; extracts: number; deepest: number; totalEarned: number };
}

const KEY = "stratum-zero/meta/v1";
export const OUTFIT_SLOTS = 5;

export { DEFAULT_CHARACTER };
export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, touchSensitivity: 1, volume: 0.8, musicVolume: 0.7, sfxVolume: 1, muted: false, jitter: true, renderScale: 1, subtitles: true, showStats: false };

export { SKIN_TONES, COAT_COLORS, LAMP_TINTS, cosmeticLocked };

const clampInt = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : d);

/** Same sanitizer the server runs (shared/cosmetics.ts): old saves load unchanged, locked premium items reset. */
export function sanitizeCharacter(raw: unknown, upgrades: Record<string, number> = {}): CharacterConfig { return sanitizeCharacterConfig(raw, upgrades); }

function sanitizeUpgrades(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of UPGRADES) {
    const v = raw && typeof raw === "object" ? (raw as Record<string, unknown>)[u.id] : 0;
    out[u.id] = clampInt(v, 0, u.costs.length, 0);
  }
  return out;
}

export function loadMeta(): Meta {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) raw = parsed as Record<string, unknown>;
  } catch { /* corrupt -> defaults */ }
  const upgrades = sanitizeUpgrades({}); // server-owned: never trust localStorage for upgrades
  const s = (raw.settings && typeof raw.settings === "object" ? raw.settings : {}) as Partial<Settings>;
  const st = (raw.stats && typeof raw.stats === "object" ? raw.stats : {}) as Partial<Meta["stats"]>;
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  return {
    cash: 0, // server-owned (see applyProfile)
    upgrades,
    name: typeof raw.name === "string" ? raw.name.slice(0, 16) : "",
    character: sanitizeCharacter(raw.character, upgrades),
    outfits: Array.from({ length: OUTFIT_SLOTS }, (_, i) => { const o = Array.isArray(raw.outfits) ? raw.outfits[i] : null; return o && typeof o === "object" ? sanitizeCharacterConfig(o, null) : null; }),
    settings: {
      sensitivity: num(s.sensitivity, 0.2, 3, 1), touchSensitivity: num(s.touchSensitivity, 0.3, 3, 1), volume: num(s.volume, 0, 1, 0.8), musicVolume: num(s.musicVolume, 0, 1, 0.7), sfxVolume: num(s.sfxVolume, 0, 1, 1), muted: s.muted === true,
      jitter: s.jitter !== false, renderScale: num(s.renderScale, 0.35, 1, 1), subtitles: s.subtitles !== false, showStats: s.showStats === true,
    },
    stats: { runs: clampInt(st.runs, 0, 1e9, 0), extracts: clampInt(st.extracts, 0, 1e9, 0), deepest: clampInt(st.deepest, 0, 1e9, 0), totalEarned: clampInt(st.totalEarned, 0, 1e12, 0) },
  };
}

class MetaStore {
  data: Meta = loadMeta();
  private subs = new Set<() => void>();
  /** Resumable run advertised by the server profile (null = none). Not persisted. */
  resume: { floor: number; mode?: string } | null = null;
  /** Persisted career (stats, achievements, bestiary) from the server profile; null for guests. */
  career: ProfileData | null = null;
  /** SOUL B1: persisted recent echoes for the Hub Memorial Wall (accounts only). */
  echoes: EchoRecord[] = [];
  /** the monster that got you, and the ones you have put down */
  grudge?: import("@stratum/shared").Grudge;
  settled: string[] = [];
  /** Server-owned progression spine (rank / xp / unlocks / orders / streak). Zeroed for guests. */
  progress: Progress = { ...NO_PROGRESS, unlocks: [] };
  /** Today's server-announced mutators (GET /api/today, best effort; empty offline). */
  today: { dayId: string; mutators: string[]; weekId?: string; weeklyMutators?: string[] } | null = null;
  /** Best-effort fetch of today's mutators for the hub headline; failures are silent. */
  async refreshToday(): Promise<void> {
    try {
      const r = await fetch("/api/today", { cache: "no-store" }); if (!r.ok) return;
      const j = (await r.json()) as { dayId?: unknown; mutators?: unknown; weekId?: unknown; weeklyMutators?: unknown };
      const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 3) : []);
      this.today = { dayId: typeof j.dayId === "string" ? j.dayId : "", mutators: ids(j.mutators), weekId: typeof j.weekId === "string" ? j.weekId : undefined, weeklyMutators: ids(j.weeklyMutators) };
      this.subs.forEach((f) => f());
    } catch { /* offline / endpoint not deployed yet */ }
  }
  /** Wired by Game: purchases and character edits go to the server. */
  buyHandler: (id: string) => Promise<boolean> = async () => false;
  characterHandler: (c: CharacterConfig) => void = () => {};
  save() { try { const { cash: _c, upgrades: _u, ...persist } = this.data; localStorage.setItem(KEY, JSON.stringify(persist)); } catch { /* private mode */ } this.subs.forEach((f) => f()); }
  subscribe(f: () => void) { this.subs.add(f); return () => this.subs.delete(f); }

  upgradeLevel(id: string) { return this.data.upgrades[id] ?? 0; }
  /** Cost of the next level or null when maxed. */
  nextCost(id: string): number | null {
    const u = UPGRADES.find((x) => x.id === id); if (!u) return null;
    return u.costs[this.upgradeLevel(id)] ?? null;
  }
  /** Ask the server to buy; local state only changes when the server's profile comes back. */
  buy(id: string): Promise<boolean> {
    const cost = this.nextCost(id);
    if (cost === null || this.data.cash < cost) return Promise.resolve(false);
    return this.buyHandler(id);
  }
  /** Apply the server-owned profile (cash, upgrades, character). Never written to localStorage. */
  applyProfile(p: { cash: number; upgrades: Record<string, number>; character: CharacterConfig | null; hasRunSave: boolean; resumeFloor?: number; resumeMode?: string; career?: ProfileData; rank?: number; xp?: number; xpInto?: number; xpNeed?: number; unlocks?: string[]; quests?: QuestState; streak?: StreakState; loadout?: LoadoutView; echoes?: EchoRecord[]; grudge?: import("@stratum/shared").Grudge; settled?: string[] }) {
    this.grudge = p.grudge; this.settled = p.settled ?? [];
    this.career = p.career ?? null;
    this.echoes = Array.isArray(p.echoes) ? p.echoes : [];
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
    this.progress = {
      rank: Math.floor(n(p.rank ?? p.career?.rank)), xp: n(p.xp ?? p.career?.xp), xpInto: n(p.xpInto), xpNeed: n(p.xpNeed),
      unlocks: Array.isArray(p.unlocks) ? p.unlocks.filter((x) => typeof x === "string").slice(0, 200) : [],
      quests: p.quests ?? null, streak: p.streak ?? null, loadout: p.loadout ?? null,
    };
    this.data.cash = clampInt(p.cash, 0, 1e9, 0);
    this.data.upgrades = sanitizeUpgrades(p.upgrades);
    if (p.character) this.data.character = sanitizeCharacter(p.character, this.data.upgrades);
    this.resume = p.hasRunSave ? { floor: p.resumeFloor ?? 1, mode: p.resumeMode } : null;
    this.subs.forEach((f) => f());
  }
  /** Career numbers for the menus: the server's persisted career when signed in, otherwise this device's local guest tally. */
  runStats(): { runs: number; extracts: number; deepest: number; totalEarned: number } {
    const c = this.career;
    if (c) return { runs: c.runs, extracts: c.extractions, deepest: Math.max(c.bestFloor, c.bestEndlessFloor), totalEarned: c.totalEarned };
    return this.data.stats;
  }
  /** Back to a blank throwaway state (logout / guest). */
  clearProfile() { this.applyProfile({ cash: 0, upgrades: {}, character: null, hasRunSave: false }); }
  recordRun(r: { extracted: boolean; floor: number; earned: number }) {
    const s = this.data.stats;
    s.runs++; if (r.extracted) s.extracts++; s.deepest = Math.max(s.deepest, r.floor); s.totalEarned += r.earned;
    this.save();
  }
  setCharacter(c: CharacterConfig) { this.data.character = c; this.save(); this.characterHandler(c); }
  setOutfit(i: number, c: CharacterConfig | null) { if (i >= 0 && i < OUTFIT_SLOTS) { this.data.outfits[i] = c ? sanitizeCharacterConfig(c, null) : null; this.save(); } }
  setName(n: string) { this.data.name = n.slice(0, 16); this.save(); }
}
export const meta = new MetaStore();
