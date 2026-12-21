/** 12x12 pixel icons for the floor-feature items (merged into the icon table by icons.ts). */
type Sprite = { rows: string[]; pal: Record<string, string> };
const P = { k: "#0c0b09", w: "#e8e0c8", g: "#8d8670", d: "#4a4638", r: "#b3402e", o: "#e08a2a", y: "#e8d070", b: "#6a7f94", n: "#7a5230", c: "#c9835a", s: "#9aa3ad", t: "#5d5a4c", p: "#8e5ca8", e: "#2a2a2e", h: "#d9d2b8", q: "#c8e8ee", u: "#7fd860", m: "#b8902c" };

export const EXTRA_SPRITES: Record<string, Sprite> = {
  sledgehammer: { pal: P, rows: [
    "............", "..ssssss....", "..sssssss...", "..ssssssss..", "..ssssss.n..", "......n.n...", ".....n......", "....n.......", "...n........", "..n.........", ".nn.........", "............"] },
  blast_charge: { pal: P, rows: [
    "............", "............", "rrrrrrrrr...", "rrrrrrrrrr..", "tttttttt....", "tttttttt....", "..nnnn......", "..nn.n......", "..nn........", "...nn.......", "............", "............"] },
  nail_gun: { pal: P, rows: [
    "............", "....bbbbb...", "...bbbbbbsss", "...bbbbbbb..", "...nnnbb....", "..nnnnn.....", "..nnnee.....", "...ee.......", "...ee.......", "............", "............", "............"] },
  rebar_crossbow: { pal: P, rows: [
    "......n.....", ".......n....", "........n...", "hhhhhhhhn...", "nnnnnnnnnsss", "nnnnnnnhhn..", ".nn.....n...", ".nn....n....", "......n.....", "............", "............", "............"] },
  dynamite: { pal: P, rows: [
    "..........o.", "........yo..", ".......k....", "..hrrrrrrh..", "..hrrrrrrh..", "..hrmrrmrh..", "..hrrrrrrh..", "..hrrrrrrh..", "....m..m....", "............", "............", "............"] },
  pipe_wrench: { pal: P, rows: [
    ".......ssss.", ".......s....", ".......ssss.", "......ddsss.", "......ddd...", ".....mm.....", "....mm......", "...mm.......", "..ee........", ".ee.........", "............", "............"] },
  arc_prod: { pal: P, rows: [
    "..........qs", ".........q..", "........sq..", ".......h....", "......h.....", ".....h......", "...mmm......", "..mmmm......", "..mmm.......", ".ee.........", "ee..........", "............"] },
  noise_maker: { pal: P, rows: [
    "............", "....oo......", "...o..o.....", "..tttttt....", ".tttttttt...", ".ttkkkkttt..", ".tttttttt...", ".tttttttt...", "..tttttt....", "..y..y..y...", "............", "............"] },
  chalk_ward: { pal: P, rows: [
    "............", "....wwww....", "..ww....ww..", ".w..w..w..w.", ".w.w.ww.w.w.", ".w..wwww..w.", ".w.w.ww.w.w.", ".w..w..w..w.", "..ww....ww..", "....wwww....", "............", "............"] },
  smoke_flare: { pal: P, rows: [
    "....gg......", "...gggg.....", "..gggggg....", "...rrrr.....", "...rrrr.....", "...rrrr.....", "...rrrr.....", "...rrrr.....", "...tttt.....", "............", "............", "............"] },
  battery: { pal: P, rows: [
    "............", "....ss......", "...tttt.....", "..tyyyyt....", "..tyyyyt....", "..tyyyyt....", "..tyyyyt....", "..tyyyyt....", "..tttttt....", "............", "............", "............"] },
  gas_mask: { pal: P, rows: [
    "............", "...tttttt...", "..tttttttt..", ".tqqttttqqt.", ".tqkttttkqt.", ".ttttssttt..", "..tttssttt..", "...ttsstt...", "....tddt....", "....dddd....", "............", "............"] },
  key_rust: { pal: P, rows: [
    "............", "..rrrr......", ".rr..rr.....", ".rr..rr.....", "..rrrr......", "...rr.......", "...rr.......", "...rrrr.....", "...rr.......", "...rrrr.....", "............", "............"] },
  key_brass: { pal: P, rows: [
    "............", "..mmmm......", ".mm..mm.....", ".mm..mm.....", "..mmmm......", "...mm.......", "...mm.......", "...mmmm.....", "...mm.......", "...mmmm.....", "............", "............"] },
  fuse: { pal: P, rows: [
    "............", "...mmmm.....", "...qqqq.....", "...qooq.....", "...qooq.....", "...qooq.....", "...qooq.....", "...qooq.....", "...qqqq.....", "...mmmm.....", "............", "............"] },
  ore_chunk: { pal: P, rows: [
    "............", "............", "....dd......", "...dcdd.....", "..ddcoddd...", ".ddoddcdd...", ".dcddodddd..", ".ddddcdoddd.", "..dddddddd..", "...dddddd...", "............", "............"] },
  gem_geode: { pal: P, rows: [
    "............", "...tttt.....", "..tttttt....", ".ttqpqpqtt..", ".ttpqpqpqt..", ".ttqpqpqtt..", ".tttpqpqtt..", "..tttttttt..", "...tttttt...", "............", "............", "............"] },
  shrine_idol: { pal: P, rows: [
    "............", "....ww......", "...wwww.....", "...wkkw.....", "...wwww.....", "....ww......", "..wwwwww....", "..wwwwww....", "...wwww.....", "...wwww.....", "..wwwwww....", "............"] },
};
