// SOUL B7: Trait x event crew banter (proximity 8 m, 90 s cooldown, quiet moments only).
// Solo mode substitutes Wren/remembered-crew lines and never calls an absent teammate's name.

export type BanterTrait = "hauler" | "skeptic" | "quiet_step" | "hoarder" | "supporter" | "any";
export type BanterEvent =
  | "quiet_walk" | "after_check" | "low_squad_lucidity" | "pickup_big"
  | "lift_wait" | "clasp" | "revive" | "blackout_over";

export interface BanterLine {
  id: string;
  trait: BanterTrait;
  ev: BanterEvent;
  /** False => solo-safe (never addresses an absent teammate). */
  requiresMate: boolean;
  text: string;
}

export const BANTER_LINES: readonly BanterLine[] = [
  // hauler
  { id: "h01", trait: "hauler", ev: "pickup_big", requiresMate: false, text: "Weight sits right in the shoulders. Good haul." },
  { id: "h02", trait: "hauler", ev: "pickup_big", requiresMate: true, text: "Grab the far handle. Easy lift." },
  { id: "h03", trait: "hauler", ev: "lift_wait", requiresMate: true, text: "Bank the heavy stuff first. Saves knees." },
  { id: "h04", trait: "hauler", ev: "quiet_walk", requiresMate: false, text: "Pack straps creak honest. I like honest noises." },
  { id: "h05", trait: "hauler", ev: "after_check", requiresMate: false, text: "Good check. Saves carrying fear too." },
  { id: "h06", trait: "hauler", ev: "blackout_over", requiresMate: true, text: "Lamps back. Everyone still holding their load?" },
  // skeptic
  { id: "s01", trait: "skeptic", ev: "after_check", requiresMate: false, text: "Told you. Boring is good." },
  { id: "s02", trait: "skeptic", ev: "after_check", requiresMate: true, text: "See? Two seconds to check beats ten minutes guessing." },
  { id: "s03", trait: "skeptic", ev: "quiet_walk", requiresMate: false, text: "No echo means question it. Simple rule." },
  { id: "s04", trait: "skeptic", ev: "low_squad_lucidity", requiresMate: true, text: "Name one solid thing in front of you." },
  { id: "s05", trait: "skeptic", ev: "lift_wait", requiresMate: false, text: "Count bolts, count heads, pull the lever." },
  { id: "s06", trait: "skeptic", ev: "blackout_over", requiresMate: false, text: "Darkness does not move furniture. Only nerves do." },
  // quiet_step
  { id: "q01", trait: "quiet_step", ev: "quiet_walk", requiresMate: false, text: "Heel first. Toe second. Floor stays quiet." },
  { id: "q02", trait: "quiet_step", ev: "quiet_walk", requiresMate: true, text: "Step where I stepped. Dry timber." },
  { id: "q03", trait: "quiet_step", ev: "blackout_over", requiresMate: true, text: "Steady breath. We stayed quiet and it passed." },
  { id: "q04", trait: "quiet_step", ev: "after_check", requiresMate: false, text: "Clean corner. Keep the pace low." },
  { id: "q05", trait: "quiet_step", ev: "pickup_big", requiresMate: false, text: "Wrap it in cloth. Quiet money." },
  { id: "q06", trait: "quiet_step", ev: "low_squad_lucidity", requiresMate: true, text: "Lower the voice. Listen to the iron." },
  // hoarder
  { id: "ho1", trait: "hoarder", ev: "pickup_big", requiresMate: false, text: "Mine. Ours. Mine. Okay, ours." },
  { id: "ho2", trait: "hoarder", ev: "pickup_big", requiresMate: true, text: "You saw it too, right? Good, we split it." },
  { id: "ho3", trait: "hoarder", ev: "lift_wait", requiresMate: false, text: "One more side room? No. Bank it." },
  { id: "ho4", trait: "hoarder", ev: "after_check", requiresMate: false, text: "If it stays put, it might be worth something." },
  { id: "ho5", trait: "hoarder", ev: "blackout_over", requiresMate: false, text: "Still got the quartz. We are fine." },
  // supporter
  { id: "sp1", trait: "supporter", ev: "low_squad_lucidity", requiresMate: true, text: "You alright? Point at it." },
  { id: "sp2", trait: "supporter", ev: "clasp", requiresMate: true, text: "Warm hands. Ready when you are." },
  { id: "sp3", trait: "supporter", ev: "revive", requiresMate: true, text: "Easy. You are back with us." },
  { id: "sp4", trait: "supporter", ev: "after_check", requiresMate: true, text: "Glad you checked. I would have missed that." },
  { id: "sp5", trait: "supporter", ev: "blackout_over", requiresMate: true, text: "Sound off. Who sees their boots?" },
  { id: "sp6", trait: "supporter", ev: "quiet_walk", requiresMate: false, text: "Slow and steady keeps everyone upright." },
  // any
  { id: "a01", trait: "any", ev: "low_squad_lucidity", requiresMate: true, text: "Everyone say your name. Go." },
  { id: "a02", trait: "any", ev: "low_squad_lucidity", requiresMate: false, text: "Say your own name aloud. Still here." },
  { id: "a03", trait: "any", ev: "after_check", requiresMate: false, text: "That felt better than guessing." },
  { id: "a04", trait: "any", ev: "after_check", requiresMate: true, text: "Good eye. Logged." },
  { id: "a05", trait: "any", ev: "clasp", requiresMate: true, text: "Still solid. Still moving." },
  { id: "a06", trait: "any", ev: "revive", requiresMate: true, text: "Got you. Catch your breath." },
  { id: "a07", trait: "any", ev: "lift_wait", requiresMate: false, text: "Gate shuts when we are ready." },
  { id: "a08", trait: "any", ev: "lift_wait", requiresMate: true, text: "Count heads once more." },
  { id: "a09", trait: "any", ev: "blackout_over", requiresMate: false, text: "Light back. Good. Keep moving." },
  { id: "a10", trait: "any", ev: "pickup_big", requiresMate: false, text: "Clean find. Fits the pack." },
  { id: "a11", trait: "any", ev: "quiet_walk", requiresMate: false, text: "Good stretch of shaft." },
  { id: "a12", trait: "any", ev: "quiet_walk", requiresMate: true, text: "You take left corner, I take right." },
];

export const BANTER_COOLDOWN_SEC = 90;
export const BANTER_PROXIMITY_M = 8;

/** Pick a banter line for trait/event, enforcing solo safety (never addresses absent mates). Pure. */
export function pickBanter(
  ev: BanterEvent,
  trait: BanterTrait,
  hasNearbyMate: boolean,
  seed: number,
  lastId?: string,
): BanterLine | null {
  let pool = BANTER_LINES.filter((l) =>
    l.ev === ev &&
    (l.trait === trait || l.trait === "any") &&
    (hasNearbyMate || !l.requiresMate)
  );
  if (!pool.length) return null;
  if (lastId && pool.length > 1) pool = pool.filter((l) => l.id !== lastId);
  return pool[(Math.abs(Math.floor(seed)) >>> 0) % pool.length]!;
}
