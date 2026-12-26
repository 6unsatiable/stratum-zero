/** Arrival card for a "beat my floor" link: one tap (which also unlocks audio and fullscreen) into today's mine. */
import { dailyId, dailyInviteCopy, type DailyLink } from "@stratum/shared";
import { h } from "./dom";

export function showDailyInvite(link: DailyLink, play: () => void, parent: HTMLElement = document.getElementById("ui") ?? document.body): void {
  document.getElementById("daily-invite")?.remove();
  const prevFocus = typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const { title, body } = dailyInviteCopy(link, dailyId());
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    if (prevFocus && prevFocus.isConnected) prevFocus.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!el.isConnected) { window.removeEventListener("keydown", onKey, true); return; }
    if (e.code === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  };
  const playBtn = h("button", { class: "btn primary big", type: "button", id: "daily-invite-play", "data-autofocus": "1", on: { click: () => { close(); play(); } } }, "Play today's mine");
  const el = h("div", { class: "sz-confirm", id: "daily-invite", role: "dialog", "aria-modal": "true", "aria-label": title, style: { zIndex: "60" } }, // above the title, under the first-launch warning
    h("div", { class: "px confirmbox" },
      h("div", { class: "rtitle small", style: { letterSpacing: "0.03em", fontSize: "1.2em", lineHeight: "1.25" } }, title),
      h("p", null, body),
      playBtn,
      h("button", { class: "btn", type: "button", id: "daily-invite-skip", on: { click: close } }, "Not now")));
  el.addEventListener("pointerdown", (e) => { if (e.target === el) close(); });
  window.addEventListener("keydown", onKey, true);
  parent.append(el);
  playBtn.focus();
}
