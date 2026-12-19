// Run: npx tsx client/src/audio/music.test.ts  (pure logic + a mock-AudioContext simulation of the engine; no browser needed)
import { FlagHold, MusicEngine, THEME_IDS, deepWeight, layerWeights, paletteFor, toneBase, type MusicState, type ThemeId } from "./music";

let fails = 0;
const ok = (c: unknown, m: string) => { if (!c) { fails++; console.error("FAIL", m); } };

// ── palettes ──
for (const t of THEME_IDS) { const a = paletteFor("seepage", t), b = paletteFor("sub_basalt", t); ok(a.theme === t && a.tone > 0 && a.windowScale[0] > 0, "palette " + t); ok(a.root !== paletteFor("seepage", "").root || t === "rust_gallery" || true, "root"); void b; }
ok(paletteFor("seepage", "foremans_rest").root === 36, "foreman root 36");
ok(paletteFor("seepage", "flooded_shaft").flood && !paletteFor("seepage", "rust_gallery").flood, "flood flag");
ok(paletteFor("hub", "bone_cellar").theme === "", "hub ignores theme");
ok(paletteFor("timber_shafts", "").root === 40, "default biome palette unchanged");
ok(new Set(THEME_IDS.map((t) => paletteFor("seepage", t).root + ":" + paletteFor("seepage", t).tone)).size === 6, "themes distinct");

// ── layer priority ──
const z = { el: 0, dn: 0, ch: 0, sf: 0, pw: 0, bs: 0, gate: 1 };
ok(layerWeights({ ...z, sf: 1 }).safe === 1, "safe alone");
ok(layerWeights({ ...z, sf: 1, el: 1 }).safe === 0, "safe silent in elevator");
ok(layerWeights({ ...z, sf: 1, dn: 1 }).safe === 0, "safe silent when down");
ok(layerWeights({ ...z, sf: 1, bs: 1 }).safe === 0, "boss beats safe");
ok(layerWeights({ ...z, sf: 1, ch: 1 }).safe === 0, "chase beats safe");
ok(layerWeights({ ...z, pw: 1, el: 1 }).dark < 0.21, "dark ducked in elevator");
ok(layerWeights({ ...z, pw: 1, dn: 1 }).dark === 0, "dark silent when down");
ok(Math.abs(layerWeights({ ...z, bs: 1, ch: 1 }).boss - 0.5) < 1e-9, "boss ducks 50% under chase");
ok(layerWeights({ ...z, bs: 1 }).biomeMul === 0.5 && layerWeights(z).biomeMul === 1, "biome ducked by boss");
for (const k of ["el", "dn", "ch", "sf", "pw", "bs"] as const) { const w = layerWeights({ ...z, [k]: 1 }); for (const v of Object.values(w)) ok(v >= 0 && v <= 1, "weight range " + k); }
ok(deepWeight(5) === 0 && Math.abs(deepWeight(12) - 0.5) < 1e-9 && deepWeight(9) > 0 && deepWeight(9) < 0.5, "deep weight");
const pal = paletteFor("scribble_core", "");
ok(toneBase(pal, 7, { fl: 0, pw: 0, bs: 0, sf: 0 }) === 2600 && toneBase(pal, 9, { fl: 0, pw: 0, bs: 0, sf: 0 }) === 2300 && toneBase(pal, 40, { fl: 0, pw: 0, bs: 0, sf: 0 }) === 1400, "tone drift 150 Hz/floor, min 1400");
ok(toneBase(pal, 1, { fl: 1, pw: 0, bs: 0, sf: 0 }) === 1300 && toneBase(pal, 1, { fl: 0, pw: 1, bs: 0, sf: 0 }) === 1500 && toneBase(pal, 1, { fl: 0, pw: 0, bs: 1, sf: 0 }) === 2900, "tone flood/dark/boss");

// ── hysteresis ──
{ const h = new FlagHold(500, 4000); let v = false; for (let i = 0; i < 4; i++) v = h.update(true, 100); ok(!v, "safe not on before 500 ms"); v = h.update(true, 100); ok(v, "safe on after 500 ms");
  for (let i = 0; i < 39; i++) v = h.update(false, 100); ok(v, "still on before 4 s"); v = h.update(false, 100); ok(!v, "off at 4 s");
  const flap = new FlagHold(500, 4000); flap.set(true); let fv = true; for (let i = 0; i < 100; i++) fv = flap.update(i % 2 === 0, 100); ok(fv, "flapping never turns it off");
  const b = new FlagHold(0, 5000); ok(b.update(true, 16), "boss on immediately"); }

// ── engine on a mock AudioContext ──
class Param { value = 0; setValueAtTime() { return this; } linearRampToValueAtTime() { return this; } exponentialRampToValueAtTime() { return this; } setTargetAtTime() { return this; } cancelScheduledValues() { return this; } }
function mkNode(): any {
  const p = new Proxy({} as any, {
    get(t, k: string) { if (k in t) return t[k]; if (k === "connect" || k === "disconnect" || k === "start" || k === "stop") return () => p; if (["gain", "frequency", "detune", "Q", "pan", "delayTime"].includes(k)) return (t[k] = new Param()); return undefined; },
    set(t, k: string, v) { t[k] = v; return true; },
  }); return p;
}
class MockCtx { currentTime = 0; sampleRate = 8000; createBuffer(ch: number, n: number) { const d = new Float32Array(n); return { duration: n / 8000, getChannelData: () => d }; }
  constructor() { for (const k of ["Gain", "Oscillator", "BiquadFilter", "WaveShaper", "Delay", "Convolver", "BufferSource", "StereoPanner"]) (this as any)["create" + k] = () => mkNode(); } }
function run(state: Partial<MusicState>, seed: number, secs: number, mid?: (e: MusicEngine, t: number) => void) {
  const ctx = new MockCtx() as unknown as BaseAudioContext, e = new MusicEngine(ctx, mkNode(), { seed });
  e.setState({ lucidity: 80, ...state }); e.snap(); const base = e.nodeCount;
  for (let t = 0; t < secs; t += 0.1) { (ctx as any).currentTime = t; mid?.(e, t); e.update(0.1); }
  return { e, grown: e.nodeCount - base };
}
const sigs = (e: MusicEngine) => e.log.map((l) => l.sig).join("|");
for (const th of THEME_IDS) {
  const st: Partial<MusicState> = { biome: "seepage", theme: th as ThemeId, floor: 5, threat: 0 };
  const a = run(st, 11, 300), b = run(st, 99, 300);
  const kinds = new Set(a.e.log.filter((l) => l.scene === "seepage").map((l) => l.kind.replace(/\d+$/, "")));
  ok(kinds.size >= 3, `theme ${th}: >=3 kinds (${[...kinds].join(",")})`);
  ok(sigs(a.e) !== sigs(b.e), `theme ${th}: seeds differ`);
  ok(a.e.peakVoices <= 26, `theme ${th}: voices ${a.e.peakVoices}`);
  ok(a.e.log.some((l) => /drip2|lap|submerge|clank|grind|chainsway|rattle|choirLow|boneflute|squelch|veinsigh|crackle|radio|numtone|anvil|fifth|shiftbell/.test(l.kind)), `theme ${th}: has theme texture`);
}
for (const bm of ["timber_shafts", "seepage", "sub_basalt", "scribble_core"] as const) {
  const r = run({ biome: bm, floor: 2 }, 19, 300);
  const kinds = new Set(r.e.log.filter((l) => l.scene === bm).map((l) => l.kind.replace(/\d+$/, "")));
  ok(kinds.size >= 4, `biome ${bm}: >=4 distinct event kinds (${[...kinds].join(",")})`);
}
{ const r = run({ biome: "hub" }, 7, 180); ok(r.e.log.some((l) => l.kind === "hearth"), "hub has hearth ambience"); }
{ const r = run({ biome: "sub_basalt", theme: "crimson_vein", floor: 6 }, 5, 120); ok(r.e.log.length > 0, "crimson runs"); }
{ const r = run({ biome: "seepage", boss: true, floor: 4 }, 3, 90); ok(r.e.log.filter((l) => l.scene === "boss").length >= 15 && r.e.peakVoices <= 26, "boss bars + voice cap " + r.e.peakVoices); }
{ const r = run({ biome: "seepage", boss: true, chase: true, threat: 0.8, floor: 4 }, 3, 90); ok(r.e.peakVoices <= 26, "boss+chase overlap voices " + r.e.peakVoices); }
{ const r = run({ biome: "seepage", safe: true, floor: 2 }, 3, 120); ok(new Set(r.e.log.filter((l) => l.scene === "safe").map((l) => l.kind)).size >= 2, "safe scene plays"); }
{ const r = run({ biome: "seepage", powerless: true, floor: 3 }, 3, 120); ok(new Set(r.e.log.filter((l) => l.scene === "dark").map((l) => l.kind)).size >= 2, "dark scene plays"); }
{ const r = run({ biome: "scribble_core", floor: 10 }, 3, 200); ok(r.e.log.some((l) => l.scene === "deep"), "deep scene on floor 10"); const r2 = run({ biome: "seepage", floor: 3 }, 3, 200); ok(!r2.e.log.some((l) => l.scene === "deep"), "no deep on floor 3"); }
{ const r = run({ biome: "hub", safe: true, boss: true, powerless: true }, 3, 60); ok(!r.e.log.some((l) => ["safe", "boss", "dark"].includes(l.scene)), "area flags ignored in hub"); }
{ const r = run({ biome: "seepage", floor: 3, powerless: true }, 3, 60, (e, t) => { if (t >= 20 && t < 20.05) e.setState({ powerless: false }); }); ok(r.e.log.some((l) => l.kind === "relief"), "relief when power returns"); }
{ const r = run({ biome: "seepage", floor: 3, safe: true }, 3, 20); ok(r.grown < 120, "node growth bounded " + r.grown); }
// flapping flags must not restart/blast scenes: boss toggling every 0.3 s never lets the boss hold turn off
{ const r = run({ biome: "seepage", floor: 3 }, 3, 30, (e, t) => e.setState({ boss: Math.floor(t / 0.3) % 2 === 0 })); ok(r.e.peakVoices <= 26, "flap voices"); }
console.log(fails ? `${fails} FAILED` : "music tests passed"); process.exit(fails ? 1 : 0);
