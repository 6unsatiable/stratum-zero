import assert from "node:assert/strict";
import { impact, type ImpactMaterial } from "../src/audio/sfx";

const tones: number[] = [];
const bursts: number[] = [];
const fakeAudio: any = {
  ctx: { currentTime: 10 },
  out: () => ({}),
  tone: (f: number) => { tones.push(f); },
  burst: (_t: number, _d: number, _o: any, opts: { f0?: number }) => { bursts.push(opts.f0 ?? 0); },
};

const mats: ImpactMaterial[] = ["flesh", "stone", "wood", "metal", "dust"];
for (const m of mats) {
  tones.length = 0; bursts.length = 0;
  const pv = impact(fakeAudio, m, [1, 0, 2], "pickaxe");
  assert.ok(pv >= 0.92 && pv <= 1.08, `${m} pitch variance within +/-8% (${pv})`);
  assert.ok(tones.length >= 1 && bursts.length >= 3, `${m} emits layered tone+burst+debris (${tones.length} tones, ${bursts.length} bursts)`);
}

// Variance check across 20 runs: distinct pitches all within [0.92, 1.08]
const pitches = new Set<number>();
for (let i = 0; i < 20; i++) {
  const pv = impact(fakeAudio, "metal", undefined, "sledgehammer");
  assert.ok(pv >= 0.92 && pv <= 1.08);
  pitches.add(Number(pv.toFixed(4)));
}
assert.ok(pitches.size >= 10, `repeated impacts vary pitch (${pitches.size} unique values)`);

console.log("impactAudio tests ok (5 materials, 4 layers, +/-8% pitch variance)");
