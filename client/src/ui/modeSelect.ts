import { RUN_MODES, dailyId, type RunMode } from "@stratum/shared";
import { h } from "./dom";

/** Host-side run mode picker shown above the Start button. State lives here so it survives lobby re-renders. */
let mode: RunMode = "normal";
export const selectedMode = (): RunMode => mode;

const LABEL: Record<RunMode, [string, string]> = {
  normal: ["Campaign", "12 floors. Reach the bottom and extract."],
  endless: ["Endless", "No bottom. The mine keeps getting worse."],
  daily: ["Daily", "Today's mine, the same for everyone."],
};

export function modeSelectEl(): HTMLElement {
  const desc = h("div", { class: "hint" }, "");
  const row = h("div", { class: "row", style: { display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "center" } });
  const paint = () => {
    row.textContent = "";
    for (const m of RUN_MODES) {
      const [name] = LABEL[m];
      row.append(h("button", {
        class: `btn small${m === mode ? " primary" : ""}`, type: "button", "aria-pressed": String(m === mode),
        on: { click: () => { mode = m; paint(); } },
      }, name));
    }
    const [, d] = LABEL[mode];
    desc.textContent = mode === "daily" ? `${d} (${dailyId()} UTC)` : d;
  };
  paint();
  return h("div", { class: "modesel", style: { display: "flex", flexDirection: "column", gap: "6px", alignItems: "center", margin: ".5em 0" } },
    h("span", { class: "k" }, "RUN MODE"), row, desc);
}
