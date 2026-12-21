import { STOPS, isStop, startFloors, unlockStop } from "./shortcuts";

function fail(msg: string): never {
  throw new Error(`shortcuts.test: ${msg}`);
}

function eq(actual: unknown, expected: unknown, msg: string): void {
  if (actual !== expected) fail(`${msg} (expected ${String(expected)}, got ${String(actual)})`);
}

function eqArr(actual: readonly number[], expected: readonly number[], msg: string): void {
  if (actual.length !== expected.length || actual.some((v, i) => v !== expected[i])) {
    fail(`${msg} (expected [${expected.join(",")}], got [${actual.join(",")}])`);
  }
}

// 1. the stop table itself
eqArr(STOPS, [3, 6, 9, 12], "STOPS");
eq(isStop(3), true, "3 is a stop");
eq(isStop(12), true, "12 is a stop");
eq(isStop(1), false, "1 is not a stop");
eq(isStop(4), false, "4 is not a stop");

// 2. floor 1 is always present, even with nothing unlocked
eqArr(startFloors([]), [1], "startFloors with nothing unlocked");
eqArr(startFloors([3]), [1, 3], "startFloors with 3 unlocked");
eqArr(startFloors([12, 3]), [1, 3, 12], "startFloors sorted");
eqArr(startFloors([3, 3, 12]), [1, 3, 12], "startFloors de-duplicated");
eqArr(startFloors([2, 3, 99]), [1, 3], "startFloors drops non-stops");

// 3. locked stops stay absent
const onlyThree = startFloors([3]);
for (const locked of [6, 9, 12]) {
  if (onlyThree.includes(locked)) fail(`locked stop ${locked} leaked into startFloors`);
}

// 4. unlocking
eqArr(unlockStop([], 6), [6], "unlock 6 from empty");
eqArr(unlockStop([], 3), [3], "unlock 3 from empty");
eqArr(unlockStop([9, 3], 6), [3, 6, 9], "unlock keeps the list sorted");
eqArr(unlockStop([3, 3], 3), [3], "unlock de-duplicates");
eqArr(unlockStop([], 4), [], "unlock ignores a non-stop floor");
eqArr(unlockStop([], 1), [], "unlock ignores floor 1");
eqArr(unlockStop([3], 99), [3], "unlock ignores an out-of-range floor");
eqArr(unlockStop([2, 3], 6), [3, 6], "unlock drops junk already in the list");

// 5. unlocking is idempotent
const once = unlockStop([], 9);
const twice = unlockStop(once, 9);
eqArr(twice, once, "unlockStop is idempotent");
eqArr(unlockStop(twice, 9), [9], "unlockStop stays idempotent on repeat");

// 6. inputs are never mutated
const input: number[] = [9, 3];
const unlocked = unlockStop(input, 6);
eqArr(input, [9, 3], "unlockStop does not mutate its input");
eqArr(unlocked, [3, 6, 9], "unlockStop result");
const startInput: number[] = [12, 3];
const starts = startFloors(startInput);
eqArr(startInput, [12, 3], "startFloors does not mutate its input");
eqArr(starts, [1, 3, 12], "startFloors result");

// 7. round trip: every stop unlocked -> every stop is a start floor
let all: number[] = [];
for (const s of STOPS) all = unlockStop(all, s);
eqArr(all, [3, 6, 9, 12], "unlocking every stop");
eqArr(startFloors(all), [1, 3, 6, 9, 12], "all stops are start floors");

console.log("shortcuts: ok");
