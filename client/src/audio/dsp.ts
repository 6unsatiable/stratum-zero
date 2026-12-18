/** Shared procedural-audio helpers: seeded RNG, noise/impulse buffers, waveshaper curves. No Math.random in music composition. */

export type Rng = () => number;
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v: number, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mtof = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export type NoiseKind = "white" | "pink" | "brown";
/** Mono noise buffer of `sec` seconds (loop-safe: ends fade-matched by crossfade). */
export function makeNoise(ctx: BaseAudioContext, kind: NoiseKind, sec: number, seed: number): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * sec), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0), r = mulberry32(seed);
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    if (kind === "white") d[i] = w;
    else if (kind === "pink") { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.25; }
    else { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
  }
  const x = Math.min(n >> 3, Math.floor(ctx.sampleRate * 0.25)); // crossfade tail into head so looping is click-free
  for (let i = 0; i < x; i++) { const k = i / x; d[n - x + i] = d[n - x + i]! * (1 - k) + d[i]! * k; }
  return buf;
}

/** Stereo noise impulse response: exponential decay, darkening over time (one-pole LP that closes). */
export function makeImpulse(ctx: BaseAudioContext, sec: number, decay: number, seed: number, dark = 0.6): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * sec), buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch), r = mulberry32(seed + ch * 7919);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n, a = lerp(0.9, 0.05 + (1 - dark) * 0.2, Math.pow(t, 0.5));
      lp += a * ((r() * 2 - 1) - lp);
      const pre = i < ctx.sampleRate * 0.012 ? i / (ctx.sampleRate * 0.012) : 1; // short pre-delay ramp
      d[i] = lp * Math.pow(1 - t, decay) * pre;
    }
  }
  return buf;
}

export function satCurve(drive: number, n = 1024): Float32Array<ArrayBuffer> {
  const c = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * drive) / Math.tanh(drive); }
  return c;
}
/** Asymmetric tape-style saturation (even harmonics). */
export function tapeCurve(drive: number, n = 1024): Float32Array<ArrayBuffer> {
  const c = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * drive + 0.15 * x * x * drive) * 0.9; }
  return c;
}
/** Amplitude quantiser = bit reduction. */
export function crushCurve(bits: number, n = 4096): Float32Array<ArrayBuffer> {
  const c = new Float32Array(new ArrayBuffer(n * 4)), steps = Math.pow(2, bits - 1);
  for (let i = 0; i < n; i++) c[i] = Math.round(((i / (n - 1)) * 2 - 1) * steps) / steps;
  return c;
}
/** Transparent below `knee`, tanh-folded above so the master can never exceed ±1. */
export function softClipCurve(knee = 0.8, n = 2048): Float32Array<ArrayBuffer> {
  const c = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x); c[i] = a < knee ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee))); }
  return c;
}
