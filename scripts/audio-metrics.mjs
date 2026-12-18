/** Shared numeric audio analysis for scripts/audio-test.mjs and scripts/music-analyze.mjs (no deps). */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a); for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const u = i + k, v = u + len / 2, tr = re[v] * cr - im[v] * ci, ti = re[v] * ci + im[v] * cr; re[v] = re[u] - tr; im[v] = im[u] - ti; re[u] += tr; im[u] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } } }
}
export const db = (x) => 20 * Math.log10(x + 1e-9);
/**
 * Long-form music metrics. L/R Float32Array.
 *  rmsDb/peakDb; silenceRatio = share of 1 s windows with RMS < silDb (default -50 dBFS); longestSilence (s); longestLoud (s of continuous 1 s windows above loudDb);
 *  centroid (Hz, energy-weighted over non-silent frames); hfFrac = energy share above 4 kHz, midHarshDb = 2-5 kHz energy relative to total (dB), bassFrac (<250 Hz);
 *  repetition = max normalised cross-correlation of the mean-removed log-band spectrogram at lags 12 s..min(150, dur/2) (1.0 = exact loop), repLag = where.
 */
export function longMetrics(L, R, sr, o = {}) {
  const n = L.length, silDb = o.silDb ?? -50, loudDb = o.loudDb ?? -36, mono = new Float32Array(n); let peak = 0, sq = 0, nan = 0;
  for (let i = 0; i < n; i++) { const l = L[i], r = R[i]; if (!Number.isFinite(l) || !Number.isFinite(r)) { nan++; continue; } peak = Math.max(peak, Math.abs(l), Math.abs(r)); sq += (l * l + r * r) / 2; mono[i] = (l + r) / 2; }
  const secs = Math.floor(n / sr), win = [];
  for (let s = 0; s < secs; s++) { let e = 0; for (let i = s * sr; i < (s + 1) * sr; i++) e += mono[i] * mono[i]; win.push(db(Math.sqrt(e / sr))); }
  let longestSil = 0, runS = 0, longestLoud = 0, runL = 0, silN = 0;
  for (const w of win) { if (w < silDb) { silN++; runS++; longestSil = Math.max(longestSil, runS); } else runS = 0; if (w > loudDb) { runL++; longestLoud = Math.max(longestLoud, runL); } else runL = 0; }
  // spectrogram: 0.5 s hop, 8192 window → 24 log bands 40 Hz..8 kHz
  const N = 8192, hop = Math.floor(sr * 0.5), w = new Float32Array(N); for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const re = new Float64Array(N), im = new Float64Array(N), NB = 24, edges = Array.from({ length: NB + 1 }, (_, b) => 40 * Math.pow(8000 / 40, b / NB));
  let cs = 0, ce = 0, hf = 0, mid = 0, bass = 0, tot = 0; const frames = [];
  for (let s = 0; s + N <= n; s += hop) {
    for (let i = 0; i < N; i++) { re[i] = mono[s + i] * w[i]; im[i] = 0; } fft(re, im);
    const bands = new Float64Array(NB); let fe = 0;
    for (let k = 1; k < N / 2; k++) { const f = (k * sr) / N, e = re[k] * re[k] + im[k] * im[k]; fe += e; for (let b = 0; b < NB; b++) if (f >= edges[b] && f < edges[b + 1]) { bands[b] += e; break; } }
    frames.push(Array.from(bands, (x) => 10 * Math.log10(x + 1e-6)));
    if (db(Math.sqrt(fe) / N) > silDb - 24) for (let k = 1; k < N / 2; k++) { const f = (k * sr) / N, e = re[k] * re[k] + im[k] * im[k]; cs += f * e; ce += e; tot += e; if (f > 4000) hf += e; if (f >= 2000 && f < 5000) mid += e; if (f < 250) bass += e; }
  }
  // repetition: normalised cross-correlation of mean-removed band sequences over lags
  const F = frames.length, dim = NB, mean = new Float64Array(dim); for (const f of frames) for (let d = 0; d < dim; d++) mean[d] += f[d] / F;
  const X = frames.map((f) => f.map((v, d) => Math.max(-30, v - mean[d]))); let var0 = 0; for (const x of X) for (const v of x) var0 += v * v;
  let rep = 0, repLag = 0; const lagMin = 24, lagMax = Math.min(300, Math.floor(F / 2)); // frames of 0.5 s: 12 s .. 150 s
  const curve = [];
  for (let lag = lagMin; lag <= lagMax; lag++) { let c = 0, a = 0, b = 0; for (let t = 0; t + lag < F; t++) for (let d = 0; d < dim; d++) { c += X[t][d] * X[t + lag][d]; a += X[t][d] ** 2; b += X[t + lag][d] ** 2; } const v = c / Math.sqrt(a * b + 1e-9); curve.push(v); if (v > rep) { rep = v; repLag = lag * 0.5; } }
  // short-loop check: strongest peak in the 6-12 s range (a real loop shorter than 12 s would show here)
  let shortRep = 0; for (let lag = 12; lag < lagMin; lag++) { let c = 0, a = 0, b = 0; for (let t = 0; t + lag < F; t++) for (let d = 0; d < dim; d++) { c += X[t][d] * X[t + lag][d]; a += X[t][d] ** 2; b += X[t + lag][d] ** 2; } shortRep = Math.max(shortRep, c / Math.sqrt(a * b + 1e-9)); }
  return { nan, peakDb: db(peak), rmsDb: db(Math.sqrt(sq / n)), silenceRatio: silN / Math.max(1, secs), longestSilence: longestSil, longestLoud, centroid: ce ? cs / ce : 0, hfFrac: tot ? hf / tot : 0, midHarshDb: tot ? 10 * Math.log10(mid / tot + 1e-12) : -99, bassFrac: tot ? bass / tot : 0, repetition: rep, repLag, shortRep, var0 };
}
/** From the engine's phrase log: how many distinct pitch signatures, and the longest exact consecutive-sequence repeat. */
export function phraseStats(log, scene) {
  const l = log.filter((x) => x.scene === scene && x.sig); const sigs = l.map((x) => x.kind + ":" + x.sig), distinct = new Set(sigs).size;
  let maxRun = 0; for (let L = 1; L <= 6; L++) for (let i = 0; i + 2 * L <= sigs.length; i++) { let ok = true; for (let k = 0; k < L; k++) if (sigs[i + k] !== sigs[i + L + k]) { ok = false; break; } if (ok) maxRun = Math.max(maxRun, L); }
  return { phrases: l.length, distinct, repeatedBlock: maxRun, kinds: [...new Set(l.map((x) => x.kind))].length };
}
export function wav(L, R, sr) {
  const n = L.length, b = Buffer.alloc(44 + n * 4); b.write("RIFF", 0); b.writeUInt32LE(36 + n * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4); b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), 46 + i * 4); }
  return b;
}
