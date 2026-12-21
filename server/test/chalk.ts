import { ChalkBoard, CHALK_COOLDOWN_TICKS } from "../systems/chalk.js";
let bad = 0; const check = (c: boolean, m: string) => { console.log(`  ${c ? "ok" : "FAIL"}  ${m}`); if (!c) bad++; };
const b = new ChalkBoard();
check(b.place("a", 0, 0, 0, "safe", 10, 0, 0) === null, "refuses beyond reach");
check(b.place("a", 0, 0, 0, "safe", 2, 0, 0) !== null, "places within reach");
check(b.place("a", 0, 0, 1, "danger", 2, 0, 0) === null, "per-player cooldown");
check(b.place("b", 0, 0, 1, "danger", 2, 1, 1) !== null, "other player independent");
let t = 100; for (let i = 0; i < 40; i++) { b.place("a", 0, 0, t, "question", 1, 1, 2); t += CHALK_COOLDOWN_TICKS; }
check(b.list().length === 24, "FIFO cap 24");
const first = b.list()[0]!.id; b.remove(first); check(!b.list().some((m) => m.id === first), "remove");
b.reset(); check(b.list().length === 0, "reset");
if (bad) { console.log("FAIL"); process.exit(1); } console.log("PASS (chalk board)");
