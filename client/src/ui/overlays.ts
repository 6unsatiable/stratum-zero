import { pushMultiplier } from "@stratum/shared";
import { meta, type Settings } from "../game/meta";
import { h, clear, money } from "./dom";
import { isMobileDevice } from "../engine/device";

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

export function settingsPanel(onChange: (s: Settings) => void): HTMLElement {
  const s = meta.data.settings;
  const commit = () => { meta.save(); onChange(s); };
  const slider = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt: (v: number) => string) => {
    const val = h("span", { class: "sval" }, fmt(get()));
    const inp = h("input", { type: "range", min: String(min), max: String(max), step: String(step), value: String(get()) });
    inp.addEventListener("input", () => { set(Number(inp.value)); val.textContent = fmt(get()); commit(); });
    return h("label", { class: "srow" }, h("span", { class: "sl" }, label), inp, val);
  };
  const toggle = (label: string, desc: string, get: () => boolean, set: (v: boolean) => void) => {
    const b = h("button", { class: `toggle${get() ? " on" : ""}`, type: "button", role: "switch" }, get() ? "ON" : "OFF");
    b.addEventListener("click", () => { set(!get()); b.classList.toggle("on", get()); b.textContent = get() ? "ON" : "OFF"; commit(); });
    return h("div", { class: "srow" }, h("span", { class: "sl" }, label, h("small", null, desc)), b);
  };
  return h("div", { class: "settings" },
    slider("Mouse sensitivity", 0.2, 3, 0.05, () => s.sensitivity, (v) => (s.sensitivity = v), (v) => v.toFixed(2) + "x"),
    isMobileDevice ? slider("Touch look sensitivity", 0.3, 3, 0.05, () => s.touchSensitivity, (v) => (s.touchSensitivity = v), (v) => v.toFixed(2) + "x") : null,
    slider("Master volume", 0, 1, 0.01, () => s.volume, (v) => (s.volume = v), (v) => Math.round(v * 100) + "%"),
    slider("Music volume", 0, 1, 0.01, () => s.musicVolume, (v) => (s.musicVolume = v), (v) => Math.round(v * 100) + "%"),
    slider("SFX volume", 0, 1, 0.01, () => s.sfxVolume, (v) => (s.sfxVolume = v), (v) => Math.round(v * 100) + "%"),
    toggle("Mute all audio", "Also toggled with the M key", () => s.muted, (v) => (s.muted = v)),
    slider("Render scale (low-res)", 0.28, 0.6, 0.02, () => s.resScale, (v) => (s.resScale = v), (v) => Math.round(v * 100) + "% " + (v < 0.34 ? "chunky" : v < 0.46 ? "classic" : "crisp")),
    toggle("Vertex jitter", "PS1-style wobbling geometry", () => s.jitter, (v) => (s.jitter = v)),
    toggle("Hallucination subtitles", "Caption phantom sounds", () => s.subtitles, (v) => (s.subtitles = v)),
    toggle("Show ping / FPS", "Network and frame stats", () => s.showStats, (v) => (s.showStats = v)),
  );
}

export function helpPanel(): HTMLElement {
  const rows: Array<[string, string, string]> = [
    ["Move / Sprint", "W A S D + Shift", "Left stick (push to rim to sprint)"],
    ["Look", "Mouse (click to lock)", "Drag right side of screen"],
    ["Primary: swing / fire", "Left mouse", "Big button"],
    ["Reality Check (hold)", "Right mouse", "Eye button"],
    ["Interact / loot / revive", "E", "Hand button (appears when needed)"],
    ["Headlamp", "F", "Bulb button"],
    ["Crouch (stealth)", "C or Ctrl", "Crouch button"],
    ["Hotbar", "1-4 / scroll", "Tap slot (tap again to use)"],
    ["Use item (flare, pills, kit)", "Q", "Tap selected slot"],
    ["Ping a location", "V", "-"],
    ["Elevator: Bank / Push / Extract", "B / N / X", "Tap buttons"],
  ];
  return h("div", { class: "help" },
    h("table", null, h("thead", null, h("tr", null, h("th", null, "Action"), h("th", null, "Desktop"), h("th", null, "Touch"))),
      h("tbody", null, ...rows.map((r) => h("tr", null, h("td", null, r[0]), h("td", { class: "kbd" }, r[1]), h("td", null, r[2]))))),
    h("div", { class: "rules" },
      h("p", null, h("b", null, "Lucidity. "), "Darkness, staring at things that should not be there, and loud guns drain it. Stand in flare light or the Freight Elevator to recover. Rx Pills restore it."),
      h("p", null, h("b", null, "Reality Check. "), "Hold it on something suspicious. If a teammate with a clear mind checks the same spot, the hallucination shatters. A shaken teammate can make it spread."),
      h("p", null, h("b", null, "Loot. "), "Fill your pack, then reach a Freight Elevator on even floors. Bank sends loot up safely, Push descends for a better multiplier, Extract ends the run. If the squad wipes only banked loot comes home."),
      h("p", null, h("b", null, "The Foreman. "), "When the structure gives out, he comes. He cannot be killed. Run for the lift.")),
  );
}

export interface ElevatorData { open: boolean; floor: number; banked: number; carried: number; multiplier: number }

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
        btn("push", "N", "PUSH DEEPER", `Descend to floor ${d.floor + 1} keeping everything. Next lift pays x${nm.toFixed(1)}.`, "Unbanked loot is lost if you die. Enemies grow worse.", "push"),
        btn("extract", "X", "EXTRACT", `End the run and go home with ${money(extractNow)}.`, "Safe. Your squad is left behind unless they extract too.", "extract")));
  }
}

export interface RunEnd { reason: "extract" | "wipe"; floor: number; earned: number; banked: number; carried: number; stash: number }

/** Run-end summary. */
export class RunEndPanel {
  readonly el = h("div", { class: "runend hidden" });
  onLobby: () => void = () => {};
  onLeave: () => void = () => {};
  private raf = 0;
  show(r: RunEnd, canLobby: boolean) {
    cancelAnimationFrame(this.raf);
    clear(this.el);
    const ok = r.reason === "extract";
    const earned = h("b", { class: "big" }, money(0));
    const stash = h("b", null, money(r.stash - r.earned));
    this.el.append(h("div", { class: `px runbox ${ok ? "good" : "bad"}` },
      h("div", { class: "rtitle" }, ok ? "EXTRACTED" : "SQUAD LOST"),
      h("div", { class: "rsub" }, ok ? "The lift groans upward. Daylight, finally." : "The mine keeps what you carried. Only banked loot comes home."),
      h("div", { class: "rgrid" },
        h("div", null, h("span", { class: "k" }, "DEEPEST FLOOR"), h("b", null, String(r.floor))),
        h("div", null, h("span", { class: "k" }, "BANKED"), h("b", { class: "banked" }, money(r.banked))),
        h("div", null, h("span", { class: "k" }, ok ? "CARRIED OUT" : "LOST CARRYING"), h("b", { class: ok ? "carried" : "lost" }, money(r.carried)))),
      h("div", { class: "rearn" }, h("span", { class: "k" }, "EARNED"), earned),
      h("div", { class: "rstash" }, h("span", { class: "k" }, "STASH"), stash),
      h("div", { class: "rbtns" },
        canLobby ? h("button", { class: "btn primary", type: "button", id: "back-lobby", on: { click: () => this.onLobby() } }, "Back to Squad") : null,
        h("button", { class: "btn", type: "button", id: "leave-hub", on: { click: () => this.onLeave() } }, "Surface Hub (Shop)"))));
    this.el.classList.remove("hidden");
    const t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 1400), e = 1 - (1 - k) ** 3;
      earned.textContent = money(r.earned * e); stash.textContent = money(r.stash - r.earned + r.earned * e);
      if (k < 1) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
  hide() { cancelAnimationFrame(this.raf); this.el.classList.add("hidden"); }
  get visible() { return !this.el.classList.contains("hidden"); }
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
