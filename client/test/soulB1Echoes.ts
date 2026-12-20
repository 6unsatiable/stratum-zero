import assert from "node:assert/strict";
import {
  ECHO_TTL_MS,
  ECHO_MAX_VALUE,
  pruneEchoes,
  capEchoLootValue,
  formatMemorialPlate,
  type EchoRecord,
} from "../../shared/echoes";
import { ECHO_NOTES, CHALK_SILHOUETTE_TAGS, MEMORIAL_EPITHETS, pickEchoNote } from "../../shared/echoVoice";

const now = 1_700_000_000_000;
const fresh: EchoRecord = { id: "e1", name: "Dana K", floor: 6, cause: "hounds", ts: now - 1000, value: 400 };
const expired: EchoRecord = { id: "e2", name: "Marl", floor: 3, cause: "gas", ts: now - ECHO_TTL_MS - 1000 };

const kept = pruneEchoes([fresh, expired], now);
assert.equal(kept.length, 1);
assert.equal(kept[0]!.id, "e1");

assert.equal(capEchoLootValue(400), ECHO_MAX_VALUE, "Last Pack value must be capped");
assert.equal(capEchoLootValue(-10), 0);
assert.equal(capEchoLootValue(95), 95);

assert.equal(formatMemorialPlate(fresh), "DANA K. FLOOR 6. HOUNDS.");
assert.equal(pickEchoNote(1, "hounds").cause, "hounds");
assert.ok(ECHO_NOTES.length >= 8 && CHALK_SILHOUETTE_TAGS.length >= 5 && MEMORIAL_EPITHETS.length >= 5);

const BANNED = [/\bcrazy\b/i, /\bpsycho\b/i, /\binsane\b/i, /\blunatic\b/i, /\bschizo\b/i, /\bderanged\b/i, /\bin your head\b/i];
for (const line of [...ECHO_NOTES.map((n) => n.text), ...CHALK_SILHOUETTE_TAGS, ...MEMORIAL_EPITHETS]) {
  for (const re of BANNED) assert.ok(!re.test(line), `banned word ${re} in "${line}"`);
}

console.log("soulB1Echoes tests ok (expiry, value cap, memorial plates, Tone Bible lint)");
