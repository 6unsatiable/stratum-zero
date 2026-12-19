import { h } from "./dom";

export interface CardArtMeta {
  numeral: string;
  seal: string;
  palette: [string, string, string]; // primary, highlight, shadow
  rows: readonly string[]; // 12x12 pixel grid using '.', '1', '2', '3'
}

const ART: Record<string, CardArtMeta> = {
  deep_pockets: {
    numeral: "I",
    seal: "LEDGER",
    palette: ["#d89b32", "#ffe08a", "#5c3b10"],
    rows: [
      "....1111....",
      "...122221...",
      "....3113....",
      "...111111...",
      "..12211221..",
      "..12111121..",
      "..11122111..",
      "..11222211..",
      "..11122111..",
      "...111111...",
      "....3333....",
      "............",
    ],
  },
  borrowed_face: {
    numeral: "II",
    seal: "MIMICRY",
    palette: ["#c95a49", "#f2b8a2", "#471814"],
    rows: [
      "...111111...",
      "..12211221..",
      "..12311321..",
      "..11111111..",
      "..11311311..",
      "...111111...",
      "...132231...",
      "..13233231..",
      "..11333311..",
      "...111111...",
      "....3333....",
      "............",
    ],
  },
  quiet_mine: {
    numeral: "III",
    seal: "WARD",
    palette: ["#6ec47e", "#c9f5cf", "#1e4727"],
    rows: [
      ".....22.....",
      "....2112....",
      "...112211...",
      "..11222211..",
      "..11211211..",
      "..11111111..",
      "...113311...",
      "...113311...",
      "....1111....",
      "....3113....",
      ".....33.....",
      "............",
    ],
  },
  short_fuse: {
    numeral: "IV",
    seal: "FUSE",
    palette: ["#e06a3b", "#ffd27d", "#4d1c0c"],
    rows: [
      "........2.2.",
      ".......212..",
      "......3..2..",
      "....1111....",
      "...122111...",
      "..12211111..",
      "..12111131..",
      "..11111331..",
      "..11113331..",
      "...113331...",
      "....3333....",
      "............",
    ],
  },
  thick_skin: {
    numeral: "V",
    seal: "ARMOR",
    palette: ["#78b8c9", "#d6f2fa", "#213f4a"],
    rows: [
      "..11111111..",
      "..12222221..",
      "..12111121..",
      "..12122121..",
      "..11122111..",
      "..11111111..",
      "...113311...",
      "...113311...",
      "....1331....",
      "....1111....",
      ".....33.....",
      "............",
    ],
  },
  gas_leak: {
    numeral: "VI",
    seal: "VAPOR",
    palette: ["#9ec447", "#e3f5a6", "#314213"],
    rows: [
      "...2....2...",
      "....2..2....",
      "..2..11..2..",
      "...112211...",
      "..12211221..",
      "..11111111..",
      "...311113...",
      "..11333311..",
      "..11133111..",
      "...111111...",
      "....3333....",
      "............",
    ],
  },
  heavy_hand: {
    numeral: "VII",
    seal: "SEISMIC",
    palette: ["#c98549", "#f5cf9a", "#4a2a12"],
    rows: [
      "....11111...",
      "...1222211..",
      "...1211121..",
      "....31113...",
      ".....11.....",
      ".....11.....",
      ".....11.....",
      "..3..11..3..",
      ".313.11.313.",
      "..33111133..",
      "....3333....",
      "............",
    ],
  },
  hollow_choir: {
    numeral: "VIII",
    seal: "CHOIR",
    palette: ["#b06ac9", "#ecc9fa", "#341740"],
    rows: [
      "..111..111..",
      ".1221..1221.",
      ".1231..1321.",
      "..111..111..",
      "....1111....",
      "...122221...",
      "...123321...",
      "...113311...",
      "....1331....",
      "...311113...",
      "..3......3..",
      "............",
    ],
  },
  lean_times: {
    numeral: "IX",
    seal: "RATION",
    palette: ["#8ab890", "#d9f0dc", "#27402a"],
    rows: [
      "....1111....",
      "...122221...",
      "..12111121..",
      "..11122111..",
      "..11222211..",
      "..11122111..",
      "..11111111..",
      "...113311...",
      "....1331....",
      "....3333....",
      "............",
      "............",
    ],
  },
};

const FALLBACK_BOON: CardArtMeta = ART.quiet_mine!;
const FALLBACK_CURSE: CardArtMeta = ART.borrowed_face!;

export const CARD_ART_IDS = Object.keys(ART);

export function getCardArtMeta(id: string, boon: boolean): CardArtMeta {
  return ART[id] ?? (boon ? FALLBACK_BOON : FALLBACK_CURSE);
}

const SVG_NS = "http://www.w3.org/2000/svg";

function buildPixelSvg(meta: CardArtMeta): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 12 12");
  svg.setAttribute("width", "36");
  svg.setAttribute("height", "36");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("shape-rendering", "crispEdges");
  const [c1, c2, c3] = meta.palette;
  const colorOf = (ch: string) => (ch === "1" ? c1 : ch === "2" ? c2 : ch === "3" ? c3 : "");
  for (let y = 0; y < meta.rows.length; y++) {
    const row = meta.rows[y]!;
    for (let x = 0; x < row.length; x++) {
      const fill = colorOf(row[x]!);
      if (!fill) continue;
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(x));
      rect.setAttribute("y", String(y));
      rect.setAttribute("width", "1");
      rect.setAttribute("height", "1");
      rect.setAttribute("fill", fill);
      svg.appendChild(rect);
    }
  }
  return svg;
}

/** Crisp pixel-art emblem + numeral + hazard seal plate for a Dread Card. */
export function renderCardArt(id: string, boon: boolean): HTMLElement {
  const meta = getCardArtMeta(id, boon);
  const frame = h("div", { class: `cd-art ${boon ? "boon" : "curse"}` });
  frame.append(
    h("div", { class: "cd-art-top" },
      h("span", { class: "cd-num" }, meta.numeral),
      h("span", { class: "cd-seal" }, meta.seal),
    ),
    h("div", { class: "cd-art-icon" }, buildPixelSvg(meta)),
  );
  return frame;
}
