import { h, clear, add } from "./dom";
import { randomExcerpt, randomTip } from "../game/lore";

/**
 * Full-screen ink/dither transition + loading card. A low-res canvas is scaled up with nearest filtering; each pixel flips to
 * "ink" when the animation progress passes its Bayer threshold, so the screen is eaten (or revealed) by a dither pattern.
 * The card (title, tip, mine-log excerpt) sits above the canvas while the screen is covered.
 */
const BAYER8 = (() => {
  const m = [[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25], [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]];
  return m.flat().map((v) => (v + 0.5) / 64);
})();

export interface CardContent { title: string; sub?: string; tip?: string; excerpt?: { text: string; by: string }; progress?: boolean }

export class Screens {
  readonly el = h("div", { class: "screens hidden", "aria-hidden": "true" });
  private cv = h("canvas", { class: "wipe", width: 192, height: 108 });
  private g = this.cv.getContext("2d")!;
  private img = this.g.createImageData(192, 108);
  private card = h("div", { class: "loadcard hidden" });
  private raf = 0;
  private p = 0; // 0 clear .. 1 covered
  private covered = false;
  private coverAt = 0;
  private seed = Math.random() * 100;
  private bar = h("i");
  private token = 0;
  private resolveAnim: (() => void) | null = null;

  constructor() {
    this.el.append(this.cv, this.card);
  }
  get isCovered() { return this.covered; }
  get isActive() { return !this.el.classList.contains("hidden"); }
  get coveredFor() { return this.covered ? performance.now() - this.coverAt : 0; }

  private draw() {
    const W = 192, H = 108, d = this.img.data, p = this.p;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        // threshold = ordered dither + a slow diagonal sweep so the wipe has a direction, like a brush stroke
        const sweep = (x / W * 0.55 + y / H * 0.25 + Math.sin(x * 0.21 + this.seed) * 0.03 + Math.sin(y * 0.33) * 0.02);
        const thr = BAYER8[(y & 7) * 8 + (x & 7)]! * 0.35 + sweep * 0.65;
        const on = p * 1.18 - 0.09 > thr;
        const edge = !on && p * 1.18 - 0.09 > thr - 0.07;
        d[i] = on ? 9 : edge ? 70 : 0; d[i + 1] = on ? 8 : edge ? 62 : 0; d[i + 2] = on ? 7 : edge ? 50 : 0; d[i + 3] = on ? 255 : edge ? 230 : 0;
      }
    }
    this.g.putImageData(this.img, 0, 0);
  }

  private animate(to: number, ms: number): Promise<void> {
    cancelAnimationFrame(this.raf);
    const prev = this.resolveAnim;
    this.resolveAnim = null;
    prev?.();
    const from = this.p, t0 = performance.now(), tok = ++this.token;
    return new Promise((res) => {
      const done = () => { if (this.resolveAnim === done) this.resolveAnim = null; res(); };
      this.resolveAnim = done;
      const step = () => {
        if (tok !== this.token) { done(); return; }
        const k = ms <= 0 ? 1 : Math.min(1, (performance.now() - t0) / ms), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        this.p = from + (to - from) * e; this.draw();
        if (k < 1) this.raf = requestAnimationFrame(step); else done();
      };
      step();
    });
  }

  /** Eat the screen and show the card. Resolves once fully covered. */
  async cover(card: CardContent, ms = 420): Promise<void> {
    const tok = this.token + 1;
    this.setCard(card);
    this.el.style.pointerEvents = "auto";
    this.el.classList.remove("hidden");
    this.card.classList.add("hidden");
    await this.animate(1, ms);
    if (this.token !== tok) return;
    this.covered = true; this.coverAt = performance.now();
    this.card.classList.remove("hidden"); this.card.classList.add("in");
  }
  setCard(c: CardContent) {
    clear(this.card);
    this.bar = h("i");
    add(this.card, [
      h("div", { class: "lc-title" }, c.title),
      c.sub ? h("div", { class: "lc-sub" }, c.sub) : null,
      c.progress ? h("div", { class: "lc-bar" }, this.bar) : null,
      h("div", { class: "lc-tip" }, h("span", { class: "k" }, "TIP"), c.tip ?? randomTip()),
      (() => { const x = c.excerpt ?? randomExcerpt(); return h("blockquote", { class: "lc-log" }, `"${x.text}"`, h("cite", null, `- ${x.by}`)); })(),
    ]);
  }
  /** Step the loading bar (0..1). */
  setProgress(v: number) { this.bar.style.width = `${Math.round(Math.max(0, Math.min(1, v)) * 12) * (100 / 12)}%`; }
  /** Dither the screen away again. */
  async reveal(ms = 560): Promise<void> {
    const tok = this.token + 1;
    this.card.classList.remove("in"); this.card.classList.add("hidden");
    this.covered = false; this.el.style.pointerEvents = "none";
    await this.animate(0, ms);
    if (this.token === tok && !this.covered) this.el.classList.add("hidden");
  }
  /** Quick non-blocking dither wipe between two menus: eat the screen, swap (`mid`), dither it away. */
  async wipe(mid: () => void, outMs = 220, inMs = 320): Promise<void> {
    if (this.covered) { mid(); return; }
    const tok = this.token + 1;
    this.card.classList.add("hidden"); this.el.style.pointerEvents = "none"; this.el.classList.remove("hidden");
    await this.animate(1, outMs);
    if (this.token !== tok) { mid(); return; } // another transition took over: just swap
    mid();
    const tok2 = this.token + 1;
    await this.animate(0, inMs);
    if (this.token === tok2 && !this.covered && this.p === 0) this.el.classList.add("hidden");
  }

  /** Convenience: cover, hold at least `holdMs`, then reveal. */
  async blip(card: CardContent, holdMs = 1100) {
    await this.cover(card, 260);
    const tok = this.token;
    await new Promise((r) => setTimeout(r, holdMs));
    if (this.token !== tok) return;
    await this.reveal(480);
  }
}
