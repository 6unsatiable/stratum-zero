import { Cell, bfs, generateLevel, isWalkable } from "./levelGen";
import { computeDens, denCount, DEN_MIN_SPACING, DEN_MIN_BFS } from "./dens";

let fails = 0;
const fail = (m: string) => { if (fails++ < 25) console.error("FAIL " + m); };
const kinds = new Set<string>();
let short = 0, total = 0;

for (let seed = 1; seed <= 40; seed++) for (const floor of [1, 3, 4, 6, 9, 12, 16]) {
  const level = generateLevel(seed * 1013, floor);
  const dens = computeDens(level);
  if (computeDens(level) !== dens) fail("memoised");
  const again = computeDens(generateLevel(seed * 1013, floor));
  if (JSON.stringify(dens) !== JSON.stringify(again)) fail(`deterministic seed ${seed} floor ${floor}`);
  const want = denCount(floor);
  if (dens.length > want) fail(`count <= formula (${dens.length} > ${want})`);
  total++; if (dens.length < Math.min(3, want)) short++;
  const dS = bfs(level, level.spawn.x, level.spawn.y), dE = bfs(level, level.exit.x, level.exit.y);
  const secretCells = new Set((level.features?.secrets ?? []).map((s) => s.cy * level.w + s.cx));
  dens.forEach((d, i) => {
    kinds.add(d.kind);
    if (d.id !== i) fail("ids are sequential");
    if (!isWalkable(level, d.cx, d.cy)) fail("den on a wall");
    if (dS[d.cy * level.w + d.cx]! < DEN_MIN_BFS || dE[d.cy * level.w + d.cx]! < DEN_MIN_BFS) fail("den too near spawn/exit");
    const c = level.cells[d.cy * level.w + d.cx];
    if (c === Cell.Spawn || c === Cell.Exit) fail("den on spawn/exit cell");
    if (secretCells.has(d.cy * level.w + d.cx)) fail("den on secret door cell");
    for (const r of level.rooms) if (r.kind === "secret" && d.cx >= r.x && d.cy >= r.y && d.cx < r.x + r.w && d.cy < r.y + r.h) fail("den inside a secret room");
    if (!Number.isFinite(d.face)) fail("face is finite");
    for (let j = i + 1; j < dens.length; j++) if (Math.hypot(d.cx - dens[j]!.cx, d.cy - dens[j]!.cy) < DEN_MIN_SPACING) fail("spacing");
  });
  // exclusion
  if (dens.length) {
    const ex: Array<[number, number]> = [[dens[0]!.cx, dens[0]!.cy]];
    const d2 = computeDens(level, ex);
    if (d2.some((d) => Math.hypot(d.cx - ex[0]![0], d.cy - ex[0]![1]) <= 3)) fail("excluded cells respected");
    if (computeDens(level, ex) !== d2) fail("memoised with exclude");
    if (computeDens(level) !== dens) fail("exclude does not poison the plain cache");
  }
}
if (!(denCount(1) === 3 && denCount(6) === 5 && denCount(9) === 6 && denCount(18) === 8 && denCount(30) === 8)) fail("count formula");
if (short > total * 0.1) fail(`too many floors with fewer than 3 dens (${short}/${total})`);
for (const k of ["locker", "vent", "doorway"]) if (!kinds.has(k)) fail("kind never produced: " + k);

if (fails) { console.error(fails + " dens failure(s)"); process.exit(1); }
console.log("dens tests ok (" + [...kinds].join(",") + ")");
