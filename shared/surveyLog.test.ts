import { SURVEY_LOG, pageForFloor, type SurveyPage } from "./surveyLog";

function fail(msg: string): never {
  throw new Error(`surveyLog.test: ${msg}`);
}

function eq(actual: unknown, expected: unknown, msg: string): void {
  if (actual !== expected) fail(`${msg} (expected ${String(expected)}, got ${String(actual)})`);
}

function ok(cond: unknown, msg: string): void {
  if (!cond) fail(msg);
}

/**
 * Same tone-bible lint as shared/soulCopy.test.ts (rule 3: no slurs, no mental-illness jokes).
 * Kept in sync by hand: soulCopy.test.ts runs top-level code, so it cannot be imported here.
 */
const BANNED: ReadonlyArray<[string, RegExp]> = [
  ["crazy", /\b(?:crazy|crazies)\b/i],
  ["mad", /\bmad\b/i],
  ["psycho", /\bpsycho(?:s|tic|path)?\b/i],
  ["insane", /\binsan(?:e|ity)\b/i],
  ["lunatic", /\blunatics?\b/i],
  ["nuts", /\bnuts\b/i],
  ["schizo", /\bschizo\w*\b/i],
  ["deranged", /\bderanged\b/i],
  ["in your head", /\bin your head\b/i],
  ["not real (at the person)", /\b(?:you(?:'re| are)|he(?:'s| is)|she(?:'s| is)|they(?:'re| are)) not real\b/i],
  ["slur", /\b(?:retard\w*|spaz\w*|loony|maniac|madman|madwoman|nutcase|headcase|basket case)\b/i],
  ["you are (crazy|mad|sick)", /\byou(?:'re| are) (?:crazy|mad|sick)\b/i],
];

/** wall text / log pages: 30 words max (same limit as memos and epitaphs) */
const MAX_WORDS = 30;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

// 0. the lint itself must still catch what the tone bible bans
for (const t of ["You are crazy.", "That is insane", "psycho", "he is a lunatic", "It is all in your head.", "You're not real.", "you are mad", "schizo", "Deranged."]) {
  if (!BANNED.some(([, re]) => re.test(t))) fail(`lint misses "${t}"`);
}
for (const t of ["The door made a noise.", "Someone is behind you.", "I think that door moved."]) {
  if (BANNED.some(([, re]) => re.test(t))) fail(`lint flags "${t}"`);
}

// 1. twelve pages, one per floor 1..12
eq(SURVEY_LOG.length, 12, "page count");
const floors = SURVEY_LOG.map((p) => p.floor).sort((a, b) => a - b);
for (let i = 0; i < 12; i++) eq(floors[i], i + 1, `floor ${i + 1} present exactly once`);

// 2. unique, non-empty ids
const ids = new Set<string>();
for (const p of SURVEY_LOG) {
  ok(typeof p.id === "string" && p.id.trim().length > 0, `page on floor ${p.floor} has an id`);
  ok(!ids.has(p.id), `duplicate id "${p.id}"`);
  ids.add(p.id);
}
eq(ids.size, 12, "unique ids");

// 3. title and text are non-empty, within the word limit, and pass the tone lint
for (const p of SURVEY_LOG) {
  ok(typeof p.title === "string" && p.title.trim().length > 0, `${p.id}: empty title`);
  ok(typeof p.text === "string" && p.text.trim().length > 0, `${p.id}: empty text`);
  const n = words(p.text);
  ok(n <= MAX_WORDS, `${p.id}: ${n} words > ${MAX_WORDS}`);
  for (const [name, re] of BANNED) {
    if (re.test(p.title)) fail(`${p.id}: banned phrase "${name}" in title "${p.title}"`);
    if (re.test(p.text)) fail(`${p.id}: banned phrase "${name}" in text "${p.text}"`);
  }
}

// 4. pageForFloor resolves every floor 1..12 and nothing else
for (const p of SURVEY_LOG) {
  const got = pageForFloor(p.floor);
  ok(got !== undefined, `pageForFloor(${p.floor}) is defined`);
  eq((got as SurveyPage).id, p.id, `pageForFloor(${p.floor}) id`);
}
eq(pageForFloor(0), undefined, "pageForFloor(0)");
eq(pageForFloor(13), undefined, "pageForFloor(13)");
eq(pageForFloor(-1), undefined, "pageForFloor(-1)");
eq(pageForFloor(1.5), undefined, "pageForFloor(1.5)");
eq(pageForFloor(Number.NaN), undefined, "pageForFloor(NaN)");

console.log("surveyLog: ok");
