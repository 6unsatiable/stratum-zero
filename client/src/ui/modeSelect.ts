import { RUN_MODES, TIER_NAMES, dailyId, type RunMode } from "@stratum/shared";
import { h } from "./dom";
import { meta, mutatorCatalog, scoreMultOf, tierGate } from "../game/meta";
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

/** One-line recap of the current setup, shown while the panel is collapsed. */
export const runSummary = (): string => {
  const terms = selectedMutators().length;
  return [LABEL[mode][0], mode === "daily" ? "" : TIER_NAMES[selectedTier()], terms ? `${terms} term${terms > 1 ? "s" : ""}` : ""].filter(Boolean).join(" \u00b7 ");
};

export function modeSelectEl(): HTMLElement {
  const desc = h("div", { class: "hint" }, "");
  const board = h("div", { class: "hint" }, "");
  let boardAt = 0;
  const paintBoard = () => {
    board.textContent = "";
    if (mode !== "daily") return;
    if (Date.now() - boardAt < 30_000 && board.dataset.ready) { board.textContent = board.dataset.ready; return; }
    boardAt = Date.now();
    fetch("/api/daily/board", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j: { rows?: Array<{ name: string; floor: number }> } | null) => {
      if (mode !== "daily" || !j?.rows) return;
      const t = j.rows.length ? "Deepest today: " + j.rows.slice(0, 5).map((x) => `${String(x.name).slice(0, 16)} F${Math.round(x.floor)}`).join(" · ") : "Nobody has gone down today's mine yet.";
      board.dataset.ready = t; board.textContent = t;
    }).catch(() => {});
  };
  const row = h("div", { class: "row", style: { display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "center" } });
  const tierRow = h("div", { class: "tiersel" });
  const tierNote = h("div", { class: "hint" }, "");
  const mutHost = h("div", { class: "mutwrap", style: { width: "100%" } });
  const contractSummary = h("div", { class: "hint" }, "");
  const paintContracts = () => {
    const picked = pickedMutators();
    const mult = scoreMultOf(picked, mutatorCatalog());
    contractSummary.textContent = mode === "daily"
      ? "Daily contract terms are fixed by the Foreman."
      : picked.length
        ? `${picked.length} active contract term${picked.length > 1 ? "s" : ""} · payout x${mult.toFixed(2).replace(/0$/, "").replace(/\.0$/, "")}`
        : "Optional hazard terms increase cash & XP payout.";
  };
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
    paintBoard();
    desc.textContent = mode === "daily" ? `${d} (${dailyId()} UTC) Contracts are set for the day.` : d;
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
    if (mode !== "daily") mutHost.append(mutatorPicker(() => paintContracts()));
    paintContracts();
  };
  paint();
  return h("div", { class: "modesel", style: { display: "flex", flexDirection: "column", gap: "6px", alignItems: "center", margin: ".5em 0" } },
    h("span", { class: "k" }, "RUN MODE"), row, desc, board,
    h("span", { class: "k" }, "DREAD"), tierRow, tierNote,
    h("span", { class: "k" }, "CONTRACTS (HAZARD TERMS)"), contractSummary, mutHost);
}
