/**
 * P5 account progression (in-process, no sockets): settle folds xp/rank/unlocks/streak, old saves migrate, wipe keeps 70%,
 * trait / tier / loadout are enforced server-side, guests persist nothing.
 * Run: npx tsx server/test/rank.ts   (npm run test:rank -w server)
 */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CARD_BY_ID, emptyProfile, emptyRunStats, rankFor, type CharacterConfig, type RunStats } from "@stratum/shared";
import { AccountStore } from "../accounts/store";
import { AccountService, setAccountService } from "../accounts/service";
import { allowedTierFor, progressionFields, runRewardsFor, settleProgression, setLoadout, startItemFor, traitAllowed } from "../accounts/progression";
import { createPlayer } from "../rooms/state";
import { allowedTier, beginRun } from "../accounts/roomHooks";

let failures = 0;
const ok = (c: unknown, m: string) => { if (!c) { failures++; console.error("FAIL: " + m); } else console.log("ok   " + m); };
const CHAR: CharacterConfig = { bodyBuild: 1, headStyle: 0, hairStyle: 0, skinTone: "#d9b99b", helmet: 0, lampTint: "#fff2cc", outerwear: 0, coatColor: "#6b4f2a", gloveStyle: 0, charm: 0, trait: "skeptic" };

const dir = mkdtempSync(join(tmpdir(), "sz-rank-"));
// an account file written before ranks existed: no xp / rank / unlocks / loadout anywhere
const oldProfile: Record<string, unknown> = { ...emptyProfile(), runs: 20, extractions: 12, maxTier: 1, bestFloor: 9 };
for (const k of ["xp", "rank", "unlocks", "mutatorWins", "weeklyBest", "descents", "totalNotes"]) delete oldProfile[k];
writeFileSync(join(dir, "accounts.json"), JSON.stringify({
  version: 1, sessions: {},
  accounts: { a1: { id: "a1", username: "Vet", passHash: null, keyHash: "k1", createdAt: 1, meta: { cash: 500, upgrades: {}, character: null, stash: [], profile: oldProfile, journal: {} } } },
}));
const store = new AccountStore(dir, 20);
const svc = new AccountService(store);
setAccountService(svc);

const vet = store.get("a1")!;
ok(vet.meta.profile.xp === 5000 && vet.meta.profile.rank === 13, "old save migrates on load: xp = runs * 250, rank 13");
const f = progressionFields(vet.meta, true);
ok(f.rank === 13 && f.xp === 5000 && f.xpNeed! > 0 && f.xpInto! >= 0 && f.xpInto! < f.xpNeed!, "profile fields carry rank / xpInto / xpNeed");
ok(f.unlocks!.includes("mut_hunted") && f.unlocks!.includes("tier_2") && !f.unlocks!.includes("tier_3"), "unlocks follow rank (hunted, Dread II yes; Dread III no)");
ok(f.loadout!.startItem === null, "default loadout");
ok(Object.keys(progressionFields(vet.meta, false)).length === 0, "guests get no progression fields");

// gates
ok(allowedTierFor(vet.meta.profile, 3) === 2, "rank 13 + maxTier 1 -> Dread II at most");
ok(allowedTierFor(emptyProfile(), 3) === 0, "fresh profile -> Standard");
ok(traitAllowed(vet.meta.profile, "scavenger") && !traitAllowed(emptyProfile(), "scavenger") && traitAllowed(emptyProfile(), "skeptic") && !traitAllowed(emptyProfile(), "hauler"), "trait gating");
svc.setCharacter(vet.meta, { ...CHAR, trait: "hauler" }, false);
ok(vet.meta.character!.trait === "hauler", "unlocked trait (20 runs) is accepted");
const newb = emptyProfile();
const meta0 = { cash: 0, upgrades: {}, character: null, stash: [], profile: newb, journal: {} as never };
svc.setCharacter(meta0 as never, { ...CHAR, trait: "quiet_step" }, false);
ok((meta0 as never as { character: CharacterConfig }).character.trait === "skeptic", "locked trait is refused server-side");

// pure settle
const run = (o: Partial<RunStats> = {}): RunStats => ({ ...emptyRunStats("normal"), floorReached: 6, extracted: true, lootValue: 1200, killsTotal: 10, ...o });
const a = settleProgression(emptyProfile(), run(), [], 900);
ok(a.rewards.xp > 0 && a.profile.xp === a.rewards.xp && a.rewards.rankTo === rankFor(a.rewards.xp).rank, "settle adds xp and rank");
ok(a.rewards.xpFrom === 0 && a.rewards.xpTo === rankFor(a.rewards.xp).into && a.rewards.xpNeed === rankFor(a.rewards.xp).need, "xp bar numbers");
ok(a.rewards.unlocks.length > 0 && a.profile.unlocks!.includes(a.rewards.unlocks[0]!), "first extraction unlocks something");
const w = settleProgression(emptyProfile(), run({ extracted: false }), [], 0);
ok(w.rewards.xp > 0 && w.rewards.xp < a.rewards.xp, "a wipe still earns xp, less than an extraction");
const withM = settleProgression(emptyProfile(), run({ mutators: ["pay_day", "hunted"] }), [], 900);
ok(withM.rewards.xp === Math.round(a.rewards.xp * 1.45) && withM.rewards.mult === 1.45, "mutators scale xp");
ok(withM.profile.mutatorWins!.pay_day === 1 && withM.profile.mutatorWins!.hunted === 1, "mutator wins recorded on extraction");
ok(!settleProgression(emptyProfile(), run({ mutators: ["pay_day"], extracted: false }), [], 0).profile.mutatorWins?.pay_day, "no win credited on a wipe");
const wk = settleProgression(emptyProfile(), run({ mode: "daily", dailyId: "2026-03-03", weekly: true }), [], 777, new Date(Date.UTC(2026, 2, 3)));
ok(wk.profile.weeklyBest!["2026-W10"] === 777, "weekly best recorded");
const base = emptyProfile();
const d1 = settleProgression(base, run({ mode: "daily", dailyId: "2026-03-03" }), [], 0, new Date(Date.UTC(2026, 2, 3)));
const d2 = settleProgression(d1.profile, run({ mode: "daily", dailyId: "2026-03-04" }), [], 0, new Date(Date.UTC(2026, 2, 4)));
ok(d1.profile.streak!.n === 1 && d2.profile.streak!.n === 2 && d2.rewards.breakdown!.streak! > 0 && !d1.rewards.breakdown!.streak, "streak extends and pays from day 2");
const lost = settleProgression(base, run({ mode: "daily", dailyId: "2026-03-03", extracted: false, floorReached: 2 }), [], 0, new Date(Date.UTC(2026, 2, 3)));
ok(!lost.profile.streak, "an early wipe does not count toward the streak");
ok(base.xp === 0 && !base.streak, "settleProgression does not mutate its input");
// rank-up spanning many ranks lists every unlock once
const big = settleProgression({ ...emptyProfile(), xp: 100 }, run({ floorReached: 12, lootValue: 90000, killsTotal: 100 }), [], 0);
ok(big.rewards.rankTo > big.rewards.rankFrom && new Set(big.rewards.unlocks).size === big.rewards.unlocks.length, "multi-rank jump");
// xp monotonic across a career
let prof = emptyProfile(), prev = 0, mono = true;
for (let i = 0; i < 40; i++) { const r = settleProgression(prof, run({ floorReached: 1 + (i % 12) }), [], 0); if (r.profile.xp! < prev) mono = false; prev = r.profile.xp!; prof = r.profile; }
ok(mono && prof.rank === rankFor(prof.xp!).rank, "xp is monotonic over 40 runs");

// service.settle (account) vs guest
const acct = createPlayer({ name: "Vet", character: CHAR, token: "t", ws: null as never, upgrades: {} });
svc.bind(acct, vet);
const cashBefore = vet.meta.cash;
const marks = svc.settle(acct, 300, run({ floorReached: 8, lootValue: 2000 }));
ok(vet.meta.cash >= cashBefore + 300, "cash credited");
const rew = runRewardsFor(acct);
ok(!!rew && rew.xp > 0 && vet.meta.profile.xp === 5000 + rew.xp, "rewards stashed and xp persisted on the account");
ok(runRewardsFor(acct) === undefined, "rewards are read once");
ok(Array.isArray(marks), "settle still returns achievement ids");
const guest = createPlayer({ name: "G", character: CHAR, token: "g", ws: null as never, upgrades: {} });
svc.bind(guest, undefined);
svc.settle(guest, 100, run());
ok(runRewardsFor(guest) === undefined && guest.meta.profile.xp === 0, "guests earn no xp");

// loadout
setLoadout(acct, [], "flare_gun");
ok(acct.meta.loadout!.startItem === "flare_gun", "rank 13 may equip the flare gun (rank 9)");
setLoadout(acct, ["nope"], "shovel");
ok(acct.meta.loadout!.startItem === "shovel" && acct.meta.loadout!.perks.length === 0 && startItemFor(acct.meta) === "shovel", "shovel start item, unknown perk dropped");
setLoadout(guest, [], "shovel");
ok(!guest.meta.loadout, "guests cannot set a loadout");
const fresh = createPlayer({ name: "F", character: CHAR, token: "f", ws: null as never, upgrades: {} });
fresh.accountId = "x"; // pretend account, but rank 0
setLoadout(fresh, [], "med_kit");
ok(fresh.meta.loadout!.startItem === null, "rank-0 account cannot equip a start item");

// run-start enforcement (roomHooks): tier gate, daily/weekly forcing, loadout start item at run start
{
  ok(allowedTier(acct, 3) === 2 && allowedTier(guest, 3) === 0, "handleStart tier: account clamps to what rank/career allow, guests Standard");
  ok(allowedTier(acct, 3, "daily", false) === 0 && allowedTier(acct, 0, "daily", true) === 1 && allowedTier(guest, 0, "daily", true) === 1, "daily is Standard for all; the weekly contract forces tier 1 (even for guests)");
  const fakeRoom = (): never => ({ players: new Map([[acct.id, acct]]), meta: { startRun() {} }, runSeed: 0, runId: "", floor: 0, mode: "normal", dailyId: undefined } as never);
  setLoadout(acct, [], "shovel");
  const r1 = fakeRoom(); beginRun(r1, acct, "normal", false);
  ok(acct.hotbar.some((s) => s.itemId === "shovel"), "equipped start item is in the hotbar at run start");
  setLoadout(acct, [], "flare_gun");
  const r2 = fakeRoom(); beginRun(r2, acct, "normal", false);
  ok(acct.hotbar.some((s) => s.itemId === "flare_gun") && !acct.hotbar.some((s) => s.itemId === "shovel"), "a new run replaces last run's item (no accumulation)");
  const rg = { players: new Map([[guest.id, guest]]), meta: { startRun() {} }, runSeed: 0, runId: "", floor: 0, mode: "normal" } as never;
  setLoadout(guest, [], "shovel");
  beginRun(rg, guest, "normal", false);
  ok(!guest.hotbar.some((s) => s.itemId === "shovel"), "guests get no start item");
  const rw = fakeRoom() as never as { runSeed: number; dailyId?: string };
  beginRun(rw as never, acct, "daily", false, true);
  const rd = fakeRoom() as never as { runSeed: number };
  beginRun(rd as never, acct, "daily", false, false);
  ok(rw.runSeed !== (rd as { runSeed: number }).runSeed && rw.runSeed !== 0, "weekly runs use the weekly seed, daily the daily seed");
  // resume keeps what the run had: Dread Cards, tier and mutators ride in the run save
  const cardId = [...CARD_BY_ID.keys()][0]!;
  svc.checkpoint(acct, "run-resume", 77, 4, 0, "normal", undefined, [cardId, "not_a_card"], 2, ["pay_day"]);
  const rr = fakeRoom() as never as { cards: string[]; floor: number; runId: string };
  beginRun(rr as never, acct, "normal", true);
  ok(rr.runId === "run-resume" && rr.floor === 4, "resume restores the saved run id and floor");
  ok(rr.cards.length === 1 && rr.cards[0] === cardId, "resume restores the Dread Cards (unknown ids dropped)");
  ok(svc.runOf(acct)?.tier === 2 && svc.runOf(acct)?.mutators?.[0] === "pay_day", "the run save carries tier and mutators for the room to re-apply");
}


if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
console.log("rank: all passed");
