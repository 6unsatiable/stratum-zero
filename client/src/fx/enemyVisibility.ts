// Distance visibility curve for enemies (Horror Pass P1a). Pure, no THREE.
// Far: obeys the dark (almost nothing drawn). Mid: a dark silhouette fades in. Near: fully clear.
// The lamp sets the ranges: a bright/upgraded lamp pushes them out, a dim or dead lamp pulls them in.
export const NEAR_M = 8;
export const FAR_M = 18;
export const MURK_FLOOR = 0.03;

/** Lamp reach -> range scale. 14 m is the stock lamp. Lamp off = a short, nervous bubble. */
export function sightScale(lampOn: boolean, lampRange: number): number {
  if (!lampOn) return 0.55;
  return Math.max(0.55, Math.min(1.4, lampRange / 14));
}

const sm = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

/** 1 inside the near range, ramping to MURK_FLOOR at the far range (scaled by the lamp). */
export function visibility(distM: number, scale = 1, highVis = false): number {
  if (highVis) return 1 - 0.5 * sm((distM - NEAR_M * 1.6 * scale) / (FAR_M * scale));
  const t = (distM - NEAR_M * scale) / ((FAR_M - NEAR_M) * scale);
  return 1 - (1 - MURK_FLOOR) * sm(t);
}

/** Pale rim / glow / halo are a near-range aid only: gone by the middle of the ramp. */
export function rimVisibility(distM: number, scale = 1, highVis = false): number {
  if (highVis) return 1;
  const t = (distM - NEAR_M * scale) / ((FAR_M - NEAR_M) * 0.5 * scale);
  return 1 - sm(t);
}
