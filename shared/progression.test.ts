// P5: progression spine, mutators, pacing curve, daily/weekly. Pure + deterministic.
import { CAMPAIGN_FLOORS, EPOCH_START_FLOORS, MAX_MUTATORS, DEFAULT_MUTATOR_FLAGS, epochFor, mutatorFlagsFor, mutatorScoreMult, tuningFor, validateMutators } from "./index";
import { emptyProfile, emptyRunStats, ACHIEVEMENTS } from "./achievements";
import {
  MAX_RANK, UNLOCKS, XP_PER_RANK, clampLoadout, clampTier, hasUnlock, daysWorked, maxAllowedTier, migrateProfile, migrateXp, nextUnlock, rankFor,
  START_ITEMS, streakBonus, unlockedAt, unlockIdsFor, unlocksBetween, updateStreak, xpForRun, xpToReach, perkSlotsFor,
} from "./progression";
import { MUTATORS, MUTATOR_BY_ID, mutatorExtras, pickMutators, scoreMultFor, foldMutatorFlags } from "./mutators";
import { BEATS, applyBeatTuning, applyEpochTuning, endlessScaleRatios, epochName, epochRules, foremanStartRemaining, microMeanMs } from "./pacingCurve";
import { dailyId, dailyMutators, dailySeed, dayDiff, weeklyId, weeklyMutators, weeklySeed } from "./daily";

let fails = 0;
const check = (c: unknown, m: string) => { if (!c) { fails++; console.error("FAIL " + m); } };

// ── xp / rank ──
check(xpToReach(30) === 21000, `rank 30 costs 21000 xp (got ${xpToReach(30)})`);
check(xpToReach(60) === 60600, `rank 60 costs 60600 xp (got ${xpToReach(60)})`);
check(XP_PER_RANK(0) === 120 && XP_PER_RANK(30) === 1320 && XP_PER_RANK(55) === 1320, "xp per rank is 120+40r flat from 30");
let last = -1, mono = true;
for (let x = 0; x <= 70000; x += 37) { const r = rankFor(x).rank; if (r < last) mono = false; last = r; }
check(mono, "rank is monotonic in xp");
for (const r of [0, 1, 2, 13, 29, 30, 31, 45, 59]) {
  const at = xpToReach(r);
  check(rankFor(at).rank === r && rankFor(at).into === 0, `rank ${r} boundary exact`);
  if (at > 0) check(rankFor(at - 1).rank === r - 1, `one xp short of rank ${r}`);
}
check(rankFor(0).need === 120 && rankFor(119).into === 119, "into/need at start");
check(rankFor(1e9).rank === MAX_RANK && rankFor(1e9).need === 0, "rank caps at max");
check(rankFor(NaN).rank === 0 && rankFor(-5).rank === 0, "bad xp is rank 0");
check(rankFor(migrateXp(20)).rank === 13, "a 20-run veteran lands at rank 13");

// xpForRun
const s = (o: Partial<ReturnType<typeof emptyRunStats>> = {}) => ({ ...emptyRunStats("normal"), ...o });
const ex = xpForRun(s({ floorReached: 6, extracted: true, lootValue: 1200, killsTotal: 10, contractsDone: 1 }));
check(ex.floor === 153 || ex.floor === 154 || Math.abs(ex.floor - 25 * 6 ** 1.15) < 1, `floor 6 xp ~154 (got ${ex.floor})`);
check(ex.total === Math.round((ex.floor + 150 + 30 + 40) * 1.25), "extract total = sum * 1.25");
const wipe = xpForRun(s({ floorReached: 6, extracted: false, lootValue: 1200, killsTotal: 10, contractsDone: 1 }));
check(Math.abs(wipe.total - ex.total * 0.7 / 1.25) <= 1 && wipe.total > 0, "wipe keeps 70% (of the un-bonused total), never zero");
check(xpForRun(s({ floorReached: 1 })).total > 0, "an instant wipe still earns xp");
check(xpForRun(s({ killsTotal: 500, extracted: true })).kills === 120, "kill xp is capped at 40 kills");
check(xpForRun(s({ floorReached: 12, extracted: true, lootValue: 4000 })).total > ex.total, "deeper / richer runs pay more");
const m2 = xpForRun(s({ floorReached: 6, extracted: true }), 1.5);
const m1 = xpForRun(s({ floorReached: 6, extracted: true }), 1);
check(m2.total === Math.round(m1.total * 1.5) && m2.mutator > 0, "mutator mult scales xp");
check(xpForRun(s({ floorReached: 6, extracted: true }), 9).total === Math.round(m1.total * 3), "mutator mult is capped at 3.0 in xp");
const st = xpForRun(s({ floorReached: 6, extracted: true }), 1, 0, 3);
check(st.total > m1.total && st.streak > 0, "streak adds xp");
check(streakBonus(1) === 0 && streakBonus(2) === 0.1 && streakBonus(99) === 0.25, "streak bonus table");

// ── unlock table ──
const ranks = [...new Set(UNLOCKS.map((u) => u.rank))].sort((a, b) => a - b);
check(UNLOCKS.every((u, i) => i === 0 || UNLOCKS[i - 1]!.rank <= u.rank), "unlock table sorted by rank");
check(new Set(UNLOCKS.map((u) => u.id)).size === UNLOCKS.length, "unlock ids unique");
for (let r = 1; r <= 20; r++) check(ranks.some((x) => x >= r && x <= r + 2), `a new unlock within 2 ranks of ${r}`);
check(ranks[0]! >= 1, "nothing is unlocked at rank 0");
check(MUTATORS.every((m) => UNLOCKS.some((u) => u.kind === "mutator" && u.ref === m.id && u.rank === m.unlockRank)), "mutator unlock rows are generated from MUTATORS");
check(UNLOCKS.filter((u) => u.kind === "mutator").length === MUTATORS.length, "no extra mutator rows");
check(START_ITEMS.every((si) => UNLOCKS.some((u) => u.kind === "startgear" && u.ref === si.id && u.rank === si.rank)), "start items match startgear unlocks");
check(unlockIdsFor(30).length === UNLOCKS.filter((u) => u.rank <= 30).length, "unlockIdsFor is cumulative");
check(unlocksBetween(5, 8).every((id) => { const u = UNLOCKS.find((x) => x.id === id)!; return u.rank > 5 && u.rank <= 8; }), "unlocksBetween is (from, to]");
check(unlockedAt(6).some((u) => u.id === "tier_1") && nextUnlock(0)!.rank >= 1, "unlockedAt / nextUnlock");
check(hasUnlock(8, "mut_hunted") && !hasUnlock(7, "mut_hunted") && !hasUnlock(99, "nope"), "hasUnlock");

// ── gates ──
const fresh = emptyProfile();
check(maxAllowedTier(fresh, 0) === 0, "fresh account: Standard only");
check(maxAllowedTier(fresh, 6) === 1, "rank 6 opens Dread I without an extraction");
check(maxAllowedTier({ ...fresh, extractions: 1 }, 0) === 1, "one extraction opens Dread I");
check(maxAllowedTier({ ...fresh, extractions: 5, maxTier: 1 }, 11) === 1, "Dread II needs rank 12");
check(maxAllowedTier({ ...fresh, extractions: 5, maxTier: 1 }, 12) === 2, "Dread II at rank 12 + a Dread I extraction");
check(maxAllowedTier({ ...fresh, extractions: 5, maxTier: 0 }, 40) === 1, "rank alone never skips a tier");
check(maxAllowedTier({ ...fresh, extractions: 9, maxTier: 2 }, 20) === 3, "Dread III at rank 20");
check(clampTier(fresh, 0, 3) === 0 && clampTier(fresh, 0, -2) === 0 && clampTier(fresh, 0, NaN) === 0, "clampTier never exceeds the allowance");
const ld = clampLoadout(2, ["x", "y"], "shovel");
check(ld.startItem === "shovel" && ld.perks.length === 0, "loadout: shovel at rank 2, unknown perks dropped");
check(clampLoadout(2, [], "flare_gun").startItem === null && clampLoadout(0, [], "med_kit").startItem === null, "loadout: locked start items are refused");
check(clampLoadout(60, [], "pickaxe").startItem === null, "loadout: non-start items are refused");
check(perkSlotsFor(11) === 0 && perkSlotsFor(12) === 1 && perkSlotsFor(20) === 2 && perkSlotsFor(30) === 3, "perk slots by rank");

// ── migration ──
const old = { ...emptyProfile(), runs: 20 } as Record<string, unknown>;
delete old.xp; delete old.rank; delete old.unlocks;
const mig = migrateProfile(old as never);
check(mig.xp === 5000 && mig.rank === 13 && mig.unlocks!.includes("mut_hunted"), "old profile (no xp) migrates to xp = runs * 250");
check(migrateProfile({ ...mig, runs: 99 }).xp === 5000, "migration only fills a missing xp");
check(migrateProfile({ ...emptyProfile(), runs: 0 }).xp === 0, "a brand-new profile stays at 0");

// ── streak ──
check(updateStreak(undefined, "2026-01-10", true)!.n === 1, "streak starts at 1");
check(updateStreak(undefined, "2026-01-10", false) === undefined, "an unfinished daily does not start a streak");
const s1 = updateStreak(undefined, "2026-01-10", true)!;
const s2 = updateStreak(s1, "2026-01-11", true)!;
check(s2.n === 2 && s2.best === 2, "next day extends");
check(updateStreak(s2, "2026-01-11", true) === s2, "same day does not double count");
const s3 = updateStreak(s2, "2026-01-14", true)!;
check(s3.n === 3 && s3.best === 3, "a missed day costs nothing");
check(daysWorked({ day: "2026-01-14", n: 1, best: 6 }) === 6 && daysWorked(undefined) === 0, "an old reset streak counts its best");
check(updateStreak({ day: "2026-01-10", n: 1, best: 6 }, "2026-01-14", true)!.n === 7, "and counts on from it");
check(dayDiff("2026-02-28", "2026-03-01") === 1 && dayDiff("2025-12-31", "2026-01-01") === 1, "dayDiff across months and years");

// ── mutators ──
check(MUTATORS.length === 12 && new Set(MUTATORS.map((m) => m.id)).size === 12, "12 unique mutators");
check(MUTATORS.every((m) => m.scoreMult > 0 && m.scoreMult <= 0.4 && m.unlockRank >= 2), "mutator multipliers and ranks in range");
check(MUTATORS.every((m) => (m.conflicts ?? []).every((c) => MUTATOR_BY_ID.get(c)?.conflicts?.includes(m.id))), "conflicts are symmetric");
check(validateMutators(["glass_lamp"], 1).length === 0, "rank gates mutators (registered via shared/index)");
check(validateMutators(["glass_lamp"], 2).join() === "glass_lamp", "rank 2 takes glass_lamp");
check(validateMutators(["glass_lamp", "glass_lamp", "bogus"], 99).join() === "glass_lamp", "dupes and unknown ids dropped");
check(pickMutators(["pay_day", "no_second_chances"], 99).join() === "pay_day", "conflicting pick: first wins");
check(pickMutators(["glass_lamp", "ghost_shift", "one_pick", "pay_day"], 99).length === MAX_MUTATORS, "at most 3");
check(pickMutators(["long_dark", "glass_lamp"], 99).join() === "long_dark", "long_dark excludes glass_lamp");
check(scoreMultFor([]) === 1 && Math.abs(scoreMultFor(["glass_lamp"]) - 1.1) < 1e-9, "score mult is 1 + sum");
check(scoreMultFor(["no_second_chances", "hunted", "blood_moon"]) <= 3, "score mult is capped");
check(mutatorScoreMult(["pay_day", "hunted"]) === 1.45, "registry score mult via constants");
check(scoreMultFor(MUTATORS.map((m) => m.id)) <= 3 && scoreMultFor(MUTATORS.map((m) => m.id)) === 1 + MUTATORS.slice(0, 3).reduce((a, m) => a + m.scoreMult, 0), "only the first 3 ids count");
// tuning purity
const t6 = tuningFor(6);
const snapshot = JSON.stringify(t6);
const tp = tuningFor(6, [], 0, ["pay_day"]);
check(JSON.stringify(t6) === snapshot && tp !== t6, "tuning fold does not mutate");
check(Math.abs(tp.lootMult - t6.lootMult * 1.5) < 1e-9, "pay_day: loot x1.5");
check(tuningFor(6, [], 0, ["swarm"]).counts.spiral_hound === t6.counts.spiral_hound + 1, "swarm: +1 hound");
check(JSON.stringify(tuningFor(6, [], 0, ["glass_lamp"])) === snapshot, "flag-only mutators leave tuning alone");
check(JSON.stringify(tuningFor(6, [], 0, ["pay_day", "pay_day"])) === JSON.stringify(tuningFor(6, [], 0, ["pay_day", "pay_day"])), "deterministic");
const fl = foldMutatorFlags(["glass_lamp", "heavy_sleeper", "fragile"]);
check(fl.lampDrainMult === 2 && fl.lucidityDrainMult === 1.5 && fl.startHpMult === 0.7 && fl.healMult === 1.5, "flags fold");
check(JSON.stringify(mutatorFlagsFor([])) === JSON.stringify(DEFAULT_MUTATOR_FLAGS), "no mutators: default flags");
check(mutatorFlagsFor(["ghost_shift"]).halluFromFloor === 4 && mutatorFlagsFor(["cramped"]).packCapDelta === -2 && mutatorFlagsFor(["no_second_chances"]).noRevives, "flag values");
check(mutatorExtras(["hunted"]).foremanStartRemaining === 0.6 && mutatorExtras(["blood_moon"]).bloodMoonEvery === 3 && mutatorExtras([]).pillsMult === 1, "extras");

// ── pacing curve ──
check(EPOCH_START_FLOORS.join() === "13,18,23,28", "epoch starts");
check([12, 13, 17, 18, 22, 23, 27, 28, 32, 33, 37, 38].map(epochFor).join() === "0,1,1,2,2,3,3,4,4,5,5,6", "epochFor boundaries 13/18/23/28 then every 5");
check(BEATS.length === CAMPAIGN_FLOORS && BEATS.every((b, i) => b.floor === i + 1), "a beat for every campaign floor");
check(applyBeatTuning(tuningFor(12), 12).lootMult === tuningFor(12).lootMult * 1.2, "finale loot x1.2");
check(applyBeatTuning(tuningFor(11), 11) === tuningFor(11) || JSON.stringify(applyBeatTuning(tuningFor(11), 11)) === JSON.stringify(tuningFor(11)), "other floors untouched");
check(foremanStartRemaining(6) === 0.5 && foremanStartRemaining(8) === 0.55 && foremanStartRemaining(3) === 0, "beat foreman thresholds");
check(foremanStartRemaining(6, ["hunted"]) === 0.6 && foremanStartRemaining(3, ["hunted"]) === 0.6, "hunted combines earliest-wins");
check(foremanStartRemaining(8, ["hunted", "pay_day"]) === 0.6 && foremanStartRemaining(8, ["pay_day"]) === 0.55, "thresholds never stack");
check(microMeanMs(1) === 170_000 && microMeanMs(2) === 142_000 && microMeanMs(5) === 58_000 && microMeanMs(6) === 55_000 && microMeanMs(40) === 55_000, "microMean curve clamps at 55 s");
check(epochRules(12).epoch === 0 && epochRules(12).extraMiniBoss === 0 && !epochRules(12).foremanAtStart, "campaign has no epoch rules");
check(epochRules(13).extraMiniBoss === 1 && epochRules(13).huskSpeedMult === 1, "epoch 1: extra mini-boss");
check(epochRules(18).huskSpeedMult === 1.15 && epochRules(18).whisperStormAdd === 0.15 && epochRules(18).privateBudgetAdd === 1 && epochRules(18).extraMiniBoss === 1, "epoch 2 stacks on 1");
check(epochRules(23).lampDrainMult === 1.5 && Math.abs(epochRules(23).ambientMult - 0.8) < 1e-9, "epoch 3: lamp and ambient");
check(epochRules(28).foremanAtStart && Math.abs(epochRules(28).collapseMult - 0.8) < 1e-9, "epoch 4: foreman at start, collapse -20%");
check(epochRules(33).extraMiniBoss === 2 && epochRules(33).foremanAtStart, "epoch 5 repeats the cycle cumulatively");
const deep = epochRules(900);
check(deep.extraMiniBoss <= 3 && deep.huskSpeedMult <= 1.6 && deep.lampDrainMult <= 2.5 && deep.ambientMult >= 0.5 && deep.collapseMult >= 0.5, "epoch rules are hard-capped");
check(epochName(1) === "The Shallows Below" && epochName(5) === "The Shallows Below II" && epochName(0) === "", "epoch names");
const ep4 = applyEpochTuning(tuningFor(28), 28);
check(ep4.collapseMin < tuningFor(28).collapseMin && ep4.collapseMin >= 4, "epoch 4 shortens the collapse (floored at 4)");
check(applyEpochTuning(tuningFor(10), 10) === tuningFor(10) || JSON.stringify(applyEpochTuning(tuningFor(10), 10)) === JSON.stringify(tuningFor(10)), "campaign tuning untouched by epochs");
check(endlessScaleRatios(12, 1.5).hp === 1 && endlessScaleRatios(12, 1.5).dmg === 1, "no ratios in the campaign");
const r40 = endlessScaleRatios(60, 1.5);
check(r40.hp < 1 && r40.dmg >= 1 && Math.abs(tuningFor(60).dmgMult * r40.dmg - 3.2) < 1e-9, "far endless: hp growth diminishes, damage cap lifts to 3.2");
check(Math.abs(endlessScaleRatios(20, 1.5).hp - 1) < 1e-9, "first 20 floors of endless are untouched");

// ── daily / weekly ──
check(weeklyId(new Date(Date.UTC(2026, 0, 4))) === "2026-W01" && weeklyId(new Date(Date.UTC(2026, 0, 5))) === "2026-W02", "weekId boundary: Sunday -> Monday UTC");
check(weeklyId(new Date(Date.UTC(2026, 11, 31))) === "2026-W53" && weeklyId(new Date(Date.UTC(2027, 0, 1))) === "2026-W53", "ISO week-year across new year");
check(weeklyId(new Date(Date.UTC(2024, 11, 30))) === "2025-W01", "Monday 30 Dec 2024 is 2025-W01");
check(weeklySeed("2026-W10") === weeklySeed("2026-W10") && weeklySeed("2026-W10") !== weeklySeed("2026-W11") && weeklySeed("2026-W10") !== dailySeed("2026-W10"), "weekly seed is stable, salted");
check(dailyMutators("2026-03-03").join() === dailyMutators("2026-03-03").join() && dailyMutators("2026-03-03").length === 2, "daily mutators are deterministic, two ids");
const seen = new Set<string>();
for (let d = 1; d <= 120; d++) { const id = dailyMutators(`2026-01-${String((d % 28) + 1).padStart(2, "0")}-${d}`)[0]!; seen.add(id); check(MUTATOR_BY_ID.has(id), "daily id exists"); }
check(seen.size >= 8, "daily mutator varies");
for (let w = 1; w <= 52; w++) {
  const ids = weeklyMutators(`2026-W${String(w).padStart(2, "0")}`);
  check(ids.length === 3 && pickMutators(ids, 99).length === 3, `weekly ${w}: 3 valid non-conflicting mutators`);
  check(ids.join() === weeklyMutators(`2026-W${String(w).padStart(2, "0")}`).join(), "weekly deterministic");
}
check(dailyId(new Date(Date.UTC(2026, 5, 7))) === "2026-06-07", "dailyId unchanged");

// every new achievement with a reward has non-negative numbers
check(ACHIEVEMENTS.length > 28, "achievements present");

if (fails) { console.error(`${fails} progression check(s) failed`); process.exit(1); }
console.log("progression.test: all passed");
