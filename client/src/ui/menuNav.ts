import type { MenuPad } from "../game/gamepad";

/**
 * Keyboard + gamepad navigation for every DOM menu: arrow keys / d-pad move focus spatially between visible buttons,
 * Enter / A activates, Esc / B closes or goes back. Sliders step with left/right. Gameplay input is never touched:
 * `active()` must return false while the player is actually controlling a miner.
 */
const FOCUSABLE = "button:not(:disabled), summary, input:not([type=hidden]):not(:disabled), select:not(:disabled), [tabindex='0']";
/** top-most layer wins; the first selector whose element is visible owns the focus */
const LAYERS = [".sz-confirm:not(.hidden)", ".rt-overlay", ".modal:not(.hidden)", ".auth:not(.hidden)", ".cards:not(.hidden)", ".trade:not(.hidden)", ".invp:not(.hidden)", ".elev:not(.hidden)", ".recap:not(.hidden)", ".runend:not(.hidden)", ".pause:not(.hidden)", ".warn-screen:not(.hidden)", ".netscreen:not(.hidden)", ".title:not(.hidden)", ".hub:not(.hidden)"];

const PAD_FOCUS_CSS = `
#ui button:focus-visible, #ui input:focus-visible, #ui select:focus-visible, #ui [tabindex='0']:focus-visible {
  outline: 2px solid #f4c66a !important;
  outline-offset: 2px !important;
  box-shadow: 0 0 0 3px rgba(244, 198, 106, 0.28) !important;
}
`;

function ensurePadFocusCss() {
  if (typeof document === "undefined" || document.getElementById("sz-pad-focus-css")) return;
  const st = document.createElement("style");
  st.id = "sz-pad-focus-css";
  st.textContent = PAD_FOCUS_CSS;
  document.head.appendChild(st);
}

export class MenuNav {
  constructor(private active: () => boolean, private onBack: () => boolean) {
    ensurePadFocusCss();
    window.addEventListener("keydown", (e) => this.key(e), true);
  }

  layer(): HTMLElement | null {
    const urv = document.querySelector<HTMLElement>(".urv");
    if (urv && urv.getClientRects().length) return urv;
    const ending = document.getElementById("ending");
    if (ending && ending.getClientRects().length) return ending;
    const chalk = document.querySelector<HTMLElement>(".chalk-wheel.open");
    if (chalk && chalk.getClientRects().length) return chalk;
    for (const sel of LAYERS) { const el = document.querySelector<HTMLElement>(`#ui ${sel}`); if (el && el.getClientRects().length) return el; }
    return null;
  }
  private items(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
  }

  private key(e: KeyboardEvent) {
    if (!this.active()) return;
    const t = e.target as HTMLElement | null;
    const typing = !!t && (t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && !/range|checkbox|button/.test((t as HTMLInputElement).type)));
    const dir = e.code === "ArrowUp" ? "up" : e.code === "ArrowDown" ? "down" : e.code === "ArrowLeft" ? "left" : e.code === "ArrowRight" ? "right" : null;
    if (!dir || typing || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement | null)?.dataset?.capture) return; // key-rebinding capture
    if (this.move(dir)) e.preventDefault();
    // an open panel owns the arrows even at its edge, where focus has nowhere to go; otherwise they walk the miner
    if (this.layer()) e.stopImmediatePropagation();
  }

  /** Move focus (or nudge a slider). Returns true if handled. */
  move(dir: "up" | "down" | "left" | "right"): boolean {
    const root = this.layer(); if (!root) return false;
    const cur = document.activeElement as HTMLElement | null;
    if (cur && root.contains(cur) && cur instanceof HTMLInputElement && cur.type === "range" && (dir === "left" || dir === "right")) {
      const step = Number(cur.step) || 1; cur.value = String(Number(cur.value) + (dir === "right" ? step : -step));
      cur.dispatchEvent(new Event("input", { bubbles: true })); return true;
    }
    const list = this.items(root);
    if (!list.length) return false;
    if (!cur || !root.contains(cur) || !list.includes(cur)) { list[0]!.focus(); return true; }
    const r0 = cur.getBoundingClientRect(); const cx = r0.left + r0.width / 2, cy = r0.top + r0.height / 2;
    const vx = dir === "left" ? -1 : dir === "right" ? 1 : 0, vy = dir === "up" ? -1 : dir === "down" ? 1 : 0;
    let best: HTMLElement | null = null, bs = Infinity;
    for (const el of list) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect(); const dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
      const along = dx * vx + dy * vy; if (along <= 1) continue;
      const across = Math.abs(dx * vy) + Math.abs(dy * vx);
      const s = along + across * 2.2;
      if (s < bs) { bs = s; best = el; }
    }
    if (!best) { // wrap vertically through the list so a lone column is still reachable
      if (dir === "down" || dir === "up") { const i = list.indexOf(cur); best = list[(i + (dir === "down" ? 1 : -1) + list.length) % list.length] ?? null; }
    }
    if (best) { best.focus(); best.scrollIntoView?.({ block: "nearest" }); return true; }
    return false;
  }

  /** Gamepad frame from game loop */
  pad(p: MenuPad) {
    if (!this.active()) return;
    if (p.up) this.move("up"); if (p.down) this.move("down"); if (p.left) this.move("left"); if (p.right) this.move("right");
    const root = this.layer();
    if (root && (p.tabPrev || p.tabNext)) {
      const tabs = [...root.querySelectorAll<HTMLElement>("[role='tab'], .tab")].filter((el) => el.getClientRects().length > 0);
      if (tabs.length > 1) {
        const curIdx = tabs.findIndex((t) => t.classList.contains("on") || t.getAttribute("aria-selected") === "true" || t === document.activeElement);
        const nextIdx = ((curIdx < 0 ? 0 : curIdx) + (p.tabNext ? 1 : -1) + tabs.length) % tabs.length;
        const next = tabs[nextIdx];
        if (next) {
          next.focus({ preventScroll: true });
          next.click();
          if (!next.isConnected) {
            const live = [...root.querySelectorAll<HTMLElement>("[role='tab'], .tab")].filter((el) => el.getClientRects().length > 0);
            (live[nextIdx] ?? live.find((t) => t.classList.contains("on") || t.getAttribute("aria-selected") === "true"))?.focus({ preventScroll: true });
          }
        }
      }
    }
    if (root && (p.scrollUp || p.scrollDown)) {
      const scroller = root.querySelector<HTMLElement>(".trade-list, .modal-body, .rt-list, .invb, .rbody") ?? root;
      scroller.scrollBy?.({ top: p.scrollDown ? 42 : -42, behavior: "auto" });
    }
    if (p.accept) {
      const cur = document.activeElement as HTMLElement | null;
      if (cur && root?.contains(cur) && cur !== document.body) cur.click(); else if (root) this.items(root)[0]?.focus();
    }
    if (p.back) this.onBack();
  }

  /** Make sure something sensible has focus (so Enter/A works right after a screen opens). */
  focusFirst() {
    const root = this.layer(); if (!root) return;
    const cur = document.activeElement as HTMLElement | null;
    if (cur && root.contains(cur)) return;
    const list = this.items(root);
    const pref = list.find((el) => el.hasAttribute("data-autofocus")) ?? list[0];
    pref?.focus({ preventScroll: true });
  }
}
