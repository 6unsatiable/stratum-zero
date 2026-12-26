/** The ending: the ride up (timbers falling past, the last shift's names, daylight growing), then the card over the results. */
import { LAMP_TAGS, endingLines } from "@stratum/shared";
import { h } from "./dom";

export const RIDE_MS = 9000;

export function showEnding(held: readonly number[]): void {
  document.getElementById("ending")?.remove();
  const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const { title, lines } = endingLines(held.length);
  const close = h("button", { class: "btn primary", type: "button", id: "ending-close", "data-autofocus": "1" }, "Continue");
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
  let canSkip = false;
  const arrive = () => {
    if (!el.classList.contains("riding")) return;
    el.classList.remove("riding"); ride.remove(); clearTimeout(timer); clearTimeout(skipTimer); close.focus();
  };
  const dismiss = () => {
    clearTimeout(timer); clearTimeout(skipTimer);
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    if (prevFocus && prevFocus.isConnected) prevFocus.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!el.isConnected) { window.removeEventListener("keydown", onKey, true); return; }
    if (e.repeat) return;
    if (el.classList.contains("riding")) {
      if (canSkip && (e.code === "Escape" || e.code === "Enter" || e.code === "Space")) { e.preventDefault(); e.stopPropagation(); arrive(); }
    } else if (e.code === "Escape") {
      e.preventDefault(); e.stopPropagation(); dismiss();
    }
  };
  const timer = window.setTimeout(arrive, typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : RIDE_MS);
  // the tap that was already on a button when the run ended must not skip the ride
  const skipTimer = window.setTimeout(() => { canSkip = true; ride.addEventListener("pointerdown", arrive); }, 800);
  window.addEventListener("keydown", onKey, true);
  close.addEventListener("click", dismiss);
  document.body.append(el);
}
