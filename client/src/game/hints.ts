import { h } from "../ui/dom";
import { prefs } from "./prefs";

/**
 * One-time contextual tooltips. A hint id is remembered in localStorage the first time it is shown, so each lesson appears
 * once per device (Settings > Access > "Replay training and hints" clears them). Hints are queued so two never overlap.
 */
export class Hints {
  readonly el = h("div", { class: "hintbar hidden", role: "status", title: "Tap to dismiss" },
    h("span", { class: "k" }, "TIP"),
    h("span", { class: "ht" }),
    h("button", { class: "hb-close", type: "button", "aria-label": "Dismiss tip" }, "×"));
  private text = this.el.querySelector(".ht") as HTMLElement;
  private queue: Array<{ id: string; text: string; at: number; urgent?: boolean }> = [];
  private showing = false; private cool = 0; private t = 0;
  private fading = false;
  /** true while the tutorial, loading screen, or scare-window owns the screen */
  suppressed = false;
  /** true = someone else is talking: finish the tip on screen, start no new one */
  hold = false;
  get busy() { return this.showing; }
  shown: string[] = [];

  /** Queue a hint if it has never been shown. Returns true if it was accepted. */
  trigger(id: string, text: string, now = performance.now(), urgent = false): boolean {
    if (!prefs.data.hints || prefs.hintSeen(id) || this.queue.some((q) => q.id === id)) return false;
    this.queue.push({ id, text, at: now, urgent }); // urgent = the basics: not made to wait for the floor's quiet opening
    if (this.queue.length > 4) this.queue.shift();
    return true;
  }
  constructor() { this.el.addEventListener("pointerdown", (e) => { e.stopPropagation(); this.dismiss(); }); }
  /** tap / click on the tip folds it away now (it is already marked as seen, so it never comes back) */
  dismiss() { if (this.showing) this.t = Math.min(this.t, 0.35); }
  tick(dt: number, now = performance.now()) {
    this.t = Math.max(0, this.t - dt); this.cool = Math.max(0, this.cool - dt);
    if (this.suppressed) {
      if (this.showing) { this.showing = false; this.fading = false; this.t = 0; this.el.classList.add("hidden"); this.el.classList.remove("out"); }
      return;
    }
    if (this.showing) {
      const fade = this.t < 0.35; // fade-out window (CSS transition), then hide
      if (fade !== this.fading) { this.fading = fade; this.el.classList.toggle("out", fade); }
      if (this.t <= 0) { this.showing = false; this.fading = false; this.el.classList.add("hidden"); this.el.classList.remove("out"); this.cool = 1.5; }
      return;
    }
    while (this.queue.length && now - this.queue[0]!.at > 15_000) this.queue.shift();
    if (this.cool > 0 || !this.queue.length || (this.hold && !this.queue[0]!.urgent)) return;
    const n = this.queue.shift()!;
    prefs.markHint(n.id); this.shown.push(n.id);
    this.text.textContent = n.text; this.el.classList.remove("hidden");
    this.el.style.animation = "none"; void this.el.offsetWidth; this.el.style.animation = "";
    this.showing = true; this.t = Math.min(6.5, 2.6 + n.text.length / 24);
  }
  clear() { this.queue = []; this.showing = false; this.fading = false; this.el.classList.add("hidden"); this.el.classList.remove("out"); }
}
