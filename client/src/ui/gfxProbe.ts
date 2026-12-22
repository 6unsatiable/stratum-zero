import type { Renderer } from "../engine/renderer";
import { h } from "./dom";

/** Hidden graphics check, opened with `?gfx`: names the GPU and lets the player switch colour stages so one screenshot says which is at fault. */
export function mountGfxProbe(r: Renderer): void {
  const gl = r.gl.getContext();
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const info = h("div");
  let raw = false;
  const tint = h("button", { type: "button", on: { click: () => r.setTint(!r.tintOn) } });
  const filter = h("button", { type: "button", on: { click: () => r.setRaw((raw = !raw)) } });
  const box = h("div", { style: "position:fixed;left:8px;bottom:8px;z-index:99;background:#000c;color:#fff;font:12px monospace;padding:8px;max-width:60vw;pointer-events:auto" }, info, tint, filter);
  document.body.append(box);
  const tick = () => {
    info.textContent = `GPU ${gpu} | alarm ${r.lampRed.toFixed(2)} | ambient ${r.ambient.color.getHexString()} | lamp ${r.lamp.light.color.getHexString()}`;
    tint.textContent = `Colour tint: ${r.tintOn ? "ON" : "OFF"}`;
    filter.textContent = `Screen filter: ${raw ? "OFF" : "ON"}`;
  };
  tick();
  setInterval(tick, 500);
}
