import { floorSeed, mulberry32 } from "./rng";
import type { ContractView, Superlative, TestimonyEntry } from "./protocol";
import type { RunStats } from "./achievements";

/** Squad-wide stat a contract watches (summed over all miners, measured as a delta from floor start). */
export type ContractMetric = "kills" | "ore" | "secrets" | "doors" | "fuses" | "dissolved" | "revives";
export interface ContractDef { id: string; name: string; desc: (target: number) => string; metric: ContractMetric; minFloor: number; target: (floor: number) => number; reward: (floor: number) => number; squad: boolean }

export const CONTRACTS: readonly ContractDef[] = [
  { id: "cull", name: "Cull", desc: (n) => `Kill ${n} creatures`, metric: "kills", minFloor: 1, target: (f) => (f < 4 ? 2 : 3 + Math.floor(f / 4)), reward: (f) => 60 + 20 * f, squad: true },
  { id: "dig", name: "Dig Deep", desc: (n) => `Mine ${n} ore veins`, metric: "ore", minFloor: 1, target: (f) => (f < 5 ? 2 : 3), reward: (f) => 50 + 15 * f, squad: false },
  { id: "snoop", name: "Snoop", desc: () => "Break into a secret room", metric: "secrets", minFloor: 2, target: () => 1, reward: (f) => 90 + 20 * f, squad: true },
  { id: "locksmith", name: "Locksmith", desc: (n) => `Unlock ${n} door${n > 1 ? "s" : ""}`, metric: "doors", minFloor: 2, target: (f) => (f >= 6 ? 2 : 1), reward: (f) => 70 + 20 * f, squad: false },
  { id: "myth", name: "Mythbuster", desc: (n) => `Dissolve ${n} hallucinations`, metric: "dissolved", minFloor: 3, target: (f) => (f >= 7 ? 3 : 2), reward: (f) => 80 + 20 * f, squad: false },
  { id: "power", name: "Lights On", desc: () => "Insert a fuse", metric: "fuses", minFloor: 4, target: () => 1, reward: (f) => 100 + 20 * f, squad: true },
];

/** Two distinct contracts for a floor, seeded so a daily seed gives everyone the same pair. */
export function pickContracts(runSeed: number, floor: number): ContractView[] {
  const rng = mulberry32((floorSeed(runSeed, floor) ^ 0xc0117ac7) >>> 0);
  const pool = CONTRACTS.filter((c) => c.minFloor <= floor);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
  return pool.slice(0, 2).map((c) => { const target = c.target(floor); return { id: c.id, name: c.name, desc: c.desc(target), target, reward: c.reward(floor), squad: c.squad }; });
}
export const metricOf = (id: string): ContractMetric | undefined => CONTRACTS.find((c) => c.id === id)?.metric;
export const statMetric = (s: RunStats, m: ContractMetric): number => {
  switch (m) {
    case "kills": return s.killsTotal; case "ore": return s.oreMined; case "secrets": return s.secretsFound; case "doors": return s.doorsUnlocked;
    case "fuses": return s.fusesInserted; case "dissolved": return s.hallucinationsDissolved; case "revives": return s.revives;
  }
};

// ───────────── Testimony ─────────────
export const TESTIMONY_RING = 120;
export const TESTIMONY_SHOWN = 24;
/** Keep the best `max` moments (by score), shown in chronological order. */
export function pickHighlights(log: readonly TestimonyEntry[], max = TESTIMONY_SHOWN): TestimonyEntry[] {
  return [...log].sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.tMs - b.tMs).slice(0, max).sort((a, b) => a.tMs - b.tMs);
}
export interface SuperInput { id: string; name: string; stats: RunStats }
export function superlatives(ps: readonly SuperInput[]): Superlative[] {
  const out: Superlative[] = [];
  const best = (id: string, title: string, val: (s: RunStats) => number, detail: (n: number) => string) => {
    let top: SuperInput | null = null, tv = 0;
    for (const p of ps) { const v = val(p.stats); if (v > tv) { tv = v; top = p; } }
    if (top) out.push({ id, title, playerId: top.id, name: top.name, detail: detail(tv) });
  };
  best("slayer", "Most Dangerous", (s) => s.killsTotal, (n) => `${n} kills`);
  best("guardian", "Guardian Angel", (s) => s.revives, (n) => `${n} revive${n > 1 ? "s" : ""}`);
  best("punching_bag", "Punching Bag", (s) => s.damageTaken, (n) => `${Math.round(n)} damage taken`);
  best("digger", "Digger", (s) => s.oreMined, (n) => `${n} veins mined`);
  best("skeptic", "Hardest to Fool", (s) => s.hallucinationsDissolved, (n) => `${n} lies dissolved`);
  best("anchor", "The Anchor", (s) => s.anchored ?? 0, (n) => `${n} lie${n > 1 ? "s" : ""} dissolved for the squad`);
  best("hand", "Hand to Hold", (s) => s.clasps ?? 0, (n) => `${n} clasp${n > 1 ? "s" : ""}`);
  return out;
}
