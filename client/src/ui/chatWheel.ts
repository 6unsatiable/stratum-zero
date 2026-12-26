import { PHRASES, type Phrase } from "../game/chat";
import { h, clear } from "./dom";

/** Radial quick-chat wheel (hold the chat key, move the mouse / right stick, release) and a short fading chat feed. */
export class ChatWheel {
  readonly el = h("div", { class: "cwheel hidden", role: "dialog", "aria-label": "Quick chat", "aria-hidden": "true" });
  private ring = h("div", { class: "cring" });
  private label = h("button", { class: "cw-label", type: "button", "aria-label": "Close quick chat" }, "×");
  private btns: HTMLElement[] = [];
  private vx = 0; private vy = 0; private sel = -1;
  open = false;
  onPick: (p: Phrase) => void = () => {};

  constructor() {
    const n = PHRASES.length;
    PHRASES.forEach((p, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const b = h("button", { class: "cbtn", type: "button", "data-i": i, id: `chat-${p.id}`, style: { left: `${50 + Math.cos(a) * 38}%`, top: `${50 + Math.sin(a) * 38}%` } }, p.text);
      b.addEventListener("pointerenter", () => this.select(i));
      b.addEventListener("focus", () => { if (this.open) this.select(i); });
      b.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); this.select(i); this.commit(); });
      b.addEventListener("click", (e) => { e.stopPropagation(); if (!this.open) return; this.select(i); this.commit(); });
      this.btns.push(b); this.ring.append(b);
    });
    this.label.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); this.close(); });
    this.label.addEventListener("click", (e) => { e.stopPropagation(); if (this.open) this.close(); });
    this.ring.append(this.label);
    this.el.append(this.ring);
    this.el.addEventListener("pointerdown", (e) => { if (e.target === this.el) this.close(); });
    window.addEventListener("keydown", (e) => { if (e.code === "Escape" && this.open) { this.close(); e.stopPropagation(); } }, true);
  }

  show() { this.open = true; this.vx = this.vy = 0; this.select(-1); this.el.classList.remove("hidden"); this.el.setAttribute("aria-hidden", "false"); }
  close() { this.open = false; this.el.classList.add("hidden"); this.el.setAttribute("aria-hidden", "true"); this.select(-1); }
  /** release: send the highlighted phrase (if any) and close */
  commit() { const i = this.sel; this.close(); if (i >= 0) this.onPick(PHRASES[i]!); }

  /** feed raw look deltas (pointer-locked mouse / stick); picks the sector the vector points into */
  nudge(dx: number, dy: number, stick = false) {
    if (!this.open) return;
    if (stick) { this.vx = dx; this.vy = dy; } else { this.vx = Math.max(-60, Math.min(60, this.vx + dx)); this.vy = Math.max(-60, Math.min(60, this.vy + dy)); }
    const mag = Math.hypot(this.vx, this.vy), need = stick ? 0.5 : 18;
    if (mag < need) { this.select(-1); return; }
    const n = PHRASES.length;
    let a = Math.atan2(this.vy, this.vx) + Math.PI / 2; if (a < 0) a += Math.PI * 2;
    this.select(Math.round((a / (Math.PI * 2)) * n) % n);
  }
  private select(i: number) {
    this.sel = i;
    this.btns.forEach((b, k) => b.classList.toggle("on", k === i));
    this.label.textContent = i >= 0 ? PHRASES[i]!.text : "×";
  }
}

export class ChatFeed {
  readonly el = h("div", { class: "chatfeed" });
  add(who: string, text: string, self: boolean) {
    const d = h("div", { class: `cl${self ? " self" : ""}` }, h("b", null, `${who}: `), text);
    this.el.append(d);
    while (this.el.children.length > 5) this.el.firstChild?.remove();
    setTimeout(() => d.classList.add("out"), 6500); setTimeout(() => d.remove(), 7200);
  }
  clear() { clear(this.el); }
}
