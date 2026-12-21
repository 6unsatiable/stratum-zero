import {
  CAMPAIGN_FLOORS, ENEMY_STATS, MAX_SHARED_ENEMIES, collapseMsForFloor, miniBossFor, scaledCount, squadHpMult, tuningFor, type SpawnArch,
} from "./constants";
import { ITEMS, UPGRADES, LOCK_COLORS, keyItemFor } from "./items";
import { ItemDeltaEncoder, ItemMirror, ITEM_FULL_EVERY } from "./itemSync";
import {
  ACHIEVEMENTS, BESTIARY, applyRunResult, emptyProfile, emptyRunStats, evaluateAchievements, traitUnlocked, unlockedTraits,
} from "./achievements";
import { dailyId, dailySeed } from "./daily";
import type { ItemView } from "./protocol";
import { CARDS, CARD_BY_ID, MAX_TIER, THEMES, applyCards, offerCards, themeFor } from "./constants";
import { CONTRACTS, pickContracts, pickHighlights, superlatives } from "./contracts";
import { CATALOG, CHARACTER_JSON_BUDGET, DEFAULT_CHARACTER, EXTRA_NUM, cosmeticLocked, cosmeticUnlockHint, sanitizeCharacterConfig } from "./cosmetics";

let fails = 0;
const check = (c: unknown, m: string) => { if (!c) { fails++; console.error("FAIL " + m); } };

// ───────── difficulty table ─────────
const total = (f: number) => Object.values(tuningFor(f).counts).reduce((a, b) => a + b, 0);
for (let f = 1; f < 30; f++) {
  const a = tuningFor(f), b = tuningFor(f + 1);
  check(total(f + 1) >= total(f), `enemy total non-decreasing ${f}->${f + 1}`);
  for (const k of Object.keys(a.counts) as SpawnArch[]) check(b.counts[k] >= a.counts[k], `${k} count non-decreasing at ${f}`);
  check(b.hpMult >= a.hpMult && b.dmgMult >= a.dmgMult && b.lootMult >= a.lootMult, `hp/dmg/loot scale up at ${f}`);
  check(b.collapseMin <= a.collapseMin, `collapse timer does not grow at ${f}`);
  check(b.cave_in >= a.cave_in && b.gas >= a.gas, `hazard density non-decreasing at ${f}`);
  check(collapseMsForFloor(f) >= 5 * 60_000 && collapseMsForFloor(f) <= 9 * 60_000, `collapse timer in 5..9 min at ${f}`);
  if (f <= 12) check(total(f) - tuningFor(f).counts.mimic <= MAX_SHARED_ENEMIES - 4, `solo enemy total leaves headroom for squad scaling + boss at ${f}`);
}
check(tuningFor(1).counts.static_husk === 1 && total(1) === 1, "floor 1 is a gentle tutorial (one husk)");
check(tuningFor(1).collapseMin >= 9, "floor 1 gives the full 9 minutes");
check(tuningFor(8).dmgMult < 1.5 && tuningFor(8).hpMult < 1.6, "floor 6-8 pressure stays survivable");
check(miniBossFor(3) === "static_husk" && miniBossFor(6) === "grinning_man" && miniBossFor(9) === "static_husk" && miniBossFor(4) === null, "mini-boss cadence");
check(tuningFor(CAMPAIGN_FLOORS).miniBoss === "grinning_man", "final campaign floor has a mini-boss");
check(tuningFor(30).collapseMin >= 5 && tuningFor(30).dmgMult <= 2.6, "endless extrapolation is capped");
for (const k of Object.keys(ENEMY_STATS)) check(k in ENEMY_STATS, k);
check(scaledCount("mimic", 3, 1) === 0 && scaledCount("mimic", 3, 2) === 3, "mimics need a squad");
check(scaledCount("static_husk", 4, 1) === 4 && scaledCount("static_husk", 4, 2) > 4 && scaledCount("static_husk", 4, 4) > scaledCount("static_husk", 4, 2), "a bigger squad meets more roaming threats");
check(squadHpMult(1) === 1 && squadHpMult(2) > 1 && squadHpMult(4) > squadHpMult(3) && squadHpMult(9) === squadHpMult(4), "creature hp scales with squad size (1 at a solo, capped at four)");
check(UPGRADES.every((u) => u.costs.length > 0 && u.costs.every((c, i) => c > 0 && (i === 0 || c > u.costs[i - 1]!))), "upgrade costs positive and increasing");
for (const id of ["lucidity_res", "stamina", "harness", "med_eff", "kit_slots", "ore_scanner", "ping_range"]) check(UPGRADES.some((u) => u.id === id), "upgrade " + id);
for (const id of ["sledgehammer", "blast_charge", "noise_maker", "chalk_ward", "smoke_flare", "battery", "gas_mask", "fuse", ...LOCK_COLORS.map(keyItemFor)]) check(ITEMS[id], "item " + id);
check(ITEMS.blast_charge?.name === "Shotgun", "blast charge is presented as Shotgun");
check(BESTIARY.length >= 11 && ["tessellate", "scrivener"].every((id) => BESTIARY.some((b) => b.id === id)), "bestiary covers every creature (incl. the occupant and wave 2)");

// ───────── item delta sync ─────────
{
  const enc = new ItemDeltaEncoder(), mirror = new ItemMirror();
  const mk = (id: string, x: number, extra: Partial<ItemView> = {}): ItemView => ({ id, itemId: "scrap_copper", kind: "loot", pos: [x, 0.3, 1], ...extra });
  let truth: ItemView[] = [mk("a", 1), mk("b", 2), mk("c", 3)];
  let m = enc.encode(1, truth);
  check(m.itemsFull && m.items.length === 3, "first encode is full");
  check(mirror.apply(m).length === 3, "mirror applies full");
  m = enc.encode(2, truth);
  check(!m.itemsFull && !m.itemsD && m.items.length === 0, "unchanged -> empty delta");
  truth = [mk("a", 1), mk("b", 2.5), mk("d", 4)];
  m = enc.encode(3, truth);
  check(!m.itemsFull && m.itemsD?.add?.[0]?.id === "d" && m.itemsD.upd?.[0]?.id === "b" && m.itemsD.del?.[0] === "c", "delta has add/upd/del");
  const seen = mirror.apply(m);
  check(JSON.stringify(seen.slice().sort((x, y) => x.id.localeCompare(y.id))) === JSON.stringify(truth.slice().sort((x, y) => x.id.localeCompare(y.id))), "mirror equals truth after delta");
  // fuzz: random churn, periodic resync, invalidation
  let seed = 12345;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const e2 = new ItemDeltaEncoder(), m2 = new ItemMirror();
  let cur = new Map<string, ItemView>();
  let fullCount = 0, tick = 0;
  for (let step = 0; step < 600; step++) {
    tick++;
    for (let k = 0; k < 4; k++) {
      const r = rnd(), id = "i" + Math.floor(rnd() * 40);
      if (r < 0.3) cur.delete(id); else cur.set(id, mk(id, Math.floor(rnd() * 10), rnd() < 0.3 ? { value: Math.floor(rnd() * 5) } : {}));
    }
    if (rnd() < 0.02) e2.invalidate();
    const msg = e2.encode(tick, [...cur.values()]);
    if (msg.itemsFull) fullCount++;
    const got = m2.apply(msg);
    const a = JSON.stringify(got.slice().sort((x, y) => x.id.localeCompare(y.id))), b = JSON.stringify([...cur.values()].sort((x, y) => x.id.localeCompare(y.id)));
    if (a !== b) { check(false, `delta fuzz diverged at step ${step}`); break; }
  }
  check(fullCount >= 600 / ITEM_FULL_EVERY && fullCount < 60, `periodic resync happens but deltas dominate (${fullCount} fulls / 600)`);
  // a new viewer's encoder never mentions ids it was not given
  const eb = new ItemDeltaEncoder();
  eb.encode(1, [mk("x", 1)]);
  const mb = eb.encode(2, [mk("x", 1), mk("y", 2)]);
  check(JSON.stringify(mb).includes('"y"') && !JSON.stringify(mb).includes('"private"'), "delta carries only the viewer's own list");
}

// ───────── achievements / profile ─────────
{
  const s = emptyRunStats("normal");
  check(evaluateAchievements(s, emptyProfile(), [], ["run"]).length === 0, "empty run unlocks nothing");
  s.killsTotal = 1; s.floorReached = 2;
  const ids = evaluateAchievements(s, emptyProfile(), [], ["run"]).map((a) => a.id);
  check(ids.includes("first_blood") && ids.includes("first_descent") && !ids.includes("deep_diver"), "kill + floor conditions");
  check(evaluateAchievements(s, emptyProfile(), ["first_blood"], ["run"]).every((a) => a.id !== "first_blood"), "already-owned achievements are not re-awarded");
  const win = emptyRunStats("normal"); win.floorReached = 12; win.extracted = true; win.killsTotal = 9; win.deaths = 0; win.lootValue = 2500;
  const w = applyRunResult(emptyProfile(), win);
  for (const id of ["the_bottom", "home_safe", "big_haul", "deathless", "deep_diver"]) check(w.newAchievements.some((a) => a.id === id), "win unlocks " + id);
  check(!w.newAchievements.some((a) => a.id === "pacifist"), "pacifist needs zero kills");
  const pac = emptyRunStats("normal"); pac.floorReached = 4; pac.extracted = true;
  check(applyRunResult(emptyProfile(), pac).newAchievements.some((a) => a.id === "pacifist"), "pacifist unlocks");
  const end = emptyRunStats("endless"); end.floorReached = 15;
  check(applyRunResult(emptyProfile(), end).newAchievements.some((a) => a.id === "abyss_walker"), "endless depth achievement");
  check(!applyRunResult(emptyProfile(), end).newAchievements.some((a) => a.id === "the_bottom"), "endless never grants The Bottom");
  const daily = emptyRunStats("daily", "2026-01-01"); daily.extracted = true; daily.lootValue = 900;
  const dr = applyRunResult(emptyProfile(), daily);
  check(dr.newAchievements.some((a) => a.id === "daily_driver") && dr.profile.dailyBest["2026-01-01"] === 900, "daily run recorded");
  // cumulative / meta + immutability + no double awards
  let p = emptyProfile();
  const once = emptyRunStats("normal"); once.oreMined = 60; once.hallucinationsDissolved = 30; once.seen = ["shadow_tall", "eye_cluster", "static_husk", "mimic", "whisperer", "grinning_man", "spiral_hound"];
  const r1 = applyRunResult(p, once);
  check(p.runs === 0 && p.achievements.length === 0, "applyRunResult does not mutate its input");
  p = r1.profile;
  const r2 = applyRunResult(p, once);
  check(r2.profile.totalOre === 120 && r2.newAchievements.some((a) => a.id === "vein_baron"), "meta achievement from cumulative ore");
  check(r2.profile.totalDissolved === 60 && r2.newAchievements.some((a) => a.id === "reality_anchor"), "cumulative dissolves");
  check(!r2.newAchievements.some((a) => r1.newAchievements.some((b) => b.id === a.id)), "no achievement awarded twice");
  check(r1.newBestiary.length === 7 && r2.newBestiary.length === 0, "bestiary discovery is first-time only");
  check(r1.newAchievements.some((a) => a.id === "field_guide"), "field guide after 7 seen");
  const k = emptyRunStats("normal"); k.kills = { static_husk: 2 }; k.killsTotal = 2;
  const kr = applyRunResult(emptyProfile(), k);
  check(kr.profile.bestiary.static_husk?.kills === 2 && kr.profile.bestiary.static_husk.seen, "kills imply seen");
  check(ACHIEVEMENTS.length === new Set(ACHIEVEMENTS.map((a) => a.id)).size, "achievement ids unique");
  check(ACHIEVEMENTS.every((a) => a.name && a.description), "achievements are described");
  // traits
  check(unlockedTraits(emptyProfile()).length === 2 && !traitUnlocked(emptyProfile(), "hauler"), "two traits at start");
  check(traitUnlocked({ ...emptyProfile(), runs: 3 }, "hauler") && traitUnlocked({ ...emptyProfile(), bestFloor: 4 }, "quiet_step"), "traits unlock with progress");
}

// ───────── daily seed ─────────
check(dailyId(new Date(Date.UTC(2026, 0, 5, 23, 59))) === "2026-01-05", "daily id is the UTC date");
check(dailySeed("2026-01-05") === dailySeed("2026-01-05") && dailySeed("2026-01-05") !== dailySeed("2026-01-06"), "daily seed stable per date");
check(dailyId(new Date(Date.UTC(2026, 0, 5, 23, 59, 59))) === dailyId(new Date(Date.UTC(2026, 0, 5, 0, 0, 1))), "same UTC day -> same id");

// ───────── Dread Cards, tiers, themes, contracts, testimony ─────────
check(new Set(CARDS.map((c) => c.id)).size === CARDS.length && CARDS.length >= 8, "card ids unique");
check(JSON.stringify(offerCards(123, 3, [])) === JSON.stringify(offerCards(123, 3, [])), "card offers deterministic per seed+floor");
check(offerCards(123, 3, []).length === 3 && new Set(offerCards(123, 3, [])).size === 3, "3 distinct offers");
check(!offerCards(123, 3, ["deep_pockets", "quiet_mine"]).some((c) => c === "deep_pockets" || c === "quiet_mine"), "owned cards never re-offered");
check(JSON.stringify(offerCards(1, 2, [])) !== JSON.stringify(offerCards(99, 2, [])) || JSON.stringify(offerCards(1, 5, [])) !== JSON.stringify(offerCards(99, 5, [])), "offers vary with seed");
for (const c of CARDS) for (const f of [1, 6, 12, 25]) {
  const t = tuningFor(f, [c.id]);
  check(Object.values(t.counts).every((n) => n >= 0 && Number.isInteger(n)), `${c.id} keeps counts sane at ${f}`);
  check(t.collapseMin >= 4 && t.collapseMin <= 10 + 1e-9 && t.ore <= 10, `${c.id} keeps collapse/ore within caps at ${f}`);
}
check(tuningFor(3, ["borrowed_face"]).counts.mimic === tuningFor(3).counts.mimic + 1, "Borrowed Face adds a mimic");
check(tuningFor(3, ["quiet_mine"]).counts.spiral_hound === tuningFor(3).counts.spiral_hound + 1, "Quiet Mine adds a hound");
check(applyCards(tuningFor(2), ["deep_pockets", "deep_pockets"]).lootMult > tuningFor(2).lootMult * 1.5, "cards stack in order");
check(CARD_BY_ID.get("thick_skin")!.apply(tuningFor(1)).playerHp === 20, "Thick Skin grants hp");
for (let f = 1; f < 20; f++) {
  const a = tuningFor(f), b = tuningFor(f, [], 3);
  check(b.hpMult > a.hpMult && b.dmgMult > a.dmgMult && b.collapseMin <= a.collapseMin, `tier 3 harder at ${f}`);
  check(JSON.stringify(tuningFor(f, [], 0)) === JSON.stringify(a), `tier 0 is the base table at ${f}`);
}
check(MAX_TIER === 3, "tier cap");
for (const seed of [1, 7, 12345, 0xdeadbeef]) {
  for (let f = 1; f < CAMPAIGN_FLOORS; f++) check(themeFor(seed, f).id !== themeFor(seed, f + 1).id || f + 1 === CAMPAIGN_FLOORS, `theme never repeats (${seed}/${f})`);
  check(themeFor(seed, CAMPAIGN_FLOORS) === THEMES[THEMES.length - 1] && themeFor(seed, 4) === themeFor(seed, 4), "floor 12 finale theme, themes deterministic");
}
for (const f of [1, 2, 3, 6, 12]) {
  const c = pickContracts(77, f);
  check(c.length === 2 && c[0]!.id !== c[1]!.id && c.every((x) => x.target >= 1 && x.reward > 0), `two distinct contracts at ${f}`);
  check(JSON.stringify(c) === JSON.stringify(pickContracts(77, f)), `contracts seeded at ${f}`);
}
check(CONTRACTS.every((c) => c.minFloor <= 4), "every contract is available by floor 4");
{
  const log = Array.from({ length: 80 }, (_, i) => ({ tMs: i * 1000, floor: 1, kind: "x", text: String(i), score: i % 10 }));
  const hl = pickHighlights(log, 10);
  check(hl.length === 10 && hl.every((e, i) => i === 0 || hl[i - 1]!.tMs <= e.tMs), "highlights are chronological");
  check(hl.every((e) => (e.score ?? 0) >= 8), "highlights keep the top-scored moments");
  const a = emptyRunStats(); a.killsTotal = 5; a.revives = 0; const b = emptyRunStats(); b.killsTotal = 2; b.revives = 3;
  const sup = superlatives([{ id: "a", name: "A", stats: a }, { id: "b", name: "B", stats: b }]);
  check(sup.find((s) => s.id === "slayer")?.playerId === "a" && sup.find((s) => s.id === "guardian")?.playerId === "b", "superlatives pick the right miners");
  const pr = applyRunResult(emptyProfile(), { ...emptyRunStats(), extracted: true, tier: 1, cards: ["deep_pockets"], contractsDone: 2, clasps: 1 });
  check(pr.profile.maxTier === 1 && pr.profile.totalContracts === 2 && pr.profile.cardsTaken?.deep_pockets === 1, "profile folds tier/cards/contracts");
  check(applyRunResult({ ...emptyProfile(), maxTier: undefined, cardsTaken: undefined }, emptyRunStats()).profile.maxTier === 0, "legacy profiles without new fields still fold");
}

// ───────── character config sanitization ─────────
{
  const old = { bodyBuild: 2, headStyle: 1, hairStyle: 3, skinTone: "#b07a52", helmet: 1, lampTint: "#d8f0ff", outerwear: 1, coatColor: "#8a3a2a", gloveStyle: 2, charm: 1, trait: "hauler" };
  const s1 = sanitizeCharacterConfig(old, {});
  check(JSON.stringify(s1) === JSON.stringify(old), "v1 save round-trips byte-for-byte (no new keys added)");
  check(JSON.stringify(sanitizeCharacterConfig(undefined)) === JSON.stringify(DEFAULT_CHARACTER) && JSON.stringify(sanitizeCharacterConfig("junk")) === JSON.stringify(DEFAULT_CHARACTER), "garbage falls back to defaults");
  const bad = sanitizeCharacterConfig({ ...old, helmet: 99, hairStyle: -4, outerwear: 1e9, ey: 77, bk: "x", hc: "red", ht: 9, wd: -1, pa: 3.7, skinTone: "#12", __proto__: { evil: 1 }, extra: "no" }, null) as unknown as Record<string, unknown>;
  check(bad.helmet === CATALOG.helmet.length - 1 && bad.hairStyle === 0 && bad.outerwear === CATALOG.outerwear.length - 1, "numeric ids clamp into the catalog");
  check(bad.ey === CATALOG.ey.length - 1 && !("bk" in bad) && !("hc" in bad) && bad.ht === 4 && bad.wd === 0 && bad.pa === 3 && bad.skinTone === DEFAULT_CHARACTER.skinTone && !("extra" in bad), "optional fields clamp / drop garbage and unknown keys");
  const full: Record<string, unknown> = { ...old, helmet: 11, outerwear: 6, charm: 7, hc: "#ABCDEF", tc: "#123456", pc: "#654321", ac: "#00ff00", ht: 0, wd: 4, lampTint: "#ffb0b0" };
  for (const k of EXTRA_NUM) full[k] = CATALOG[k].length - 1;
  const f = sanitizeCharacterConfig(full, { cosmetics: 1 });
  check(JSON.stringify(f).length < CHARACTER_JSON_BUDGET, `fully loaded loadout stays under ${CHARACTER_JSON_BUDGET} bytes (${JSON.stringify(f).length})`);
  check(f.hc === "#abcdef", "hex colours normalise to lower case");
  const locked = sanitizeCharacterConfig(full, {}) as unknown as Record<string, unknown>;
  check(locked.helmet === 0 && locked.outerwear === 0 && !("mk" in locked && cosmeticLocked("mk", locked.mk as number, {})) && !("bk" in locked && cosmeticLocked("bk", locked.bk as number, {})) && !("sh" in locked && cosmeticLocked("sh", locked.sh as number, {})), "premium cosmetics reset without the Cosmetic Unlocks upgrade");
  check(locked.charm !== 7 || !cosmeticLocked("charm", 7, {}), "free charms stay free");
  check(sanitizeCharacterConfig(sanitizeCharacterConfig(full, {}), {}) && JSON.stringify(sanitizeCharacterConfig(locked, {})) === JSON.stringify(locked), "sanitize is idempotent");
  const free = Object.keys(CATALOG).every((k) => CATALOG[k as keyof typeof CATALOG].filter((d) => !d.tier).length >= 2) && CATALOG.helmet.filter((d) => !d.tier).length >= 8 && CATALOG.outerwear.filter((d) => !d.tier).length >= 6;
  check(free, "generous free set (every category has options without the upgrade)");
  // Achievement-unlocked cosmetics (NEXT_WORK E)
  check(cosmeticLocked("sh", 4, {}, []) === true, "Crow shoulder stays locked without shop upgrade or Myth Buster");
  check(cosmeticLocked("sh", 4, {}, ["myth_buster"]) === false, "Myth Buster unlocks Crow shoulder without buying shop pass");
  check(cosmeticLocked("mk", 3, {}, ["myth_buster"]) === true, "unrelated achievement does not unlock Skull Mask");
  const achSan = sanitizeCharacterConfig({ ...old, sh: 4, mk: 3, helmet: 3 }, {}, ["myth_buster", "deep_diver"]);
  check(achSan.sh === 4 && achSan.helmet === 3 && achSan.mk === undefined, "sanitizeCharacterConfig preserves achievement-unlocked cosmetics and strips unearned ones");
  check(cosmeticUnlockHint("sh", 4).includes("Myth Buster"), "achievement cosmetic hint names the required Mark");
  check(cosmeticUnlockHint("helmet", 2).includes("Cosmetic Unlocks"), "shop-only cosmetic hint names the shop pass");
}

if (fails) { console.error(`${fails} failures`); process.exit(1); }
console.log("meta OK: difficulty table, item delta sync, achievements/profile, daily seed");
