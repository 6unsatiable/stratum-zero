import { h } from "./dom";

const hex2rgb = (x: string): [number, number, number] => { const n = parseInt(x.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgb2hex = (r: number, g: number, b: number) => "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
export function rgb2hsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hh = 0; if (d) { if (mx === r) hh = ((g - b) / d + 6) % 6; else if (mx === g) hh = (b - r) / d + 2; else hh = (r - g) / d + 4; }
  return [hh * 60, mx ? d / mx : 0, mx];
}
export function hsv2rgb(hh: number, s: number, v: number): [number, number, number] {
  const c = v * s, x = c * (1 - Math.abs(((hh / 60) % 2) - 1)), m = v - c; let r = 0, g = 0, b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0]; else if (hh < 120) [r, g, b] = [x, c, 0]; else if (hh < 180) [r, g, b] = [0, c, x]; else if (hh < 240) [r, g, b] = [0, x, c]; else if (hh < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** Chunky pixel HSV picker: saturation/value plane + hue strip + hex field. Emits on every drag step. */
export class ColorPicker {
  readonly el = h("div", { class: "cp" });
  private plane = h("canvas", { class: "cp-plane", width: 48, height: 32 });
  private hue = h("input", { class: "cp-hue", type: "range", min: 0, max: 359, step: 1, "aria-label": "Hue" });
  private hexIn = h("input", { class: "cp-hex", type: "text", maxLength: 7, spellcheck: false, autocomplete: "off", "aria-label": "Hex colour" });
  private chip = h("div", { class: "cp-chip" });
  private hsv: [number, number, number] = [30, 0.6, 0.6];
  constructor(private onInput: (hex: string) => void) {
    this.el.append(this.plane, h("div", { class: "cp-side" }, this.chip, this.hexIn), this.hue);
    let drag = false;
    const pick = (e: PointerEvent) => {
      const r = this.plane.getBoundingClientRect();
      if (!r.width || !r.height) return;
      this.hsv[1] = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); this.hsv[2] = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
      this.emit();
    };
    const endDrag = () => { drag = false; };
    this.plane.addEventListener("pointerdown", (e) => { drag = true; try { this.plane.setPointerCapture(e.pointerId); } catch { /* ignore */ } pick(e); e.stopPropagation(); });
    this.plane.addEventListener("pointermove", (e) => { if (drag) pick(e); });
    this.plane.addEventListener("pointerup", endDrag); this.plane.addEventListener("pointercancel", endDrag); this.plane.addEventListener("lostpointercapture", endDrag);
    this.hue.addEventListener("input", () => { this.hsv[0] = Number(this.hue.value); this.emit(); });
    this.hexIn.addEventListener("input", () => {
      let v = this.hexIn.value.trim(); if (!v.startsWith("#")) v = "#" + v;
      if (/^#[0-9a-fA-F]{6}$/.test(v)) { this.hsv = rgb2hsv(...hex2rgb(v)); this.draw(); this.onInput(v.toLowerCase()); this.chip.style.background = v; }
    });
  }
  /** show a colour without emitting */
  set(hex: string) {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
    const hsv = rgb2hsv(...hex2rgb(hex)); if (hsv[1] > 0.02 && hsv[2] > 0.02) this.hsv[0] = hsv[0]; this.hsv[1] = hsv[1]; this.hsv[2] = hsv[2];
    this.draw(); this.hexIn.value = hex.toLowerCase(); this.chip.style.background = hex;
  }
  private emit() { const hx = rgb2hex(...hsv2rgb(...this.hsv)); this.hexIn.value = hx; this.chip.style.background = hx; this.draw(); this.onInput(hx); }
  private draw() {
    const g = this.plane.getContext("2d")!, w = 48, hh = 32;
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { g.fillStyle = rgb2hex(...hsv2rgb(this.hsv[0], x / (w - 1), 1 - y / (hh - 1))); g.fillRect(x, y, 1, 1); }
    const cx = Math.round(this.hsv[1] * (w - 1)), cy = Math.round((1 - this.hsv[2]) * (hh - 1));
    g.fillStyle = "#000"; g.fillRect(cx - 2, cy - 2, 5, 5); g.fillStyle = "#fff"; g.fillRect(cx - 1, cy - 1, 3, 3);
    this.hue.value = String(Math.round(this.hsv[0]));
  }
}
