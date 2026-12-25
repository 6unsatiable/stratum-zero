/**
 * S21: Quick-select Chalk Wheel UI for the 4 wall marks (Safe, Danger, Verified, Question).
 * Designed for desktop (keybind), mobile touch (44px+ buttons), and controller focus navigation.
 */
import type { ChalkKind } from "@stratum/shared";
import { h } from "./dom";

export interface ChalkOption {
  kind: ChalkKind;
  label: string;
  glyph: string;
  color: string;
  hint: string;
}

export const CHALK_OPTIONS: readonly ChalkOption[] = [
  { kind: "safe", label: "Safe", glyph: "◯✓", color: "#e8f2dc", hint: "Clear / safe route" },
  { kind: "danger", label: "Danger", glyph: "✕", color: "#f5c2b2", hint: "Hazard or hunter" },
  { kind: "verified", label: "Verified", glyph: "✓✓", color: "#c6f2d4", hint: "Checked real" },
  { kind: "question", label: "Question", glyph: "?", color: "#f4e6b8", hint: "Unchecked / listen" },
];

const CSS_ID = "sz-chalk-wheel-css";
const CSS = `
.chalk-wheel{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:52;display:none;flex-direction:column;gap:.45em;padding:.65em;background:rgba(12,10,8,.92);border:2px solid var(--amber,#e8b030);box-shadow:4px 4px 0 #000;pointer-events:auto;min-width:13.5em}
.chalk-wheel.open{display:flex}
.chalk-wheel-h{font-size:.7em;letter-spacing:.12em;color:var(--amber,#e8b030);text-align:center;text-transform:uppercase}
.chalk-grid{display:grid;grid-template-columns:1fr 1fr;gap:.4em}
.chalk-opt{min-width:5.8em;min-height:48px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.12em;padding:.35em .5em;background:#16120d;border:2px solid #3a3428;color:var(--bone,#e8dfc8);font:inherit;cursor:pointer;pointer-events:auto}
.chalk-opt:hover,.chalk-opt:focus-visible{border-color:var(--amber,#e8b030);background:#241e12;outline:2px solid var(--amber,#e8b030);outline-offset:1px}
.chalk-opt .cg{font-size:1.15em;line-height:1}
.chalk-opt .cl{font-size:.66em;letter-spacing:.06em;text-transform:uppercase}
.chalk-wheel-foot{display:flex;justify-content:center}
.chalk-close{min-width:44px;min-height:44px;padding:0 .8em;background:#1a1610;border:1px solid #4a4234;color:#cfc6a8;font:inherit;font-size:.72em;cursor:pointer;pointer-events:auto}
.chalk-close:focus-visible{outline:2px solid var(--amber,#e8b030);outline-offset:1px}`;

function ensureCss() {
  if (typeof document === "undefined" || document.getElementById(CSS_ID)) return;
  const st = document.createElement("style");
  st.id = CSS_ID;
  st.textContent = CSS;
  document.head.append(st);
}

export class ChalkWheel {
  readonly el: HTMLElement;
  private openState = false;
  private selected: ChalkKind = "safe";
  private onPick: (kind: ChalkKind) => void;
  private onClose: () => void;

  constructor(onPick: (kind: ChalkKind) => void, onClose: () => void = () => {}) {
    this.onClose = onClose;
    ensureCss();
    this.onPick = onPick;
    const buttons = CHALK_OPTIONS.map((opt) => {
      const btn = h("button", {
        class: "chalk-opt",
        type: "button",
        title: opt.hint,
        "data-chalk": opt.kind,
        on: {
          click: () => {
            this.selected = opt.kind;
            this.onPick(opt.kind);
            this.close();
          },
        },
      }, h("span", { class: "cg", style: { color: opt.color } }, opt.glyph), h("span", { class: "cl" }, opt.label));
      return btn;
    });
    const closeBtn = h("button", {
      class: "chalk-close",
      type: "button",
      "aria-label": "Close chalk wheel",
      on: { click: () => this.close() },
    }, "Cancel");
    this.el = h("div", { class: "chalk-wheel", role: "dialog", "aria-modal": "true", "aria-label": "Chalk marks" },
      h("div", { class: "chalk-wheel-h" }, "MARK WALL"),
      h("div", { class: "chalk-grid" }, ...buttons),
      h("div", { class: "chalk-wheel-foot" }, closeBtn));
  }

  get isOpen(): boolean { return this.openState; }
  get activeKind(): ChalkKind { return this.selected; }

  open() {
    this.openState = true;
    this.el.classList.add("open");
    const target = this.el.querySelector(`[data-chalk="${this.selected}"]`) as HTMLElement | null;
    target?.focus();
  }

  close() {
    if (!this.openState) return;
    this.openState = false;
    this.el.classList.remove("open");
    this.onClose();
  }

  toggle() {
    if (this.openState) this.close();
    else this.open();
  }
}
