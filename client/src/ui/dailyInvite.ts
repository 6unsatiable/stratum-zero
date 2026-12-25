/** Arrival card for a "beat my floor" link: one tap (which also unlocks audio and fullscreen) into today's mine. */
import { dailyId, dailyInviteCopy, type DailyLink } from "@stratum/shared";
import { h } from "./dom";

export function showDailyInvite(link: DailyLink, play: () => void, parent: HTMLElement = document.getElementById("ui") ?? document.body): void {
  const { title, body } = dailyInviteCopy(link, dailyId());
  const close = () => el.remove();
  const el = h("div", { class: "sz-confirm", id: "daily-invite", role: "dialog", "aria-modal": "true", "aria-label": title, style: { zIndex: "60" } }, // above the title, under the first-launch warning
    h("div", { class: "px confirmbox" },
      h("div", { class: "rtitle small", style: { letterSpacing: "0.03em", fontSize: "1.2em", lineHeight: "1.25" } }, title),
      h("p", null, body),
      h("button", { class: "btn primary big", type: "button", id: "daily-invite-play", "data-autofocus": "1", on: { click: () => { close(); play(); } } }, "Play today's mine"),
      h("button", { class: "btn", type: "button", id: "daily-invite-skip", on: { click: close } }, "Not now")));
  parent.append(el);
}
