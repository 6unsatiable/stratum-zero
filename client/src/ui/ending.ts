/** The ending card, shown over the results after riding up from the bottom. */
import { LAMP_TAGS, endingLines } from "@stratum/shared";
import { h } from "./dom";

export function showEnding(held: readonly number[]): void {
  document.getElementById("ending")?.remove();
  const { title, lines } = endingLines(held.length);
  const close = h("button", { class: "btn primary", type: "button", id: "ending-close" }, "Continue");
  const el = h("div", { id: "ending", class: "ending", role: "dialog", "aria-label": title },
    h("div", { class: "ending-card" },
      h("h2", null, title),
      ...lines.map((l) => h("p", null, l)),
      h("ul", { class: "ending-tags" }, ...LAMP_TAGS.map((t) => h("li", { class: held.includes(t.floor) ? "got" : "" }, held.includes(t.floor) ? t.name : "\u00a0"))),
      close));
  close.addEventListener("click", () => el.remove());
  document.body.append(el);
  close.focus();
}
