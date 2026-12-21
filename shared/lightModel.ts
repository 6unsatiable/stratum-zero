/**
 * Light model v1 (REFINEMENT_PLAN_v3 P1b #5): the lamp is either BRIGHT (see far, get noticed) or LOW (short sight, quiet).
 * No fuel meter. Pure data and helpers; the server reads `noticeMult`, the client reads `sightMult`.
 */
export const LAMP_MODEL = {
  /** client: lamp reach and brightness while low */
  lowSightMul: 0.45,
  lowIntensityMul: 0.5,
  /** server: multiplier on how far monsters notice a lamp-wearer */
  brightNoticeMul: 1.2,
  lowNoticeMul: 0.8,
  /** metres a bright lamp keeps a light-shy monster (Lamp Eater) away in front of the wearer */
  brightShieldM: 8,
  lowShieldM: 1.5,
} as const;

export interface LampState { headlamp: boolean; lampLow?: boolean }

export const lampIsBright = (p: LampState): boolean => p.headlamp && !p.lampLow;

/** Multiplier on a monster's notice range for this lamp state (lamp off is handled by the caller's existing 0.7). */
export function lampNoticeMult(p: LampState): number {
  if (!p.headlamp) return 1;
  return p.lampLow ? LAMP_MODEL.lowNoticeMul : LAMP_MODEL.brightNoticeMul;
}

/** How far in front of a lamp-wearer counts as "inside the lamp's light" for light-shy monsters. */
export function lampShieldM(p: LampState): number {
  if (!p.headlamp) return 0;
  return p.lampLow ? LAMP_MODEL.lowShieldM : LAMP_MODEL.brightShieldM;
}
