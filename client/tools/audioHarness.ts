/** Browser-side harness for scripts/audio-test (bundled with esbuild). Renders music/sfx through the real AudioEngine mix chain offline. */
import { AudioEngine } from "../src/engine/audio";

const SR = 44100;
const b64 = (f: Float32Array) => { let s = ""; const u = new Uint8Array(f.buffer, f.byteOffset, f.byteLength); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };

interface Job { kind: "music" | "sfx"; seconds: number; state?: Record<string, unknown>; seed?: number; fn?: string; repeat?: number; args?: unknown[]; mix?: { music?: number; sfx?: number }; biome?: string }
(window as unknown as { render: (j: Job) => Promise<unknown> }).render = async (j: Job) => {
  const ctx = new OfflineAudioContext(2, Math.floor(SR * j.seconds), SR);
  const a = new AudioEngine(); a.initOffline(ctx);
  if (j.mix) a.setMix(j.mix);
  if (j.biome) a.setBiome(j.biome as never);
  const t0 = performance.now(); let nodes = 0, peakVoices = 0;
  if (j.kind === "music") {
    a.setMix({ sfx: 0 });
    a.setMusicState(j.state ?? {}); a.music!.snap(); a.music!.pump(j.seconds);
    nodes = a.music!.nodeCount; peakVoices = a.music!.peakVoices;
  } else {
    const x = a as unknown as { musicG: GainNode; ambG: GainNode };
    x.musicG.gain.value = 0; x.ambG.gain.value = 0; // isolate the one-shot sfx (no score, no ambient drone)
    if (j.fn === "dreadSmoke") { (a as unknown as { ambG: GainNode }).ambG.gain.value = 1; a.setThreat(0.9, 5); for (let i = 0; i < 40; i++) a.update(1 / 20); a.tinnitus(1); a.silence(0.9, 2); }
    const fn = j.fn === "dreadSmoke" ? () => {} : (a as unknown as Record<string, (...x: unknown[]) => void>)[j.fn!]; if (!fn) throw new Error("no sfx " + j.fn);
    for (let i = 0; i < (j.repeat ?? 1); i++) fn.apply(a, j.args ?? []);
  }
  const buf = await ctx.startRendering();
  const ms = performance.now() - t0;
  return { sr: SR, L: b64(buf.getChannelData(0)), R: b64(buf.getChannelData(1)), ms, nodes, peakVoices };
};
/** Real-time smoke test: unlock a live AudioContext, drive update() at 60 Hz for `ms`, fire sfx, report state. */
(window as unknown as { realtime: (ms: number) => Promise<unknown> }).realtime = async (ms: number) => {
  const a = new AudioEngine(); await a.unlock();
  a.setMusicState({ biome: "seepage", chase: true, threat: 0.7, lucidity: 25, collapse: 0.6 });
  let frames = 0; const t0 = performance.now();
  await new Promise<void>((res) => { const id = setInterval(() => { a.setListener([0, 1.4, 0], 0); a.update(1 / 60); a.moveUpdate(1 / 60, 3, false, true); frames++; if (frames === 30) { a.enemy("foreman", "attack", [4, 1, 2]); a.weapon("rusty_revolver", "fire"); a.setMix({ music: 0.5, muted: false }); } if (performance.now() - t0 > ms) { clearInterval(id); res(); } }, 16); });
  const state = a.ctx!.state; a.dispose(); return { state, frames, music: !!a.music };
};
(window as unknown as { ready: boolean }).ready = true;
