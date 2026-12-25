import { CELL_SIZE, CAMPAIGN_FLOORS } from "./constants";
import { bfs, type Level } from "./levelGen";
import { beatData } from "./pacingCurve";
import { mulberry32, rngShuffle } from "./rng";

/**
 * Mid-run depth (P17): where the Lamplighter trader, the repair bench, the Idol Altar and the wall notes sit on a floor, plus
 * the price / recipe tables the server runtime and the trade panel share. Pure and deterministic: its own PRNG stream
 * (`seed ^ 0x4d1d7a11`), never touches `level.features`, so existing layout hashes are unchanged. Client and server compute
 * the same cells (the client needs them so Occupant dens avoid trader / bench rooms).
 */
export interface MidrunSpot { cx: number; cy: number; room: number }
export interface MidrunPlacement {
  trader: MidrunSpot | null;
  bench: MidrunSpot | null;
  altar: MidrunSpot | null;
  /** candidate cells for wall notes, best first; the server takes `noteCount` of them */
  notes: Array<[number, number]>;
  noteCount: number;
}

/** metres: no hostile spawns inside this radius of a trader / bench (hunters may still walk in: tension) */
export const MIDRUN_SAFE_RADIUS = 14;
/** a player further than this from the open stall loses the panel (the server also enforces <= TRADE_RANGE per action) */
export const TRADE_RANGE = 3.2;
export const TRADE_WALKAWAY = 4.6;
export const TRADER_TX_CAP = 12;
export const SELL_RATE = 0.6;
/** wall notes keep this many cells (euclidean) away from any floor hazard */
const NOTE_HAZARD_CLEAR = 3;

export const traderOnFloor = (floor: number): boolean => (floor > CAMPAIGN_FLOORS ? floor % 2 === 0 : beatData(floor).trader !== "none");
export const benchOnFloor = (floor: number): boolean => (floor > CAMPAIGN_FLOORS ? floor % 2 === 1 : beatData(floor).bench);
/** altar floors are rolled by the seeded stream (>= floor 3); this is the base chance */
export const ALTAR_CHANCE = 0.6;

const inRect = (r: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;

export function placeMidrun(level: Level): MidrunPlacement {
  const out: MidrunPlacement = { trader: null, bench: null, altar: null, notes: [], noteCount: 0 };
  const rng = mulberry32((level.seed ^ 0x4d1d7a11) >>> 0);
  const f = level.features;
  const floor = level.floor;
  const fromSpawn = bfs(level, level.spawn.x, level.spawn.y);
  const fromExit = bfs(level, level.exit.x, level.exit.y);
  const idx = (x: number, y: number) => y * level.w + x;
  const required: Array<[number, number]> = [...(f?.keys ?? []).map((k) => [k.cx, k.cy] as [number, number]), ...(f?.fuses ?? []).map((k) => [k.cx, k.cy] as [number, number])];
  if (f?.panel) required.push([f.panel.cx, f.panel.cy]);
  const doorRooms = new Set(f?.doorRooms ?? []);
  const secretRooms = new Set<number>(); (f?.secrets ?? []).forEach((s) => secretRooms.add(s.room));
  const used = new Set<number>();
  const eligible = (minD: number, pass: number) => level.rooms.map((r, i) => ({ r, i })).filter(({ r, i }) => {
    if ((r.kind !== "loot" && !(pass >= 2 && r.kind === "alcove")) || doorRooms.has(i) || secretRooms.has(i) || used.has(i)) return false;
    if (f?.variants[i] === "flooded_sump") return false;
    if (pass === 0 && required.some(([x, y]) => inRect(r, x, y))) return false;
    const cx = r.x + (r.w >> 1), cy = r.y + (r.h >> 1);
    const a = fromSpawn[idx(cx, cy)] ?? -1, b = fromExit[idx(cx, cy)] ?? -1;
    return a >= minD && b >= minD;
  });
  const pickRoom = (): MidrunSpot | null => {
    // strict first (loot room, no key / fuse / panel, far from both lifts), then relax: shared rooms, then alcoves
    for (const pass of [0, 1, 2]) for (const minD of [12, 8, 5, 0]) {
      const c = eligible(minD, pass);
      if (!c.length) continue;
      const { r, i } = c[Math.floor(rng() * c.length)]!;
      used.add(i);
      return { cx: r.x + (r.w >> 1), cy: r.y + (r.h >> 1), room: i };
    }
    return null;
  };
  if (traderOnFloor(floor)) out.trader = pickRoom();
  if (benchOnFloor(floor)) out.bench = pickRoom();
  // draw the altar roll even when it fails so the stream position does not depend on the floor's other content
  const altarRoll = rng();
  if (floor >= 3 && altarRoll < ALTAR_CHANCE) out.altar = pickRoom();

  // wall notes: 2-4 spots on open floor, away from spawn, the exit lift and the stalls
  const spots = [out.trader, out.bench, out.altar].filter((s): s is MidrunSpot => !!s);
  const blocked = new Set<number>();
  for (const d of f?.doors ?? []) blocked.add(idx(d.cx, d.cy));
  for (const s of f?.secrets ?? []) blocked.add(idx(s.cx, s.cy));
  const cands: Array<[number, number]> = [];
  for (let y = 1; y < level.h - 1; y++) for (let x = 1; x < level.w - 1; x++) {
    if (level.cells[idx(x, y)] === 0 || blocked.has(idx(x, y))) continue;
    if ((fromSpawn[idx(x, y)] ?? -1) < 4 || (fromExit[idx(x, y)] ?? 99) < 3) continue;
    if (level.rooms.some((r, i) => (r.kind === "secret" || secretRooms.has(i)) && inRect(r, x, y))) continue;
    if (spots.some((s) => Math.abs(s.cx - x) + Math.abs(s.cy - y) < 3)) continue;
    // reading a note means standing still beside it: never inside a cave-in / gas / timber trigger zone (a cave-in arms 4.6 m out)
    if ((f?.hazards ?? []).some((h) => Math.hypot(h.cx - x, h.cy - y) < NOTE_HAZARD_CLEAR)) continue;
    cands.push([x, y]);
  }
  rngShuffle(rng, cands);
  const chosen: Array<[number, number]> = [];
  for (const c of cands) {
    if (chosen.length >= 4) break;
    if (chosen.every((o) => Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) >= 6)) chosen.push(c);
  }
  out.notes = chosen;
  out.noteCount = Math.min(chosen.length, 2 + Math.floor(rng() * 3));
  return out;
}

/** `[cx, cy]` of the trader / bench / altar: what dens must stay away from (client and server pass the same list). */
export function midrunCells(level: Level): Array<[number, number]> {
  const p = placeMidrun(level);
  return [p.trader, p.bench, p.altar].filter((s): s is MidrunSpot => !!s).map((s) => [s.cx, s.cy]);
}
/** Cells (rooms) of trader / bench whose surroundings are a hostile no-spawn zone. */
export function midrunSafeCells(level: Level): Array<[number, number]> {
  const p = placeMidrun(level);
  return [p.trader, p.bench].filter((s): s is MidrunSpot => !!s).map((s) => [s.cx, s.cy]);
}
export const inSafeZone = (cells: ReadonlyArray<readonly [number, number]>, x: number, z: number, r = MIDRUN_SAFE_RADIUS): boolean =>
  cells.some(([cx, cy]) => Math.hypot((cx + 0.5) * CELL_SIZE - x, (cy + 0.5) * CELL_SIZE - z) <= r);

// ───────────── prices / stock ─────────────
export const floorPriceMult = (floor: number): number => 1 + 0.05 * Math.max(1, floor);
export interface StockDef { id: string; itemId: string; count: number; base: number; qty: number; desc?: string; soloDesc?: string; tier?: "lite" | "tier2"; minRank?: number; cursed?: boolean }
/** Always on the shelf */
export const STOCK_CORE: readonly StockDef[] = [
  { id: "med_kit", itemId: "med_kit", count: 1, base: 120, qty: 2, desc: "Heals you or a downed friend.", soloDesc: "Patches you up." },
  { id: "battery", itemId: "battery", count: 1, base: 90, qty: 2, desc: "Overcharge the lamp for 90 s." },
  { id: "road_flare", itemId: "road_flare", count: 2, base: 60, qty: 3, desc: "Two flares. Light calms the squad.", soloDesc: "Two flares. Light steadies your nerve." },
];
/** Seeded extras (2 per visit); `tier2` lines only on tier-2 floors for rank 10+ miners */
export const STOCK_POOL: readonly StockDef[] = [
  { id: "rx_pills", itemId: "rx_pills", count: 1, base: 100, qty: 2, desc: "Lucidity back in ten seconds." },
  { id: "smoke_flare", itemId: "smoke_flare", count: 1, base: 100, qty: 2 },
  { id: "chalk_ward", itemId: "chalk_ward", count: 1, base: 140, qty: 1 },
  { id: "noise_maker", itemId: "noise_maker", count: 2, base: 80, qty: 2, minRank: 3 },
  { id: "gas_mask", itemId: "gas_mask", count: 45, base: 160, qty: 1 },
  { id: "pipe_wrench", itemId: "pipe_wrench", count: 1, base: 180, qty: 1, minRank: 2 },
  { id: "nail_gun", itemId: "nail_gun", count: 8, base: 320, qty: 1, minRank: 4 },
  { id: "rebar_crossbow", itemId: "rebar_crossbow", count: 4, base: 420, qty: 1, minRank: 6 },
  { id: "dynamite", itemId: "dynamite", count: 2, base: 380, qty: 1, minRank: 8 },
  { id: "arc_prod", itemId: "arc_prod", count: 4, base: 600, qty: 1, tier: "tier2", minRank: 10 },
  { id: "blast_charge", itemId: "blast_charge", count: 1, base: 400, qty: 1, tier: "tier2", minRank: 10 },
  { id: "rusty_revolver", itemId: "rusty_revolver", count: 4, base: 650, qty: 1, tier: "tier2", minRank: 10 },
];
/** The gamble line: cheap loot that costs the squad a Whisper Storm. Cannot be sold back. */
export const CURSED_LINE: StockDef = { id: "cursed_idol", itemId: "shrine_idol", count: 1, base: 520, qty: 1, cursed: true, desc: "80% off. It hums. The walls will answer within 30 seconds." };
export const CURSED_DISCOUNT = 0.2;
export const CURSED_STORM_DELAY_S = 30;

export function traderPrice(def: StockDef, floor: number, discount = 0): number {
  if (def.cursed) return Math.max(1, Math.round(def.base * CURSED_DISCOUNT));
  return Math.max(1, Math.round(def.base * floorPriceMult(floor) * (1 - discount)));
}
export const sellPrice = (value: number): number => Math.floor(Math.max(0, value) * SELL_RATE);

/** Seeded stock of a visit. `rank` is the highest rank in the squad (tier-2 and noise-maker lines unlock with rank). */
export function buildStock(seed: number, floor: number, rank: number): StockDef[] {
  const rng = mulberry32((seed ^ 0x7ad3e5) >>> 0);
  const tier = beatData(floor).trader;
  const pool = STOCK_POOL.filter((s) => (s.minRank ?? 0) <= rank && (s.tier !== "tier2" || tier === "tier2" || floor > CAMPAIGN_FLOORS));
  const out: StockDef[] = STOCK_CORE.map((s) => ({ ...s }));
  const shuffled = rngShuffle(rng, [...pool]);
  for (const s of shuffled.slice(0, 2)) out.push({ ...s });
  if (floor >= 4 && rng() < 0.45) out.push({ ...CURSED_LINE });
  return out;
}

// ───────────── bench ─────────────
export interface Recipe { id: string; name: string; inputs: Array<{ itemId: string; n: number }>; out: { itemId: string; count: number }; desc: string }
export const RECIPES: readonly Recipe[] = [
  { id: "noise_pair", name: "Noise-Makers x2", inputs: [{ itemId: "scrap_copper", n: 3 }], out: { itemId: "noise_maker", count: 2 }, desc: "Three scrap copper rattled into two clackers." },
  { id: "smoke_pair", name: "Smoke Flares x2", inputs: [{ itemId: "quartz_cluster", n: 1 }, { itemId: "road_flare", n: 1 }], out: { itemId: "smoke_flare", count: 2 }, desc: "A quartz cluster and a road flare." },
  { id: "battery_swap", name: "Spare Battery", inputs: [{ itemId: "ore_chunk", n: 2 }], out: { itemId: "battery", count: 1 }, desc: "Two rich ore chunks, smelted to a cell." },
  { id: "chalk_ward", name: "Chalk Ward", inputs: [{ itemId: "mine_log", n: 1 }, { itemId: "rx_pills", n: 1 }], out: { itemId: "chalk_ward", count: 1 }, desc: "A redacted mine log and pills, ground to chalk." },
  { id: "overbore", name: "Overbored Rivet Gun", inputs: [{ itemId: "rivet_gun", n: 1 }, { itemId: "scrap_copper", n: 4 }], out: { itemId: "rivet_gun_plus", count: 6 }, desc: "Hits harder (48), louder (30 m), no stagger." },
];
export const LAMP_REFILL_BASE = 40;
export const lampRefillPrice = (floor: number): number => Math.round(LAMP_REFILL_BASE * (1 + 0.03 * Math.max(1, floor)));

// ───────────── altar ─────────────
export const ALTAR_CASH = 150;
export const ALTAR_LUCIDITY = 20;
/** the nerve offering needs at least this much to give, and always leaves the offerer at or below this (the fractured band) */
export const ALTAR_MIN_LUCIDITY = 50;
export const ALTAR_FRACTURE_AT = 64;
export const altarCash = (floor: number): number => Math.round(ALTAR_CASH * (1 + 0.05 * Math.max(1, floor)));

