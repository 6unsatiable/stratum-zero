// How another miner reads by distance. Pure, no THREE.
// Close: their own colours. Far: a dark shape, found by the lamp on their helmet. Names only when close.
// The mimic and the lookalike use the same curves, so light never gives them away.

/** Name tags show inside this range. The lookalike stands 8-9 m off with no tag, so it stays just inside: that is the tell. */
export const NAME_M = 9;
/** A downed friend's tag carries much further, for the revive. */
export const DOWN_NAME_M = 30;
export const BODY_NEAR_M = 4;
export const BODY_FAR_M = 12;
export const BODY_FLOOR = 0.1;

const sm = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

export interface FriendLook { down?: boolean; highVis?: boolean }

/** 1 = full colour, BODY_FLOOR = almost black. Downed friends and High-visibility are never dimmed. */
export function bodyLight(distM: number, o: FriendLook = {}): number {
  if (o.down || o.highVis) return 1;
  return 1 - (1 - BODY_FLOOR) * sm((distM - BODY_NEAR_M) / (BODY_FAR_M - BODY_NEAR_M));
}

/** Opacity of the lamp glint: nothing close up (no bloom in your face), strong at range, gone by 40 m. */
export function lampGlint(distM: number, o: FriendLook = {}): number {
  const far = 1 - sm((distM - 28) / 12);
  if (o.down) return 0.9 * far;
  return 0.85 * sm((distM - 3) / 7) * far;
}

export function nameRange(o: FriendLook = {}): number {
  return o.down ? DOWN_NAME_M : o.highVis ? 20 : NAME_M;
}
