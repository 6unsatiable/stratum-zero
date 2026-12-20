// SOUL B1: Brass-plate Memorial wall panel for the Surface Hub.
import { formatMemorialPlate, type EchoRecord } from "../../../shared/echoes";
import { MEMORIAL_EPITHETS } from "../../../shared/echoVoice";
import { h } from "./dom";

const CSS_ID = "sz-memorial-css";
const MEM_CSS = `
.mem-wall{margin-top:.5em;padding:.5em .55em;background:rgba(14,11,8,.84);border:1px solid #4a3f2d}
.mem-h{display:flex;justify-content:space-between;align-items:center;margin-bottom:.38em}
.mem-h .k{font-size:max(10px,.68em);letter-spacing:.12em;color:var(--amber)}
.mem-h small{font-size:max(10px,.66em);color:var(--dim)}
.mem-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(12.5em,1fr));gap:.35em}
.mem-plate{padding:.38em .45em;background:linear-gradient(180deg,#3d3320,#262014);border:1px solid #7d6b46;box-shadow:inset 0 0 0 1px rgba(0,0,0,.45);color:#f0e2be;font-size:max(10px,.7em);line-height:1.3}
.mem-plate b{display:block;letter-spacing:.05em;color:#f5d58c}
.mem-plate em{display:block;font-style:normal;color:#d6caa8;font-size:.92em;margin-top:.12em}`;

function ensureCss() {
  if (typeof document === "undefined" || document.getElementById(CSS_ID)) return;
  const st = document.createElement("style");
  st.id = CSS_ID;
  st.textContent = MEM_CSS;
  document.head.append(st);
}

/** Render the Memorial Wall of brass plates from recent squad/career echoes (max 6). */
export function memorialWallPanel(records: readonly EchoRecord[]): HTMLElement {
  ensureCss();
  const shown = records.slice(0, 6);
  return h("div", { class: "mem-wall", "aria-label": "Memorial Wall" },
    h("div", { class: "mem-h" },
      h("span", { class: "k" }, "MEMORIAL WALL"),
      h("small", null, shown.length ? `${shown.length} brass plate${shown.length === 1 ? "" : "s"}` : "No lost shifts")),
    shown.length
      ? h("div", { class: "mem-grid" }, ...shown.map((e, i) =>
          h("div", { class: "mem-plate" },
            h("b", null, formatMemorialPlate(e)),
            h("em", null, MEMORIAL_EPITHETS[i % MEMORIAL_EPITHETS.length]!))))
      : h("div", { class: "mem-plate" }, h("em", null, "Every lamp made it back up.")));
}
