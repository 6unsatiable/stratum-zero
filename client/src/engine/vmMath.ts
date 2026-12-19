/** Pure viewmodel-camera math (no three.js, no DOM) so it can be unit-tested. See spec music-and-hands DIRECTOR REVIEW 5-7. */

export const VM_FOV = 62;
export const VM_NEAR = 0.02;
export const VM_FAR = 4;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Vertical fov of the viewmodel camera. Fixed at 62; slightly narrower on ultra-wide so the weapon is not cut. Never affected by user fov or sprint kick. */
export function vmFovFor(aspect: number): number {
  return aspect > 2.1 ? VM_FOV * 0.95 : VM_FOV;
}

/** Multiplier for hand X offsets so both hands stay inside a narrow (portrait) frame. 1 for aspect >= 1.1. */
export function vmXK(aspect: number): number {
  return clamp(aspect / 1.1, 0.5, 1);
}

/** Uniform scale for the viewmodel group: 1 at aspect >= 1, up to 1.1 at aspect 0.46 (hands otherwise look tiny in portrait). */
export function vmScaleFor(aspect: number): number {
  return 1 + 0.1 * (1 - clamp(aspect, 0.46, 1)) / 0.54;
}

/** Eased fov-kick amount in degrees: instant punch, smooth decay over `total` ms. `left` ms remaining. */
export function fovKickAmount(deg: number, left: number, total: number): number {
  if (left <= 0 || total <= 0 || deg === 0) return 0;
  const t = clamp(left / total, 0, 1);
  return deg * t * t;
}
