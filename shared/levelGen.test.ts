import { generateLevel, renderAscii, bfs, Cell } from "./levelGen";

const show = process.argv.includes("--show");
let fails = 0;
for (let seed = 1; seed <= 50; seed++) {
  for (const floor of [1, 2, 3, 6, 8]) {
    const a = generateLevel(seed, floor);
    const b = generateLevel(seed, floor);
    if (renderAscii(a) !== renderAscii(b)) { console.error(`non-deterministic seed=${seed} floor=${floor}`); fails++; }
    const d = bfs(a, a.spawn.x, a.spawn.y);
    if (d[a.exit.y * a.w + a.exit.x]! < 0) { console.error(`unreachable exit seed=${seed} floor=${floor}`); fails++; }
    for (let i = 0; i < a.cells.length; i++) if (a.cells[i] !== Cell.Wall && d[i]! < 0) { console.error(`orphan cell seed=${seed} floor=${floor}`); fails++; break; }
    if (show && seed <= 2 && floor <= 2) console.log(`seed ${seed} floor ${floor}\n${renderAscii(a)}\n`);
  }
}
if (fails) { console.error(`${fails} failures`); process.exit(1); }
console.log("levelGen OK: 50 seeds x 5 floors connected + deterministic");
