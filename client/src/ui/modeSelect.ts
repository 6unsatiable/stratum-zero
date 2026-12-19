import { RUN_MODES, TIER_NAMES, dailyId, type RunMode } from "@stratum/shared";
import { h } from "./dom";
import { meta, tierGate } from "../game/meta";
import { mutatorPicker, selectedMutators as pickedMutators } from "./hubPanels";

/** Host-side run setup shown above the Start button: mode, Dread tier (with rank gates spelled out), mutators. State lives here so it survives lobby re-renders. */
let mode: RunMode = "normal";
let tier = 0;
export const selectedMode = (): RunMode => mode;
/** Chosen Dread tier, clamped to what the client believes is unlocked (the server re-validates). */
export const selectedTier = (): number => (tierGate(tier, meta.progress.rank, meta.career).ok ? tier : 0);
/** Mutators for `start.mutators`. Daily runs use the server's fixed set, so nothing is sent. */
export const selectedMutators = (): string[] => (mode === "daily" ? [] : pickedMutators());

const LABEL: Record<RunMode, [string, string]> = {
  normal: ["Campaign", "12 floors. Reach the bottom and extract."],
  endless: ["Endless", "No bottom. The mine keeps getting worse."],
  daily: ["Daily", "Today's mine, the same for everyone."],
};

export function modeSelectEl(): HTMLElement {
  const desc = h("div", { class: "hint" }, "");
  const row = h("div", { class: "row", style: { display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "center" } });
  const tierRow = h("div", { class: "tiersel" });
  const tierNote = h("div", { class: "hint" }, "");
  const mutHost = h("div", { class: "mutwrap", style: { width: "100%" } });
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
    desc.textContent = mode === "daily" ? `${d} (${dailyId()} UTC) Mutators are set for the day.` : d;
    // Dread tier: locked tiers stay visible and say why instead of silently disabling
    tierRow.textContent = ""; tierNote.textContent = "";
    if (mode === "daily") tier = 0;
    const rank = meta.progress.rank;
    if (mode !== "daily") {
      if (!tierGate(tier, rank, meta.career).ok) tier = 0;
      TIER_NAMES.forEach((name, i) => {
        const g = tierGate(i, rank, meta.career);
        tierRow.append(h("button", {
          class: `btn small${i === tier ? " primary" : ""}`, type: "button", disabled: !g.ok, "aria-pressed": String(i === tier), title: g.ok ? "" : g.text,
          on: { click: () => { tier = i; paint(); } },
        }, name));
      });
      const firstLocked = TIER_NAMES.findIndex((_, i) => !tierGate(i, rank, meta.career).ok);
      if (firstLocked > 0) tierNote.textContent = `${TIER_NAMES[firstLocked]}: ${tierGate(firstLocked, rank, meta.career).text}`;
    }
    mutHost.textContent = "";
    if (mode !== "daily") mutHost.append(mutatorPicker());
  };
  paint();
  return h("div", { class: "modesel", style: { display: "flex", flexDirection: "column", gap: "6px", alignItems: "center", margin: ".5em 0" } },
    h("span", { class: "k" }, "RUN MODE"), row, desc,
    h("span", { class: "k" }, "DREAD"), tierRow, tierNote, mutHost);
}
