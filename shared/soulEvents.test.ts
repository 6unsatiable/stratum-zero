import { QUIET, SOUL_EVENT_NAMES, fillText, lineMatches, pickLine, quiet, quietBlocker, scareAllows, soulBand, type BarkLine, type QuietInput, type SoulCtx, type SoulEvent } from "./soulEvents";
import { BARKS } from "./barks";
import { DISPATCH_LINES } from "./dispatchLines";

/** The soul hook contract: quiet() gates (one assertion per ENEMIES.md "never while" gate), the Scares filter, line matching and picking. */
let failed = 0;
const check = (c: unknown, m: string) => { if (!c) { failed++; console.error("FAIL: " + m); } else console.log("  ok  " + m); };

const calm: QuietInput = { hp: 100, maxHp: 100, down: false, lucidity: 80, msSinceDamage: Infinity, foremanActive: false, collapseFrac: 1, msSinceRoar: Infinity, msSinceAmbush: Infinity, msSinceBlackout: Infinity, huntingEnemyM: Infinity };
check(quiet(calm) && quiet(calm, { intrusive: true }), "a calm moment is quiet");
const gate = (patch: Partial<QuietInput>, name: string, intrusiveOnly = false) => {
  const i = { ...calm, ...patch };
  check(quietBlocker(i, { intrusive: true }) === name, `gate ${name} blocks intrusive lines`);
  check(intrusiveOnly ? quiet(i) : quietBlocker(i) === name, intrusiveOnly ? `gate ${name} leaves non-intrusive lines alone` : `gate ${name} blocks every line`);
};
gate({ hp: 39 }, "hp"); check(quiet({ ...calm, hp: 40 }), "hp exactly 40% is allowed");
gate({ down: true }, "down");
gate({ lucidity: 19 }, "lucidity", true); check(quiet({ ...calm, lucidity: 20 }, { intrusive: true }), "lucidity 20 is allowed");
gate({ msSinceDamage: QUIET.damageMs - 1 }, "damage"); check(quiet({ ...calm, msSinceDamage: QUIET.damageMs }), "damage 8 s ago is allowed");
gate({ foremanActive: true }, "foreman");
gate({ collapseFrac: 0.24 }, "collapse"); check(quiet({ ...calm, collapseFrac: 0.25 }), "collapse at 25% is allowed");
gate({ msSinceRoar: 19_999 }, "roar"); gate({ msSinceAmbush: 5000 }, "ambush"); gate({ msSinceBlackout: 0 }, "blackout");
check(quiet({ ...calm, msSinceRoar: 20_000, msSinceAmbush: 20_000, msSinceBlackout: 20_000 }), "20 s after a roar / ambush / blackout is allowed");
gate({ huntingEnemyM: 19.9 }, "hunter"); check(quiet({ ...calm, huntingEnemyM: 20 }), "a hunter at 20 m is allowed");
check(quietBlocker({ ...calm, down: true, hp: 1 }) === "down", "gates report the first blocker (down before hp)");

// Scares filter (tone bible rule 11)
const wren = { reg: "wren" as const }, intr = { reg: "intrusive" as const }, rad = { reg: "radio" as const }, radSoft = { reg: "radio" as const, soothing: true }, lie = { reg: "crew" as const, lie: true };
check([wren, intr, rad, radSoft, lie].every((l) => scareAllows(l, 0)), "Scares Full allows everything");
check(scareAllows(wren, 1) && scareAllows(radSoft, 1) && !scareAllows(intr, 1) && !scareAllows(rad, 1) && !scareAllows(lie, 1), "Scares Soft keeps Wren and soothing lines, drops intrusive, lies and plain radio");
check(scareAllows(wren, 2) && scareAllows(rad, 2) && !scareAllows(intr, 2) && !scareAllows(lie, 2), "Scares Off keeps Wren and radio, drops intrusive and lying lines");

const ctx = (patch: Partial<SoulCtx> = {}): SoulCtx => ({ lucidity: 90, band: "clear", scare: 0, quiet: true, floor: 2, theme: "", soloOrParty: "solo", nearbyTeammates: 0, ...patch });
check(soulBand(70) === "clear" && soulBand(69.9) === "fractured" && soulBand(30) === "fractured" && soulBand(29) === "psychosis", "soulBand matches the server lucidity bands");
const line = (patch: Partial<BarkLine>): BarkLine => ({ id: "t", text: "x", reg: "wren", on: "pickup", ...patch });
const pick: SoulEvent = { k: "pickup", rarity: "rare" };
check(lineMatches(line({}), pick, ctx()) && !lineMatches(line({ on: "kill" }), pick, ctx()), "event name matching (single and list)");
check(lineMatches(line({ on: ["kill", "pickup"] }), pick, ctx()), "an `on` list matches any of its events");
check(lineMatches(line({ when: { rarity: ["rare"] } }), pick, ctx()) && !lineMatches(line({ when: { rarity: ["common"] } }), pick, ctx()), "rarity condition");
check(!lineMatches(line({ when: { lucidityMax: 50 } }), pick, ctx()) && lineMatches(line({ when: { lucidityMax: 50 } }), pick, ctx({ lucidity: 40 })), "lucidity window");
check(lineMatches(line({ when: { party: "party" } }), pick, ctx({ soloOrParty: "party" })) && !lineMatches(line({ when: { party: "party" } }), pick, ctx()), "solo / party condition");
check(lineMatches(line({ on: "collapse", when: { pctMax: 25 } }), { k: "collapse", pct: 25 }, ctx()) && !lineMatches(line({ on: "collapse", when: { pctMax: 25 } }), { k: "collapse", pct: 50 }, ctx()), "collapse pct condition");
check(lineMatches(line({ on: "radio", when: { radioId: ["blackout"] } }), { k: "radio", id: "blackout" }, ctx()) && !lineMatches(line({ on: "radio", when: { radioId: ["blackout"] } }), { k: "radio", id: "floor_open" }, ctx()), "radio id condition");
check(!lineMatches(line({ when: { theme: ["flooded"] } }), pick, ctx({ theme: "dry" })), "theme condition");
check(lineMatches(line({ on: "paused", when: { self: false } }), { k: "paused", by: "A", self: false }, ctx()) && !lineMatches(line({ on: "paused", when: { self: false } }), { k: "paused", by: "A", self: true }, ctx()), "paused self condition");
check(lineMatches(line({ on: "held_breath", when: { breath: "begin" } }), { k: "held_breath", ms: 24000 }, ctx()) && !lineMatches(line({ on: "held_breath", when: { breath: "begin" } }), { k: "held_breath", ms: 0 }, ctx()) && lineMatches(line({ on: "held_breath", when: { breath: "tell" } }), { k: "held_breath", ms: 0 }, ctx()), "held_breath begin / tell condition");
check(fillText("{by} stopped for you.", { k: "paused", by: "Sam", self: false }) === "Sam stopped for you." && fillText("{name}?", { k: "teammate_down", name: "Dobbs" }) === "Dobbs?", "placeholders are filled");
check(fillText("{by}", { k: "kill" }) === "Someone", "a missing name falls back to Someone");

const lines = [line({ id: "a", weight: 1 }), line({ id: "b", weight: 3 }), line({ id: "c", reg: "intrusive" })];
let seq = 0; const rng = () => [0.0, 0.5, 0.99][seq++ % 3]!;
check(pickLine(lines, pick, ctx({ scare: 1 }), rng)?.id === "a", "pickLine honours the rng (first bucket)");
check(pickLine(lines, pick, ctx({ scare: 1 }), () => 0.99)?.id === "b", "pickLine honours weights (last bucket)");
check(pickLine(lines, pick, ctx({ scare: 1 }), () => 0, (l) => l.id === "a" || l.id === "b") === null, "the skip predicate removes cooled-down lines");
check(pickLine([line({ id: "c", reg: "intrusive" })], pick, ctx({ scare: 1 }), () => 0) === null, "pickLine never returns a line the Scares setting forbids");
check(pickLine(lines, pick, ctx(), () => 0.99, (l) => l.id === "c")?.id === "b", "skip keeps the rest in play");
check(pickLine(lines, { k: "kill" }, ctx(), () => 0) === null, "no line for an event nobody wrote");

// the shipped stubs resolve end to end
check(pickLine(BARKS, { k: "floor_start" }, ctx(), () => 0)?.id === "bark_floor_start_count", "stub barks resolve for floor_start");
check(pickLine(BARKS, { k: "blackout" }, ctx({ scare: 2, band: "fractured" }), () => 0) === null, "the intrusive blackout line is dropped under Scares: Off");
check(pickLine(BARKS, { k: "blackout" }, ctx({ scare: 0, band: "fractured" }), () => 0)?.reg === "intrusive", "and shown under Scares: Full in the fractured band");
check(pickLine(DISPATCH_LINES, { k: "radio", id: "floor_open" }, ctx(), () => 0)?.id === "disp_floor_open", "stub dispatch resolves for radio floor_open");
check(SOUL_EVENT_NAMES.length >= 20 && ["radio", "paused", "teammate_down", "run_end", "collapse"].every((n) => SOUL_EVENT_NAMES.includes(n as never)), "the event list covers the A0 spec");

if (failed) { console.error(`soulEvents: ${failed} failure(s)`); process.exit(1); }
console.log("soulEvents tests passed");
