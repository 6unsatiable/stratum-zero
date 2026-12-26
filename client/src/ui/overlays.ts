import { pushMultiplier } from "@stratum/shared";
import { h, clear, money } from "./dom";
import { bankDeltaCeremony, ensureBankCeremonyCss } from "./bankCeremony";

/** Generic modal (settings / help / confirm). Closes on Escape or backdrop click. */
export class Modal {
  readonly el = h("div", { class: "modal hidden", role: "dialog", "aria-modal": "true" });
  private box = h("div", { class: "modal-box px" });
  private titleEl = h("div", { class: "modal-title" });
  private bodyEl = h("div", { class: "modal-body" });
  private prevFocus: HTMLElement | null = null;
  onClose: (() => void) | null = null;
  constructor() {
    const close = h("button", { class: "btn small modal-close", type: "button", "aria-label": "Close", on: { click: () => this.close() } }, "× Close");
    this.box.append(h("div", { class: "modal-head" }, this.titleEl, close), this.bodyEl);
    this.el.append(this.box);
    this.el.addEventListener("pointerdown", (e) => { if (e.target === this.el) this.close(); });
    window.addEventListener("keydown", (e) => { if (e.code === "Escape" && this.isOpen) { this.close(); e.stopPropagation(); } }, true);
  }
  get isOpen() { return !this.el.classList.contains("hidden"); }
  open(title: string, content: HTMLElement) {
    if (!this.isOpen) this.prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.el.setAttribute("aria-label", title);
    this.titleEl.textContent = title;
    clear(this.bodyEl);
    this.bodyEl.append(content);
    this.el.classList.remove("hidden");
  }
  close() {
    if (!this.isOpen) return;
    this.el.classList.add("hidden");
    clear(this.bodyEl);
    const ret = this.prevFocus;
    this.prevFocus = null;
    if (ret && ret.isConnected) ret.focus();
    this.onClose?.();
  }
}

import { formatRollCallCount } from "@stratum/shared";

/** What a squad-dragging descent is waiting on (server `leave_pending`). */
export interface LeavePending {
  kind: "push" | "extract" | "descend";
  by: string;
  byId: string;
  away: string[];
  until: number;
  rollCall?: { expected: number; counted: number; hasPhantom: boolean };
}
const LEAVE_VERB = { push: "PUSH DEEPER", extract: "EXTRACT", descend: "DESCEND" } as const;

/** Warning shown to the whole squad while one miner has armed PUSH / EXTRACT / the lift: who, what, who is left behind, how to confirm. */
export class LeaveWarn {
  readonly el = h("div", { class: "leavewarn hidden", role: "alert" });
  private cur: LeavePending | null = null;
  private barEl: HTMLElement | null = null;
  set(p: LeavePending | null, selfId: string) {
    this.cur = p;
    if (!p) { this.barEl = null; this.el.classList.add("hidden"); this.el.textContent = ""; return; }
    const mine = p.byId === selfId, verb = LEAVE_VERB[p.kind];
    const away = p.away.length ? `Not aboard: ${p.away.join(", ")}. They are dragged along.` : "Everyone is aboard.";
    const how = mine ? `Press ${p.kind === "descend" ? "USE" : p.kind === "push" ? "PUSH" : "EXTRACT"} again to confirm.` : "Another press from the lift confirms it.";
    clear(this.el);
    const kids: HTMLElement[] = [h("b", null, mine ? `${verb}? THIS TAKES THE WHOLE SQUAD` : `${p.by} WANTS TO ${verb}`)];
    if (p.rollCall) {
      kids.push(h("span", { class: p.rollCall.hasPhantom ? "lw-rollcall lw-rc-mismatch" : "lw-rollcall" }, formatRollCallCount(p.rollCall.expected, p.rollCall.counted)));
    }
    this.barEl = h("i", { class: "lw-bar" });
    kids.push(h("span", null, away), h("span", { class: "lw-how" }, how), this.barEl);
    this.el.append(...kids);
    this.el.classList.remove("hidden");
    this.tick();
  }
  /** per-frame: drains the countdown bar */
  tick() {
    const p = this.cur;
    if (!p) return;
    const left = p.until - performance.now();
    if (left <= 0) { this.set(null, ""); return; }
    this.barEl?.style.setProperty("--p", String(Math.max(0, Math.min(1, left / 6000))));
  }
  get pending() { return this.cur; }
  /** A room pause froze the world for `ms`: the warning's own deadline is game time, so push it back. */
  shift(ms: number) { if (this.cur) this.cur.until += ms; }
}

export interface ElevatorData { open: boolean; floor: number; banked: number; carried: number; multiplier: number; /** the choice a squad-mate has armed (second press confirms) */ armed?: "push" | "extract"; /** campaign bottom: nothing deeper to push to */ final?: boolean }

/** Freight Elevator Bank / Push / Extract panel. */
export class ElevatorPanel {
  readonly el = h("div", { class: "elev hidden", role: "dialog", "aria-modal": "true", "aria-label": "Freight Elevator" });
  onChoice: (c: "bank" | "push" | "extract") => void = () => {};
  private key = "";
  private prevBanked: number | null = null;
  private rollRaf = 0;
  private ceremonyUntil = 0;
  private lastDelta = 0;
  constructor() {
    // Holding Enter/Space on Bank moves focus to Push Deeper/Extract when Bank disables: ignore key repeat so it cannot auto-trigger them.
    this.el.addEventListener("keydown", (e) => {
      if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
    });
  }
  update(d: ElevatorData | null) {
    if (!d || !d.open) {
      this.el.classList.add("hidden"); this.key = ""; this.prevBanked = null;
      if (this.rollRaf) { cancelAnimationFrame(this.rollRaf); this.rollRaf = 0; }
      return;
    }
    ensureBankCeremonyCss();
    const delta = bankDeltaCeremony(this.prevBanked, d.banked);
    const fromBanked = this.prevBanked ?? d.banked;
    this.prevBanked = d.banked;
    if (delta > 0) { this.lastDelta = delta; this.ceremonyUntil = performance.now() + 1500; }
    const k = JSON.stringify(d);
    this.el.classList.remove("hidden");
    if (k === this.key) return;
    this.key = k;
    const m = d.multiplier, nm = pushMultiplier(d.floor + 2);
    const bankNow = Math.round(d.carried * m), extractNow = d.banked + bankNow;
    const justBanked = performance.now() < this.ceremonyUntil && this.lastDelta > 0;
    const btn = (cls: string, key: string, title: string, sub: string, risk: string, choice: "bank" | "push" | "extract", disabled = false) =>
      h("button", { class: `ebtn ${cls}${d.armed === choice ? " armed" : ""}${cls === "bank" && justBanked ? " just-banked" : ""}`, type: "button", "data-choice": choice, disabled, on: { click: () => this.onChoice(choice) } },
        h("span", { class: "ek" }, key), h("span", { class: "et" }, h("b", null, title), h("span", { class: "es" }, sub), h("span", { class: "er" }, risk)));
    const bankedEl = h("b", { class: `banked${justBanked ? " rolling" : ""}` }, money(delta > 0 ? fromBanked : d.banked));
    const active = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const focusChoice = active && this.el.contains(active) ? active.getAttribute("data-choice") : null;
    clear(this.el);
    this.el.append(
      h("div", { class: "px elev-box" },
        h("div", { class: "elev-h" }, h("div", null, h("span", { class: "k" }, "FREIGHT ELEVATOR"), h("b", null, ` LEVEL ${d.floor}`)), h("div", { class: "mult" }, `x${m.toFixed(1)}`)),
        h("div", { class: "elev-cash" },
          h("div", null, h("span", { class: "k" }, "CARRIED"), h("b", { class: "carried" }, money(d.carried))),
          h("div", null, h("span", { class: "k" }, "BANKED"), bankedEl),
          justBanked ? h("span", { class: "bank-ceremony-badge" }, `HOIST SEALED +${money(this.lastDelta)}`) : null),
        btn("bank", "B", justBanked ? "HOIST SENT" : "BANK", d.carried > 0 ? `Send your loot up: +${money(bankNow)} (${money(d.carried)} x${m.toFixed(1)}).` : justBanked ? "Secured in the surface vault." : "Nothing to bank yet.", "Safe even if the squad wipes. Everyone in the lift banks.", "bank", d.carried <= 0),
        d.final
          ? btn("push", "N", "THE BOTTOM", "The mine ends here. There is nothing deeper to push to.", "Extract to take your haul home.", "push", true)
          : btn("push", "N", "PUSH DEEPER", `Descend to floor ${d.floor + 1} keeping everything. Next lift pays x${nm.toFixed(1)}.`, "Takes the WHOLE squad down. Unbanked loot is lost if you die.", "push"),
        btn("extract", "X", "EXTRACT", `End the run and go home with ${money(extractNow)}.`, "Safe. Ends the run for the whole squad: everyone alive is paid out.", "extract")));
    if (focusChoice) {
      const target = this.el.querySelector(`[data-choice="${focusChoice}"]`) as HTMLButtonElement | null;
      const push = this.el.querySelector('[data-choice="push"]') as HTMLButtonElement | null;
      const extract = this.el.querySelector('[data-choice="extract"]') as HTMLButtonElement | null;
      const next = target && !target.disabled ? target : push && !push.disabled ? push : extract && !extract.disabled ? extract : null;
      next?.focus();
    }
    if (delta > 0) {
      if (this.rollRaf) cancelAnimationFrame(this.rollRaf);
      const t0 = performance.now();
      const step = () => {
        const p = Math.min(1, (performance.now() - t0) / 900), e = 1 - (1 - p) ** 3;
        bankedEl.textContent = money(Math.round(fromBanked + delta * e));
        if (p < 1) this.rollRaf = requestAnimationFrame(step); else this.rollRaf = 0;
      };
      this.rollRaf = requestAnimationFrame(step);
    }
  }
}

/** Room pause state as the overlay shows it (from the server `paused` message; times are local performance.now() deadlines). */
export interface RoomPauseView { by: string; byMe: boolean; autoAt: number; left: number; countdownAt: number; solo?: boolean }

/** Pause menu (desktop: Esc; touch: pause button). Doubles as the co-op room-pause overlay: "PAUSED by NAME", auto-resume timer, Resume button, 3-2-1 countdown. */
export class PausePanel {
  readonly el = h("div", { class: "pause hidden", role: "dialog", "aria-modal": "true", "aria-label": "Paused" });
  onResume: () => void = () => {};
  onSettings: () => void = () => {};
  onHelp: () => void = () => {};
  onLeave: () => void = () => {};
  private titleEl = h("div", { class: "rtitle" }, "PAUSED");
  private subEl = h("div", { class: "rsub" }, "The mine does not pause. Your squad is still down here.");
  private timerEl = h("div", { class: "pause-timer hidden", "aria-live": "off" });
  private cdEl = h("div", { class: "pause-cd hidden", role: "status", "aria-live": "assertive" });
  private resumeBtn = h("button", { class: "btn primary", id: "resume-btn", type: "button", on: { click: () => this.onResume() } }, "Resume");
  private room: RoomPauseView | null = null;
  private lastTimerTxt = "";
  private lastCdTxt = "";
  constructor() {
    this.el.append(h("div", { class: "px pausebox" },
      h("button", { class: "xclose", type: "button", id: "pause-close", "aria-label": "Close pause menu", on: { click: () => this.onResume() } }, "×"),
      this.titleEl, this.subEl, this.timerEl,
      this.resumeBtn,
      h("button", { class: "btn", type: "button", on: { click: () => this.onHelp() } }, "Controls & Rules"),
      h("button", { class: "btn", type: "button", on: { click: () => this.onSettings() } }, "Settings"),
      h("button", { class: "btn ghost", type: "button", on: { click: () => this.onLeave() } }, "Abandon Descent")), this.cdEl);
    this.el.addEventListener("pointerdown", (e) => { if (e.target === this.el && !this.room?.countdownAt) this.onResume(); });
  }
  /** Room paused (view) or running (null). Re-renders the static text; tick() animates the timers. */
  setRoom(v: RoomPauseView | null) {
    this.room = v;
    this.el.classList.toggle("room", !!v);
    this.el.classList.toggle("cd", !!v?.countdownAt);
    this.titleEl.textContent = v && !v.solo ? `PAUSED by ${v.byMe ? "you" : v.by}` : "PAUSED";
    this.subEl.textContent = v
      ? (v.solo ? "The mine is frozen." : v.byMe ? "The whole mine is frozen for everyone. Resume when you are ready." : "The whole mine is frozen. Anyone can resume.")
      : "The mine keeps going. Your squad is still down here.";
    this.resumeBtn.textContent = v && !v.solo ? "Resume for everyone" : "Resume";
    this.timerEl.classList.toggle("hidden", !v);
    this.tick();
  }
  /** Per frame while visible: auto-resume timer + 3-2-1 countdown. */
  tick() {
    const v = this.room;
    if (!v) return;
    const now = performance.now();
    if (v.countdownAt) {
      const cd = String(Math.max(1, Math.ceil((v.countdownAt - now) / 1000)));
      if (cd !== this.lastCdTxt) { this.lastCdTxt = cd; this.cdEl.textContent = cd; }
      this.cdEl.classList.remove("hidden");
      return;
    }
    this.lastCdTxt = "";
    this.cdEl.classList.add("hidden");
    const parts: string[] = [];
    if (v.autoAt) { const s = Math.max(0, Math.ceil((v.autoAt - now) / 1000)); parts.push(`Auto-resume in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`); }
    if (v.byMe && v.autoAt) parts.push(`${v.left} pause${v.left === 1 ? "" : "s"} left this floor`);
    const txt = parts.join(" · ");
    if (txt !== this.lastTimerTxt) { this.lastTimerTxt = txt; this.timerEl.textContent = txt; }
  }
  /** A refusal reason (pause limit etc.) while no room pause is active: shown in the menu because it covers the HUD toasts. */
  note(text: string) { if (!this.room) this.subEl.textContent = text; }
  get counting() { return !!this.room?.countdownAt; }
  show(v: boolean) { this.el.classList.toggle("hidden", !v); }
  get visible() { return !this.el.classList.contains("hidden"); }
}
