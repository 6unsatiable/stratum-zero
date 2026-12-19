import { testEnv } from "./seed.js";
/**
 * Server tick cost with 4 players + full enemy table + Foreman chase + pacing. Prints avg/max step ms (budget 50 ms @ 20 Hz).
 *   npx tsx server/test/aibench.ts
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";
import { epochFor, tuningFor, type CharacterConfig, type FloorTuning, type SpawnArch } from "@stratum/shared";
import { roomTuning } from "../systems/mutatorRuntime";

/**
 * Part 1 (pure, instant): SQUAD DAMAGE INDEX per floor against the PLAN Q bands. The index is the expected damage the roaming threats can
 * put on a squad per minute of contact: sum over archetypes of count x dmgMult x dps weight x sqrt(hpMult) (tougher monsters stay in contact
 * longer). `base` = the pre-wave-2 tuning (table + nothing), `now` = what rooms actually use (`roomTuning`). Bands: floors 4-8 within +25%,
 * 9-12 within +40% of base; endless steps stay smooth (no floor more than +20% over its predecessor, +35% across an epoch boundary).
 */
const DPS: Record<SpawnArch, number> = { static_husk: 1.0, spiral_hound: 0.85, mimic: 0.7, grinning_man: 1.2, shadow_tall: 0.5 };
export const threatIndex = (t: FloorTuning): number =>
  (Object.keys(DPS) as SpawnArch[]).reduce((a, k) => a + t.counts[k] * DPS[k], 0) * t.dmgMult * Math.sqrt(t.hpMult);
function bands(): void {
  let bad = 0; let prev = 0;
  console.log("floor  epoch  base    now     ratio  step");
  for (let f = 1; f <= 45; f++) {
    const b = threatIndex(tuningFor(f)), n = threatIndex(roomTuning(f, [], 0, [])), r = n / b, step = prev ? n / prev : 1;
    const limit = f <= 3 ? 1.001 : f <= 8 ? 1.25 : f <= 12 ? 1.4 : Infinity;
    const stepMax = epochFor(f) !== epochFor(f - 1) && f > 13 ? 1.35 : 1.2;
    const fail = r > limit || (f > 12 && step > stepMax) || (f > 13 && step < 0.92);
    if (fail) bad++;
    if (f <= 14 || f % 5 === 3 || fail) console.log(`${String(f).padStart(4)}  ${String(epochFor(f)).padStart(5)}  ${b.toFixed(1).padStart(6)}  ${n.toFixed(1).padStart(6)}  ${r.toFixed(2).padStart(5)}  ${step.toFixed(2).padStart(5)}${fail ? "  <-- OUT OF BAND" : ""}`);
    prev = n;
  }
  if (bad) { console.error(`squad damage index: ${bad} floor(s) out of band`); process.exit(1); }
  console.log("squad damage index: within the PLAN Q bands (floors 1-3 unchanged, 4-8 <= +25%, 9-12 <= +40%, endless smooth)");
}
bands();
if (process.argv.includes("--bands-only")) process.exit(0);

const PORT = 21000 + Math.floor(Math.random() * 900), ROOM = "AIBENCH";
const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, ["--import", "tsx", "index.ts"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(PORT), ...testEnv(), DATA_DIR: mkdtempSync(join(tmpdir(), "sz-bench-")) }, stdio: ["ignore", "pipe", "inherit"] });
let up = false; server.stdout!.on("data", (d) => { if (String(d).includes("server on")) up = true; });
const api = async (cmd: string, q: Record<string, string | number> = {}) => (await fetch(`http://127.0.0.1:${PORT}/__test/${cmd}?` + new URLSearchParams({ room: ROOM, ...Object.fromEntries(Object.entries(q).map(([k, v]) => [k, String(v)])) }))).json() as Promise<any>;
for (let i = 0; i < 150 && !up; i++) await sleep(100);
const socks: WebSocket[] = [];
for (let i = 0; i < 4; i++) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`); socks.push(ws);
  let seq = 0, id = "";
  ws.on("message", (d) => { const m = JSON.parse(d.toString()); if (m.t === "joined") id = m.id; });
  await new Promise<void>((r) => ws.on("open", () => { ws.send(JSON.stringify({ t: "join", roomCode: ROOM, name: "B" + i, character: CHAR })); r(); }));
  setInterval(() => ws.send(JSON.stringify({ t: "input", seq: ++seq, dt: 0.05, move: [0, (seq % 80) < 40 ? 1 : 0], yaw: (seq % 200) / 30, pitch: 0, headlamp: true, crouch: false, sprint: i % 2 === 0 })), 50);
  void id;
}
await sleep(500);
socks[0]!.send(JSON.stringify({ t: "start" }));
await sleep(1500);
await api("collapse", { ms: 1 });
await sleep(Number(process.env.BENCH_MS ?? 30_000));
const info = await api("info");
console.log("tick timing (4 players, Foreman active, "+(Number(process.env.BENCH_MS ?? 30_000)/1000)+" s): avg " + Number(info.stepAvgMs).toFixed(2) + " ms, max " + Number(info.stepMaxMs).toFixed(2) + " ms (budget 50)");
server.kill(); process.exit(0);
