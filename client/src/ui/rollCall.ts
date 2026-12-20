/**
 * SOUL B3: Pre-lift Roll Call overlay.
 * Uses injected CSS (no .css import) so Node/tsx unit tests can import this module cleanly.
 */

import { formatRollCallCount, type RollCallState } from "../../../shared/rollCall";

let cssInjected = false;

export const ROLL_CALL_CSS = `
.sz-rollcall {
  position: fixed;
  left: 50%;
  top: 18%;
  transform: translateX(-50%);
  z-index: 48;
  min-width: 240px;
  max-width: min(92vw, 420px);
  padding: 12px 16px;
  border-radius: 6px;
  background: rgba(18, 16, 13, 0.92);
  border: 1px solid rgba(196, 158, 86, 0.55);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
  color: #f0e6d2;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  text-align: center;
  pointer-events: none;
}
.sz-rollcall.sz-rc-mismatch {
  border-color: rgba(212, 114, 72, 0.85);
}
.sz-rollcall-title {
  font-size: 13px;
  letter-spacing: 0.04em;
  margin-bottom: 8px;
}
.sz-rollcall-pips {
  display: flex;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}
.sz-rc-pip {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  background: #e5b85c;
  box-shadow: 0 0 8px rgba(229, 184, 92, 0.7);
  border: 1px solid rgba(255, 240, 200, 0.65);
}
.sz-rc-pip.sz-rc-phantom {
  background: #d96f43;
  box-shadow: 0 0 10px rgba(217, 111, 67, 0.8);
}
.sz-rc-pip.sz-rc-revealed {
  background: transparent;
  border: 1px dashed rgba(240, 230, 210, 0.45);
  box-shadow: none;
  opacity: 0.55;
}
.sz-rollcall-sub {
  margin-top: 8px;
  font-size: 11px;
  color: rgba(240, 230, 210, 0.72);
}
@media (prefers-reduced-motion: no-preference) {
  .sz-rollcall.sz-rc-mismatch .sz-rc-pip.sz-rc-phantom:not(.sz-rc-revealed) {
    animation: szRcPulse 1.4s ease-in-out infinite;
  }
}
@keyframes szRcPulse {
  0%, 100% { opacity: 0.95; }
  50% { opacity: 0.45; }
}
`;

export function ensureRollCallCss(doc: Document = document): void {
  if (cssInjected || typeof doc === "undefined") return;
  if (doc.getElementById("sz-rollcall-css")) {
    cssInjected = true;
    return;
  }
  const style = doc.createElement("style");
  style.id = "sz-rollcall-css";
  style.textContent = ROLL_CALL_CSS;
  doc.head.appendChild(style);
  cssInjected = true;
}

export function renderRollCallMarkup(state: RollCallState): {
  headline: string;
  subtitle: string;
  mismatch: boolean;
  pipStates: Array<{ id: string; cls: string; label: string }>;
} {
  const mismatch = !state.resolved && state.countedCount !== state.expectedCount;
  const headline = formatRollCallCount(state.expectedCount, state.countedCount);
  const subtitle = mismatch
    ? "Check or clasp to verify the extra helmet."
    : state.phantomPipId && state.resolved
      ? "Extra helmet cleared. Lift ready."
      : "The lift hums warm. Everyone is here.";
  const pipStates = state.pips.map((p) => {
    const cls = p.revealed
      ? "sz-rc-pip sz-rc-revealed"
      : p.isPhantom && mismatch
        ? "sz-rc-pip sz-rc-phantom"
        : "sz-rc-pip";
    return { id: p.id, cls, label: p.label };
  });
  return { headline, subtitle, mismatch, pipStates };
}

export function rollCallOverlay(state: RollCallState): HTMLElement {
  ensureRollCallCss();
  const model = renderRollCallMarkup(state);
  const root = document.createElement("div");
  root.className = model.mismatch ? "sz-rollcall sz-rc-mismatch" : "sz-rollcall";
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");

  const title = document.createElement("div");
  title.className = "sz-rollcall-title";
  title.textContent = model.headline;
  root.appendChild(title);

  const pips = document.createElement("div");
  pips.className = "sz-rollcall-pips";
  for (const pip of model.pipStates) {
    const dot = document.createElement("span");
    dot.className = pip.cls;
    dot.title = pip.label;
    dot.setAttribute("aria-label", pip.label);
    pips.appendChild(dot);
  }
  root.appendChild(pips);

  const sub = document.createElement("div");
  sub.className = "sz-rollcall-sub";
  sub.textContent = model.subtitle;
  root.appendChild(sub);

  return root;
}
