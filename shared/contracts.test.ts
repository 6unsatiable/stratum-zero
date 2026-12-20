// P0 contract tests: additive protocol/achievement/tuning changes must keep old saves and old behaviour intact.
import {
  DEFAULT_MUTATOR_FLAGS, ENEMY_STATS, INVULN_HP, epochFor, mutatorFlagsFor, mutatorScoreMult, tuningFor, validateMutators,
} from "./constants";
import {
  ACHIEVEMENTS, BESTIARY, achievementReward, applyRunResult, distinctMutations, emptyProfile, emptyRunStats, evaluateAchievements, profileRank,
  type ProfileData,
} from "./achievements";
import { ITEMS } from "./items";

let fails = 0;
const check = (c: unknown, m: string) => { if (!c) { fails++; console.error("FAIL " + m); } };

// occupant is a real, JSON-safe enemy id
check(ENEMY_STATS.occupant.hp === 1e9 && Number.isFinite(ENEMY_STATS.occupant.hp) && ENEMY_STATS.occupant.hp >= INVULN_HP, "occupant hp is finite and above INVULN_HP");
check(ENEMY_STATS.occupant.dmg === 0, "occupant deals no hp damage");
check(BESTIARY.some((b) => b.id === "occupant"), "bestiary has the occupant");
check(ITEMS.rivet_gun_plus?.damage === 48, "rivet_gun_plus appended");

// tuning: neutral without a registered mutator pack, identical with an empty list
const base = JSON.stringify(tuningFor(6));
check(JSON.stringify(tuningFor(6, [], 0, [])) === base, "empty mutator list is identity");
check(JSON.stringify(tuningFor(6, [], 0, ["glass_lamp"])) === base, "unregistered mutator ids fold to identity");
check(validateMutators(["glass_lamp"], 99).length === 0, "unregistered mutators are rejected by default");
check(mutatorScoreMult(["x"]) === 1, "neutral score multiplier is 1");
check(JSON.stringify(mutatorFlagsFor([])) === JSON.stringify(DEFAULT_MUTATOR_FLAGS), "neutral flags = defaults");
check(Math.abs(tuningFor(12).lootMult - 1.9) < 1e-9 && Math.abs(tuningFor(13).lootMult - 1.9 * 1.07) < 1e-9, "loot curve unchanged (finale bonus is a runtime beat, P5/P6)");
check(tuningFor(7).blackout === 0.62, "floor 7 dark beat");

// epochs
const E: Array<[number, number]> = [[1, 0], [12, 0], [13, 1], [17, 1], [18, 2], [22, 2], [23, 3], [27, 3], [28, 4], [32, 4], [33, 5]];
for (const [f, e] of E) check(epochFor(f) === e, `epochFor(${f}) === ${e} (got ${epochFor(f)})`);

// old profiles (no depth fields) fold cleanly and keep working
const old = emptyProfile() as Partial<ProfileData>;
for (const k of ["xp", "rank", "unlocks", "mutatorWins", "weeklyBest", "descents", "totalNotes", "quests", "streak"] as const) delete old[k];
const oldProfile = old as ProfileData;
check(profileRank(oldProfile) === 0, "old profile rank defaults to 0");
const st = emptyRunStats("normal");
st.floorReached = 4; st.extracted = true; st.killsTotal = 1; st.kills = { static_husk: 1 };
st.muts = { static_husk: [1, 4], spiral_hound: [2] }; st.apexKills = { static_husk: 1 }; st.apexKilled = 1; st.notesRead = 3;
const r = applyRunResult(oldProfile, st);
check(r.profile.runs === 1 && r.profile.totalNotes === 3, "old profile folds a run");
check(JSON.stringify(r.profile.bestiary.static_husk?.muts) === "[1,4]" && r.profile.bestiary.static_husk?.apex === 1, "mutations + apex merge into the bestiary");
check(r.profile.bestiary.spiral_hound?.muts?.[0] === 2, "mutation-only archetype gets an entry");
check(r.newAchievements.some((a) => a.id === "tamed_apex"), "apex kill achievement fires");
const r2 = applyRunResult(r.profile, st);
check(JSON.stringify(r2.profile.bestiary.static_husk?.muts) === "[1,4]" && r2.profile.bestiary.static_husk?.apex === 2, "mutation merge is a set union, apex adds");
check(JSON.stringify(oldProfile) === JSON.stringify(old), "applyRunResult does not mutate its input");
check(distinctMutations(r2.profile) === 3, "distinctMutations counts across archetypes");
check(JSON.parse(JSON.stringify(emptyRunStats())).jolts === 0, "RunStats defaults survive JSON");

// achievements: ids unique, tiers reward, secrets flagged, every def evaluable against an empty run without throwing
const ids = new Set<string>();
for (const a of ACHIEVEMENTS) { check(!ids.has(a.id), `duplicate achievement id ${a.id}`); ids.add(a.id); }
check(ACHIEVEMENTS.length >= 28 + 30, `achievement count (${ACHIEVEMENTS.length})`);
for (const id of ["nerves", "flinch_free", "tamed_apex", "field_notes_ii", "ghost", "dead_eye", "speedrunner", "epoch_1", "epoch_2", "epoch_3", "last_one_out", "bad_trade", "friendly_fire"]) check(ids.has(id), `achievement ${id} exists`);
check(evaluateAchievements(emptyRunStats(), emptyProfile(), [], ["run", "meta"]).every((a) => a.id !== "ghost" && a.id !== "last_one_out" && a.id !== "speedrunner"), "no skill achievement fires on an empty run");
const bronze = achievementReward(ACHIEVEMENTS.find((a) => a.id === "floor_3")!);
const gold = achievementReward(ACHIEVEMENTS.find((a) => a.id === "floor_9")!);
check(bronze.cash === 50 && bronze.xp === 40 && gold.cash === 400 && gold.xp === 250, "tier rewards 50/40 and 400/250");
check(achievementReward(ACHIEVEMENTS.find((a) => a.id === "first_blood")!).cash === 0, "legacy achievements pay nothing");
const sp = emptyRunStats(); sp.floor4Ms = 11 * 60_000;
check(evaluateAchievements(sp, emptyProfile(), [], ["run"]).some((a) => a.id === "speedrunner"), "speedrunner fires under 12 min");
sp.floor4Ms = 13 * 60_000;
check(!evaluateAchievements(sp, emptyProfile(), [], ["run"]).some((a) => a.id === "speedrunner"), "speedrunner needs under 12 min");

// shared pure files stay deterministic
import { readFileSync } from "node:fs";
for (const f of ["achievements.ts", "constants.ts", "protocol.ts", "types.ts"]) check(!/Math\.random/.test(readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/\/\/.*$/gm, "")), `no Math.random in shared/${f}`);

if (fails) { console.error(`${fails} contract check(s) failed`); process.exit(1); }
console.log("contracts.test ok");
