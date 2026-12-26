import { RECONNECT_GRACE_MS } from "@stratum/shared";
import type { NetStatus } from "../net/wsClient";
import type { UnlockNotice } from "../game/journal";
import { h, clear } from "./dom";

/** Connection quality bars (top-right). Four bars: rtt thresholds, plus "stale" when snapshots stop arriving. */
export class NetIndicator {
  readonly el = h("div", { class: "netq hidden", role: "img", "aria-label": "Connection quality" });
  private bars = [h("i"), h("i"), h("i"), h("i")];
  private label = h("span", { class: "nl" });
  private key = "";
  constructor() { this.el.append(...this.bars, this.label); }
  /** @param staleMs time since the last snapshot (0 when none expected) */
  update(rtt: number, status: NetStatus, staleMs: number, show: boolean) {
    this.el.classList.toggle("hidden", !show || (status === "open" && rtt < 130 && staleMs <= 900)); // a good connection needs no icon
    if (!show) return;
    let level = status !== "open" ? 0 : rtt < 70 ? 4 : rtt < 130 ? 3 : rtt < 220 ? 2 : 1;
    if (status === "open" && staleMs > 1200) level = Math.min(level, 1);
    const k = `${level}|${status}|${Math.round(rtt / 5)}`;
    if (k === this.key) return; this.key = k;
    this.bars.forEach((b, i) => b.classList.toggle("on", i < level));
    this.el.dataset.q = String(level);
    this.el.title = status !== "open" ? "Disconnected" : `${rtt} ms`;
    this.label.textContent = status !== "open" ? "OFFLINE" : level <= 1 ? "POOR" : rtt >= 130 ? `${rtt}ms` : "";
  }
}

/** Full-screen "your connection dropped" overlay with the reconnect countdown (the server holds your slot for 30 s). */
export class ReconnectScreen {
  readonly el = h("div", { class: "netscreen hidden", id: "reconnect-screen", role: "alertdialog", "aria-modal": "true", "aria-label": "Connection lost" });
  private title = h("div", { class: "rtitle" }, "CONNECTION LOST");
  private sub = h("div", { class: "rsub" });
  private bar = h("i");
  onLeave: () => void = () => {};
  private since = 0; private timer = 0;
  constructor() {
    this.el.append(h("div", { class: "px netbox" }, h("div", { class: "spin big" }), this.title, this.sub, h("div", { class: "lc-bar" }, this.bar),
      h("button", { class: "btn ghost", type: "button", id: "reconnect-leave", on: { click: () => this.onLeave() } }, "Give up and leave")));
  }
  get visible() { return !this.el.classList.contains("hidden"); }
  show() {
    if (this.visible) return;
    this.since = performance.now(); this.el.classList.remove("hidden"); this.tick();
    this.timer = window.setInterval(() => this.tick(), 250);
  }
  hide() { this.el.classList.add("hidden"); clearInterval(this.timer); }
  private tick() {
    const left = Math.max(0, RECONNECT_GRACE_MS - (performance.now() - this.since));
    this.sub.textContent = `Trying to find your squad again. Your place is held for ${Math.ceil(left / 1000)}s.`;
    this.bar.style.width = `${Math.round((left / RECONNECT_GRACE_MS) * 100)}%`;
  }
}

/** Terminal connection screen: banned / kicked / room closed / generic failure. */
export class EndScreen {
  readonly el = h("div", { class: "netscreen hidden", id: "end-screen", role: "alertdialog", "aria-modal": "true", "aria-label": "Connection ended" });
  onBack: () => void = () => {};
  onRetry: (() => void) | null = null;
  show(kind: "ban" | "lost", reason: string, canRetry: boolean) {
    clear(this.el);
    const ban = kind === "ban";
    this.el.setAttribute("aria-label", ban ? "Removed from the mine" : "Connection lost");
    this.el.append(h("div", { class: `px netbox ${ban ? "ban" : ""}` },
      h("div", { class: "rtitle" }, ban ? "REMOVED FROM THE MINE" : "CONNECTION LOST"),
      h("div", { class: "rsub" }, ban ? "The Foreman's office has revoked your pass for this room." : "The shaft above you has closed."),
      h("p", { class: "reason" }, reason || (ban ? "No reason given." : "The server did not say why.")),
      h("div", { class: "rbtns" },
        canRetry && !ban ? h("button", { class: "btn primary", id: "retry-btn", type: "button", "data-autofocus": "1", on: { click: () => { this.hide(); this.onRetry?.(); } } }, "Try again") : null,
        h("button", { class: `btn${canRetry && !ban ? "" : " primary"}`, id: "end-back", type: "button", ...(canRetry && !ban ? {} : { "data-autofocus": "1" }), on: { click: () => { this.hide(); this.onBack(); } } }, "Back to menu"))));
    this.el.classList.remove("hidden");
    requestAnimationFrame(() => { if (this.visible) (this.el.querySelector("[data-autofocus]") as HTMLElement | null)?.focus(); });
  }
  hide() { this.el.classList.add("hidden"); }
  get visible() { return !this.el.classList.contains("hidden"); }
}

/** Promise-based confirm dialog (abandon run, etc.). */
export class Confirm {
  readonly el = h("div", { class: "sz-confirm hidden" });
  private res: ((v: boolean) => void) | null = null;
  private prevFocus: HTMLElement | null = null;
  constructor() {
    this.el.addEventListener("pointerdown", (e) => { if (e.target === this.el) this.dismiss(); });
    window.addEventListener("keydown", (e) => { if (e.code === "Escape" && this.visible) { this.dismiss(); e.stopPropagation(); } }, true);
  }
  get visible() { return !this.el.classList.contains("hidden"); }
  private finish(v: boolean) {
    this.el.classList.add("hidden");
    const ret = this.prevFocus;
    this.prevFocus = null;
    if (ret && ret.isConnected) ret.focus();
    const r = this.res; this.res = null; r?.(v);
  }
  ask(title: string, body: string, ok = "Confirm", cancel = "Stay"): Promise<boolean> {
    if (!this.visible) this.prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prev = this.res; this.res = null; prev?.(false);
    clear(this.el);
    this.el.append(h("div", { class: "px confirmbox", role: "alertdialog", "aria-modal": "true", "aria-label": title },
      h("button", { class: "xclose", type: "button", id: "confirm-close", "aria-label": "Close", on: { click: () => this.finish(false) } }, "×"),
      h("div", { class: "rtitle small" }, title), h("p", null, body),
      h("div", { class: "rbtns" }, h("button", { class: "btn primary", id: "confirm-cancel", type: "button", "data-autofocus": "1", on: { click: () => this.finish(false) } }, cancel), h("button", { class: "btn", id: "confirm-ok", type: "button", on: { click: () => this.finish(true) } }, ok))));
    this.el.classList.remove("hidden");
    requestAnimationFrame(() => { if (this.visible) (this.el.querySelector("#confirm-cancel") as HTMLElement | null)?.focus(); });
    return new Promise((r) => { this.res = r; });
  }
  dismiss() { if (this.visible) this.finish(false); }
}

/** Stacked unlock toasts: new creature met, mine log recovered, achievement earned. */
export class UnlockToasts {
  readonly el = h("div", { class: "unlocks" });
  /** true = something else owns the centre of the screen (floor card, run recap): hold toasts back until it is gone */
  hold: () => boolean = () => false;
  /** true = the run recap / end screen is up and lists these anyway: drop queued toasts */
  drop: () => boolean = () => false;
  private holdUntil = 0;
  private queue: UnlockNotice[] = [];
  holdFor(ms: number) { this.holdUntil = performance.now() + ms; }
  private timer = 0;
  /** Phones: one toast at a time and a short queue, so stacked "mark earned" cards never bury the break / interact hint or the HUD. */
  private get phone() { return document.body.classList.contains("mobile"); }
  show(n: UnlockNotice) {
    this.queue.push(n);
    if (this.phone && this.queue.length > 3) { // a burst of marks: keep the first two, fold the rest into one summary card
      const rest = this.queue.splice(2);
      this.queue.push({ kind: "achievement", id: "more", name: `+${rest.length} more`, desc: "See them in the Journal" } as UnlockNotice);
    }
    if (!this.timer) this.pump();
  }
  private pump = () => {
    this.timer = 0;
    if (this.drop()) this.queue.length = 0;
    if (!this.queue.length) return;
    if (performance.now() < this.holdUntil || this.hold() || document.body.classList.contains("panel-open") || document.body.classList.contains("inv-open")) { this.timer = window.setTimeout(this.pump, 400); return; }
    if (this.phone && this.el.children.length > 0) { this.timer = window.setTimeout(this.pump, 400); return; } // wait for the visible one to leave
    this.add(this.queue.shift()!);
    if (this.queue.length) this.timer = window.setTimeout(this.pump, 700);
  };
  private add(n: UnlockNotice) {
    const [k, t, s] = n.kind === "achievement" ? ["MARK EARNED", n.name, n.desc] : n.kind === "beast" ? ["NEW JOURNAL ENTRY", n.name, "Added to the Bestiary"] : ["MINE LOG RECOVERED", n.title, "Added to your Mine Logs"];
    const d = h("div", { class: `unlock ${n.kind}` }, h("span", { class: "k" }, k), h("b", null, t), s ? h("small", null, s) : null);
    this.el.append(d);
    while (this.el.children.length > (this.phone ? 1 : 3)) this.el.firstChild?.remove();
    const hold = this.phone ? 2800 : 4200;
    setTimeout(() => d.classList.add("out"), hold); setTimeout(() => d.remove(), hold + 700);
  }
}
