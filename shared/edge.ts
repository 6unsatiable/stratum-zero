/**
 * SOUL B4: Edge (Notice sense) and Spotter/Witness roles.
 * Pure, deterministic helpers shared between server and client.
 */

export type EdgeStatus = "steady" | "edge";

/** Lucidity below this threshold puts the miner in the fractured/edge band. */
export const EDGE_LUCIDITY_THRESHOLD = 40;
/** How many seconds earlier an edged miner can spot real threats (2-3 s range). */
export const EDGE_EARLY_DETECT_S = 2.5;
/** Max sightings packed into a "Say what you see" summary ping. */
export const MAX_RECENT_SIGHTINGS = 3;

export const EDGE_QUICK_CHAT_INDICES = {
  iSeeOne: 11,
  areYouSeeingThis: 12,
  steadyAskMe: 13,
} as const;

export interface SightingRecord {
  label: string;
  direction?: string;
  atMs: number;
}

export const EDGE_PANEL_COPY = {
  steadyHeadline: "You see: steady",
  edgeHeadline: "You see: edge",
  steadyHint: "Good baseline for the crew. Ask and compare.",
  edgeHint: "Your eyes may be playing tricks. Check with someone.",
  soloEdgeHint: "Your eyes may be playing tricks. Hold the eye on it before you trust it.",
  soloSteadyHint: "Remember what this looks like.",
  emptySightings: "No recent sightings logged.",
} as const;

/** Determine whether a miner is steady or on edge from their lucidity (0-100). */
export function edgeStatusForLucidity(lucidity: number): EdgeStatus {
  return lucidity < EDGE_LUCIDITY_THRESHOLD ? "edge" : "steady";
}

/**
 * Format up to the last 3 sightings into a short "Say what you see" typed ping.
 * Pure string helper; callers choose how to display or relay it.
 */
export function formatSayWhatYouSee(sightings: readonly SightingRecord[]): string {
  const recent = sightings.slice(-MAX_RECENT_SIGHTINGS);
  if (recent.length === 0) return EDGE_PANEL_COPY.emptySightings;
  const parts = recent.map((s) => (s.direction ? `${s.label} (${s.direction})` : s.label));
  return `Saw: ${parts.join(", ")}`;
}
