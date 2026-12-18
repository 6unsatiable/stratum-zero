import { UPGRADES, type CharacterConfig, type ProfileData } from "@stratum/shared";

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
  resScale: number;
  subtitles: boolean;
  showStats: boolean;
}

export interface Meta {
  cash: number;
  upgrades: Record<string, number>;
  name: string;
  character: CharacterConfig;
  settings: Settings;
  /** lifetime stats shown in the hub */
  stats: { runs: number; extracts: number; deepest: number; totalEarned: number };
}

const KEY = "stratum-zero/meta/v1";

export const DEFAULT_CHARACTER: CharacterConfig = {
  bodyBuild: 1, headStyle: 0, hairStyle: 1, skinTone: "#c68642", helmet: 0, lampTint: "#fff2cc",
  outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic",
};
export const DEFAULT_SETTINGS: Settings = { sensitivity: 1, touchSensitivity: 1, volume: 0.8, musicVolume: 0.7, sfxVolume: 1, muted: false, jitter: true, resScale: 0.42, subtitles: true, showStats: false };

export const SKIN_TONES = ["#f1c9a5", "#e0b090", "#c68642", "#b07a52", "#8d5a3b", "#6b4a32", "#4a3222", "#d9b99b"];
export const COAT_COLORS = ["#6b4f2a", "#5a6b4a", "#4a5f6a", "#8a3a2a", "#6a5a3c", "#3b3a4a", "#9a8a5a", "#2e3036"];
export const LAMP_TINTS: CharacterConfig["lampTint"][] = ["#fff2cc", "#d8f0ff", "#ffd6a5"];

/** Cosmetic unlocks (shop upgrade "cosmetics"): helmets 2-3, outerwear 2-3, charms 2-3. */
export function cosmeticLocked(field: "helmet" | "outerwear" | "charm", value: number, upgrades: Record<string, number>): boolean {
  return value >= 2 && (upgrades.cosmetics ?? 0) < 1;
}

const clampInt = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : d);
const hex = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);

export function sanitizeCharacter(raw: unknown, upgrades: Record<string, number> = {}): CharacterConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const c: CharacterConfig = {
    bodyBuild: clampInt(r.bodyBuild, 0, 2, 1) as CharacterConfig["bodyBuild"],
    headStyle: clampInt(r.headStyle, 0, 3, 0) as CharacterConfig["headStyle"],
    hairStyle: clampInt(r.hairStyle, 0, 4, 1) as CharacterConfig["hairStyle"],
    skinTone: hex(r.skinTone, DEFAULT_CHARACTER.skinTone),
    helmet: clampInt(r.helmet, 0, 3, 0) as CharacterConfig["helmet"],
    lampTint: (LAMP_TINTS as string[]).includes(r.lampTint as string) ? (r.lampTint as CharacterConfig["lampTint"]) : "#fff2cc",
    outerwear: clampInt(r.outerwear, 0, 3, 0) as CharacterConfig["outerwear"],
    coatColor: hex(r.coatColor, DEFAULT_CHARACTER.coatColor),
    gloveStyle: clampInt(r.gloveStyle, 0, 2, 0) as CharacterConfig["gloveStyle"],
    charm: clampInt(r.charm, 0, 3, 0) as CharacterConfig["charm"],
    trait: (["hypervigilant", "skeptic", "hauler", "quiet_step"] as const).includes(r.trait as never) ? (r.trait as CharacterConfig["trait"]) : "skeptic",
  };
  if (cosmeticLocked("helmet", c.helmet, upgrades)) c.helmet = 0;
  if (cosmeticLocked("outerwear", c.outerwear, upgrades)) c.outerwear = 0;
  if (cosmeticLocked("charm", c.charm, upgrades)) c.charm = 0;
  return c;
}

function sanitizeUpgrades(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const u of UPGRADES) {
    const v = raw && typeof raw === "object" ? (raw as Record<string, unknown>)[u.id] : 0;
    out[u.id] = clampInt(v, 0, u.costs.length, 0);
  }
  return out;
}

function load(): Meta {
  let raw: Record<string, unknown> = {};
  try { raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>; } catch { /* corrupt -> defaults */ }
  const upgrades = sanitizeUpgrades({}); // server-owned: never trust localStorage for upgrades
  const s = (raw.settings && typeof raw.settings === "object" ? raw.settings : {}) as Partial<Settings>;
  const st = (raw.stats && typeof raw.stats === "object" ? raw.stats : {}) as Partial<Meta["stats"]>;
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  return {
    cash: 0, // server-owned (see applyProfile)
    upgrades,
    name: typeof raw.name === "string" ? raw.name.slice(0, 16) : "",
    character: sanitizeCharacter(raw.character, upgrades),
    settings: {
      sensitivity: num(s.sensitivity, 0.2, 3, 1), touchSensitivity: num(s.touchSensitivity, 0.3, 3, 1), volume: num(s.volume, 0, 1, 0.8), musicVolume: num(s.musicVolume, 0, 1, 0.7), sfxVolume: num(s.sfxVolume, 0, 1, 1), muted: s.muted === true,
      jitter: s.jitter !== false, resScale: num(s.resScale, 0.25, 0.7, 0.42), subtitles: s.subtitles !== false, showStats: s.showStats === true,
    },
    stats: { runs: clampInt(st.runs, 0, 1e9, 0), extracts: clampInt(st.extracts, 0, 1e9, 0), deepest: clampInt(st.deepest, 0, 1e9, 0), totalEarned: clampInt(st.totalEarned, 0, 1e12, 0) },
  };
}

class MetaStore {
  data: Meta = load();
  private subs = new Set<() => void>();
  /** Resumable run advertised by the server profile (null = none). Not persisted. */
  resume: { floor: number; mode?: string } | null = null;
  /** Persisted career (stats, achievements, bestiary) from the server profile; null for guests. */
  career: ProfileData | null = null;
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
  applyProfile(p: { cash: number; upgrades: Record<string, number>; character: CharacterConfig | null; hasRunSave: boolean; resumeFloor?: number; resumeMode?: string; career?: ProfileData }) {
    this.career = p.career ?? null;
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
  setName(n: string) { this.data.name = n.slice(0, 16); this.save(); }
}
export const meta = new MetaStore();
