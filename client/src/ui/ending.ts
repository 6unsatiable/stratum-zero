/** The ending: the ride up (timbers falling past, the last shift's names, daylight growing), then the card over the results. */
import { LAMP_TAGS, endingLines } from "@stratum/shared";
import { h } from "./dom";

export const RIDE_MS = 9000;

export function showEnding(held: readonly number[]): void {
  document.getElementById("ending")?.remove();
  const { title, lines } = endingLines(held.length);
  const close = h("button", { class: "btn primary", type: "button", id: "ending-close" }, "Continue");
  const card = h("div", { class: "ending-card" },
    h("h2", null, title),
    ...lines.map((l) => h("p", null, l)),
    h("ul", { class: "ending-tags" }, ...LAMP_TAGS.map((t) => h("li", { class: held.includes(t.floor) ? "got" : "" }, held.includes(t.floor) ? t.name : "\u00a0"))),
    close);
  const found = LAMP_TAGS.filter((t) => held.includes(t.floor));
  const ride = h("div", { class: "ride", "aria-hidden": "true" },
    h("div", { class: "ride-shaft" }), h("div", { class: "ride-sky" }),
    ...found.map((t, i) => h("span", { class: "ride-name", style: { animationDelay: `${0.6 + (i * 6) / found.length}s` } }, t.name)),
    h("div", { class: "ride-skip" }, "Tap to skip"));
  const el = h("div", { id: "ending", class: "ending riding", role: "dialog", "aria-modal": "true", "aria-label": title }, ride, card);
  const arrive = () => {
    if (!el.classList.contains("riding")) return;
    el.classList.remove("riding"); ride.remove(); clearTimeout(timer); close.focus();
  };
  const timer = window.setTimeout(arrive, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : RIDE_MS);
  // the tap that was already on a button when the run ended must not skip the ride
  window.setTimeout(() => ride.addEventListener("pointerdown", arrive), 800);
  close.addEventListener("click", () => el.remove());
  document.body.append(el);
}
