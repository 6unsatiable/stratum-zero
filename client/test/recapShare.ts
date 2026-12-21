import assert from "node:assert/strict";
import { EPITAPHS, formatShareRecapCard, formatWhatYouNoticed, pickEpitaph } from "@stratum/shared";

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

// Deterministic epitaph selection + cause-keyed variety (S10)
assert.equal(pickEpitaph("extract", 42), pickEpitaph("extract", 42));
assert.equal(pickEpitaph("wipe", 99), pickEpitaph("wipe", 99));
assert.ok(EPITAPHS.length >= 50, `expected >= 50 epitaphs, got ${EPITAPHS.length}`);
const foremanA = pickEpitaph("wipe", 1, { killId: "foreman" });
const foremanB = pickEpitaph("wipe", 2, { killId: "foreman" });
assert.notEqual(foremanA, foremanB, "distinct seeds pick varied Foreman epitaphs");
assert.ok(!BANNED.test(foremanA) && !BANNED.test(foremanB));
const bleed = pickEpitaph("died", 3, { killKind: "bleed" });
const phantom = pickEpitaph("died", 3, { killKind: "phantom" });
assert.notEqual(bleed, phantom, "distinct death causes pick distinct pools");

// S10 "what you noticed" perception line
const noticed = formatWhatYouNoticed({ fakesTotal: 9, fakesSpotted: 7, anchored: 2 });
assert.ok(noticed && noticed.includes("7 of 9") && noticed.includes("steadied 2"));
assert.ok(!BANNED.test(noticed!));
const spottedOnly = formatWhatYouNoticed({ fakesTotal: 5, fakesSpotted: 3 });
assert.ok(spottedOnly && spottedOnly.includes("3 of 5"));
assert.equal(formatWhatYouNoticed({ fakesTotal: 0, fakesSpotted: 0 }), null);

console.log("recapShare tests ok");
