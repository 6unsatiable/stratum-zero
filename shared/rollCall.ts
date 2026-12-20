/**
 * SOUL B3: Roll Call, Extra Miner, and False Exit shared rules & copy.
 * Pure, deterministic helpers so server and client agree on counts,
 * isolation safety distance, and Tone Bible-compliant messaging.
 */

export const ROLL_CALL_DURATION_S = 6;
export const EXTRA_MINER_GRACE_S = 5;
export const EXTRA_MINER_TELL_S = 5;
export const EXTRA_MINER_ISOLATION_M = 10;

export const ROLL_CALL_SUPERLATIVES = {
  sawItFirst: "Saw It First",
  trustedWrongOne: "Trusted The Wrong One",
} as const;

export interface RollCallPlayerRef {
  id: string;
  name: string;
  alive: boolean;
}

export interface RollCallPip {
  id: string;
  label: string;
  isPhantom: boolean;
  revealed: boolean;
  checkedBy?: string;
}

export interface RollCallState {
  expectedCount: number;
  countedCount: number;
  pips: RollCallPip[];
  phantomPipId: string | null;
  resolved: boolean;
  graceEndsAtMs: number | null;
}

export interface VecXZ {
  x: number;
  z: number;
}

export interface RollCallCopyLine {
  id: string;
  kind: "count" | "warm" | "false_exit" | "testimony";
  text: string;
}

export const ROLL_CALL_LINES: readonly RollCallCopyLine[] = [
  { id: "rc_warm_hum", kind: "warm", text: "The lift hums warm. Everyone is here." },
  { id: "rc_warm_gate", kind: "warm", text: "Gate latches clean. All boots accounted for." },
  { id: "rc_warm_lamps", kind: "warm", text: "Lamps match the slate. Head up." },
  { id: "rc_count_extra_one", kind: "count", text: "Wait for the bell. Count the helmets twice." },
  { id: "rc_count_steady", kind: "count", text: "Hold the rail. Nobody steps off till the count clears." },
  { id: "rc_false_exit_rubble", kind: "false_exit", text: "There is timber and dust behind that green lamp." },
  { id: "rc_false_exit_call", kind: "false_exit", text: "Good eye. That shaft was bricked years back." },
  { id: "rc_test_same_wall", kind: "testimony", text: "Checked the same wall nine times." },
  { id: "rc_test_last_lamp", kind: "testimony", text: "Waited by the grate until the last lamp cleared." },
  { id: "rc_test_extra_shadow", kind: "testimony", text: "Swore a spare helmet stood near the chain." },
];

const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];

function numWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

/** Format the pre-lift roll call headline. */
export function formatRollCallCount(expected: number, counted: number): string {
  const c = numWord(Math.max(0, counted));
  const e = numWord(Math.max(0, expected));
  if (counted === expected) {
    return `Count: ${c}. Everyone is here.`;
  }
  return `Count: ${c}. You came down with ${e}.`;
}

function hashSeed(seed: number): number {
  let x = (seed | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/** Build the deterministic pip list for the 6 s pre-lift roll call. */
export function buildRollCall(
  players: readonly RollCallPlayerRef[],
  hasPhantomPip: boolean,
  seed: number,
  nowMs = 0
): RollCallState {
  const alive = players.filter((p) => p.alive);
  const pips: RollCallPip[] = alive.map((p) => ({
    id: p.id,
    label: p.name,
    isPhantom: false,
    revealed: false,
  }));

  let phantomPipId: string | null = null;
  if (hasPhantomPip && pips.length > 0) {
    phantomPipId = `phantom_${hashSeed(seed).toString(36).slice(0, 6)}`;
    const insertAt = pips.length === 1 ? 1 : 1 + (hashSeed(seed ^ 0x51f15) % pips.length);
    pips.splice(insertAt, 0, {
      id: phantomPipId,
      label: "Unlisted Helmet",
      isPhantom: true,
      revealed: false,
    });
  }

  return {
    expectedCount: alive.length,
    countedCount: pips.length,
    pips,
    phantomPipId,
    resolved: !phantomPipId,
    graceEndsAtMs: phantomPipId ? nowMs + EXTRA_MINER_GRACE_S * 1000 : null,
  };
}

/**
 * Resolve a player's Reality Check / Clasp target against the roll call.
 * Only checking the actual phantom pip resolves the mismatch.
 */
export function resolvePhantomPip(
  state: RollCallState,
  checkedId: string,
  checkerId?: string
): { state: RollCallState; foundPhantom: boolean } {
  if (!state.phantomPipId || state.resolved || checkedId !== state.phantomPipId) {
    return { state, foundPhantom: false };
  }
  const pips = state.pips.map((pip) =>
    pip.id === checkedId ? { ...pip, revealed: true, checkedBy: checkerId } : pip
  );
  return {
    state: {
      ...state,
      pips,
      countedCount: state.expectedCount,
      resolved: true,
      graceEndsAtMs: null,
    },
    foundPhantom: true,
  };
}

/**
 * B3 Extra Miner safety contract:
 * An Extra Miner may ONLY strike an isolated player with no alive teammate
 * within `radiusM` (default 10 m).
 */
export function isPlayerIsolated(
  playerPos: VecXZ,
  otherAlivePositions: readonly VecXZ[],
  radiusM = EXTRA_MINER_ISOLATION_M
): boolean {
  const r2 = radiusM * radiusM;
  for (const other of otherAlivePositions) {
    const dx = other.x - playerPos.x;
    const dz = other.z - playerPos.z;
    if (dx * dx + dz * dz <= r2) {
      return false;
    }
  }
  return true;
}

/** Pick a deterministic line from a roll-call category. */
export function pickRollCallLine(kind: RollCallCopyLine["kind"], seed: number): RollCallCopyLine {
  const pool = ROLL_CALL_LINES.filter((l) => l.kind === kind);
  const picked = pool.length > 0 ? pool[hashSeed(seed) % pool.length] : undefined;
  return picked ?? ROLL_CALL_LINES[0]!;
}
