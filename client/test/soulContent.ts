import assert from "node:assert/strict";
import { BARKS } from "../../shared/barks";
import { WALL_MEMOS } from "../../shared/memos";
import { EPITAPHS, pickEpitaph, type EpitaphCause } from "../../shared/epitaphs";
import { MICROCOPY } from "../../shared/microcopy";
import { TIPS, pickTip } from "../../shared/tips";
import { DISPATCH_LINES } from "../../shared/dispatchLines";
import { InnerVoice, isQuietForBark, type QuietState } from "../src/game/innerVoice";

// Tone Bible banned words check across ALL player-facing text
const BANNED = [
  /\bcrazy\b/i, /\bpsycho\b/i, /\binsane\b/i, /\blunatic\b/i, /\bnuts\b/i,
  /\bschizo\b/i, /\bderanged\b/i, /\bin your head\b/i, /\bmad\b/i, /\byou(?:'re| are) not real\b/i,
];
function lintText(label: string, text: string) {
  for (const re of BANNED) {
    assert.ok(!re.test(text), `Tone Bible banned match ${re} in ${label}: "${text}"`);
  }
}

for (const b of BARKS) {
  lintText(`bark:${b.id}`, b.text);
  const words = b.text.trim().split(/\s+/).length;
  assert.ok(words <= 12, `bark ${b.id} exceeds 12 words (${words}): "${b.text}"`);
}
for (const m of WALL_MEMOS) lintText(`memo:${m.id}`, m.text);
for (const e of EPITAPHS) lintText(`epitaph:${e.id}`, e.text);
for (const [k, v] of Object.entries(MICROCOPY)) lintText(`micro:${k}`, typeof v === "function" ? v("Marta") : v);
for (const t of TIPS) lintText(`tip:${t.id}`, t.text);
for (const d of DISPATCH_LINES) lintText(`dispatch:${d.id}`, d.text);

// A1: InnerVoice cooldown, no repeat, quiet gate, Scares Soft/Off filtering
const calm: QuietState = { hpPct: 100, down: false, lucidity: 90, secSinceDamage: 30, collapsePct: 0.9, secSinceRoarOrBlackout: 60, nearestHuntDist: 50 };
assert.equal(isQuietForBark({ ...calm, nearestHuntDist: 12 }), false, "enemy within 20m blocks barks");
assert.equal(isQuietForBark({ ...calm, hpPct: 30 }), false, "low hp blocks barks");
assert.equal(isQuietForBark({ ...calm, down: true }), false, "downed blocks barks");

const iv = new InnerVoice(42);
const first = iv.pick(100, calm, 0);
assert.ok(first, "first quiet bark should fire");
assert.equal(iv.pick(110, calm, 0), null, "cooldown must block bark after 10s");
const second = iv.pick(180, calm, 0);
assert.ok(second && second.id !== first.id, "must not repeat bark in same run");

// Scares Soft & Off drop intrusive lines even at <20 lucidity
const frayed: QuietState = { ...calm, lucidity: 10 };
const ivSoft = new InnerVoice(99);
for (let i = 0; i < 6; i++) {
  const b = ivSoft.pick(100 + i * 80, frayed, 1);
  if (b) assert.notEqual(b.voice, "intrusive", "Scares Soft must drop intrusive");
}
const ivOff = new InnerVoice(99);
for (let i = 0; i < 6; i++) {
  const b = ivOff.pick(100 + i * 80, frayed, 2);
  if (b) assert.notEqual(b.voice, "intrusive", "Scares Off must drop intrusive");
}

// A3: Epitaphs cover all causes and avoid consecutive repeat
const causes: EpitaphCause[] = ["foreman", "gas", "fall", "collapse", "hounds", "lucidity", "abandoned", "squad_wipe", "extract_solo", "extract_squad", "generic"];
for (const c of causes) {
  const a = pickEpitaph(c, 1);
  const b = pickEpitaph(c, 1, undefined, a.id);
  assert.ok(a.text.length > 0);
  assert.notEqual(a.id, b.id, `epitaph cause ${c} must not repeat lastId`);
}

// A4: Tips prefer unseen ids
const tip1 = pickTip("party", 3, []);
const tip2 = pickTip("party", 3, [tip1.id]);
assert.notEqual(tip1.id, tip2.id, "pickTip should avoid seenIds");

console.log(`soulContent tests ok (${BARKS.length} barks, ${WALL_MEMOS.length} memos, ${EPITAPHS.length} epitaphs, ${TIPS.length} tips, ${DISPATCH_LINES.length} dispatch)`);
