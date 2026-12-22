/**
 * SOUL B4: Elevator / HUD Edge status readout ("You see: steady / edge").
 * Uses injected CSS (no .css import) so Node/tsx tests can import cleanly.
 */

import {
  EDGE_PANEL_COPY,
  formatSayWhatYouSee,
  type EdgeStatus,
  type SightingRecord,
} from "../../../shared/edge";

let cssInjected = false;

export const EDGE_PANEL_CSS = `
.sz-edge-panel {
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 10px;
  border-radius: 5px;
  background: rgba(16, 15, 13, 0.88);
  border: 1px solid rgba(180, 165, 132, 0.4);
  color: #ece4d3;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 1.3;
  pointer-events: none;
}
.sz-edge-panel.sz-edge-active {
  border-color: rgba(226, 174, 82, 0.78);
  box-shadow: 0 0 12px rgba(226, 174, 82, 0.18);
}
.sz-edge-title {
  font-weight: 600;
  letter-spacing: 0.03em;
}
.sz-edge-hint {
  color: rgba(236, 228, 211, 0.72);
  font-size: 10px;
}
.sz-edge-sightings {
  color: rgba(226, 198, 132, 0.88);
  font-size: 10px;
}
`;

export function ensureEdgePanelCss(doc: Document = document): void {
  if (cssInjected || typeof doc === "undefined") return;
  if (doc.getElementById("sz-edge-panel-css")) {
    cssInjected = true;
    return;
  }
  const style = doc.createElement("style");
  style.id = "sz-edge-panel-css";
  style.textContent = EDGE_PANEL_CSS;
  doc.head.appendChild(style);
  cssInjected = true;
}

export function renderEdgePanelModel(
  status: EdgeStatus,
  sightings: readonly SightingRecord[] = [],
  solo = false
): {
  headline: string;
  hint: string;
  sightingsLine: string | null;
  active: boolean;
} {
  const active = status === "edge";
  return {
    headline: active ? EDGE_PANEL_COPY.edgeHeadline : EDGE_PANEL_COPY.steadyHeadline,
    hint: active ? (solo ? EDGE_PANEL_COPY.soloEdgeHint : EDGE_PANEL_COPY.edgeHint) : solo ? EDGE_PANEL_COPY.soloSteadyHint : EDGE_PANEL_COPY.steadyHint,
    sightingsLine: sightings.length > 0 ? formatSayWhatYouSee(sightings) : null,
    active,
  };
}

export function edgePanelElement(
  status: EdgeStatus,
  sightings: readonly SightingRecord[] = [],
  solo = false
): HTMLElement {
  ensureEdgePanelCss();
  const model = renderEdgePanelModel(status, sightings, solo);
  const root = document.createElement("div");
  root.className = model.active ? "sz-edge-panel sz-edge-active" : "sz-edge-panel";
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");

  const title = document.createElement("div");
  title.className = "sz-edge-title";
  title.textContent = model.headline;
  root.appendChild(title);

  const hint = document.createElement("div");
  hint.className = "sz-edge-hint";
  hint.textContent = model.hint;
  root.appendChild(hint);

  if (model.sightingsLine) {
    const line = document.createElement("div");
    line.className = "sz-edge-sightings";
    line.textContent = model.sightingsLine;
    root.appendChild(line);
  }

  return root;
}
