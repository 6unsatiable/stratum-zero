#!/usr/bin/env node
/**
 * Long offline render + numeric analysis of every music theme (nobody has to listen to find gross problems).
 *   node scripts/music-analyze.mjs [--out DIR] [--secs 240] [--only menu,hub]
 * Writes WAVs + music-report.json to DIR (default .audio-test/music). Prints loudness / centroid / harshness / silence / repetition per theme.
 */
import { createRequire } from "node:module";
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { longMetrics, phraseStats, wav } from "./audio-metrics.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2), arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const OUT = arg("--out", join(root, ".audio-test", "music")), SECS = Number(arg("--secs", 240)), ONLY = arg("--only", "").split(",").filter(Boolean);
mkdirSync(OUT, { recursive: true });
const require = createRequire(import.meta.url); let chromium;
for (const p of ["playwright", "playwright-core", ...(process.env.NODE_PATH ?? "").split(":").filter(Boolean).map((d) => join(d, "playwright"))]) { try { ({ chromium } = require(p)); break; } catch { /* next */ } }
if (!chromium) { console.error("playwright not found"); process.exit(2); }
const bundle = join(OUT, "harness.js");
await build({ entryPoints: [join(root, "client/tools/audioHarness.ts")], bundle: true, format: "iife", outfile: bundle, target: "es2022", logLevel: "error" });
const dec = (b64) => { const b = Buffer.from(b64, "base64"); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
const base = { lucidity: 100, collapse: 0, threat: 0, inElevator: false, down: false, chase: false };
const jobs = [
  ["menu", { biome: "menu", ...base }], ["hub", { biome: "hub", ...base }],
  ["timber_shafts", { biome: "timber_shafts", ...base }], ["seepage", { biome: "seepage", ...base }], ["sub_basalt", { biome: "sub_basalt", ...base }], ["scribble_core", { biome: "scribble_core", ...base }],
  ["elevator", { biome: "seepage", ...base, inElevator: true }],
  ["chase_foreman", { biome: "sub_basalt", ...base, threat: 0.8, chase: true }],
  ["tension_lowluc", { biome: "timber_shafts", ...base, threat: 0.7, lucidity: 18 }],
  ["collapse", { biome: "timber_shafts", ...base, collapse: 0.9, threat: 0.4 }],
  ["everything", { biome: "scribble_core", lucidity: 8, collapse: 1, threat: 1, inElevator: false, down: false, chase: true }],
  ["sting_wipe", { biome: "menu", ...base }, "wipe", 14], ["sting_extract", { biome: "menu", ...base }, "extract", 14],
];
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--no-sandbox"] });
const page = await browser.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(String(e))); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
await page.setContent("<!doctype html><title>m</title>"); await page.addScriptTag({ path: bundle }); await page.waitForFunction(() => window.ready === true);
const report = [];
for (const [name, state, sting, secsOverride] of jobs) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  const secs = secsOverride ?? SECS;
  const r = await page.evaluate((j) => window.render(j), { kind: "music", seconds: secs, state, sting, musicSeed: 20260101 });
  const L = dec(r.L), R = dec(r.R), m = longMetrics(L, R, r.sr, sting ? { silDb: -60 } : {}), ps = phraseStats(r.log, state.biome === "hub" ? "hub" : state.chase ? "chase" : state.inElevator ? "elev" : state.biome);
  writeFileSync(join(OUT, `${name}.wav`), wav(L, R, r.sr));
  report.push({ name, secs, ...m, ...ps, renderMs: r.ms, nodes: r.nodes, peakVoices: r.peakVoices, voices: r.voices, rt: r.ms / 1000 / secs });
}
// steady-state CPU: just-in-time scheduling (update() every 0.25 s, like the game) instead of building the whole graph up front
const cpu = [];
for (const [name, state] of [["menu", jobs[0][1]], ["chase_foreman", jobs.find((j) => j[0] === "chase_foreman")[1]], ["everything", jobs.find((j) => j[0] === "everything")[1]]]) {
  const r = await page.evaluate((j) => window.render(j), { kind: "journey", seconds: 40, steps: [[0, state]], musicSeed: 20260101 });
  cpu.push({ name, rt: r.ms / 40000, peakVoices: r.peakVoices, nodes: r.nodes });
}
await browser.close();
console.log("\nsteady-state CPU (40 s just-in-time render; old engine ≈0.14-0.17 for same container):", cpu.map((c) => `${c.name} x${c.rt.toFixed(3)} (peak ${c.peakVoices} voices)`).join(" | "));
writeFileSync(join(OUT, "cpu.json"), JSON.stringify(cpu));
const f = (x, d = 1) => Number(x).toFixed(d);
console.log("\ntheme".padEnd(18), "secs".padStart(5), "rmsdB".padStart(7), "peakdB".padStart(7), "centHz".padStart(7), ">4k%".padStart(6), "2-5kdB".padStart(7), "silent%".padStart(8), "maxSil".padStart(7), "maxLoud".padStart(8), "repMax".padStart(7), "@lag", "phr/dist", "voices", "peakV", "rt");
for (const r of report) console.log(r.name.padEnd(17), String(r.secs).padStart(5), f(r.rmsDb).padStart(7), f(r.peakDb).padStart(7), f(r.centroid, 0).padStart(7), f(r.hfFrac * 100, 2).padStart(6), f(r.midHarshDb).padStart(7), f(r.silenceRatio * 100, 0).padStart(8), (f(r.longestSilence, 0) + "s").padStart(7), (f(r.longestLoud, 0) + "s").padStart(8), f(r.repetition, 2).padStart(7), (f(r.repLag, 0) + "s").padStart(4), `${r.phrases}/${r.distinct}`.padStart(8), String(r.voices).padStart(6), String(r.peakVoices).padStart(5), f(r.rt, 3));
writeFileSync(join(OUT, "music-report.json"), JSON.stringify(report, null, 1));
if (errors.length) { console.error("console errors:", errors.slice(0, 5)); process.exit(1); }
console.log(`\nWAVs + music-report.json in ${OUT}`);
