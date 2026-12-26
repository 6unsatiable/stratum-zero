import { meta } from "../game/meta";
import { journal } from "../game/journal";
import { h } from "./dom";

export type WingId = "depot" | "infirmary" | "radio";

export interface WingState {
  id: WingId;
  name: string;
  level: 1 | 2 | 3;
  facility: string;
  detail: string;
  nextHint: string;
}

export interface CampStatsIn {
  runs: number;
  extracts: number;
  deepest: number;
  totalEarned: number;
}

const CSS_ID = "sz-camp-wings-css";
const CAMP_CSS = `
.camp-wings{margin-top:.55em;padding:.5em .55em;background:rgba(16,13,10,.78);border:1px solid #353026}
.camp-wings-h{display:flex;justify-content:space-between;align-items:center;margin-bottom:.4em}
.camp-wings-h .k{font-size:.66em;letter-spacing:.12em;color:var(--amber)}
.camp-wings-h small{font-size:.66em;color:var(--bone);opacity:.7}
.camp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:.4em}
.camp-card{display:flex;flex-direction:column;gap:.2em;padding:.38em .42em;background:#120f0c;border:1px solid #2e2a22}
.camp-card.lv2{border-color:rgba(216,155,50,.45)}
.camp-card.lv3{border-color:rgba(124,214,138,.55);background:rgba(18,24,18,.88)}
.camp-top{display:flex;align-items:center;gap:.35em}
.camp-top svg{width:22px;height:22px;image-rendering:pixelated;flex-shrink:0}
.camp-top b{font-size:.74em;color:var(--bone);letter-spacing:.04em}
.camp-lv{margin-left:auto;font-size:.64em;color:var(--amber)}
.camp-card.lv3 .camp-lv{color:#7cd68a}
.camp-fac{font-size:.72em;font-weight:700;color:#e8dfc8}
.camp-det{font-size:.65em;color:#b8b09c;line-height:1.25}
.camp-next{font-size:.62em;color:#d89b32;opacity:.85;margin-top:auto}
.hub-fixtures{margin-top:.45em;display:grid;grid-template-columns:repeat(3,1fr);gap:.35em}
.hub-fix{min-height:44px;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:.12em;padding:.35em .5em;background:#14110d;border:1px solid #353026;color:var(--bone);font:inherit;text-align:left;cursor:pointer;pointer-events:auto}
.hub-fix:hover,.hub-fix:focus-visible{border-color:var(--amber);outline:2px solid var(--amber);outline-offset:1px}
.hub-fix.found{border-color:rgba(124,214,138,.6);background:rgba(18,26,18,.82)}
.hub-fix b{font-size:.7em;letter-spacing:.06em;color:var(--amber)}
.hub-fix.found b{color:#7cd68a}
.hub-fix span{font-size:.62em;color:#b8b09c;line-height:1.2}
.hub-fix-log{margin-top:.32em;min-height:1.25em;font-size:.66em;color:#dfd4b6;font-style:italic;opacity:.9}
@media (max-width:520px){.camp-grid,.hub-fixtures{grid-template-columns:1fr}}`;

function ensureCss() {
  if (typeof document === "undefined" || document.getElementById(CSS_ID)) return;
  const st = document.createElement("style");
  st.id = CSS_ID;
  st.textContent = CAMP_CSS;
  document.head.append(st);
}

/** Pure progression computation for the 3 growing Surface Camp wings (Depot / Infirmary / Radio). */
export function computeCampWings(s: CampStatsIn, rank: number): WingState[] {
  const depotLv: 1 | 2 | 3 = s.extracts >= 5 || s.totalEarned >= 2500 ? 3 : s.extracts >= 1 || s.totalEarned >= 500 ? 2 : 1;
  const infLv: 1 | 2 | 3 = s.deepest >= 6 || rank >= 15 ? 3 : s.runs >= 3 || rank >= 5 ? 2 : 1;
  const radLv: 1 | 2 | 3 = s.deepest >= 9 || rank >= 25 ? 3 : s.deepest >= 4 || rank >= 8 ? 2 : 1;

  return [
    {
      id: "depot",
      name: "DEPOT",
      level: depotLv,
      facility: depotLv === 3 ? "Assay Vault" : depotLv === 2 ? "Hoist Winch" : "Crate Stack",
      detail: depotLv === 3 ? "Reinforced chute & ore scales." : depotLv === 2 ? "Steam winch sorts banked haul." : "Tarp-covered timber crates.",
      nextHint: depotLv === 3 ? "Maxed" : depotLv === 2 ? "5 extracts or $2.5k -> Vault" : "1 extract or $500 -> Winch",
    },
    {
      id: "infirmary",
      name: "INFIRMARY",
      level: infLv,
      facility: infLv === 3 ? "Hyperbaric Ward" : infLv === 2 ? "Triage Rack" : "Field Cot",
      detail: infLv === 3 ? "Pressurised recovery bay." : infLv === 2 ? "Saline lines & nerve tonics." : "One canvas cot by the lamp.",
      nextHint: infLv === 3 ? "Maxed" : infLv === 2 ? "Floor 6 or Rank 15 -> Ward" : "3 runs or Rank 5 -> Triage",
    },
    {
      id: "radio",
      name: "RADIO",
      level: radLv,
      facility: radLv === 3 ? "Deep-Core Array" : radLv === 2 ? "Signal Mast" : "Crank Set",
      detail: radLv === 3 ? "Hears echoes below Floor 8." : radLv === 2 ? "Steady telemetry down-shaft." : "Shortwave hiss and static.",
      nextHint: radLv === 3 ? "Maxed" : radLv === 2 ? "Floor 9 or Rank 25 -> Array" : "Floor 4 or Rank 8 -> Mast",
    },
  ];
}

const ICONS: Record<WingId, Record<1 | 2 | 3, readonly string[]>> = {
  depot: {
    1: ["........", "........", "..1111..", ".122221.", ".111111.", ".131131.", ".111111.", ".333333."],
    2: ["...22...", "...11...", ".111111.", ".122221.", ".111111.", ".132231.", ".131131.", ".333333."],
    3: ["..2222..", ".211112.", ".112211.", ".123321.", ".112211.", ".111111.", ".313313.", ".333333."],
  },
  infirmary: {
    1: ["........", "........", "...22...", "..2222..", "...22...", ".111111.", ".131131.", ".33..33."],
    2: ["...22...", "..2112..", ".112211.", ".122221.", ".112211.", ".111111.", ".131131.", ".333333."],
    3: ["..2222..", ".211112.", ".122221.", ".121121.", ".122221.", ".111111.", ".312213.", ".333333."],
  },
  radio: {
    1: [".....2..", "....1...", "...1....", "..1111..", ".122221.", ".113311.", ".111111.", ".333333."],
    2: ["..2..2..", "...11...", "...11...", "..1221..", ".111111.", ".123321.", ".111111.", ".333333."],
    3: [".2.22.2.", "..1111..", "...11...", "..1221..", ".122221.", ".113311.", ".111111.", ".333333."],
  },
};

function wingIcon(id: WingId, lv: 1 | 2 | 3): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 8 8");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("shape-rendering", "crispEdges");
  const c1 = lv === 3 ? "#7cd68a" : lv === 2 ? "#d89b32" : "#8c826e";
  const c2 = lv === 3 ? "#d4fae0" : lv === 2 ? "#ffe08a" : "#d8cfb4";
  const c3 = "#3a3228";
  const rows = ICONS[id][lv];
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y]!;
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      const fill = ch === "1" ? c1 : ch === "2" ? c2 : ch === "3" ? c3 : "";
      if (!fill) continue;
      const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      r.setAttribute("x", String(x));
      r.setAttribute("y", String(y));
      r.setAttribute("width", "1");
      r.setAttribute("height", "1");
      r.setAttribute("fill", fill);
      svg.appendChild(r);
    }
  }
  return svg;
}

const HUB_SECRETS = {
  lamp: { ach: "c_hub_lamp", lines: [
    "Brass tags: #04, #07, #11 hung neat on their pegs.",
    "One warm peg at the end — someone just clocked off.",
    "Behind #11, chalked inside the wood: 'Count twice before the bell.'",
  ] },
  radio: { ach: "c_hub_radio", lines: [
    "142.0 kHz — dry shortwave hiss from the ridge.",
    "145.6 kHz — weather beacon repeating the wind speed.",
    "148.4 kHz — faint steady tap-tap-tap from below the collar. Logged.",
  ] },
  desk: { ach: "c_hub_desk", lines: [
    "Shift ledger: lantern wicks trimmed, rope splice checked.",
    "Pencil sketch of the timber frame with one extra beam circled.",
    "Torn margin: 'If the shaft echoes your own step, stand still and breathe.'",
  ] },
} as const;
type FixKey = keyof typeof HUB_SECRETS;
const fixStep: Record<FixKey, number> = { lamp: 0, radio: 0, desk: 0 };
const fixFound = new Set<FixKey>();

function isNoteFound(key: FixKey, ach: Record<string, unknown> = journal.data.ach): boolean {
  return fixFound.has(key) || !!ach[HUB_SECRETS[key].ach];
}

/** Count discovered Surface Camp notes across both this session and persisted journal achievements. */
export function countCampNotes(ach: Record<string, unknown> = journal.data.ach): number {
  return (Object.keys(HUB_SECRETS) as FixKey[]).filter((k) => isNoteFound(k, ach)).length;
}

/** Surface Camp panel showing how Depot, Infirmary, and Radio grow with career progress + S24 Living Hub fixtures. */
export function campWingsPanel(): HTMLElement {
  ensureCss();
  const wings = computeCampWings(meta.runStats(), meta.progress.rank);
  const totalLv = wings.reduce((a, w) => a + w.level, 0);
  const found0 = countCampNotes();
  const logEl = h("div", { class: "hub-fix-log", "aria-live": "polite" },
    found0 > 0 ? `Surface notes found: ${found0}/3.` : "Check the board, radio, or desk between shifts.");
  const countEl = h("small", null, `Tier ${totalLv}/9 · Notes ${found0}/3`);

  const mkFix = (key: FixKey, label: string, sub: string) => {
    const btn = h("button", {
      class: `hub-fix${isNoteFound(key) ? " found" : ""}`,
      type: "button",
    }, h("b", null, label), h("span", null, sub));
    btn.addEventListener("click", () => {
      const def = HUB_SECRETS[key];
      const idx = Math.min(def.lines.length - 1, fixStep[key]);
      fixStep[key] = (fixStep[key] + 1) % def.lines.length;
      logEl.textContent = def.lines[idx]!;
      if (idx === def.lines.length - 1 && !isNoteFound(key)) {
        fixFound.add(key);
        btn.classList.add("found");
        journal.award(def.ach);
        countEl.textContent = `Tier ${totalLv}/9 · Notes ${countCampNotes()}/3`;
      }
    });
    return btn;
  };

  return h("div", { class: "camp-wings" },
    h("div", { class: "camp-wings-h" },
      h("span", { class: "k" }, "SURFACE CAMP"),
      countEl),
    h("div", { class: "camp-grid" }, ...wings.map((w) =>
      h("div", { class: `camp-card lv${w.level}` },
        h("div", { class: "camp-top" }, wingIcon(w.id, w.level), h("b", null, w.name), h("span", { class: "camp-lv" }, `LV ${w.level}/3`)),
        h("div", { class: "camp-fac" }, w.facility),
        h("div", { class: "camp-det" }, w.detail),
        h("div", { class: "camp-next" }, w.nextHint)))),
    h("div", { class: "hub-fixtures" },
      mkFix("lamp", "LAMP BOARD", "Shift brass tags"),
      mkFix("radio", "LOG RADIO", "Tune shortwave"),
      mkFix("desk", "NOTEBOOK DESK", "Read field notes")),
    logEl);
}
