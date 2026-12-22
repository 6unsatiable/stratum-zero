import * as barks from "./barks";
import * as dispatch from "./dispatchLines";
import * as banter from "./banter";
import * as memos from "./memos";
import * as cardLines from "./cardLines";
import * as epitaphs from "./epitaphs";
import * as tips from "./tips";
import * as microcopy from "./microcopy";
import { SOUL_EVENT_NAMES, SOUL_REGISTERS, eventNames, isRadioId, RADIO_IDS, type SoulRegister } from "./soulEvents";

/**
 * Lint for every player-facing copy table (docs/SOUL_PLAN.md tone bible + A0). Runs in `npm run test -w shared`.
 *   npx tsx shared/soulCopy.test.ts            (counts: stub minimums)
 *   SOUL_STRICT=1 npx tsx shared/soulCopy.test.ts   (the shipped bar: >= 20 lines per Wren register)
 * Gemini: raise MIN_PER_REGISTER to the strict values once the tables are filled, then delete the env switch.
 */
const STRICT = process.env.SOUL_STRICT === "1";
const MIN_PER_REGISTER: Partial<Record<SoulRegister, number>> = STRICT ? { wren: 20, intrusive: 20 } : { wren: 3, intrusive: 1 };
/** max words on screen: barks and radio 12, wall text / epitaphs 30, tips and microcopy 20 */
const MAX_WORDS = { barks: 12, memos: 30, epitaphs: 30, tips: 20, microcopy: 20 } as const;

/** Tone bible rule 3. Case-insensitive, word boundaries. */
export const BANNED: ReadonlyArray<[string, RegExp]> = [
  ["crazy", /\b(?:crazy|crazies)\b/i], ["mad", /\bmad\b/i], ["psycho", /\bpsycho(?:s|tic|path)?\b/i], ["insane", /\binsan(?:e|ity)\b/i],
  ["lunatic", /\blunatics?\b/i], ["nuts", /\bnuts\b/i], ["schizo", /\bschizo\w*\b/i], ["deranged", /\bderanged\b/i], ["in your head", /\bin your head\b/i],
  ["not real (at the person)", /\b(?:you(?:'re| are)|he(?:'s| is)|she(?:'s| is)|they(?:'re| are)) not real\b/i],
  ["slur", /\b(?:retard\w*|spaz\w*|loony|maniac|madman|madwoman|nutcase|headcase|basket case)\b/i],
  ["you are (crazy|mad|sick)", /\byou(?:'re| are) (?:crazy|mad|sick)\b/i],
];
const SECOND_PERSON = /\byou(?:r|rs|rself|'re|'ve|'ll|'d)?\b/i;

interface Row { table: string; id: string; text: string; reg?: string; max: number; line?: object }
const rows: Row[] = [];
const take = (table: string, mod: Record<string, unknown>, max: number) => {
  for (const [name, v] of Object.entries(mod)) {
    if (!Array.isArray(v)) continue;
    for (const l of v as Array<{ id: string; text: string; reg?: string }>) rows.push({ table: `${table}.${name}`, id: l.id, text: l.text, reg: l.reg, max, line: l });
  }
};
take("barks", barks, MAX_WORDS.barks); take("dispatchLines", dispatch, MAX_WORDS.barks); take("banter", banter, MAX_WORDS.barks);
take("memos", memos, MAX_WORDS.memos); take("cardLines", cardLines, MAX_WORDS.tips); take("epitaphs", epitaphs, MAX_WORDS.epitaphs); take("tips", tips, MAX_WORDS.tips); take("microcopy", microcopy, MAX_WORDS.microcopy);

let failed = 0;
// the lint itself must catch what the tone bible bans
const mustCatch = ["You are crazy.", "That is insane", "psycho", "he is a lunatic", "It is all in your head.", "You're not real.", "you are mad", "schizo", "Deranged."];
const mustPass = ["The door made a noise.", "Someone is behind you.", "I think that door moved."];
for (const t of mustCatch) if (!BANNED.some(([, re]) => re.test(t))) { console.error(`FAIL: lint misses "${t}"`); process.exit(1); }
for (const t of mustPass) if (BANNED.some(([, re]) => re.test(t))) { console.error(`FAIL: lint flags "${t}"`); process.exit(1); }
const fail = (m: string) => { failed++; console.error("FAIL: " + m); };
const ok = (c: unknown, m: string) => { if (!c) fail(m); else console.log("  ok  " + m); };

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
ok(rows.length >= 21, `copy tables loaded (${rows.length} lines across 7 files)`);

// unique ids across ALL tables (ids double as storage keys and audio keys)
const seen = new Map<string, string>();
const dups: string[] = [];
for (const r of rows) { if (!r.id || typeof r.id !== "string") fail(`${r.table}: line without an id`); else if (seen.has(r.id)) dups.push(`${r.id} (${seen.get(r.id)} and ${r.table})`); else seen.set(r.id, r.table); }
ok(!dups.length, "ids are unique across every copy table" + (dups.length ? ": " + dups.join(", ") : ""));

let bad = 0;
for (const r of rows) {
  if (typeof r.text !== "string" || !r.text.trim()) { fail(`${r.id}: empty text`); bad++; continue; }
  const n = words(r.text);
  if (n > r.max) { fail(`${r.id}: ${n} words > ${r.max} (${r.table})`); bad++; }
  for (const [name, re] of BANNED) if (re.test(r.text)) { fail(`${r.id}: banned phrase "${name}" in "${r.text}"`); bad++; }
}
ok(bad === 0, "every line is within its word limit and free of banned words");

// registers
const bark = rows.filter((r) => r.reg !== undefined);
const badReg = bark.filter((r) => !SOUL_REGISTERS.includes(r.reg as SoulRegister));
ok(!badReg.length, "every bark has a known register (wren, intrusive, radio, crew)" + (badReg.length ? ": " + badReg.map((r) => r.id).join(",") : ""));
const intrusive = bark.filter((r) => r.reg === "intrusive");
const notSecond = intrusive.filter((r) => !SECOND_PERSON.test(r.text));
ok(!notSecond.length, "every intrusive line is second person" + (notSecond.length ? ": " + notSecond.map((r) => r.id).join(",") : ""));
// a second-person line that is NOT tagged intrusive is only allowed for radio / crew voices (Wren speaks as "I")
const untagged = bark.filter((r) => r.reg === "wren" && /\byou(?:r|rs|rself|'re|'ve|'ll|'d)?\b/i.test(r.text) && /^(?:you|your|you're|you've)\b/i.test(r.text.trim()));
ok(!untagged.length, "no Wren line opens in second person (that is the intrusive voice and must be tagged)" + (untagged.length ? ": " + untagged.map((r) => r.id).join(",") : ""));
for (const [reg, min] of Object.entries(MIN_PER_REGISTER)) {
  const n = bark.filter((r) => r.reg === reg).length;
  ok(n >= (min ?? 0), `${reg} register has >= ${min} lines (${n})${STRICT ? "" : " [stub minimum; SOUL_STRICT=1 checks 20]"}`);
}

// bark wiring: every on: is a real event, radio lines name a real radio id
let wiring = 0;
for (const r of bark) {
  const l = r.line as { on?: unknown; when?: { radioId?: string[] } };
  if (l.on === undefined) continue;
  for (const e of eventNames(l as { on: never })) if (!SOUL_EVENT_NAMES.includes(e)) { fail(`${r.id}: unknown event "${e}"`); wiring++; }
  for (const id of l.when?.radioId ?? []) if (!isRadioId(id)) { fail(`${r.id}: unknown radio id "${id}" (known: ${RADIO_IDS.join(", ")})`); wiring++; }
}
ok(wiring === 0, "every line's `on` and radio ids exist");

if (failed) { console.error(`soulCopy: ${failed} failure(s)`); process.exit(1); }
console.log("soulCopy tests passed");
