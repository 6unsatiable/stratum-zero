// The ankle grab: chalk fingers creep up from the bottom edge. The "tell" is faint and slow, the "grab" closes higher.
import { registerFx } from "./registry";

registerFx("hands", ({ m, env }) => {
  const host = env.hud.el, grab = m.text === "grab", ms = m.value ?? 1200;
  const el = document.createElement("div");
  el.setAttribute("aria-hidden", "true");
  el.style.cssText = "position:absolute;left:0;right:0;bottom:0;height:34%;pointer-events:none;display:flex;justify-content:space-around;align-items:flex-end;";
  for (const flip of [1, -1]) {
    const hand = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    hand.setAttribute("viewBox", "0 0 100 120");
    hand.style.cssText = `height:100%;transform:translateY(100%) scaleX(${flip});transition:transform ${grab ? 180 : ms}ms ease-out;opacity:${grab ? 0.95 : 0.55};`;
    hand.innerHTML = '<path fill="#0b0a0c" stroke="#b9b4a8" stroke-width="1.2" d="M30 120L32 75L10 48L16 43L36 60L30 18L38 15L46 55L50 5L59 5L58 55L70 14L78 17L67 62L86 40L92 46L70 82L66 120Z"/>';
    el.append(hand);
    requestAnimationFrame(() => requestAnimationFrame(() => { hand.style.transform = `translateY(${grab ? 8 : 55}%) scaleX(${flip})`; }));
  }
  host.append(el);
  setTimeout(() => el.remove(), ms);
  if (grab) env.trauma(0.35);
});
