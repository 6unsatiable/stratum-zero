/**
 * C1: Compact HUD Quota / Goal chip (`QUOTA $45/$60` -> `QUOTA MET +$20`).
 * Uses injected CSS (no .css import) so Node/tsx tests run cleanly.
 */

import { quotaProgress, type FloorQuota } from "../../../shared/floorQuota";

let cssInjected = false;

export const QUOTA_CHIP_CSS = `
.sz-quota-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: 4px;
  background: rgba(16, 14, 11, 0.82);
  border: 1px solid rgba(196, 158, 86, 0.45);
  color: #efe3c8;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  letter-spacing: 0.05em;
  pointer-events: none;
}
.sz-quota-chip.sz-quota-met {
  border-color: rgba(124, 198, 128, 0.78);
  color: #ccefd0;
}
.sz-quota-bar {
  width: 38px;
  height: 4px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.14);
  overflow: hidden;
}
.sz-quota-fill {
  height: 100%;
  background: #e2b458;
}
.sz-quota-chip.sz-quota-met .sz-quota-fill {
  background: #7cc680;
}
`;

export function ensureQuotaChipCss(doc: Document = document): void {
  if (cssInjected || typeof doc === "undefined") return;
  if (doc.getElementById("sz-quota-chip-css")) {
    cssInjected = true;
    return;
  }
  const style = doc.createElement("style");
  style.id = "sz-quota-chip-css";
  style.textContent = QUOTA_CHIP_CSS;
  doc.head.appendChild(style);
  cssInjected = true;
}

export function renderQuotaChipModel(currentValue: number, quota: FloorQuota): {
  label: string;
  pct: number;
  met: boolean;
} {
  const prog = quotaProgress(currentValue, quota);
  return {
    label: prog.met
      ? `QUOTA MET +$${prog.bonusCash}`
      : `QUOTA $${prog.current}/$${prog.target}`,
    pct: prog.pct,
    met: prog.met,
  };
}

export function quotaChipElement(currentValue: number, quota: FloorQuota): HTMLElement {
  ensureQuotaChipCss();
  const model = renderQuotaChipModel(currentValue, quota);
  const el = document.createElement("div");
  el.className = model.met ? "sz-quota-chip sz-quota-met" : "sz-quota-chip";
  el.setAttribute("role", "status");
  el.setAttribute("aria-live", "polite");

  const text = document.createElement("span");
  text.textContent = model.label;
  el.appendChild(text);

  const bar = document.createElement("span");
  bar.className = "sz-quota-bar";
  const fill = document.createElement("span");
  fill.className = "sz-quota-fill";
  fill.style.width = `${model.pct}%`;
  bar.appendChild(fill);
  el.appendChild(bar);

  return el;
}
