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
    this.clear();
    const d = h("div", { class: `iv iv-${s.line.reg}` }, h("span", null, s.text));
    this.el.append(d);
    this.t1 = window.setTimeout(() => d.classList.add("out"), Math.max(400, s.ms - 600));
    this.t2 = window.setTimeout(() => d.remove(), Math.max(1000, s.ms));
  }
  clear(): void { clearTimeout(this.t1); clearTimeout(this.t2); this.el.replaceChildren(); }
}
