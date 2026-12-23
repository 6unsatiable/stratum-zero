/**
 * What it takes to restore power on a floor, so floors do not all play the same. Pure and deterministic in (runSeed, floor).
 * fuses: find them and seat them. generator: start it at the breaker panel and stay by it while it runs, loudly.
 * core: find the power core and carry it to the breaker; it hums the whole way and things hear it.
 */
import { floorSeed, mulberry32, rngPick } from "./rng";
import { setPieceForFloor } from "./setPieces";

export type FloorJob = "fuses" | "generator" | "core";
export const FLOOR_JOBS: readonly FloorJob[] = ["fuses", "generator", "core"];

/** Floor 1 teaches the fuses and set-piece floors have enough going on. Otherwise a floor never repeats the job above it. */
export function floorJob(runSeed: number, floor: number): FloorJob {
  let job: FloorJob = "fuses";
  for (let f = 2; f <= floor; f++) {
    if (setPieceForFloor(f)) { job = "fuses"; continue; }
    const rng = mulberry32((floorSeed(runSeed, f) ^ 0x10b5) >>> 0);
    const prev: FloorJob = job;
    job = rngPick(rng, FLOOR_JOBS.filter((j) => j !== prev));
  }
  return job;
}

/** Seconds of tended running before the generator gives power. */
export const generatorSeconds = (floor: number): number => (floor >= 8 ? 40 : floor >= 3 ? 30 : 20);
/** Metres from the panel within which a living miner keeps the generator going. */
export const GENERATOR_REACH = 9;
/** How far its racket, and the carried core's hum, can be heard. */
export const GENERATOR_NOISE = 34;
export const CORE_NOISE = 16;
