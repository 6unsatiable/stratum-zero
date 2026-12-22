import { generateLevel, renderAscii, bfs, Cell } from "./levelGen";

const show = process.argv.includes("--show");
const SWEEP = Number(process.env.SWEEP ?? 150);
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
// breaker panel stays near the lift on low-fuse floors
for (let seed = 1; seed <= 60; seed++) for (const floor of [2, 3, 6, 8]) {
  const l = generateLevel(seed, floor), p = l.features!.panel!;
  const d = Math.hypot((p.cx + 0.5) * 4 - (l.exit.x + 0.5) * 4, (p.cy + 0.5) * 4 - (l.exit.y + 0.5) * 4);
  const cap = floor === 2 ? 30 : floor === 8 ? 52 : 40;
  if (d > cap + 0.01) { fails++; console.error(`panel ${d.toFixed(0)} m from lift (seed ${seed} floor ${floor})`); }
}
// completable: keys can be fetched in some order, and then every fuse, the panel and the lift can be walked to
for (let seed = 1; seed <= SWEEP; seed++) for (let floor = 1; floor <= 16; floor++) {
  const l = generateLevel(seed, floor), f = l.features!;
  const shut = new Set(f.doors.map((d) => d.cy * l.w + d.cx));
  let dist: Int32Array;
  for (;;) {
    const cells = l.cells.slice();
    for (const i of shut) cells[i] = Cell.Wall;
    dist = bfs({ w: l.w, h: l.h, cells }, l.spawn.x, l.spawn.y);
    const found = f.keys.filter((k) => dist[k.cy * l.w + k.cx]! >= 0).map((k) => k.lock);
    const opened = f.doors.filter((d) => shut.has(d.cy * l.w + d.cx) && found.includes(d.lock));
    if (!opened.length) break;
    for (const d of opened) shut.delete(d.cy * l.w + d.cx);
  }
  const need = [{ cx: l.exit.x, cy: l.exit.y }, ...f.fuses, ...(f.panel ? [f.panel] : [])];
  if (shut.size || need.some((c) => dist[c.cy * l.w + c.cx]! < 0)) { fails++; console.error(`cannot finish seed=${seed} floor=${floor}`); }
}
if (fails) { console.error(`${fails} failures`); process.exit(1); }
console.log("levelGen OK: 50 seeds x 5 floors connected + deterministic");
