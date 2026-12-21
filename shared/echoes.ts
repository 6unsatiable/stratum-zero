// SOUL B1: Echoes of dead squads + Memorial wall types & pure helpers.
// Echoes are SHARED real history (never private hallucination streams). Records expire after 14 days
// and Last Pack loot value is capped to prevent economy exploits.

export const ECHO_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const ECHO_MAX_VALUE = 180;
export const ECHO_MIN_SPAWN_M = 14;
export const ECHO_MAX_PER_FLOOR = 2;

export interface EchoRecord {
  id: string;
  /** First name / handle only (same party history or local career). */
  name: string;
  floor: number;
  cause: string;
  ts: number;
  topItem?: string;
  value?: number;
  /** Set once a squad has recovered this echo's Last Pack in a run (it never pays out twice). */
  claimed?: boolean;
}

/** Remove echoes older than 14 days or missing valid timestamps. Pure. */
export function pruneEchoes(records: readonly EchoRecord[], nowMs: number): EchoRecord[] {
  return records.filter((r) => Number.isFinite(r.ts) && r.ts <= nowMs && nowMs - r.ts <= ECHO_TTL_MS);
}

/** Cap Last Pack loot value so dead-squad echoes never break the economy. Pure. */
export function capEchoLootValue(rawValue: number): number {
  if (!Number.isFinite(rawValue) || rawValue <= 0) return 0;
  return Math.min(ECHO_MAX_VALUE, Math.round(rawValue));
}

/** Format one brass plate inscription for the Hub Memorial wall. Pure. */
export function formatMemorialPlate(e: EchoRecord): string {
  const who = (e.name || "UNKNOWN").toUpperCase().slice(0, 16);
  const cause = (e.cause || "THE SHAFT").toUpperCase().slice(0, 18);
  return `${who}. FLOOR ${Math.max(1, Math.round(e.floor))}. ${cause}.`;
}
