import { DARK_RUN_LEVELS, DARK_RUN_MAX_LEVEL, darkRun } from "./darkRun";

function fail(msg: string): never {
  throw new Error(`darkRun.test: ${msg}`);
}

function eq(actual: unknown, expected: unknown, msg: string): void {
  if (actual !== expected) fail(`${msg} (expected ${String(expected)}, got ${String(actual)})`);
}

// 1. four levels, 0..3
eq(DARK_RUN_LEVELS.length, 4, "level count");
eq(DARK_RUN_MAX_LEVEL, 3, "max level");

// 2. lampMult strictly decreasing, rewards strictly increasing
for (let i = 1; i < DARK_RUN_LEVELS.length; i++) {
  const prev = DARK_RUN_LEVELS[i - 1] as { lampMult: number; lootMult: number; cashMult: number };
  const cur = DARK_RUN_LEVELS[i] as { lampMult: number; lootMult: number; cashMult: number };
  if (!(cur.lampMult < prev.lampMult)) fail(`lampMult not decreasing at level ${i}`);
  if (!(cur.lootMult > prev.lootMult)) fail(`lootMult not increasing at level ${i}`);
  if (!(cur.cashMult > prev.cashMult)) fail(`cashMult not increasing at level ${i}`);
}

// 3. exact table through the public API
eq(darkRun(0).lampMult, 1, "level 0 lampMult");
eq(darkRun(0).lootMult, 1, "level 0 lootMult");
eq(darkRun(0).cashMult, 1, "level 0 cashMult");
eq(darkRun(1).lampMult, 0.85, "level 1 lampMult");
eq(darkRun(1).lootMult, 1.2, "level 1 lootMult");
eq(darkRun(1).cashMult, 1.2, "level 1 cashMult");
eq(darkRun(2).lampMult, 0.7, "level 2 lampMult");
eq(darkRun(2).lootMult, 1.4, "level 2 lootMult");
eq(darkRun(2).cashMult, 1.4, "level 2 cashMult");
eq(darkRun(3).lampMult, 0.55, "level 3 lampMult");
eq(darkRun(3).lootMult, 1.7, "level 3 lootMult");
eq(darkRun(3).cashMult, 1.7, "level 3 cashMult");

// 4. cashMult mirrors lootMult at every level
for (let i = 0; i < DARK_RUN_LEVELS.length; i++) {
  eq(darkRun(i).cashMult, darkRun(i).lootMult, `cashMult == lootMult at level ${i}`);
}

// 5. clamping
eq(darkRun(-1), DARK_RUN_LEVELS[0], "clamp below 0");
eq(darkRun(-999), DARK_RUN_LEVELS[0], "clamp far below 0");
eq(darkRun(4), DARK_RUN_LEVELS[3], "clamp above 3");
eq(darkRun(99), DARK_RUN_LEVELS[3], "clamp far above 3");
eq(darkRun(1.9), DARK_RUN_LEVELS[1], "truncate fractional level");
eq(darkRun(Number.NaN), DARK_RUN_LEVELS[0], "NaN -> level 0");
eq(darkRun(Number.POSITIVE_INFINITY), DARK_RUN_LEVELS[3], "Infinity -> level 3");
eq(darkRun(Number.NEGATIVE_INFINITY), DARK_RUN_LEVELS[0], "-Infinity -> level 0");

console.log("darkRun: ok");
