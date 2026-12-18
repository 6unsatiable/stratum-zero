import { h } from "../ui/dom";
import { prefs } from "./prefs";

/**
 * One-time contextual tooltips. A hint id is remembered in localStorage the first time it is shown, so each lesson appears
 * once per device (Settings > Access > "Replay training and hints" clears them). Hints are queued so two never overlap.
 */
export class Hints {
  readonly el = h("div", { class: "hintbar hidden", role: "status" }, h("span", { class: "k" }, "HINT"), h("span", { class: "ht" }));
  private text = this.el.querySelector(".ht") as HTMLElement;
  private queue: Array<{ id: string; text: string }> = [];
  private showing = false; private cool = 0; private t = 0;
  /** true while the tutorial owns the screen */
  suppressed = false;
  shown: string[] = [];

  /** Queue a hint if it has never been shown. Returns true if it was accepted. */
  trigger(id: string, text: string): boolean {
    if (!prefs.data.hints || prefs.hintSeen(id) || this.queue.some((q) => q.id === id)) return false;
    this.queue.push({ id, text });
    return true;
  }
  tick(dt: number) {
    this.t = Math.max(0, this.t - dt); this.cool = Math.max(0, this.cool - dt);
    if (this.showing) { if (this.t <= 0) { this.showing = false; this.el.classList.add("hidden"); this.cool = 2.5; } return; }
    if (this.suppressed || this.cool > 0 || !this.queue.length) return;
    const n = this.queue.shift()!;
    prefs.markHint(n.id); this.shown.push(n.id);
    this.text.textContent = n.text; this.el.classList.remove("hidden");
    this.el.style.animation = "none"; void this.el.offsetWidth; this.el.style.animation = "";
    this.showing = true; this.t = Math.min(9, 3.5 + n.text.length / 18);
  }
  clear() { this.queue = []; this.showing = false; this.el.classList.add("hidden"); }
}
