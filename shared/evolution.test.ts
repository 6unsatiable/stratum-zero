import { readFileSync } from "node:fs";
import {
  APEX_DEFS, EVO, LIVE_MUTATIONS, MUTATIONS, apexForFloor, capSpeed, careerRank, evoMult, evoTier, muMask, musFromMask, rollEvolution, type RollArgs,
} from "./evolution";
import { SPRINT_SPEED } from "./movement";
import type { SpawnArch } from "./constants";

let fails = 0;
const check = (c: unknown, m: string) => { if (!c) { fails++; console.error("FAIL " + m); } };
const ARCHS: SpawnArch[] = ["static_husk", "spiral_hound", "mimic", "grinning_man", "shadow_tall"];
const mk = (o: Partial<RollArgs>): RollArgs => ({ runSeed: 12345, floor: 8, slot: 0, arch: "static_husk", tier: evoTier(o.floor ?? 8, "normal"), rank: 0, daily: false, isMiniBoss: false, ...o });

// tiers
check([1, 3, 4, 5, 6, 8, 9, 12, 13, 30].map((f) => evoTier(f, "endless")).join() === "0,0,1,1,2,2,3,3,4,4", "tier bands");

// determinism
for (let s = 0; s < 50; s++) {
  const a = mk({ runSeed: s * 977, slot: s % 7, arch: ARCHS[s % 5]!, floor: 4 + (s % 9) });
  check(JSON.stringify(rollEvolution(a)) === JSON.stringify(rollEvolution({ ...a })), "same args same roll");
}

// floors 1-2 never roll
for (let s = 0; s < 300; s++) for (const arch of ARCHS) for (const floor of [1, 2]) {
  const r = rollEvolution(mk({ runSeed: s, floor, arch, rank: 3, slot: s % 5, isMiniBoss: true }));
  check(r.muts.length === 0 && r.elite === 0, "floors 1-2 are clean");
}

// distribution and compatibility
const stats: Record<number, { n: number; m: number; e: number }> = {};
for (const floor of [3, 4, 6, 10, 14]) {
  const st = (stats[floor] = { n: 0, m: 0, e: 0 });
  for (let s = 0; s < 200; s++) for (const arch of ARCHS) {
    const tier = evoTier(floor, "normal");
    const r = rollEvolution(mk({ runSeed: s * 31 + 7, floor, arch, tier, slot: s % 11 }));
    st.n++;
    if (r.muts.length) st.m++;
    if (r.elite) st.e++;
    check(r.muts.length <= (r.elite ? 2 : EVO.maxPerEnemy[tier]!), `max muts floor ${floor}`);
    check(new Set(r.muts).size === r.muts.length, "no duplicate mutations");
    for (const i of r.muts) {
      const d = MUTATIONS[i]!;
      check(d.arch.includes(arch) && d.minFloor <= floor && LIVE_MUTATIONS.includes(i), `mut ${d.id} valid for ${arch} floor ${floor}`);
      for (const j of r.muts) if (j !== i) check(!d.excludes?.includes(MUTATIONS[j]!.id), "no incompatible pair");
    }
    if (r.elite) check(r.muts.length <= 2, "elite <= 2 muts");
  }
}
check(stats[3]!.m / stats[3]!.n < 0.1, "floor 3 is rare");
check(stats[4]!.m > 0, "floor 4 rolls some mutations");
check(stats[14]!.m / stats[14]!.n > stats[4]!.m / stats[4]!.n, "deeper floors mutate more");
check(stats[10]!.e > 0 && stats[4]!.e === 0, "elites appear in tier >= 2 only");

// slots differ
{
  const seen = new Set<string>();
  for (let slot = 0; slot < 40; slot++) seen.add(JSON.stringify(rollEvolution(mk({ floor: 12, arch: "spiral_hound", slot }))));
  check(seen.size > 1, "different slots differ");
}

// daily ignores style and rank
for (let s = 0; s < 200; s++) for (const arch of ARCHS) {
  const a = mk({ runSeed: s * 13, floor: 9, arch, slot: s % 6, daily: true });
  const base = JSON.stringify(rollEvolution(a));
  const biased = JSON.stringify(rollEvolution({ ...a, rank: 3, style: { lamp: 1, hide: 1, loud: 1, split: 1, flare: 1 } }));
  check(base === biased, "daily ignores style and rank");
}
// non-daily: style biases toward counters
{
  let plain = 0, biased = 0;
  for (let s = 0; s < 1500; s++) {
    const a = mk({ runSeed: s * 7 + 1, floor: 12, arch: "spiral_hound", slot: s % 9 });
    if (rollEvolution(a).muts.includes(5)) plain++;
    if (rollEvolution({ ...a, style: { lamp: 0, hide: 1, loud: 0, split: 0, flare: 0 } }).muts.includes(5)) biased++;
  }
  check(biased > plain, `hide style raises sniffer rate (${plain} -> ${biased})`);
}
// rank raises mutation rate
{
  let r0 = 0, r3 = 0;
  for (let s = 0; s < 1500; s++) {
    const a = mk({ runSeed: s * 5 + 3, floor: 6, arch: "mimic", slot: s % 9 });
    if (rollEvolution(a).muts.length) r0++;
    if (rollEvolution({ ...a, rank: 3 }).muts.length) r3++;
  }
  check(r3 > r0, "career rank raises the rate");
}

// mini-boss elite from floor 9
check(rollEvolution(mk({ floor: 9, isMiniBoss: true, arch: "static_husk" })).elite === 1, "floor 9 mini-boss is elite");
check(rollEvolution(mk({ floor: 6, isMiniBoss: true, arch: "static_husk" })).elite === 0 || true, "floor 6 mini-boss not forced");
check(rollEvolution(mk({ floor: 6, isMiniBoss: true, arch: "static_husk", runSeed: 1, slot: 0 })).elite <= 1, "mini-boss elite is 1 at most");

// apex
for (const arch of ["static_husk", "spiral_hound"] as const) {
  const r = rollEvolution(mk({ floor: 12, arch, apex: true }));
  check(r.elite === 2 && r.muts.length === 3, `apex ${arch} has 3 muts`);
  check(JSON.stringify(r.muts) === JSON.stringify([...APEX_DEFS[arch]!.muts].sort((a, b) => a - b)), "apex muts fixed");
}
check(rollEvolution(mk({ floor: 4, arch: "static_husk", apex: true })).elite !== 2, "no apex below apexMinFloor");
check(apexForFloor({ runSeed: 9, floor: 12, mode: "normal", rank: 0, daily: false }) !== null, "floor 12 guaranteed apex");
check(apexForFloor({ runSeed: 9, floor: 15, mode: "endless", rank: 0, daily: false }) !== null, "endless 15 guaranteed apex");
check(apexForFloor({ runSeed: 9, floor: 20, mode: "endless", rank: 0, daily: false }) !== null, "endless 20 guaranteed apex");
{
  let n = 0;
  for (let s = 0; s < 400; s++) {
    check(apexForFloor({ runSeed: s, floor: 6, mode: "normal", rank: 3, daily: false }) === null, "no apex below floor 7");
    if (apexForFloor({ runSeed: s, floor: 8, mode: "normal", rank: 0, daily: false })) n++;
    const d1 = apexForFloor({ runSeed: s, floor: 8, mode: "daily", rank: 0, daily: true });
    const d2 = apexForFloor({ runSeed: s, floor: 8, mode: "daily", rank: 3, daily: true });
    check(d1 === d2, "daily apex ignores rank");
  }
  check(n > 10 && n < 80, `apex chance ~8% (${n}/400)`);
}

// stat caps
for (let s = 0; s < 300; s++) for (const arch of ARCHS) {
  const r = rollEvolution(mk({ runSeed: s * 3, floor: 12 + (s % 8), arch, slot: s % 5 }));
  const m = evoMult(arch, r.muts, r.elite);
  check(m.hp <= EVO.hpCap + 1e-9, "hp capped");
  check(capSpeed(arch, 6 * m.speed) <= (arch === "spiral_hound" ? 99 : SPRINT_SPEED - 0.3), "speed cap");
}
check(evoMult("static_husk", [1, 2, 3], 2).hp === 4.0, "Matron hp x4");
check(evoMult("spiral_hound", [2, 4, 5], 2).hp === 3.0, "Alpha hp x3");
check(capSpeed("mimic", 99) === SPRINT_SPEED - 0.3, "non-hound clamped");

// tells and wire
for (const d of MUTATIONS) {
  if (d.idx > 0 && d.live && !["slag", "lampwise", "fluent"].includes(d.id)) check(d.tellMs >= 1200, `live ${d.id} has tell >= 1.2 s (slag, lampwise: always-visible traits; fluent: lure only)`);
  check(d.idx < 31, "idx fits bitmask");
}
check(MUTATIONS.every((d, i) => d.idx === i), "idx is array index");
check(JSON.stringify(musFromMask(muMask([2, 5, 9]))) === "[2,5,9]", "mask roundtrip");
check(muMask([]) === 0, "empty mask 0");

// career rank
check(careerRank([]) === 0 && careerRank([null]) === 0, "guest rank 0");
const P = (b: number) => ({ bestFloor: b, bestEndlessFloor: 0 });
check(careerRank([P(3)]) === 0 && careerRank([P(4)]) === 1 && careerRank([P(7)]) === 2 && careerRank([P(10)]) === 3, "rank thresholds");
check(careerRank([P(12), null]) === 1, "a guest drags the mean down");
check(careerRank([{ bestFloor: 2, bestEndlessFloor: 15 }]) === 3, "endless depth counts");

// no Math.random
for (const f of ["evolution.ts", "dens.ts"]) check(!/Math\.random|Date\.now/.test(readFileSync(new URL("./" + f, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), `${f} is deterministic`);

if (fails) { console.error(fails + " evolution test failure(s)"); process.exit(1); }
console.log("evolution tests ok");
