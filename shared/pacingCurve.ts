/**
 * Pacing curve data (pure): the floor beat table for the campaign (1-12) and the named endless Epochs (13+).
 * The director (P6) consumes this; nothing here touches runtime state. `epochFor` lives in constants.ts (re-exported for convenience).
 * Stacking rules (DEPTH_REPLAYABILITY director note 6): Foreman start thresholds combine EARLIEST-wins, never additive.
 */
import { CAMPAIGN_FLOORS, LOOT_MULT_CAP, epochFor, type FloorTuning } from "./constants";
import { mutatorExtras } from "./mutators";


export interface BeatDef {
  floor: number;
  /** one headline per floor so the run has a shape */
  title: string;
  /** the new thing this floor teaches */
  intro: string;
  /** Foreman starts hunting when this fraction of the collapse clock REMAINS (0 = default behaviour); earlier floors have none */
  foremanStartRemaining?: number;
  /** Foreman chases from floor start after this many ms (finale) */
  foremanChaseAtMs?: number;
  /** no hunters spawn for this long at floor start ("rest stop") */
  restStopMs?: number;
  /** extra loot multiplier on top of the table row (finale only: the monotonic table row is untouched) */
  lootMult?: number;
  /** added to ambient light (negative = darker), renderer / fog only */
  ambientDelta?: number;
  /** ambushes in the floor's long corridor */
  ambushes?: number;
  /** per-floor chance of a tremor event (additive on the director's table) */
  tremor?: number;
  /** trader stock for P17: none | lite | tier2 */
  trader: "none" | "lite" | "tier2";
  bench: boolean;
  /** guaranteed extra ore veins (tutorial floor) */
  guaranteedOre?: number;
}

// prettier-ignore
export const BEATS: readonly BeatDef[] = [
  { floor: 1, title: "Learn the Mine", intro: "Lamp, loot, lift", trader: "none", bench: false, guaranteedOre: 1 },
  { floor: 2, title: "Freight Elevator", intro: "Bank or push, the Lamplighter", trader: "lite", bench: false },
  { floor: 3, title: "First Warden", intro: "Dread Cards, the first mini-boss", trader: "none", bench: true },
  { floor: 4, title: "The Pack", intro: "Hunters hunt in pairs; doors that lock", trader: "none", bench: false },
  { floor: 5, title: "Static in the Walls", intro: "Mimics and the radio room", trader: "lite", bench: false, tremor: 0.25 },
  { floor: 6, title: "The Grinner", intro: "Mid boss, first Foreman chase", foremanStartRemaining: 0.5, trader: "none", bench: true },
  { floor: 7, title: "Dead Level", intro: "The dark floor; steam in the pipes", ambientDelta: -0.15, trader: "none", bench: false },
  { floor: 8, title: "Three Breakers", intro: "The Foreman hunts earlier", foremanStartRemaining: 0.55, trader: "tier2", bench: false },
  { floor: 9, title: "Rest Stop", intro: "Boss husk; the mine holds its breath", restStopMs: 60_000, trader: "tier2", bench: true },
  { floor: 10, title: "The Long Hall", intro: "A corridor made for ambushes", ambushes: 2, trader: "none", bench: false },
  { floor: 11, title: "Everything at Once", intro: "No trader. No mercy.", trader: "none", bench: false },
  { floor: 12, title: "Foreman's Rest", intro: "The Foreman always comes", foremanChaseAtMs: 30_000, lootMult: 1.2, trader: "none", bench: false },
];
export const BEAT_BY_FLOOR: ReadonlyMap<number, BeatDef> = new Map(BEATS.map((b) => [b.floor, b]));
/** Breather after a mini-boss dies (P4 may mirror this into PACING.floorBreatherMs). */
export const FLOOR_BREATHER_MS = 60_000;

const NEUTRAL_BEAT = { trader: "none", bench: false } as const;
/** The campaign beat for `floor`; endless floors (> 12) return a neutral beat (epoch rules apply instead). */
export function beatData(floor: number): BeatDef {
  const f = Math.floor(floor);
  return BEAT_BY_FLOOR.get(f) ?? { floor: f, title: f > CAMPAIGN_FLOORS ? "The Deep" : "", intro: "", ...NEUTRAL_BEAT };
}

/** Beat tuning patch on top of cards / tier / mutators (finale loot x1.2). Pure; identity for every other floor. */
export function applyBeatTuning(t: FloorTuning, floor: number): FloorTuning {
  const b = BEAT_BY_FLOOR.get(Math.floor(floor));
  if (!b?.lootMult) return t;
  return { ...t, lootMult: Math.min(LOOT_MULT_CAP, t.lootMult * b.lootMult) };
}

/**
 * When does the Foreman start hunting, as the fraction of collapse REMAINING (0 = the default late start)?
 * Beat table and the `hunted` mutator combine EARLIEST-wins (max remaining), never stacked.
 */
export function foremanStartRemaining(floor: number, mutators: readonly string[] = []): number {
  const beat = BEAT_BY_FLOOR.get(Math.floor(floor))?.foremanStartRemaining ?? 0;
  return Math.max(beat, mutatorExtras(mutators).foremanStartRemaining);
}

/** Director micro-event mean interval: 170 s on floor 1, -28 s per floor, never below 55 s. */
export const microMeanMs = (floor: number): number => Math.max(55_000, 170_000 - 28_000 * (Math.max(1, Math.floor(floor)) - 1));

// ───────────── Endless Epochs ─────────────
export interface EpochDef { id: number; name: string; blurb: string }
export const EPOCHS: readonly EpochDef[] = [
  { id: 1, name: "The Shallows Below", blurb: "The mine keeps going. So do its wardens." },
  { id: 2, name: "Static Tide", blurb: "The husks surge; the walls whisper louder." },
  { id: 3, name: "Hollow Hours", blurb: "The lamp drinks faster. The dark gets thick." },
  { id: 4, name: "The Foreman's Count", blurb: "He is already coming. The ceiling knows." },
];

/** Cumulative rule set of an epoch (all multiplicative / additive, neutral at epoch 0). */
export interface EpochRules {
  epoch: number;
  name: string;
  /** extra mini-bosses on the floor (cap 3). One boss per floor stays the rule when an apex is present: P6 decides. */
  extraMiniBoss: number;
  /** husk surge speed multiplier (cap 1.6) */
  huskSpeedMult: number;
  /** added to whisper storm chance (cap total via tuning 0.9) */
  whisperStormAdd: number;
  /** extra private (hallucination) enemy type budget */
  privateBudgetAdd: number;
  lampDrainMult: number;
  /** ambient light multiplier (fog only, no extra lights) */
  ambientMult: number;
  /** Foreman chases from the first seconds of each floor (after the rest-stop window if any) */
  foremanAtStart: boolean;
  /** multiplies collapseMin (floor 4 minutes) */
  collapseMult: number;
}
const EPOCH_RULE_COUNT = 4;
const NEUTRAL_RULES: Omit<EpochRules, "epoch" | "name"> = {
  extraMiniBoss: 0, huskSpeedMult: 1, whisperStormAdd: 0, privateBudgetAdd: 0, lampDrainMult: 1, ambientMult: 1, foremanAtStart: false, collapseMult: 1,
};
/**
 * Rules in force on `floor`. Epoch n adds rule ((n-1) mod 4)+1 on top of everything before it, so epoch 5+ (33+) repeats the cycle
 * with the rules stacked cumulatively, under hard caps so the mine stays survivable.
 */
export function epochRules(floor: number): EpochRules {
  const n = epochFor(floor);
  const r = { ...NEUTRAL_RULES };
  for (let e = 1; e <= n; e++) {
    switch (((e - 1) % EPOCH_RULE_COUNT) + 1) {
      case 1: r.extraMiniBoss = Math.min(3, r.extraMiniBoss + 1); break;
      case 2: r.huskSpeedMult = Math.min(1.6, r.huskSpeedMult * 1.15); r.whisperStormAdd = Math.min(0.45, r.whisperStormAdd + 0.15); r.privateBudgetAdd += 1; break;
      case 3: r.lampDrainMult = Math.min(2.5, r.lampDrainMult * 1.5); r.ambientMult = Math.max(0.5, r.ambientMult * 0.8); break;
      case 4: r.foremanAtStart = true; r.collapseMult = Math.max(0.5, r.collapseMult * 0.8); break;
    }
  }
  return { epoch: n, name: n === 0 ? "" : epochName(n), ...r };
}
export function epochName(n: number): string {
  if (n < 1) return "";
  const d = EPOCHS[(n - 1) % EPOCHS.length]!;
  const lap = Math.floor((n - 1) / EPOCHS.length);
  return lap === 0 ? d.name : `${d.name} ${["", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][Math.min(lap, 9)]}`;
}

/** Apply the epoch's tuning-visible rules (collapse, whisper storms) to a floor tuning. Identity for campaign floors. */
export function applyEpochTuning(t: FloorTuning, floor: number): FloorTuning {
  if (epochFor(floor) === 0) return t;
  const r = epochRules(floor);
  return { ...t, collapseMin: Math.max(4, t.collapseMin * r.collapseMult), whisperStorm: Math.min(0.9, t.whisperStorm + r.whisperStormAdd) };
}

/**
 * Endless stat scaling past floor 12 as RATIOS to multiply onto constants.ts' extrapolation (which is 1.05^extra hp, damage capped at 2.6):
 * hp growth diminishes after 20 floors beyond the campaign (1.05^min(extra,20) * 1.02^(extra-20)); the damage cap lifts to 3.2.
 * Returns ratios (1 on campaign floors) so cards / tier / mutators keep composing on top.
 */
export function endlessScaleRatios(floor: number, lastRowDmg: number): { hp: number; dmg: number } {
  const extra = Math.floor(floor) - CAMPAIGN_FLOORS;
  if (extra <= 0) return { hp: 1, dmg: 1 };
  const hp = (1.05 ** Math.min(extra, 20) * 1.02 ** Math.max(0, extra - 20)) / 1.05 ** extra;
  const dmg = Math.min(3.2, lastRowDmg * 1.03 ** extra) / Math.min(2.6, lastRowDmg * 1.03 ** extra);
  return { hp, dmg };
}
