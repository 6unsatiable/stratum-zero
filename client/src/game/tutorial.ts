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
  id: string; title: string; body: () => string; hint?: () => string;
  /** step completes once this returns true (checked every frame); omit for an explainer with a Next button */
  done?: (c: Counters) => boolean;
}
interface Counters { dist: number; lamp: number; sel: number; primary: number; reality: number; loot: number; turned: number; lucidity: number; elevatorSeen: boolean }

const kb = (a: keyof typeof prefs.data.bindings) => keyLabel(prefs.data.bindings[a]);
const T = (desktop: string, touch: string) => (isMobileDevice ? touch : desktop);

const STEPS: Step[] = [
  { id: "move", title: "MOVE AND LOOK", body: () => T(`Walk with ${kb("forward")}${kb("left")}${kb("back")}${kb("right")}. Look with the mouse. Hold ${kb("sprint")} to run, ${kb("crouch")} to crouch and move quietly.`, "Drag on the left to walk (push to the rim to sprint). Drag on the right to look."), hint: () => "Walk about ten steps.", done: (c) => c.dist >= 7 && c.turned > 0.6 },
  { id: "lamp", title: "YOUR HEADLAMP", body: () => T(`Press ${kb("lamp")} to switch your headlamp off, then on again. Darkness drains Lucidity, but a lit lamp also lets things see you.`, "Tap the bulb button to switch your headlamp off, then on again. Darkness drains Lucidity."), hint: () => "Toggle it twice.", done: (c) => c.lamp >= 2 },
  { id: "loot", title: "TAKE THE LOOT", body: () => T(`Glinting objects on the floor are loot. Walk up and press ${kb("interact")} when the prompt appears. Loot fills your pack and counts toward your payout.`, "Glinting objects are loot. Walk close and tap the hand button when it appears."), hint: () => "Find something shiny and pick it up.", done: (c) => c.loot >= 1 },
  { id: "hotbar", title: "HOTBAR AND WEAPONS", body: () => T(`Your four hotbar slots hold tools. Press ${kb("slot1")}-${kb("slot4")} or scroll to switch. Left mouse swings the pickaxe or fires. ${kb("use")} uses flares, pills and kits.`, "Tap a hotbar slot to select it, tap again to use it. The big button swings or fires."), hint: () => "Swap slots, then swing.", done: (c) => c.sel >= 1 && c.primary >= 1 },
  { id: "lucidity", title: "LUCIDITY", body: () => "The eye icon is your Lucidity: a second health bar for your mind. Darkness, staring at things that should not be there and loud guns drain it. At low Lucidity the mine starts lying to you. Flare light, the lift and Rx Pills bring you back." },
  { id: "reality", title: "REALITY CHECK", body: () => T(`Aim at something and hold Right Mouse. If it is a hallucination and a clear-minded teammate checks it too, it shatters. Try one now.`, "Aim at something and hold the eye button. If it is a hallucination and a clear-minded teammate checks it too, it shatters. Try one now."), hint: () => "Hold the Reality Check on anything.", done: (c) => c.reality >= 1 },
  { id: "breaker", title: "RESTORE THE BREAKER", body: () => T(`Every floor locks its exit behind the breaker. The line at the top left is your goal: find the breaker fuse, carry it to the breaker panel and press ${kb("interact")} to seat it. Only then does the exit or elevator unlock.`, "Every floor locks its exit behind the breaker. The line at the top left is your goal: find the breaker fuse, carry it to the breaker panel and tap the hand button to seat it. Only then does the exit or elevator unlock.") },
  { id: "elevator", title: "THE FREIGHT ELEVATOR", body: () => "Even floors have a Freight Elevator. Once the breaker is restored, power it and choose: BANK sends your carried loot up safely, PUSH keeps everything and descends for a bigger multiplier, EXTRACT ends the run with your haul. Unbanked loot dies with you." },
  { id: "revive", title: "DOWN AND REVIVED", body: () => T(`When you are downed you have 45 seconds. A teammate with a Med Kit can stabilise you: stand over them and hold ${kb("interact")}. Dead miners drop their pack as a crate. Watch each other.`, "When you are downed you have 45 seconds. A teammate with a Med Kit can stabilise you: stand over them and hold the hand button.") },
  { id: "done", title: "TRAINING COMPLETE", body: () => "That is everything the mine will explain. The rest is up to you and whoever is standing next to you. Check what you see. Check who is checking. And keep the lamp lit." },
];

export class Tutorial {
  readonly el = h("div", { class: "tutorial hidden", role: "dialog", "aria-label": "Training" });
  private i = 0; private on = false;
  private c: Counters = { dist: 0, lamp: 0, sel: 0, primary: 0, reality: 0, loot: 0, turned: 0, lucidity: 100, elevatorSeen: false };
  private base: Counters = { ...this.c };
  private doneAt = 0;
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
  /** per-frame advance; completes steps */
  tick() {
    if (!this.on) return;
    const s = STEPS[this.i]!;
    if (s.done && this.doneAt === 0) {
      const rel: Counters = { ...this.c, dist: this.c.dist - this.base.dist, lamp: this.c.lamp - this.base.lamp, sel: this.c.sel - this.base.sel, primary: this.c.primary - this.base.primary, reality: this.c.reality - this.base.reality, loot: this.c.loot - this.base.loot, turned: this.c.turned - this.base.turned };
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
    add(this.el, [
      h("div", { class: "tu-head" }, h("span", { class: "k" }, `TRAINING ${this.i + 1}/${STEPS.length}`),
        h("span", { class: "dots" }, ...STEPS.map((_, k) => h("i", { class: k < this.i ? "done" : k === this.i ? "now" : "" }))),
        h("button", { class: "tu-close", id: "tutorial-close", type: "button", "aria-label": "Close training", on: { click: () => this.skip() } }, "×")),
      h("div", { class: "tu-title" }, s.title), h("div", { class: "tu-body" }, s.body()),
      s.hint ? h("div", { class: "tu-hint" }, h("span", { class: "tu-pulse" }), s.hint()) : null,
      h("div", { class: "tu-btns" },
        !last ? h("button", { class: "btn small ghost", id: "tutorial-skip", type: "button", on: { click: () => this.skip() } }, isMobileDevice ? "Skip training" : "Skip training [Backspace]") : null,
        s.done ? h("button", { class: "btn small", id: "tutorial-pass", type: "button", on: { click: () => this.next() } }, isMobileDevice ? "Skip step" : "Skip step [Enter]")
          : h("button", { class: "btn small primary", id: "tutorial-next", type: "button", on: { click: () => this.next() } }, last ? (isMobileDevice ? "Begin" : "Begin [Enter]") : (isMobileDevice ? "Next" : "Next [Enter]")))]);
  }
}
