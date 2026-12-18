/** Procedural 12x12 pixel-art item icons. Rendered once to canvases, exposed as data URLs / <img> elements. */
type Sprite = { rows: string[]; pal: Record<string, string> };

const P = { k: "#0c0b09", w: "#e8e0c8", g: "#8d8670", d: "#4a4638", r: "#b3402e", o: "#e08a2a", y: "#e8d070", b: "#6a7f94", n: "#7a5230", c: "#c9835a", s: "#9aa3ad", t: "#5d5a4c", p: "#8e5ca8", e: "#2a2a2e", h: "#d9d2b8", q: "#c8e8ee" };

const SPRITES: Record<string, Sprite> = {
  pickaxe: { pal: P, rows: [
    "............", "...ssssss...", "..sssddsss..", ".ss...n..ss.", ".s....n...s.", "......n.....", "......n.....", "......n.....", "......n.....", "......n.....", "......t.....", "............"] },
  shovel: { pal: P, rows: [
    ".......nn...", "......nn....", ".....nn.....", "....nn......", "...nn.......", "..nn........", ".sss........", "sssss.......", "sssss.......", ".sss........", "............", "............"] },
  flare_gun: { pal: P, rows: [
    "............", "............", ".rrrrrrrr...", ".rrrrrrrrr..", ".rrrrrrr....", "..tt.k......", "..tt........", "..tt........", "..nn........", "............", "............", "............"] },
  rivet_gun: { pal: P, rows: [
    "............", "............", "..tttttt.s..", ".ttttttttss.", ".dddddttt...", ".dd..dtt....", "....ddtt....", "....nn......", "....nn......", "............", "............", "............"] },
  rusty_revolver: { pal: P, rows: [
    "............", "............", ".dddddddd...", ".ddsdddddd..", ".dddddddd...", "..dddd......", "..dd.n......", "..dd.nn.....", "...nnnn.....", "....nn......", "............", "............"] },
  road_flare: { pal: P, rows: [
    "......yy....", ".....yoy....", "......o.....", "......r.....", "......r.....", "......r.....", "......r.....", "......r.....", "......r.....", "......t.....", "............", "............"] },
  rx_pills: { pal: P, rows: [
    "............", "...hhhhh....", "...hhhhh....", "...kkkkk....", "..hhhhhhh...", "..hhwwwhh...", "..hhwwwhh...", "..hhhhhhh...", "..rrrrrrr...", "..rrrrrrr...", "...rrrrr....", "............"] },
  pocket_watch: { pal: P, rows: [
    ".....yy.....", "....y..y....", ".....yy.....", "...yyyyyy...", "..yhhhhhhy..", ".yhhhkhhhhy.", ".yhhhkhhhhy.", ".yhhhkkkhhy.", ".yhhhhhhhhy.", "..yhhhhhhy..", "...yyyyyy...", "............"] },
  med_kit: { pal: P, rows: [
    "............", "....tttt....", "...t....t...", ".wwwwwwwwww.", ".wwwwrrwwww.", ".wwwwrrwwww.", ".wwrrrrrrww.", ".wwrrrrrrww.", ".wwwwrrwwww.", ".wwwwrrwwww.", ".wwwwwwwwww.", "............"] },
  scrap_copper: { pal: P, rows: [
    "............", "............", "....cc......", "...cooc.....", "..coooocc...", ".ccooooooc..", ".cooccoooc..", "..cccocooc..", "...ccccccc..", "....cccc....", "............", "............"] },
  quartz_cluster: { pal: P, rows: [
    "............", "......q.....", ".....qwq....", "..q..qwq.q..", ".qwq.qwq.qwq", ".qwqqqwqqqwq", ".qwwqwwwqwwq", ".qwwwwwwwwwq", "..qqqqqqqqq.", "...ddddddd..", "............", "............"] },
  survey_compass: { pal: P, rows: [
    "....yyyy....", "...y....y...", "..y..hh..y..", ".y..hrrh..y.", ".y.h.rr.h.y.", ".y.hhhhhh.y.", ".y.h.ww.h.y.", ".y..hwwh..y.", "..y..hh..y..", "...yyyyyy...", "............", "............"] },
  mine_log: { pal: P, rows: [
    "............", ".nnnnnnnnnn.", ".nhhhhhhhhn.", ".nhkkkkkkhn.", ".nhhhhhhhhn.", ".nhkkkhkkhn.", ".nhhhhhhhhn.", ".nhkkkkkhhn.", ".nhhhhhhhhn.", ".nnnnnnnnnn.", "............", "............"] },
  obsidian_eye: { pal: P, rows: [
    "............", "............", "...eeeeee...", "..eppppppe..", ".epphhhhppe.", "eephhkkhhpee", "eephhkkhhpee", ".epphhhhppe.", "..eppppppe..", "...eeeeee...", "............", "............"] },
  crate: { pal: P, rows: [
    "............", ".nnnnnnnnnn.", ".nddddddddn.", ".ndnnnnnndn.", ".ndnnnnnndn.", ".ndnnnnnndn.", ".ndnnnnnndn.", ".nddddddddn.", ".nnnnnnnnnn.", "............", "............", "............"] },
  cash: { pal: P, rows: [
    "............", "............", ".gggggggggg.", ".gyyyyyyyyg.", ".gyyyggyyyg.", ".gyyggggyyg.", ".gyyyggyyyg.", ".gyyyyyyyyg.", ".gggggggggg.", "............", "............", "............"] },
};

import { EXTRA_SPRITES } from "./featureIcons";
Object.assign(SPRITES, EXTRA_SPRITES);
const urlCache = new Map<string, string>();

function draw(name: string, scale: number): HTMLCanvasElement {
  const spr = SPRITES[name] ?? SPRITES.crate!;
  const c = document.createElement("canvas"); c.width = c.height = 12 * scale;
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  // 1px dark outline for readability on any backdrop
  const px = (x: number, y: number, col: string) => { g.fillStyle = col; g.fillRect(x * scale, y * scale, scale, scale); };
  const on = (x: number, y: number) => y >= 0 && y < 12 && x >= 0 && x < 12 && spr.rows[y]![x] !== ".";
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
    if (on(x, y)) continue;
    if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) px(x, y, "#050403");
  }
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
    const ch = spr.rows[y]![x]!; if (ch === ".") continue;
    px(x, y, spr.pal[ch] ?? "#fff");
  }
  return c;
}

/** data: URL for an item's icon (cached). */
export function itemIconUrl(itemId: string): string {
  let u = urlCache.get(itemId);
  if (!u) { u = draw(itemId, 4).toDataURL(); urlCache.set(itemId, u); }
  return u;
}
export function itemIcon(itemId: string, cls = "ico"): HTMLImageElement {
  const i = new Image(); i.src = itemIconUrl(itemId); i.className = cls; i.draggable = false; i.alt = ""; return i;
}
export function itemIconHtml(itemId: string): string {
  return `<img class="ico" src="${itemIconUrl(itemId)}" alt="" draggable="false">`;
}
export const hasIcon = (id: string) => id in SPRITES;
