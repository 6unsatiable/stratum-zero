/**
 * Elevator shortcut stops (C-3).
 *
 * The elevator can permanently unlock a handful of floors as starting points. Floor 1 is always
 * available and is never listed in STOPS. Everything here is pure: no I/O, no randomness, no
 * mutation of the caller's arrays.
 */

/** Floors that can ever become elevator stops, ascending. Floor 1 is always available and is not listed. */
export const STOPS: readonly number[] = [3, 6, 9, 12];

const STOP_SET: ReadonlySet<number> = new Set(STOPS);

/** True when `floor` is one of the unlockable stops (floor 1 is not a stop, it is always available). */
export function isStop(floor: number): boolean {
  return STOP_SET.has(floor);
}

/** Sorted, de-duplicated list of valid stops only (drops anything that is not in STOPS). */
function sanitize(unlocked: readonly number[]): number[] {
  const out: number[] = [];
  for (const f of unlocked) {
    if (STOP_SET.has(f) && !out.includes(f)) out.push(f);
  }
  out.sort((a, b) => a - b);
  return out;
}

/**
 * Unlock `floor` as an elevator stop.
 *
 * Returns a NEW sorted unique list. Floors that are not in STOPS are ignored (the sanitized input is
 * returned unchanged). Idempotent: unlocking an already unlocked stop changes nothing.
 */
export function unlockStop(unlocked: readonly number[], floor: number): number[] {
  const out = sanitize(unlocked);
  if (STOP_SET.has(floor) && !out.includes(floor)) {
    out.push(floor);
    out.sort((a, b) => a - b);
  }
  return out;
}

/** Floors the elevator can start from: floor 1 always, plus every unlocked stop, sorted and unique. */
export function startFloors(unlocked: readonly number[]): number[] {
  const out = sanitize(unlocked);
  if (!out.includes(1)) {
    out.unshift(1);
    out.sort((a, b) => a - b);
  }
  return out;
}
