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
import { longMetrics, phraseStats } from "./audio-metrics.mjs";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const args = process.argv.slice(2);
const OUT = args.includes("--out") ? args[args.indexOf("--out") + 1] : join(root, ".audio-test");
const QUICK = args.includes("--quick");
const SEED = args.includes("--seed") ? Number(args[args.indexOf("--seed") + 1]) : undefined; // fixed music composition seed for the music_* jobs (default: random per run: sweep with --seed to reproduce a flake)
const ONLY = args.includes("--only") ? args[args.indexOf("--only") + 1] : ""; // only the music_* jobs whose name contains this (fast iteration on one scene)
const AREA = args.includes("--area"); // only the area scenes + jolt (fast iteration): skips the generic music/sfx matrix and the long generative checks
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

const S = QUICK ? 30 : 45; // sparse music needs a long window to contain notes
const base = { lucidity: 100, collapse: 0, threat: 0, inElevator: false, down: false, chase: false };
const musicJobs = [
  ...["menu", "hub", "timber_shafts", "seepage", "sub_basalt", "scribble_core"].map((b) => [`music_${b}`, { biome: b, ...base }]),
  ["music_lucidity_55", { biome: "timber_shafts", ...base, lucidity: 55 }],
  ["music_lucidity_15", { biome: "seepage", ...base, lucidity: 15 }],
  ["music_threat_high", { biome: "sub_basalt", ...base, threat: 1 }],
  ["music_collapse", { biome: "timber_shafts", ...base, collapse: 1 }],
  ["music_chase", { biome: "sub_basalt", ...base, threat: 0.8, chase: true }],
  ["music_elevator", { biome: "seepage", ...base, inElevator: true }],
  ["music_down", { biome: "timber_shafts", ...base, down: true, lucidity: 40 }],
  ["music_everything", { biome: "scribble_core", lucidity: 10, collapse: 1, threat: 1, inElevator: false, down: false, chase: true }],
];
// ── area scenes (P13/P15): themes, safe, boss, boss2, dark, foreman, deep, flooded ──
const THEMES = ["flooded_shaft", "rust_gallery", "bone_cellar", "crimson_vein", "static_hall", "foremans_rest"];
const areaJobs = [
  ["area_safe", { biome: "seepage", ...base, floor: 3, safe: true }, { minPeak: 0.0008, minRms: 0.0002 }],
  ["area_dark", { biome: "seepage", ...base, floor: 3, powerless: true }, { minPeak: 0.0008, minRms: 0.0002 }],
  ["area_boss", { biome: "sub_basalt", ...base, floor: 5, boss: true, threat: 0.5 }, {}],
  ["area_boss2", { biome: "sub_basalt", ...base, floor: 5, boss: true, boss2: true, threat: 0.7 }, {}],
  ["area_foreman_near", { biome: "timber_shafts", ...base, floor: 2, foreman: true }, { minPeak: 0.0008 }],
  ["area_deep_floor10", { biome: "scribble_core", ...base, floor: 10 }, {}],
  ["area_flooded", { biome: "seepage", ...base, floor: 4, flooded: true, theme: "flooded_shaft" }, {}],
  ["area_boss_chase_dark", { biome: "sub_basalt", ...base, floor: 6, boss: true, chase: true, threat: 1, powerless: true }, {}],
  ["area_elevator_next", { biome: "seepage", ...base, floor: 4, inElevator: true, nextBiome: "sub_basalt", nextTheme: "crimson_vein" }, {}],
  ...THEMES.map((t) => [`theme_${t}`, { biome: "seepage", ...base, floor: 4, theme: t }, {}]),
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
for (const v of [0, 1, 2, 3]) sfxJobs.push([`jolt_v${v}`, 5, "jolt", [v, 1]]);
sfxJobs.push(["jolt_tell", 1.5, "joltTell", [[2, 1, 3], 0.5]]);
for (const h of ["whisper", "reverse_voice", "chain", "scratch", "knock"]) sfxJobs.push([`halluc_${h}`, 2.2, "playHallucination", [h, [2, 0, 3], 1, 1600]]);

const rows = []; const fails = []; let cpuSteady = 0;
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
for (const [name, state] of AREA ? [] : ONLY ? musicJobs.filter((j) => j[0].includes(ONLY)) : musicJobs) {
  const r = await page.evaluate((j) => window.render(j), { kind: "music", seconds: S, state, musicSeed: SEED });
  const L = dec(r.L), R = dec(r.R), m = analyse(L, R, r.sr); rows.push({ name, ...m, ms: r.ms, nodes: r.nodes, rt: r.ms / 1000 / S });
  if (ONLY && process.env.AUDIO_LOG) console.log(name, (r.log ?? []).map((x) => `${x.t?.toFixed?.(1) ?? ""}:${x.scene}/${x.kind}`).join(" "));
  writeFileSync(join(OUT, `${name}.wav`), wav(L, R, r.sr));
  check(name, m, { minPeak: 0.003, maxCentroid: 1800, minBass: 0.15 });
  if (m.peakDb > -5) fails.push(`${name}: music peak ${m.peakDb.toFixed(1)} dBFS too hot (music must sit under sfx)`);
  if (r.nodes > 90) fails.push(`${name}: ${r.nodes} static nodes (mobile budget 90)`);
  if (r.peakVoices > 18) fails.push(`${name}: ${r.peakVoices} simultaneous voices (> mobile cap 18)`);
}
if (ONLY) { await browser.close(); console.log(rows.map((r) => `${r.name} bass ${(r.bassFrac * 100).toFixed(0)}% centroid ${r.centroid.toFixed(0)} peak ${r.peakDb.toFixed(1)}`).join("\n"), fails.length ? "\nFAIL:\n  " + fails.join("\n  ") : "\nONLY PASS"); process.exit(fails.length ? 1 : 0); }
for (const [name, secs, fn, a] of AREA ? sfxJobs.filter((j) => j[0] === "fx_foreman_roar") : sfxJobs) {
  const r = await page.evaluate((j) => window.render(j), { kind: "sfx", seconds: secs, fn, args: a, biome: "timber_shafts" });
  const L = dec(r.L), R = dec(r.R), m = analyse(L, R, r.sr); rows.push({ name, ...m, ms: r.ms });
  if (name.startsWith("weapon_rusty") || name.startsWith("enemy_foreman_attack") || name.startsWith("fx_static") || name.startsWith("step_water") || name.startsWith("enemy_mimic_idle")) writeFileSync(join(OUT, `${name}.wav`), wav(L, R, r.sr));
  check(name, m, { minPeak: 0.01 });
}
const areaRes = {};
for (const [name, state, opt] of areaJobs) {
  const r = await page.evaluate((j) => window.render(j), { kind: "music", seconds: S, state, musicSeed: 31337 });
  const L = dec(r.L), R = dec(r.R), m = analyse(L, R, r.sr); rows.push({ name, ...m, ms: r.ms, nodes: r.nodes, rt: r.ms / 1000 / S });
  const kinds = new Set(r.log.map((x) => x.scene + "/" + x.kind.replace(/\d+$/, ""))); areaRes[name] = { m, kinds, sigs: r.log.map((x) => x.kind + ":" + x.sig).join("|") };
  check(name, m, { minPeak: 0.003, maxCentroid: 1800, ...opt });
  if (m.peakDb > -5) fails.push(`${name}: music peak ${m.peakDb.toFixed(1)} dBFS too hot`);
  if (r.nodes > 120) fails.push(`${name}: ${r.nodes} static nodes (budget 120)`);
  if (r.peakVoices > 26) fails.push(`${name}: ${r.peakVoices} voices (> cap 26)`);
  if (name.startsWith("area_") && !name.endsWith("_dark") && !name.endsWith("_safe")) { if (m.bassFrac < 0.1) fails.push(`${name}: not bass-heavy`); }
  writeFileSync(join(OUT, `${name}.wav`), wav(L, R, r.sr));
}
for (const t of THEMES) { // each theme: >= 3 phrase kinds, and a different seed gives a different score
  const a = areaRes[`theme_${t}`], r2 = await page.evaluate((j) => window.render(j), { kind: "music", seconds: S, state: areaJobs.find((x) => x[0] === `theme_${t}`)[1], musicSeed: 99 });
  if (a.kinds.size < 3) fails.push(`theme_${t}: only ${a.kinds.size} phrase kinds`);
  if (a.sigs === r2.log.map((x) => x.kind + ":" + x.sig).join("|")) fails.push(`theme_${t}: identical score for two seeds`);
}
{ // themes must sound different from each other: pairwise differing signatures, and >= 4 distinct kind-set fingerprints or spectral centroids
  const fp = new Set(THEMES.map((t) => [...areaRes[`theme_${t}`].kinds].sort().join(",")));
  const cs = THEMES.map((t) => rows.find((x) => x.name === `theme_${t}`).centroid), spread = (Math.max(...cs) - Math.min(...cs)) / Math.max(...cs);
  for (let i = 0; i < THEMES.length; i++) for (let k = i + 1; k < THEMES.length; k++) if (areaRes[`theme_${THEMES[i]}`].sigs === areaRes[`theme_${THEMES[k]}`].sigs) fails.push(`themes ${THEMES[i]} / ${THEMES[k]} produced identical phrases`);
  if (fp.size < 4 && spread < 0.08) fails.push(`themes sound alike: ${fp.size} kind fingerprints, centroid spread ${(spread * 100).toFixed(1)}%`);
  console.log(`theme fingerprints: ${fp.size}/6 distinct kind sets, centroid spread ${(spread * 100).toFixed(1)}%`);
  const sf = rows.find((x) => x.name === "area_safe"), bo = rows.find((x) => x.name === "area_boss"), b2 = areaRes.area_boss2, b1 = areaRes.area_boss;
  if (sf.rms > bo.rms) fails.push(`safe (${sf.rmsDb.toFixed(1)} dB) louder than boss (${bo.rmsDb.toFixed(1)} dB)`);
  if (b2.sigs === b1.sigs) fails.push("boss2 phrases identical to boss (no enrage change)");
  if (!areaRes.area_boss.kinds.size || ![...areaRes.area_boss.kinds].some((k) => k.startsWith("boss/"))) fails.push("boss scene produced no boss phrases");
  if (![...areaRes.area_safe.kinds].some((k) => k.startsWith("safe/"))) fails.push("safe scene produced no phrases");
  if (![...areaRes.area_dark.kinds].some((k) => k.startsWith("dark/"))) fails.push("dark scene produced no phrases");
  if (![...areaRes.area_deep_floor10.kinds].some((k) => k.startsWith("deep/"))) fails.push("deep scene silent on floor 10");
}
{ // area journey (game-like update() driving): hub -> floor -> safe -> boss -> boss2 -> relief -> blackout -> elevator -> next floor; must stay below the hot line, no NaN, no console errors
  const T = (st) => ({ lucidity: 100, collapse: 0, threat: 0, ...st });
  const steps = [[0, { biome: "hub", ...base }], [25, T({ biome: "seepage", floor: 3, theme: "flooded_shaft", safe: true })], [50, T({ safe: false, theme: "flooded_shaft" })], [75, T({ boss: true, threat: 0.6 })], [100, T({ boss2: true, threat: 0.8 })], [125, T({ boss: false, boss2: false, threat: 0 })],
    [145, T({ powerless: true })], [170, T({ powerless: false })], [185, T({ inElevator: true, nextBiome: "sub_basalt", nextTheme: "crimson_vein" })], [205, T({ inElevator: false, biome: "sub_basalt", theme: "crimson_vein", floor: 4, nextBiome: "scribble_core" })]];
  const jr = await page.evaluate((j) => window.render(j), { kind: "journey", seconds: 230, steps, musicSeed: 21 }); const jm = analyse(dec(jr.L), dec(jr.R), jr.sr); check("area_journey", jm, { minPeak: 0.01 });
  if (jm.peakDb > -5) fails.push(`area_journey: peak ${jm.peakDb.toFixed(1)} dB too hot`);
  if (jr.nodes > 140) fails.push(`area_journey: ${jr.nodes} nodes`); writeFileSync(join(OUT, "area_journey.wav"), wav(dec(jr.L), dec(jr.R), jr.sr)); rows.push({ name: "area_journey", ...jm });
}
{ // Occupant jolt sting: capped under the Foreman roar, soft/reduced prefs quieter, off silent, peak finite
  const J = async (args, prefs) => { const r = await page.evaluate((j) => window.render(j), { kind: "sfx", seconds: 5, fn: "jolt", args, biome: "timber_shafts", prefs }); return analyse(dec(r.L), dec(r.R), r.sr); };
  const roar = rows.find((x) => x.name === "fx_foreman_roar"), full = await J([0, 1]), soft = await J([0, 0.5]), scare1 = await J([0, 1], { scare: 1 }), rf = await J([0, 1], { reducedFlicker: true }), rs = await J([0, 1], { reducedShake: true }), off = await J([0, 1], { scare: 2 });
  console.log(`jolt peak/rms dB: full ${full.peakDb.toFixed(1)}/${full.rmsDb.toFixed(1)}, soft ${soft.peakDb.toFixed(1)}, scare1 ${scare1.peakDb.toFixed(1)}, redFlicker ${rf.rmsDb.toFixed(1)}rms, redShake ${rs.rmsDb.toFixed(1)}rms, off ${off.peakDb.toFixed(1)}; roar ${roar.peakDb.toFixed(1)}/${roar.rmsDb.toFixed(1)}`);
  if (full.peakDb > roar.peakDb - 6) fails.push(`jolt full peak ${full.peakDb.toFixed(1)} dB not 6 dB under the Foreman roar (${roar.peakDb.toFixed(1)})`);
  if (full.rmsDb > roar.rmsDb - 4) fails.push(`jolt rms ${full.rmsDb.toFixed(1)} not 4 dB under roar rms ${roar.rmsDb.toFixed(1)}`);
  if (soft.peakDb > full.peakDb - 6) fails.push(`soft jolt only ${(full.peakDb - soft.peakDb).toFixed(1)} dB under full (want >= 6)`);
  if (scare1.peakDb > full.peakDb - 6) fails.push("scare 1 jolt not softened");
  if (rf.rmsDb > full.rmsDb - 1 || rs.rmsDb > full.rmsDb - 1) fails.push("reducedFlicker/reducedShake do not soften the jolt");
  if (off.peak > 1e-6) fails.push(`scare 2 jolt not silent (peak ${off.peak})`);
  if (!(full.peak > 0.02)) fails.push("jolt full inaudible");
}
if (AREA) { await browser.close(); console.log(fails.length ? "\nFAIL:\n  " + fails.join("\n  ") : "\nAREA PASS"); process.exit(fails.length ? 1 : 0); }
// ── generative-music checks: long renders, repetition / silence / harshness / per-session variation ──
const LONG = QUICK ? 120 : 240, longRows = [];
const longJobs = [["menu", { biome: "menu", ...base }, "menu"], ["timber_shafts", { biome: "timber_shafts", ...base }, "timber_shafts"], ["seepage", { biome: "seepage", ...base }, "seepage"], ["elevator", { biome: "seepage", ...base, inElevator: true }, "elev"], ["chase", { biome: "sub_basalt", ...base, threat: 0.8, chase: true }, "chase"]];
const logs = {};
for (const [name, state, scene] of longJobs) {
  const r = await page.evaluate((j) => window.render(j), { kind: "music", seconds: LONG, state, musicSeed: 424242 });
  const m = longMetrics(dec(r.L), dec(r.R), r.sr), ps = phraseStats(r.log, scene); logs[name] = r.log.filter((x) => x.scene === scene).map((x) => x.kind + ":" + x.sig);
  longRows.push({ name, ...m, ...ps }); const bad = [];
  if (m.nan) bad.push("NaN"); if (m.peakDb > -6) bad.push(`peak ${m.peakDb.toFixed(1)} dB too hot`);
  if (m.rmsDb < -50 || m.rmsDb > -24) bad.push(`rms ${m.rmsDb.toFixed(1)} dB outside -50..-24`);
  if (m.hfFrac > 0.005) bad.push(`harsh: ${(m.hfFrac * 100).toFixed(2)}% energy > 4 kHz`);
  if (m.midHarshDb > -22) bad.push(`harsh: 2-5 kHz band ${m.midHarshDb.toFixed(1)} dB re total`);
  if (m.repetition > 0.65) bad.push(`repetitive: spectral self-similarity ${m.repetition.toFixed(2)} at lag ${m.repLag}s`);
  if (name !== "chase" && ps.phrases >= 8 && ps.distinct / ps.phrases < 0.6) bad.push(`only ${ps.distinct}/${ps.phrases} distinct phrases`);
  if (ps.repeatedBlock >= (name === "chase" ? 3 : 2)) bad.push(`phrase block of ${ps.repeatedBlock} repeats back-to-back`);
  if (name === "menu" && ps.kinds < 4) bad.push(`menu used only ${ps.kinds} phrase kinds`);
  if (["timber_shafts", "seepage"].includes(name)) { if (m.silenceRatio < 0.3) bad.push(`exploration music too busy (silence ${(m.silenceRatio * 100).toFixed(0)}%)`); if (!QUICK && m.longestSilence < 20) bad.push(`no 20 s+ silent gap (longest ${m.longestSilence}s)`); if (m.longestLoud > 60) bad.push(`continuous loud run ${m.longestLoud}s`); }
  if (bad.length) fails.push(`long_${name}: ${bad.join(", ")}`);
}
{ // per-session variation: a different seed must give a different score
  const r2 = await page.evaluate((j) => window.render(j), { kind: "music", seconds: 100, state: { biome: "menu", ...base }, musicSeed: 777 });
  const a = logs.menu.slice(0, 6).join("|"), b = r2.log.filter((x) => x.scene === "menu").map((x) => x.kind + ":" + x.sig).slice(0, 6).join("|");
  if (a === b) fails.push("session variation: different seeds produced identical menu phrases");
  for (const [n, st] of [["wipe", "wipe"], ["extract", "extract"]]) { const r = await page.evaluate((j) => window.render(j), { kind: "music", seconds: 14, state: { biome: "menu", ...base }, sting: st, musicSeed: 5 }); const m = analyse(dec(r.L), dec(r.R), r.sr); check(`sting_${n}`, m, { minPeak: 0.02, maxCentroid: 1200 }); }
  // slow crossfades: menu -> hub -> forest -> elevator -> chase -> wipe sting, driven by update() like the game
  const steps = [[0, { biome: "menu", ...base }], [30, { biome: "hub" }], [60, { biome: "timber_shafts" }], [90, { inElevator: true }], [120, { inElevator: false, chase: true, threat: 0.8 }], [150, { chase: false, threat: 0 }], [170, { sting: "wipe" }]];
  const jr = await page.evaluate((j) => window.render(j), { kind: "journey", seconds: 200, steps, musicSeed: 9 }); const jm = analyse(dec(jr.L), dec(jr.R), jr.sr); check("journey", jm, { minPeak: 0.01 });
  if (jm.peakDb > -5) fails.push(`journey: peak ${jm.peakDb.toFixed(1)} dB too hot`);
  cpuSteady = jr.ms / 200000;
}
// CPU cost vs. simultaneous voices (offline render time per second of audio; <1.0 = faster than realtime, mobile ≈ 3-6x slower than this container)
const cpu = [];
for (const n of [1, 8, 24, 48]) { const r = await page.evaluate((j) => window.render(j), { kind: "sfx", seconds: 3, fn: "weapon", args: ["rusty_revolver", "fire"], repeat: n }); cpu.push({ test: `revolver x${n} (3s)`, ms: r.ms.toFixed(0), rt: (r.ms / 3000).toFixed(3) }); const m = analyse(dec(r.L), dec(r.R), r.sr); check(`stack_x${n}`, m, {}); }
const chaseRow = rows.find((x) => x.name === "music_everything"), idleRow = rows.find((x) => x.name === "music_timber_shafts");
cpu.push({ test: `music idle (${idleRow.nodes} static nodes)`, ms: idleRow.ms.toFixed(0), rt: idleRow.rt.toFixed(3) }, { test: `music everything on (${chaseRow.nodes} static nodes)`, ms: chaseRow.ms.toFixed(0), rt: chaseRow.rt.toFixed(3) });
cpu.push({ test: "music journey (200 s, just-in-time scheduling)", ms: (cpuSteady * 200000).toFixed(0), rt: cpuSteady.toFixed(3) }); if (cpuSteady > 0.4) fails.push(`music CPU x${cpuSteady.toFixed(2)} realtime (budget 0.4 in this container)`);
const rt = await page.evaluate(() => window.realtime(2500));
console.log("\nrealtime AudioContext smoke:", JSON.stringify(rt)); if (rt.state !== "running" || !rt.music) fails.push(`realtime context not running: ${JSON.stringify(rt)}`);
if (errors.length) fails.push(`console errors: ${errors.slice(0, 5).join(" | ")}`);
await browser.close();

const f = (x, d = 1) => x.toFixed(d);
console.log("\nname".padEnd(34), "rms dB".padStart(8), "peak dB".padStart(8), "centroid Hz".padStart(12), "<250Hz %".padStart(9));
for (const r of rows) console.log(r.name.padEnd(33), f(r.rmsDb).padStart(8), f(r.peakDb).padStart(8), f(r.centroid, 0).padStart(12), f(r.bassFrac * 100, 0).padStart(9));
console.log("\nlong music (generative checks):\nname".padEnd(16), "rms".padStart(7), "peak".padStart(7), ">4k%".padStart(6), "2-5kdB".padStart(7), "silent%".padStart(8), "maxSil".padStart(7), "rep".padStart(5), "phrases/distinct"); for (const x of longRows) console.log(x.name.padEnd(15), f(x.rmsDb).padStart(7), f(x.peakDb).padStart(7), f(x.hfFrac * 100, 2).padStart(6), f(x.midHarshDb).padStart(7), f(x.silenceRatio * 100, 0).padStart(8), (x.longestSilence + "s").padStart(7), f(x.repetition, 2).padStart(5), `${x.phrases}/${x.distinct}`);
console.log("\nCPU (offline render time / audio time):"); for (const c of cpu) console.log(" ", c.test.padEnd(44), `${c.ms} ms`.padStart(9), `x${c.rt} realtime`);
writeFileSync(join(OUT, "metrics.json"), JSON.stringify({ rows, cpu, fails }, null, 1));
console.log(`\nWAVs + metrics.json in ${OUT}`);
if (fails.length) { console.error("\nFAIL:\n  " + fails.join("\n  ")); process.exit(1); }
console.log("\nPASS: no NaN / clipping / silence, music dark + bass-heavy, no console errors");
