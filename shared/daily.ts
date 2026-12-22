import { MUTATORS, pickUniversalMutators } from "./mutators";
import { mulberry32 } from "./rng";
/** Daily seeded run: everyone who picks "Daily" on the same UTC date descends the same mine. */
export function dailyId(d: Date = new Date()): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** FNV-1a over "stratum-daily:<YYYY-MM-DD>" -> uint32 run seed. */
export function dailySeed(id: string = dailyId()): number {
  let h = 0x811c9dc5;
  const s = `stratum-daily:${id}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

// ───────────── Daily / weekly mutators and streak helpers (pure, deterministic) ─────────────


const fnv = (s: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
};

/** ISO-8601 week of a UTC date as "YYYY-Www" (weeks start Monday UTC; the week-year is the year of its Thursday). */
export function weeklyId(d: Date = new Date()): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
/** Run seed for the weekly contract: FNV-1a over "stratum-weekly:<YYYY-Www>". */
export function weeklySeed(id: string = weeklyId()): number { return fnv(`stratum-weekly:${id}`); }

/** The day's two non-conflicting forced mutators (universal: ignores rank). */
export function dailyMutators(id: string = dailyId()): string[] {
  const rng = mulberry32(fnv(`stratum-daily-mut:${id}`));
  const pool = MUTATORS.map((m) => m.id);
  const first = pool.splice(Math.floor(rng() * pool.length), 1)[0]!;
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
  return pickUniversalMutators([first, ...pool]).slice(0, 2);
}

const PLACE_A = ["Drowned", "Hollow", "Quiet", "Salted", "Broken", "Black", "Whispering", "Last", "Cold", "Crooked", "Buried", "Ashen"];
const PLACE_B = ["Stair", "Gallery", "Seam", "Shaft", "Drift", "Chapel", "Sump", "Crosscut", "Winze", "Vein", "Landing"];
/** The name of a day's mine, the same for everyone. */
export function dailyName(id: string = dailyId()): string {
  const rng = mulberry32(fnv(`stratum-daily-name:${id}`));
  const pick = (l: string[]) => l[Math.floor(rng() * l.length)]!;
  return `The ${pick(PLACE_A)} ${pick(PLACE_B)}`;
}
/** The week's three non-conflicting mutators (universal). Weekly runs also force tier 1. */
export function weeklyMutators(id: string = weeklyId()): string[] {
  const rng = mulberry32(fnv(`stratum-weekly-mut:${id}`));
  const pool = MUTATORS.map((m) => m.id);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
  return pickUniversalMutators(pool).slice(0, 3);
}
export const WEEKLY_TIER = 1;

/** Whole UTC days from dayId `a` to `b` ("YYYY-MM-DD"). NaN for malformed input. */
export function dayDiff(a: string, b: string): number {
  const pa = Date.parse(`${a}T00:00:00Z`), pb = Date.parse(`${b}T00:00:00Z`);
  return Math.round((pb - pa) / 86_400_000);
}
