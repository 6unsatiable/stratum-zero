import { shaftOptions } from "./shaftChoice";

function fail(msg: string): never {
  throw new Error(`shaftChoice.test: ${msg}`);
}

function eq(actual: unknown, expected: unknown, msg: string): void {
  if (actual !== expected) fail(`${msg} (expected ${String(expected)}, got ${String(actual)})`);
}

// 1. floor 1 offers only the safe shaft
const f1 = shaftOptions(1234, 1);
eq(f1.length, 1, "floor 1 option count");
eq(f1[0]!.id, "safe", "floor 1 option id");
eq(f1[0]!.enemyMult, 0.8, "floor 1 enemyMult");
eq(f1[0]!.lootMult, 0.8, "floor 1 lootMult");
eq(f1[0]!.lengthMult, 0.8, "floor 1 lengthMult");
eq(f1[0]!.cache, undefined, "floor 1 has no cache");

// 2. floor 2+ offers safe then deep, with the exact tuning
for (const floor of [2, 3, 7, 13, 40]) {
  const opts = shaftOptions(98765, floor);
  eq(opts.length, 2, `floor ${floor} option count`);
  eq(opts[0]!.id, "safe", `floor ${floor} first id`);
  eq(opts[1]!.id, "deep", `floor ${floor} second id`);

  eq(opts[0]!.enemyMult, 0.8, `floor ${floor} safe enemyMult`);
  eq(opts[0]!.lootMult, 0.8, `floor ${floor} safe lootMult`);
  eq(opts[0]!.lengthMult, 0.8, `floor ${floor} safe lengthMult`);
  eq(opts[0]!.cache, undefined, `floor ${floor} safe has no cache`);

  eq(opts[1]!.enemyMult, 1.3, `floor ${floor} deep enemyMult`);
  eq(opts[1]!.lootMult, 1.6, `floor ${floor} deep lootMult`);
  eq(opts[1]!.lengthMult, 1.2, `floor ${floor} deep lengthMult`);
  eq(opts[1]!.cache, true, `floor ${floor} deep has a cache`);
}

// 3. deterministic: same seed + floor gives the same result, every time
for (const seed of [0, 1, 4242, 0xdeadbeef]) {
  for (const floor of [1, 2, 5, 9]) {
    const a = shaftOptions(seed, floor);
    const b = shaftOptions(seed, floor);
    eq(JSON.stringify(a), JSON.stringify(b), `seed ${seed} floor ${floor} determinism`);
  }
}

// 4. results are fresh copies: mutating one call must not leak into the next
const first = shaftOptions(4242, 5);
first[0]!.lootMult = 99;
first[1]!.cache = false;
const second = shaftOptions(4242, 5);
eq(second[0]!.lootMult, 0.8, "safe lootMult not shared mutable state");
eq(second[1]!.cache, true, "deep cache not shared mutable state");

// 5. degenerate floors fall back to the safe-only list
eq(shaftOptions(7, 0).length, 1, "floor 0 option count");
eq(shaftOptions(7, -3).length, 1, "negative floor option count");

console.log("shaftChoice: ok");
