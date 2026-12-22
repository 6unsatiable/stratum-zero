import { generateLevel, isWalkable } from "./levelGen";
import { CELL_SIZE } from "./constants";
import { scrawl, type StrangerEntry } from "./strangerChalk";

const check = (c: unknown, m: string) => { if (!c) { console.error("FAIL: " + m); process.exit(1); } console.log("  ok  " + m); };
const entries: StrangerEntry[] = [{ floor: 3, name: "Deacon", kind: "died", what: "Spiral Crawler" }, { floor: 3, name: "Ana", kind: "out" }];
let lies = 0, total = 0;
for (let seed = 1; seed <= 200; seed++) {
  const level = generateLevel(seed * 31, 3);
  const marks = scrawl(level, seed, entries, [[10, 10], [30, 40]]);
  for (const m of marks) {
    total++;
    if (/^(nocaeD|anA):/.test(m.note)) lies++;
    const beside = [[0.1, 0.1], [-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1]].some(([dx, dz]) => isWalkable(level, Math.floor((m.x + dx!) / CELL_SIZE), Math.floor((m.z + dz!) / CELL_SIZE)));
    if (!beside) { check(false, `seed ${seed}: a mark is on a reachable wall face`); }
  }
}
check(total >= 390, "marks are placed");
check(lies / total > 0.15 && lies / total < 0.35, `about one in four lies, signed backwards (${lies}/${total})`);
