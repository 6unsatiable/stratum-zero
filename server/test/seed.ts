/**
 * Fixed run seed + failure reporting for server tests. Import `{ TEST_SEED, testEnv }` and spread `testEnv()` into the spawned
 * server's env; importing this module also prints the seed and a one-line rerun command whenever the test process exits non-zero.
 * Override with STRATUM_SEED=<n> to reproduce a specific run (or to fuzz: flake-check.sh does not randomise it).
 */
import { basename } from "node:path";

export const DEFAULT_TEST_SEED = 424242;
export const TEST_SEED: number = process.env.STRATUM_SEED ? Number(process.env.STRATUM_SEED) >>> 0 : DEFAULT_TEST_SEED;

/** Env additions that make the spawned server deterministic (test-only: the server honours STRATUM_SEED only with STRATUM_TEST=1). */
export const testEnv = (): Record<string, string> => ({ STRATUM_TEST: "1", STRATUM_SEED: String(TEST_SEED) });

const file = basename(process.argv[1] ?? "test.ts");
process.on("exit", (code) => {
  if (code) console.error(`\n[seed] ${file} FAILED (exit ${code}) with run seed ${TEST_SEED}\n[seed] rerun: STRATUM_SEED=${TEST_SEED} npx tsx server/test/${file}`);
});
