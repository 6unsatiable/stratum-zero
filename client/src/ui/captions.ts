import { h } from "./dom";

/** Sound captions with a direction arrow: "(whispering)" plus a chevron pointing where the sound came from. */
export class Captions {
  readonly el = h("div", { class: "captions", "aria-live": "polite" });
  /**
   * @param text description of the sound
   * @param angle radians, 0 = straight ahead, + = to the player's right, +-PI = behind. undefined = no direction
   */
  add(text: string, angle?: number, kind: "phantom" | "real" = "real") {
    for (const c of Array.from(this.el.children)) if ((c as HTMLElement).dataset.t === text && !c.classList.contains("out")) { c.remove(); }
    const arrow = angle === undefined ? null : h("i", { class: "carrow", style: { transform: `rotate(${angle}rad)` } });
    const d = h("div", { class: `cap ${kind}`, "data-t": text }, arrow, h("span", null, `[${text}]`));
    this.el.append(d);
    while (this.el.children.length > 4) this.el.firstChild?.remove();
    setTimeout(() => d.classList.add("out"), 2200); setTimeout(() => d.remove(), 2900);
  }
  clear() { while (this.el.firstChild) this.el.firstChild.remove(); }
}

/** Convert a world offset (relative to the listener) into an angle relative to where the player is facing (yaw). */
export function relativeAngle(offset: [number, number, number], yaw: number): { angle: number; close: boolean } {
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const f = offset[0] * fx + offset[2] * fz, r = offset[0] * rx + offset[2] * rz;
  return { angle: Math.atan2(r, f), close: Math.hypot(f, r) < 0.5 };
}
