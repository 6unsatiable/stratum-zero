import { pushMultiplier } from "@stratum/shared";
import { h, clear, money } from "./dom";

/** Generic modal (settings / help / confirm). Closes on Escape or backdrop click. */
export class Modal {
  readonly el = h("div", { class: "modal hidden" });
  private box = h("div", { class: "modal-box px" });
  private titleEl = h("div", { class: "modal-title" });
  private bodyEl = h("div", { class: "modal-body" });
  onClose: (() => void) | null = null;
  constructor() {
    const close = h("button", { class: "btn small", type: "button", on: { click: () => this.close() } }, "Close");
    this.box.append(h("div", { class: "modal-head" }, this.titleEl, close), this.bodyEl);
    this.el.append(this.box);
    this.el.addEventListener("pointerdown", (e) => { if (e.target === this.el) this.close(); });
    window.addEventListener("keydown", (e) => { if (e.code === "Escape" && this.isOpen) { this.close(); e.stopPropagation(); } }, true);
  }
  get isOpen() { return !this.el.classList.contains("hidden"); }
  open(title: string, content: HTMLElement) { this.titleEl.textContent = title; clear(this.bodyEl); this.bodyEl.append(content); this.el.classList.remove("hidden"); }
  close() { if (!this.isOpen) return; this.el.classList.add("hidden"); this.onClose?.(); }
}

export interface ElevatorData { open: boolean; floor: number; banked: number; carried: number; multiplier: number; /** campaign bottom: nothing deeper to push to */ final?: boolean }

/** Freight Elevator Bank / Push / Extract panel. */
export class ElevatorPanel {
  readonly el = h("div", { class: "elev hidden" });
  onChoice: (c: "bank" | "push" | "extract") => void = () => {};
  private key = "";
  update(d: ElevatorData | null) {
    if (!d || !d.open) { this.el.classList.add("hidden"); this.key = ""; return; }
    const k = JSON.stringify(d);
    this.el.classList.remove("hidden");
    if (k === this.key) return;
    this.key = k;
    const m = d.multiplier, nm = pushMultiplier(d.floor + 2);
    const bankNow = Math.round(d.carried * m), extractNow = d.banked + bankNow;
    const btn = (cls: string, key: string, title: string, sub: string, risk: string, choice: "bank" | "push" | "extract", disabled = false) =>
      h("button", { class: `ebtn ${cls}`, type: "button", disabled, on: { click: () => this.onChoice(choice) } },
        h("span", { class: "ek" }, key), h("span", { class: "et" }, h("b", null, title), h("span", { class: "es" }, sub), h("span", { class: "er" }, risk)));
    clear(this.el);
    this.el.append(
      h("div", { class: "px elev-box" },
        h("div", { class: "elev-h" }, h("div", null, h("span", { class: "k" }, "FREIGHT ELEVATOR"), h("b", null, ` LEVEL ${d.floor}`)), h("div", { class: "mult" }, `x${m.toFixed(1)}`)),
        h("div", { class: "elev-cash" },
          h("div", null, h("span", { class: "k" }, "CARRIED"), h("b", { class: "carried" }, money(d.carried))),
          h("div", null, h("span", { class: "k" }, "BANKED"), h("b", { class: "banked" }, money(d.banked)))),
        btn("bank", "B", "BANK", d.carried > 0 ? `Send your loot up: +${money(bankNow)} (${money(d.carried)} x${m.toFixed(1)}).` : "Nothing to bank yet.", "Safe even if the squad wipes. Everyone in the lift banks.", "bank", d.carried <= 0),
        d.final
          ? btn("push", "N", "THE BOTTOM", "The mine ends here. There is nothing deeper to push to.", "Extract to take your haul home.", "push", true)
          : btn("push", "N", "PUSH DEEPER", `Descend to floor ${d.floor + 1} keeping everything. Next lift pays x${nm.toFixed(1)}.`, "Unbanked loot is lost if you die. Enemies grow worse.", "push"),
        btn("extract", "X", "EXTRACT", `End the run and go home with ${money(extractNow)}.`, "Safe. Ends the run for the whole squad: everyone alive is paid out.", "extract")));
  }
}

/** Pause menu (desktop: Esc; touch: pause button). */
export class PausePanel {
  readonly el = h("div", { class: "pause hidden" });
  onResume: () => void = () => {};
  onSettings: () => void = () => {};
  onHelp: () => void = () => {};
  onLeave: () => void = () => {};
  constructor() {
    this.el.append(h("div", { class: "px pausebox" },
      h("div", { class: "rtitle" }, "PAUSED"),
      h("div", { class: "rsub" }, "The mine does not pause. Your squad is still down here."),
      h("button", { class: "btn primary", id: "resume-btn", type: "button", on: { click: () => this.onResume() } }, "Resume"),
      h("button", { class: "btn", type: "button", on: { click: () => this.onHelp() } }, "Controls & Rules"),
      h("button", { class: "btn", type: "button", on: { click: () => this.onSettings() } }, "Settings"),
      h("button", { class: "btn ghost", type: "button", on: { click: () => this.onLeave() } }, "Abandon Descent")));
  }
  show(v: boolean) { this.el.classList.toggle("hidden", !v); }
  get visible() { return !this.el.classList.contains("hidden"); }
}
