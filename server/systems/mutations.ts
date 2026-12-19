/**
 * Mutation numbers and the pure helpers behind each behaviour (enemies.md 3.3 / 4.2). Behaviour glue lives in enemyAI.ts
 * (it calls these at a handful of seams); everything here is deterministic / side-effect free so it unit-tests without a GameRoom.
 * Only ids in ACTIVE_MUTATIONS (shared/evolution.ts) are rolled; the other indexes stay reserved so the wire never changes.
 */
import { CELL_SIZE, SPRINT_SPEED, type EnemyId, type Rng } from "@stratum/shared";

export const MUT = { SLAG: 1, HOWLER: 2, LAMPWISE: 3, FLANKER: 4, SNIFFER: 5, ASHEN: 6, PATIENT: 7, CEILINGBORN: 8, HOLLOW: 9, GAUNT: 10, FLUENT: 11 } as const;

export interface Mods {
  speedK: number; hpK: number; dmgK: number;
  /** flinch immunity window after a flinch (ms) */
  flinchImmuneMs: number;
  /** hearing range multiplier */
  hearingK: number;
}
export const NEUTRAL_MODS: Readonly<Mods> = Object.freeze({ speedK: 1, hpK: 1, dmgK: 1, flinchImmuneMs: 600, hearingK: 1 });

export const ELITE = { hp: 1.6, dmg: 1.2, radius: 1.15, bossHp: 1.3 } as const;
/** hard caps from the director review: evolution hp multiplier x2.2 (non-apex), x4.0 total on mini-bosses */
export const HP_CAP = 2.2, BOSS_HP_CAP = 4.0;

/** Compose the stat modifiers of a mutation set (+ elite flag). `bossK` = the hp multiplier already applied by the spawner (mini-boss). */
export function buildMods(muts: readonly number[], elite: 0 | 1 | 2, bossK = 1): Mods {
  const m: Mods = { ...NEUTRAL_MODS };
  for (const i of muts) {
    if (i === MUT.SLAG) { m.hpK *= 1.35; m.speedK *= 0.9; m.dmgK *= 1.1; m.flinchImmuneMs = 1000; }
    else if (i === MUT.FLANKER) m.speedK *= 1.05;
    else if (i === MUT.SNIFFER) m.hearingK *= 1.3;
    else if (i === MUT.ASHEN) { m.hpK *= 0.8; m.speedK *= 1.12; }
    else if (i === MUT.GAUNT) { m.hpK *= 0.7; m.dmgK *= 1.3; m.speedK *= 1.25; }
  }
  if (elite >= 1) { m.hpK *= bossK > 1 ? ELITE.bossHp : ELITE.hp; m.dmgK *= ELITE.dmg; }
  m.hpK = Math.min(m.hpK, HP_CAP, BOSS_HP_CAP / bossK);
  return m;
}

/** Speed after mutation + mutator multipliers. Non-hounds never exceed SPRINT_SPEED - 0.3 because of a multiplier (never lowers a stock speed). */
export function capSpeed(arch: EnemyId, base: number, k: number): number {
  const v = base * k;
  if (k <= 1 || arch === "spiral_hound") return v;
  return Math.min(v, Math.max(base, SPRINT_SPEED - 0.3));
}

/** Every mutation that raises lethality keeps a readable tell of at least this many ms (Infinity = always-visible trait). */
export const MIN_TELL_MS = 1200;
export const HOWL = { windMs: 1200, radiusCells: 20, maxWake: 4, squadCdMs: 60_000, lucidity: 2 } as const;
export const PATIENT = { stalkM: 14, stalkBandM: 2, isoM: 8, isoMs: 4000, peekMs: 2000, peekCdMs: 30_000 } as const;
export const SNIFF = { quietMs: 45_000, baseGrowlMs: [3000, 5000], snifferGrowlMs: [2000, 3000], minGrowlMs: 2000, visitPauseMs: 1500, baseVisits: 1, snifferVisits: 3 } as const;
export const FLANK = { pathAhead: 6, giveUpMs: 1500, minDistM: 6 } as const;
export const HOLLOW = { gazeDeg: 30, speedK: 1.35, range: 30 } as const;
export const EMERGE_MS = 900;
export const HOLD_STRIKE_MS = 200;

export const TELL_MS: Readonly<Record<number, number>> = {
  [MUT.SLAG]: Infinity,            // ember seam + furnace loop, always on
  [MUT.HOWLER]: HOWL.windMs,       // 1.2 s head-back windup, cancelled by a flinch
  [MUT.FLANKER]: Infinity,         // the pack splitting is observable
  [MUT.SNIFFER]: SNIFF.minGrowlMs, // growl before it checks a hiding place
  [MUT.PATIENT]: PATIENT.peekMs,   // visible edge peek before the strike
  [MUT.HOLLOW]: Infinity,          // frozen pose whenever watched
};

export const rangeMs = (rng: Rng, r: readonly number[]): number => r[0]! + rng() * (r[1]! - r[0]!);
export function growlMs(rng: Rng, sniffer: boolean): number {
  const v = Math.round(rangeMs(rng, sniffer ? SNIFF.snifferGrowlMs : SNIFF.baseGrowlMs));
  return Math.max(SNIFF.minGrowlMs, v);
}

export const maskOf = (muts: readonly number[]): number => muts.reduce((m, i) => (i > 0 && i <= 30 ? m | (1 << i) : m), 0);

interface Pt { id: string; x: number; z: number }
/** The up-to-`maxWake` nearest candidates inside the howl radius (ties broken by id so it is deterministic). */
export function howlTargets(from: { x: number; z: number }, cands: readonly Pt[]): Pt[] {
  const r = HOWL.radiusCells * CELL_SIZE;
  return cands
    .map((c) => ({ c, d: Math.hypot(c.x - from.x, c.z - from.z) }))
    .filter((o) => o.d <= r)
    .sort((a, b) => a.d - b.d || (a.c.id < b.c.id ? -1 : 1))
    .slice(0, HOWL.maxWake).map((o) => o.c);
}

/**
 * Cells hound #2 must avoid: leader's next `pathAhead` path cells plus a 1-cell ring, except the goal neighbourhood
 * (the pack still converges on the victim). Returned as flat cell indices (cy * w + cx).
 */
export function flankBlockCells(leaderPath: ReadonlyArray<readonly [number, number]>, goal: readonly [number, number], w: number, h: number): Set<number> {
  const out = new Set<number>();
  for (const [cx, cy] of leaderPath.slice(0, FLANK.pathAhead)) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > 1) continue; // plus-shaped ring keeps corridors passable diagonally
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      if (Math.abs(x - goal[0]) + Math.abs(y - goal[1]) <= 2) continue;
      out.add(y * w + x);
    }
  }
  return out;
}

/** Hound index ordering for flanking: lowest id leads, everyone else routes around it. */
export const isFlankFollower = (selfId: string, huntingIds: readonly string[]): boolean => huntingIds.some((id) => id < selfId);

/**
 * Peek spot: a walkable point within `maxCells` of the enemy whose straight line to the target is blocked, but is open
 * from a 0.9 m lateral offset (so only a sliver of it shows past the corner). `clear` = LOS predicate.
 */
export function findPeekSpot(
  ex: number, ez: number, tx: number, tz: number, maxCells: number,
  isOpen: (cx: number, cy: number) => boolean, clear: (ax: number, az: number, bx: number, bz: number) => boolean,
): [number, number] | null {
  const ecx = Math.floor(ex / CELL_SIZE), ecy = Math.floor(ez / CELL_SIZE);
  const dx = tx - ex, dz = tz - ez, l = Math.hypot(dx, dz) || 1;
  const px = -dz / l, pz = dx / l; // lateral axis
  let best: [number, number] | null = null, bs = Infinity;
  for (let cy = ecy - maxCells; cy <= ecy + maxCells; cy++) for (let cx = ecx - maxCells; cx <= ecx + maxCells; cx++) {
    if (!isOpen(cx, cy)) continue;
    const x = (cx + 0.5) * CELL_SIZE, z = (cy + 0.5) * CELL_SIZE;
    if (clear(x, z, tx, tz)) continue;
    const ok = clear(x + px * 0.9, z + pz * 0.9, tx, tz) || clear(x - px * 0.9, z - pz * 0.9, tx, tz);
    if (!ok) continue;
    const s = Math.hypot(x - ex, z - ez) + Math.abs(Math.hypot(x - tx, z - tz) - PATIENT.stalkM) * 0.5;
    if (s < bs) { bs = s; best = [x, z]; }
  }
  return best;
}

