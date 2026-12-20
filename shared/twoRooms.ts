/**
 * SOUL B2: Two Rooms reality-split set piece.
 * Visual-only divergence (collision is always server truth); walking into a false door
 * only bumps and never harms. Pure deterministic rules & Tone Bible-compliant copy.
 */

export const TWO_ROOMS_MIN_FLOOR = 4;
export const TWO_ROOMS_MIN_LUCIDITY = 30;
export const TWO_ROOMS_BLOCKED_COOLDOWN_S = 20;
export const TWO_ROOMS_CHECK_REVEAL_S = 3;

export type RoomFacade = "collapsed_tunnel" | "open_hall";

export interface TwoRoomsPlayerInfo {
  id: string;
  lucidity: number;
  alive: boolean;
  scaresOff: boolean;
}

export interface TwoRoomsEligibilityInput {
  floor: number;
  alreadyTriggeredThisRun: boolean;
  secondsSinceBlockedEvent: number;
  players: readonly TwoRoomsPlayerInfo[];
}

export interface TwoRoomsAssignment {
  cellX: number;
  cellY: number;
  /** Strictly per-viewer private facade (never broadcast as a single map). */
  facadeByViewer: Map<string, RoomFacade>;
  resolvedFor: Set<string>;
  revealEndsAtMs: Map<string, number>;
}

export const TWO_ROOMS_COPY = {
  wrenQuestion: "There is no door. Is there a door?",
  wrenSoloNotebook: "My own note says this arch was open ten minutes ago.",
  bumpNotice: "Cold stone where the doorway looked open.",
  checkResolved: "The dust settles. You see the real wall.",
  claspResolved: "Hands clasped. Both of you see the same room.",
  banterA: "This hall is clear on my lamp.",
  banterB: "Hold up. That tunnel is caved in on mine.",
} as const;

/** Decide whether Two Rooms can fire for a party right now. */
export function canTriggerTwoRooms(input: TwoRoomsEligibilityInput): {
  ok: boolean;
  eligibleIds: string[];
  mode: "party" | "solo" | "none";
} {
  if (input.alreadyTriggeredThisRun) {
    return { ok: false, eligibleIds: [], mode: "none" };
  }
  if (input.floor < TWO_ROOMS_MIN_FLOOR) {
    return { ok: false, eligibleIds: [], mode: "none" };
  }
  if (input.secondsSinceBlockedEvent < TWO_ROOMS_BLOCKED_COOLDOWN_S) {
    return { ok: false, eligibleIds: [], mode: "none" };
  }
  const eligible = input.players.filter(
    (p) => p.alive && !p.scaresOff && p.lucidity >= TWO_ROOMS_MIN_LUCIDITY
  );
  if (eligible.length >= 2) {
    return { ok: true, eligibleIds: eligible.slice(0, 2).map((p) => p.id), mode: "party" };
  }
  if (eligible.length === 1) {
    return { ok: true, eligibleIds: [eligible[0]!.id], mode: "solo" };
  }
  return { ok: false, eligibleIds: [], mode: "none" };
}

/**
 * Create a per-viewer visual facade assignment for two eligible players.
 * Never returns a shared broadcast payload containing both viewers' facades.
 */
export function assignTwoRoomsFacades(
  cellX: number,
  cellY: number,
  viewerA: string,
  viewerB: string,
  swap = false
): TwoRoomsAssignment {
  const facadeByViewer = new Map<string, RoomFacade>();
  facadeByViewer.set(viewerA, swap ? "open_hall" : "collapsed_tunnel");
  facadeByViewer.set(viewerB, swap ? "collapsed_tunnel" : "open_hall");
  return {
    cellX,
    cellY,
    facadeByViewer,
    resolvedFor: new Set(),
    revealEndsAtMs: new Map(),
  };
}

/** Read ONLY a single viewer's private facade (null if resolved or not assigned). */
export function facadeForViewer(
  state: TwoRoomsAssignment,
  viewerId: string,
  nowMs: number
): RoomFacade | null {
  if (state.resolvedFor.has(viewerId)) return null;
  const revealUntil = state.revealEndsAtMs.get(viewerId);
  if (revealUntil !== undefined && nowMs < revealUntil) return null;
  return state.facadeByViewer.get(viewerId) ?? null;
}

/** Reality Check reveals true room layout to the checker for ~3 s. */
export function resolveTwoRoomsCheck(
  state: TwoRoomsAssignment,
  checkerId: string,
  nowMs: number
): void {
  if (!state.facadeByViewer.has(checkerId)) return;
  state.revealEndsAtMs.set(checkerId, nowMs + TWO_ROOMS_CHECK_REVEAL_S * 1000);
}

/** Clasp permanently resolves the split for both paired players. */
export function resolveTwoRoomsClasp(
  state: TwoRoomsAssignment,
  playerA: string,
  playerB: string
): void {
  if (state.facadeByViewer.has(playerA)) state.resolvedFor.add(playerA);
  if (state.facadeByViewer.has(playerB)) state.resolvedFor.add(playerB);
}
