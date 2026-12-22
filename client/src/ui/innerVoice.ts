import { h } from "./dom";
import type { SoulShown } from "../game/soul";
import { scareAllows } from "@stratum/shared";

/**
 * Bottom-left Wren / dispatch / crew line fed by the soul dispatcher (docs/SOUL_HOOKS.md). One line at a time, ~2.5 s.
 * Wren = warm italic, intrusive = cold thin, radio = mono. Hidden by CSS during scares, panels and a room pause.
 */
export class InnerVoice {
  readonly el = h("div", { class: "ivoice", "aria-live": "polite" });
  private t1 = 0; private t2 = 0;
  /** Sink for `soul.setSink`. scarePref is read live so a mid-run Scares change applies at once (intrusive lines dropped on Soft/Off). */
  show(s: SoulShown, scarePref: 0 | 1 | 2): void {
    if (!scareAllows(s.line, scarePref)) return;
    if (performance.now() < this.holdUntil) return; // the radio was asked: its answer is not talked over
    this.put(s.line.reg, s.text, s.ms);
  }
  private holdUntil = 0;
  /** The solo radio's line. "click" is written out so a muted phone still has the tell. */
  radio(text: string, click: boolean, ms: number): void {
    this.holdUntil = performance.now() + ms;
    this.put("radio", `${click ? "*click* " : ""}${text}`, ms);
  }
  private put(reg: string, text: string, ms: number): void {
    this.clear();
    const d = h("div", { class: `iv iv-${reg}` }, h("span", null, text));
    this.el.append(d);
    this.t1 = window.setTimeout(() => d.classList.add("out"), Math.max(400, ms - 600));
    this.t2 = window.setTimeout(() => d.remove(), Math.max(1000, ms));
  }
  clear(): void { clearTimeout(this.t1); clearTimeout(this.t2); this.el.replaceChildren(); }
}
