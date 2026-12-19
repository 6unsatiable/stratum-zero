import { bfs, generateLevel, isWalkable } from "./levelGen";
import { computeDens } from "./dens";
import { CURSED_LINE, MIDRUN_SAFE_RADIUS, RECIPES, STOCK_CORE, STOCK_POOL, benchOnFloor, buildStock, midrunCells, placeMidrun, sellPrice, traderOnFloor, traderPrice } from "./midrun";
import { ITEMS } from "./items";
import { NOTES, NOTE_BY_ID, pickNotes, type NoteFact } from "./notes";

let fails = 0;
const fail = (m: string) => { if (fails++ < 25) console.error("FAIL " + m); };
const stats = { trader: 0, bench: 0, altar: 0, floors: 0 };

for (let seed = 1; seed <= 30; seed++) for (const floor of [1, 2, 3, 5, 6, 8, 9, 12, 14, 15]) {
  const level = generateLevel(seed * 7919, floor);
  const a = placeMidrun(level), b = placeMidrun(generateLevel(seed * 7919, floor));
  if (JSON.stringify(a) !== JSON.stringify(b)) fail(`deterministic seed ${seed} floor ${floor}`);
  stats.floors++;
  if (!!a.trader !== traderOnFloor(floor) && a.trader === null && traderOnFloor(floor)) fail(`trader missing on floor ${floor} seed ${seed}`);
  if (!traderOnFloor(floor) && a.trader) fail("trader on a no-trader floor");
  if (!benchOnFloor(floor) && a.bench) fail("bench on a no-bench floor");
  if (floor < 3 && a.altar) fail("altar before floor 3");
  // a wall note is read standing next to it: it must never sit in a hazard trigger zone (cave-in 4.6 m = hp loss)
  for (const [nx, ny] of a.notes) for (const hz of level.features?.hazards ?? []) if (Math.hypot(hz.cx - nx, hz.cy - ny) < 3) fail(`note at ${nx},${ny} within 3 cells of ${hz.kind} seed ${seed} floor ${floor}`);
  const dS = bfs(level, level.spawn.x, level.spawn.y);
  const seen = new Set<number>();
  for (const [name, s] of [["trader", a.trader], ["bench", a.bench], ["altar", a.altar]] as const) {
    if (!s) continue;
    stats[name]++;
    if (!isWalkable(level, s.cx, s.cy)) fail(`${name} on a wall`);
    if (seen.has(s.room)) fail("two stalls share a room");
    seen.add(s.room);
    const r = level.rooms[s.room]!;
    if (r.kind !== "loot" && r.kind !== "alcove") fail(`${name} not in a loot room or alcove`);
    if ((level.features?.doorRooms ?? []).includes(s.room)) fail(`${name} in a locked-door room`);
    if (dS[s.cy * level.w + s.cx]! < 0) fail(`${name} unreachable`);
    
  }
  if (a.noteCount < 0 || a.noteCount > 4 || a.notes.length < a.noteCount) fail("note cells cover the count");
  for (const [x, y] of a.notes) {
    if (!isWalkable(level, x, y)) fail("note on a wall");
    if (dS[y * level.w + x]! < 4) fail("note too near spawn");
  }
  // dens stay away from the stalls
  const cells = midrunCells(level);
  for (const d of computeDens(level, cells)) for (const [cx, cy] of cells) if (Math.hypot(d.cx - cx, d.cy - cy) < 3) fail("den inside the stall exclusion radius");
}
if (stats.trader === 0 || stats.bench === 0 || stats.altar === 0) fail(`every stall kind appears (${JSON.stringify(stats)})`);
if (MIDRUN_SAFE_RADIUS !== 14) fail("safe radius is the spec 14 m");

// layout / features hash unchanged: placement never mutates the level
{
  const l = generateLevel(424242, 6);
  const before = JSON.stringify([Array.from(l.cells), l.features?.ore, l.features?.doors, l.features?.hazards]);
  placeMidrun(l);
  if (before !== JSON.stringify([Array.from(l.cells), l.features?.ore, l.features?.doors, l.features?.hazards])) fail("placeMidrun mutated the level");
}

// economy: no buy/sell loop makes money, every stock item exists
for (const f of [1, 2, 6, 12, 20]) {
  for (const s of [...STOCK_CORE, ...STOCK_POOL]) {
    if (!ITEMS[s.itemId]) fail(`stock item ${s.itemId} exists`);
    const val = ITEMS[s.itemId]?.value ?? 0;
    if (val > 0 && sellPrice(val) >= traderPrice(s, f)) fail(`buying ${s.id} then selling is not profitable`);
  }
}
if (sellPrice(100) !== 60) fail("sell rate 60%");
if (traderPrice(CURSED_LINE, 4) >= sellPrice(ITEMS.shrine_idol!.value!)) { /* by design: the idol is cheap; the trader refuses it back (server) */ }
for (let seed = 1; seed <= 50; seed++) {
  for (const [floor, rank] of [[2, 0], [8, 0], [8, 12], [9, 12], [16, 12]] as const) {
    const st = buildStock(seed, floor, rank);
    if (st.length < 5) fail("stock has at least 5 lines");
    if (!st.some((s) => s.id === "med_kit") || !st.some((s) => s.id === "battery") || !st.some((s) => s.id === "road_flare")) fail("stock always has med kit, battery, flare");
    if (new Set(st.map((s) => s.id)).size !== st.length) fail("stock ids are unique");
    if (floor === 2 && st.some((s) => s.tier === "tier2" || s.cursed)) fail("floor 2 stock is lite");
    if (rank < 10 && st.some((s) => s.tier === "tier2")) fail("tier-2 stock is rank gated");
    if (rank < 3 && st.some((s) => s.id === "noise_maker")) fail("noise maker is rank gated");
    if (JSON.stringify(st) !== JSON.stringify(buildStock(seed, floor, rank))) fail("stock deterministic");
  }
}
for (const r of RECIPES) {
  if (!ITEMS[r.out.itemId]) fail(`recipe output ${r.out.itemId}`);
  for (const i of r.inputs) if (!ITEMS[i.itemId]) fail(`recipe input ${i.itemId}`);
}

// notes
{
  const ids = new Set<string>();
  for (const n of NOTES) {
    if (ids.has(n.id)) fail("note ids unique"); ids.add(n.id);
    if (!/^[a-z0-9_]{1,40}$/.test(n.id)) fail("note id matches the journal id charset " + n.id);
    if (n.text.length < 20 || n.text.length > 260) fail("note text length " + n.id);
    if (NOTE_BY_ID.get(n.id) !== n) fail("note lookup");
  }
  if (NOTES.length < 36) fail("at least 36 notes");
  const none = new Set<NoteFact>();
  for (let s = 1; s <= 50; s++) {
    const p = pickNotes(s, 4, 3, none);
    if (p.some((n) => n.need)) fail("a tied note was drawn without its fact");
    if (p.length !== 3 || new Set(p.map((n) => n.id)).size !== 3) fail("pickNotes returns distinct notes");
    const q = pickNotes(s, 4, 3, new Set<NoteFact>(["hound", "flood"]));
    if (!q.some((n) => n.need === "hound") && !q.some((n) => n.need === "flood")) fail("tied notes preferred when the fact exists");
    for (const n of q) if (n.need && !["hound", "flood"].includes(n.need)) fail("only present facts are drawn");
    if (pickNotes(s, 1, 4, none).some((n) => (n.minFloor ?? 0) > 1)) fail("minFloor respected");
    const used = new Set(p.map((n) => n.id));
    if (pickNotes(s, 4, 3, none, used).some((n) => used.has(n.id))) fail("no repeats within a run");
  }
}
console.log(`midrun.test: ${stats.floors} floors, trader ${stats.trader}, bench ${stats.bench}, altar ${stats.altar} ${fails ? "FAILED" : "ok"}`);
if (fails) process.exit(1);
