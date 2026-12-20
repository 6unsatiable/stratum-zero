import assert from "node:assert/strict";
import { formatShareRecapCard, pickEpitaph } from "@stratum/shared";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

const ex = formatShareRecapCard({ kind: "extract", floor: 4, earned: 320, banked: 250, kills: 3, revives: 1, clasps: 2 });
assert.ok(ex.includes("EXTRACTED"));
assert.ok(ex.includes("Floor 4"));
assert.ok(ex.includes("Earned $320"));
assert.ok(ex.includes("Clasps 2"));
assert.ok(!BANNED.test(ex));

const wipe = formatShareRecapCard({ kind: "wipe", floor: 6, earned: 120, banked: 120, causeLabel: "Static Husk" });
assert.ok(wipe.includes("SQUAD LOST"));
assert.ok(wipe.includes("Static Husk"));
assert.ok(!BANNED.test(wipe));

// Deterministic epitaph selection
assert.equal(pickEpitaph("extract", 42), pickEpitaph("extract", 42));
assert.equal(pickEpitaph("wipe", 99), pickEpitaph("wipe", 99));

console.log("recapShare tests ok");
