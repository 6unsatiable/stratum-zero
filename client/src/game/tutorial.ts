import { h, clear, add } from "../ui/dom";
import { keyLabel, prefs } from "./prefs";
import { journal } from "./journal";
import { isMobileDevice } from "../engine/device";

/**
 * Guided first-run training: a scripted overlay card that walks through the first real floor.
 * Each step either waits for the player to actually do the thing (move, toggle the lamp, loot, switch slot, reality check)
 * or is a short explainer with a Next button. Everything is skippable at any time; finishing or skipping is remembered.
 * The director is fed through `note*()` calls by the game; it never talks to the network.
 */
interface Step {
  id: string; title: string; body: () => string; hint?: (rel: Counters) => string;
  /** step completes once this returns true (checked every frame); omit for an explainer with a Next button */
  done?: (c: Counters) => boolean;
}
interface Counters { dist: number; lamp: number; sel: number; primary: number; reality: number; loot: number; turned: number; lucidity: number; elevatorSeen: boolean }

const kb = (a: keyof typeof prefs.data.bindings) => keyLabel(prefs.data.bindings[a]);
const T = (desktop: string, touch: string) => (isMobileDevice ? touch : desktop);

/** B25: 4 action-only do-steps; the remaining 6 concepts fire as one-line contextual hints in shell.ts at first relevance. */
const STEPS: Step[] = [
  { id: "move", title: "MOVE AND LOOK", body: () => T(`Walk with ${kb("forward")}${kb("left")}${kb("back")}${kb("right")}. Look with the mouse. Hold ${kb("sprint")} to run, ${kb("crouch")} to crouch.`, "Drag on the left to walk (push to the rim to sprint). Drag on the right to look."), hint: (c) => (c.dist >= 7 && c.turned <= 0.6 ? T("Now look around with the mouse.", "Now drag on the right to look.") : c.turned > 0.6 && c.dist < 7 ? "Now walk a few steps." : "Walk about ten steps and look around."), done: (c) => c.dist >= 7 && c.turned > 0.6 },
  { id: "lamp", title: "YOUR HEADLAMP", body: () => T(`Press ${kb("lamp")} to switch your headlamp off, then on again. ${kb("lampLow")} turns it Low (short sight, quieter) or Bright (see far, noticed from farther). Darkness drains Lucidity.`, "Tap the bulb button to switch your headlamp off, then on again. Double-tap it for Low (short sight, quieter) or Bright (see far, noticed from farther). Darkness drains Lucidity."), hint: (c) => (c.lamp === 1 ? "Toggle it once more." : "Toggle it twice."), done: (c) => c.lamp >= 2 },
  { id: "loot", title: "TAKE THE LOOT", body: () => T(`Glinting objects on the floor are loot. Walk up and press ${kb("interact")} when the prompt appears.`, "Glinting objects are loot. Walk close and tap the hand button when it appears."), hint: () => "Find something shiny and pick it up.", done: (c) => c.loot >= 1 },
  { id: "hotbar", title: "HOTBAR AND WEAPONS", body: () => T(`Press ${kb("slot1")}-${kb("slot4")} or scroll to switch tools. Left mouse swings or fires.`, "Tap a hotbar slot to select it. The big button swings or fires."), hint: (c) => (c.sel >= 1 && c.primary < 1 ? "Now swing or fire." : c.primary >= 1 && c.sel < 1 ? "Now swap hotbar slots." : "Swap slots, then swing."), done: (c) => c.sel >= 1 && c.primary >= 1 },
];
export const TUTORIAL_STEP_COUNT = STEPS.length;

export class Tutorial {
  readonly el = h("div", { class: "tutorial hidden", role: "dialog", "aria-label": "Training" });
  private i = 0; private on = false;
  private c: Counters = { dist: 0, lamp: 0, sel: 0, primary: 0, reality: 0, loot: 0, turned: 0, lucidity: 100, elevatorSeen: false };
  private base: Counters = { ...this.c };
  private doneAt = 0;
  private hintTextEl: Text | null = null;
  private lastHint = "";
  onFinish: (completed: boolean) => void = () => {};
  /** set by the game: true when we are the first real floor run */
  get active() { return this.on; }

  start(from = 0) {
    this.on = true; this.i = from; this.snapBase(); this.render(); this.el.classList.remove("hidden");
  }
  stop() { this.on = false; this.el.classList.add("hidden"); }
  private snapBase() { this.base = { ...this.c }; this.doneAt = 0; }

  noteMove(d: number) { this.c.dist += d; }
  noteTurn(rad: number) { this.c.turned += Math.abs(rad); }
  noteLamp() { this.c.lamp++; }
  noteSel() { this.c.sel++; }
  notePrimary() { this.c.primary++; }
  noteReality() { this.c.reality++; }
  noteLoot() { this.c.loot++; }
  noteElevator() { this.c.elevatorSeen = true; }
  private relCounters(): Counters {
    return { ...this.c, dist: this.c.dist - this.base.dist, lamp: this.c.lamp - this.base.lamp, sel: this.c.sel - this.base.sel, primary: this.c.primary - this.base.primary, reality: this.c.reality - this.base.reality, loot: this.c.loot - this.base.loot, turned: this.c.turned - this.base.turned };
  }
  /** per-frame advance; completes steps */
  tick() {
    if (!this.on) return;
    const s = STEPS[this.i]!;
    const rel = this.relCounters();
    if (s.hint && this.hintTextEl && this.doneAt === 0) {
      const nextHint = s.hint(rel);
      if (nextHint !== this.lastHint) { this.lastHint = nextHint; this.hintTextEl.nodeValue = nextHint; }
    }
    if (s.done && this.doneAt === 0) {
      if (s.done(rel)) { this.doneAt = performance.now(); this.el.classList.add("ok"); }
    }
    if (this.doneAt && performance.now() - this.doneAt > 900) this.next();
  }

  next() {
    this.el.classList.remove("ok");
    if (this.i >= STEPS.length - 1) { this.finish(true); return; }
    this.i++; this.snapBase(); this.render();
  }
  skip() { this.finish(false); }
  private finish(completed: boolean) {
    this.on = false; this.el.classList.add("hidden");
    prefs.data.tutorialDone = true; prefs.save();
    if (completed) journal.award("c_trained");
    this.onFinish(completed);
  }

  private render() {
    clear(this.el);
    const s = STEPS[this.i]!, last = this.i === STEPS.length - 1;
    const hintStr = s.hint ? s.hint(this.relCounters()) : "";
    this.lastHint = hintStr;
    this.hintTextEl = s.hint ? document.createTextNode(hintStr) : null;
    add(this.el, [
      h("div", { class: "tu-head" }, h("span", { class: "k" }, `TRAINING ${this.i + 1}/${STEPS.length}`),
        h("span", { class: "dots" }, ...STEPS.map((_, k) => h("i", { class: k < this.i ? "done" : k === this.i ? "now" : "" }))),
        h("button", { class: "tu-close", id: "tutorial-close", type: "button", "aria-label": "Close training", on: { click: () => this.skip() } }, "×")),
      h("div", { class: "tu-title" }, s.title), h("div", { class: "tu-body" }, s.body()),
      this.hintTextEl ? h("div", { class: "tu-hint" }, h("span", { class: "tu-pulse" }), this.hintTextEl) : null,
      h("div", { class: "tu-btns" },
        !last ? h("button", { class: "btn small ghost", id: "tutorial-skip", type: "button", on: { click: () => this.skip() } }, isMobileDevice ? "Skip training" : "Skip training [Backspace]") : null,
        s.done ? h("button", { class: "btn small", id: "tutorial-pass", type: "button", on: { click: () => this.next() } }, isMobileDevice ? "Skip step" : "Skip step [Enter]")
          : h("button", { class: "btn small primary", id: "tutorial-next", type: "button", on: { click: () => this.next() } }, last ? (isMobileDevice ? "Begin" : "Begin [Enter]") : (isMobileDevice ? "Next" : "Next [Enter]")))]);
  }
}
