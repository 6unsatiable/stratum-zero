#!/usr/bin/env node
/**
 * Headless audio verification. Bundles client/tools/audioHarness.ts (real AudioEngine + MusicEngine), renders every music state / biome / SFX
 * through an OfflineAudioContext in Chromium, then asserts: no NaN, no clipping, not silent, dark + bass-heavy music, no console errors.
 * Also writes WAVs + a metrics table and a CPU/node-count report.
 *   node scripts/audio-test.mjs [--out DIR] [--quick]
 * Needs `playwright` (resolved from NODE_PATH / global install) and the repo's esbuild. Chromium flag: --autoplay-policy=no-user-gesture-required.
 */
import { createRequire } from "node:module";
import { build } from "esbuild";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const args = process.argv.slice(2);
const OUT = args.includes("--out") ? args[args.indexOf("--out") + 1] : join(root, ".audio-test");
const QUICK = args.includes("--quick");
mkdirSync(OUT, { recursive: true });
const require = createRequire(import.meta.url);
let chromium;
for (const p of ["playwright", "playwright-core", ...(process.env.NODE_PATH ?? "").split(":").filter(Boolean).map((d) => join(d, "playwright"))]) { try { ({ chromium } = require(p)); break; } catch { /* next */ } }
if (!chromium) { console.error("playwright not found (set NODE_PATH to its parent dir)"); process.exit(2); }

const bundle = join(OUT, "harness.js");
await build({ entryPoints: [join(root, "client/tools/audioHarness.ts")], bundle: true, format: "iife", outfile: bundle, target: "es2022", logLevel: "error" });

const dec = (b64) => { const b = Buffer.from(b64, "base64"); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
function fft(re, im) { // in-place radix-2
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a); for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const u = i + k, v = u + len / 2, tr = re[v] * cr - im[v] * ci, ti = re[v] * ci + im[v] * cr; re[v] = re[u] - tr; im[v] = im[u] - ti; re[u] += tr; im[u] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } } }
}
function analyse(L, R, sr) {
  let nan = 0, peak = 0, sq = 0, clipped = 0; const n = L.length, mono = new Float32Array(n);
  for (let i = 0; i < n; i++) { const l = L[i], r = R[i]; if (!Number.isFinite(l) || !Number.isFinite(r)) { nan++; continue; } const a = Math.max(Math.abs(l), Math.abs(r)); if (a > peak) peak = a; if (a >= 0.999) clipped++; sq += (l * l + r * r) / 2; mono[i] = (l + r) / 2; }
  const rms = Math.sqrt(sq / n), N = 4096, hop = 2048, w = new Float32Array(N); for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  let cs = 0, ce = 0, bass = 0, tot = 0; const re = new Float64Array(N), im = new Float64Array(N);
  for (let s = 0; s + N <= n; s += hop) {
    for (let i = 0; i < N; i++) { re[i] = mono[s + i] * w[i]; im[i] = 0; } fft(re, im);
    for (let k = 1; k < N / 2; k++) { const f = (k * sr) / N, e = re[k] * re[k] + im[k] * im[k]; cs += f * e; ce += e; tot += e; if (f < 250) bass += e; }
  }
  return { nan, peak, rms, rmsDb: 20 * Math.log10(rms + 1e-9), peakDb: 20 * Math.log10(peak + 1e-9), clipped, centroid: ce ? cs / ce : 0, bassFrac: tot ? bass / tot : 0 };
}
function wav(L, R, sr) {
  const n = L.length, b = Buffer.alloc(44 + n * 4); b.write("RIFF", 0); b.writeUInt32LE(36 + n * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4); b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), 46 + i * 4); }
  return b;
}

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--no-sandbox"] });
const page = await browser.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
await page.setContent("<!doctype html><title>audio</title>");
await page.addScriptTag({ path: bundle });
await page.waitForFunction(() => window.ready === true);

const S = QUICK ? 5 : 8;
const base = { lucidity: 100, collapse: 0, threat: 0, inElevator: false, down: false, chase: false };
const musicJobs = [
  ...["timber_shafts", "seepage", "sub_basalt", "scribble_core", "hub"].map((b) => [`music_${b}`, { biome: b, ...base }]),
  ["music_lucidity_55", { biome: "timber_shafts", ...base, lucidity: 55 }],
  ["music_lucidity_15", { biome: "seepage", ...base, lucidity: 15 }],
  ["music_threat_high", { biome: "sub_basalt", ...base, threat: 1 }],
  ["music_collapse", { biome: "timber_shafts", ...base, collapse: 1 }],
  ["music_chase", { biome: "sub_basalt", ...base, threat: 0.8, chase: true }],
  ["music_elevator", { biome: "seepage", ...base, inElevator: true }],
  ["music_down", { biome: "timber_shafts", ...base, down: true, lucidity: 40 }],
  ["music_everything", { biome: "scribble_core", lucidity: 10, collapse: 1, threat: 1, inElevator: false, down: false, chase: true }],
];
const sfxJobs = [];
for (const s of ["dust", "timber", "water", "concrete", "metal"]) sfxJobs.push([`step_${s}`, 1.2, "footstep", [false, false, 1, s]]);
sfxJobs.push(["step_sprint_metal", 1.2, "footstep", [false, true, 1, "metal"]], ["step_crouch_dust", 1, "footstep", [true, false, 1, "dust"]]);
for (const [id, k] of [["pickaxe", "swing"], ["pickaxe", "hit"], ["shovel", "hit"], ["rusty_revolver", "fire"], ["rivet_gun", "fire"], ["flare_gun", "fire"], ["road_flare", "use"]]) sfxJobs.push([`weapon_${id}_${k}`, id === "road_flare" ? 4 : 2.5, "weapon", [id, k]]);
sfxJobs.push(["headlamp_on", 1, "headlampClick", [true]], ["hurt", 1.5, "hurt", [30]], ["breath", 1.6, "breath", [0.8]], ["ui_click", 0.6, "ui", ["click"]], ["ui_error", 0.6, "ui", ["error"]]);
for (const k of ["static_shriek", "pickup", "foreman_roar", "dust_pop", "banked", "down", "break_barricade", "gunshot"]) sfxJobs.push([`fx_${k}`, 3.2, "playFx", [k]]);
for (const e of ["shadow_tall", "eye_cluster", "static_husk", "mimic", "whisperer", "grinning_man", "spiral_hound", "foreman"]) for (const k of ["idle", "attack"]) sfxJobs.push([`enemy_${e}_${k}`, 3.4, "enemy", [e, k, [3, 1, -4]]]);
for (const k of ["equip", "drop", "gasp", "land", "unlockSting", "toastTick", "pickupChime", "clasp", "lastRound"]) sfxJobs.push([`sfx_${k}`, 1.5, k, k === "pickupChime" ? [300] : []]);
sfxJobs.push(["dread_threat", 3, "dreadSmoke", []]);
for (const h of ["whisper", "reverse_voice", "chain", "scratch", "knock"]) sfxJobs.push([`halluc_${h}`, 2.2, "playHallucination", [h, [2, 0, 3], 1, 1600]]);

const rows = []; const fails = [];
const check = (name, m, opt) => {
  const bad = [];
  if (m.nan) bad.push(`NaN x${m.nan}`);
  if (m.peak >= 0.995) bad.push(`clipping peak=${m.peak.toFixed(3)}`);
  if (m.clipped > 0) bad.push(`${m.clipped} samples >= 0.999`);
  if (opt.minPeak !== undefined && m.peak < opt.minPeak) bad.push(`silent (peak ${m.peak.toFixed(4)})`);
  if (opt.minRms !== undefined && m.rms < opt.minRms) bad.push(`too quiet (rms ${m.rmsDb.toFixed(1)} dB)`);
  if (opt.maxCentroid !== undefined && m.centroid > opt.maxCentroid) bad.push(`too bright (centroid ${m.centroid.toFixed(0)} Hz)`);
  if (opt.minBass !== undefined && m.bassFrac < opt.minBass) bad.push(`not bass-heavy (${(m.bassFrac * 100).toFixed(0)}% < 250 Hz)`);
  if (bad.length) fails.push(`${name}: ${bad.join(", ")}`);
};
for (const [name, state] of musicJobs) {
  const r = await page.evaluate((j) => window.render(j), { kind: "music", seconds: S, state });
  const L = dec(r.L), R = dec(r.R), m = analyse(L, R, r.sr); rows.push({ name, ...m, ms: r.ms, nodes: r.nodes, rt: r.ms / 1000 / S });
  writeFileSync(join(OUT, `${name}.wav`), wav(L, R, r.sr));
  check(name, m, { minRms: 0.004, maxCentroid: 1800, minBass: 0.45 });
}
for (const [name, secs, fn, a] of sfxJobs) {
  const r = await page.evaluate((j) => window.render(j), { kind: "sfx", seconds: secs, fn, args: a, biome: "timber_shafts" });
  const L = dec(r.L), R = dec(r.R), m = analyse(L, R, r.sr); rows.push({ name, ...m, ms: r.ms });
  if (name.startsWith("weapon_rusty") || name.startsWith("enemy_foreman_attack") || name.startsWith("fx_static") || name.startsWith("step_water") || name.startsWith("enemy_mimic_idle")) writeFileSync(join(OUT, `${name}.wav`), wav(L, R, r.sr));
  check(name, m, { minPeak: 0.01 });
}
// CPU cost vs. simultaneous voices (offline render time per second of audio; <1.0 = faster than realtime, mobile ≈ 3-6x slower than this container)
const cpu = [];
for (const n of [1, 8, 24, 48]) { const r = await page.evaluate((j) => window.render(j), { kind: "sfx", seconds: 3, fn: "weapon", args: ["rusty_revolver", "fire"], repeat: n }); cpu.push({ test: `revolver x${n} (3s)`, ms: r.ms.toFixed(0), rt: (r.ms / 3000).toFixed(3) }); const m = analyse(dec(r.L), dec(r.R), r.sr); check(`stack_x${n}`, m, {}); }
const chaseRow = rows.find((x) => x.name === "music_everything"), idleRow = rows.find((x) => x.name === "music_timber_shafts");
cpu.push({ test: `music idle (${idleRow.nodes} static nodes)`, ms: idleRow.ms.toFixed(0), rt: idleRow.rt.toFixed(3) }, { test: `music everything on (${chaseRow.nodes} static nodes)`, ms: chaseRow.ms.toFixed(0), rt: chaseRow.rt.toFixed(3) });
const rt = await page.evaluate(() => window.realtime(2500));
console.log("\nrealtime AudioContext smoke:", JSON.stringify(rt)); if (rt.state !== "running" || !rt.music) fails.push(`realtime context not running: ${JSON.stringify(rt)}`);
if (errors.length) fails.push(`console errors: ${errors.slice(0, 5).join(" | ")}`);
await browser.close();

const f = (x, d = 1) => x.toFixed(d);
console.log("\nname".padEnd(34), "rms dB".padStart(8), "peak dB".padStart(8), "centroid Hz".padStart(12), "<250Hz %".padStart(9));
for (const r of rows) console.log(r.name.padEnd(33), f(r.rmsDb).padStart(8), f(r.peakDb).padStart(8), f(r.centroid, 0).padStart(12), f(r.bassFrac * 100, 0).padStart(9));
console.log("\nCPU (offline render time / audio time):"); for (const c of cpu) console.log(" ", c.test.padEnd(44), `${c.ms} ms`.padStart(9), `x${c.rt} realtime`);
writeFileSync(join(OUT, "metrics.json"), JSON.stringify({ rows, cpu, fails }, null, 1));
console.log(`\nWAVs + metrics.json in ${OUT}`);
if (fails.length) { console.error("\nFAIL:\n  " + fails.join("\n  ")); process.exit(1); }
console.log("\nPASS: no NaN / clipping / silence, music dark + bass-heavy, no console errors");
