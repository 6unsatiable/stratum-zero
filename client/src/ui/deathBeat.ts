import type { Grudge } from "@stratum/shared";
import { h } from "./dom";

/** The beat between dying and the death card. Full: the killer lunges into the lamp, the lamp dies, sound cuts, black. Scares Soft/Off: a plain fade. */
export type BeatMode = "full" | "plain";
export const BEAT_S: Record<BeatMode, number> = { full: 2.4, plain: 0.7 };
/** seconds into a full beat: the sting fires, then the lamp and every sound die together */
export const STING_AT = 0.8;
export const LAMP_OUT_AT = 1.15;
/** a skip is ignored this early, so the tap that was already on the fire button does not eat the moment */
const SKIP_AFTER_S = 0.35;

export const beatMode = (scare: number): BeatMode => (scare === 0 ? "full" : "plain");
/** 0..1 how far the killer has closed on the lens (ease-in: it starts slow and then is on you) */
export const lungeAmount = (t: number): number => Math.min(1, Math.max(0, t / LAMP_OUT_AT)) ** 2.2;
/** 0..1 black overlay */
export const beatBlack = (mode: BeatMode, t: number): number =>
  mode === "plain" ? Math.min(1, t / (BEAT_S.plain * 0.85)) : Math.min(1, Math.max(0, (t - LAMP_OUT_AT) / 0.3));

/** The single next goal on the death card. `best` includes the run that just ended. */
export function nextGoal(floor: number, best: number, grudge?: Grudge): string {
  if (grudge?.pack) return `${grudge.name} has your $${grudge.pack}. Take it back on floor ${grudge.floor} or deeper.`;
  const gap = best - floor;
  if (gap > 0) return `${gap} floor${gap === 1 ? "" : "s"} to your best (floor ${best})`;
  return `Floor ${Math.max(1, floor)} is your deepest. Reach floor ${Math.max(1, floor) + 1}.`;
}

export class DeathBeat {
  readonly el = h("div", { class: "deathbeat hidden", id: "deathbeat" });
  mode: BeatMode = "full";
  t = 0;
  active = false;
  private onDone: () => void = () => {};
  private fired = new Set<string>();
  private lingerId = 0; private fallbackId = 0;

  constructor() {
    const skip = (e: Event) => {
      if (!this.active) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (this.t >= SKIP_AFTER_S) this.finish();
    };
    window.addEventListener("keydown", skip, true);
    this.el.addEventListener("pointerdown", skip);
  }

  start(mode: BeatMode, onDone: () => void) {
    clearTimeout(this.lingerId); clearTimeout(this.fallbackId);
    this.mode = mode; this.t = 0; this.active = true; this.onDone = onDone; this.fired.clear();
    this.el.dataset.mode = mode; this.el.style.opacity = "0";
    this.el.classList.remove("hidden", "out");
    document.body.classList.add("dying"); // no buttons over the lunge
    // a stalled frame loop (hidden tab) must never leave the run without an ending
    this.fallbackId = window.setTimeout(() => this.finish(), BEAT_S[mode] * 1000 + 1500);
  }
  /** true exactly once, on the first frame at or after `at` seconds */
  cue(name: string, at: number): boolean {
    if (!this.active || this.t < at || this.fired.has(name)) return false;
    this.fired.add(name); return true;
  }
  update(dt: number) {
    if (!this.active) return;
    this.t += dt;
    this.el.style.opacity = String(beatBlack(this.mode, this.t));
    if (this.t >= BEAT_S[this.mode]) this.finish();
  }
  /** Drop it without calling back (left the room, lost the run). */
  abort() {
    clearTimeout(this.lingerId); clearTimeout(this.fallbackId);
    this.active = false; this.el.classList.add("hidden");
    document.body.classList.remove("dying");
  }
  private finish() {
    if (!this.active) return;
    clearTimeout(this.fallbackId);
    this.active = false;
    // the black lifts off the card, and for that moment it still swallows the tap that skipped
    this.el.style.opacity = "0"; this.el.classList.add("out");
    document.body.classList.remove("dying");
    this.lingerId = window.setTimeout(() => this.el.classList.add("hidden"), 450);
    this.onDone();
  }
}
