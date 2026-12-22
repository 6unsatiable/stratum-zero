/**
 * C5: Non-blocking bottom-center Opening Beat whisper banner.
 * Uses injected CSS (no .css import) so Node/tsx tests run cleanly.
 */
import type { OpeningBeatDef } from "../../../shared/openingBeat";

let cssInjected = false;

export const OPENING_BEAT_CSS = `
.sz-opening-beat {
  position: fixed;
  left: 50%;
  bottom: 18%;
  transform: translateX(-50%);
  z-index: 44;
  max-width: min(90vw, 400px);
  padding: 8px 14px;
  border-radius: 5px;
  background: rgba(14, 12, 9, 0.86);
  border: 1px solid rgba(196, 158, 86, 0.48);
  color: #f0e6d2;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  text-align: center;
  pointer-events: none;
}
.sz-ob-head { font-size: 12px; font-weight: 600; color: #f4d28b; }
.sz-ob-sub { font-size: 10px; color: rgba(240, 230, 210, 0.78); margin-top: 2px; }
`;

export function ensureOpeningBeatCss(doc: Document = document): void {
  if (cssInjected || typeof doc === "undefined") return;
  if (doc.getElementById("sz-opening-beat-css")) { cssInjected = true; return; }
  const st = doc.createElement("style");
  st.id = "sz-opening-beat-css";
  st.textContent = OPENING_BEAT_CSS;
  doc.head.appendChild(st);
  cssInjected = true;
}

const TOUCH_SUBS: Partial<Record<OpeningBeatDef["id"], string>> = {
  premise_sound: "Tap the crouch button to stay quiet. Every swing and sprint carries down the hall.",
  premise_truth: "Hold the eye button to test a shape. Steady hands spot what does not belong.",
};

export function openingBeatElement(beat: OpeningBeatDef, touch = false): HTMLElement {
  ensureOpeningBeatCss();
  const root = document.createElement("div");
  root.className = "sz-opening-beat";
  root.setAttribute("role", "status");
  root.setAttribute("aria-live", "polite");
  const head = document.createElement("div");
  head.className = "sz-ob-head";
  head.textContent = beat.headline;
  const sub = document.createElement("div");
  sub.className = "sz-ob-sub";
  sub.textContent = (touch && TOUCH_SUBS[beat.id]) || beat.sub;
  root.append(head, sub);
  return root;
}
