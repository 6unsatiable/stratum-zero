import type { ServerMsg } from "@stratum/shared";
import { cardLine } from "@stratum/shared";
import { h, clear } from "./dom";
import { renderCardArt } from "./cardArt";
import "./cardArt.css";

const touch = () => document.body.classList.contains("mobile");

type Offer = Extract<ServerMsg, { t: "cards_offer" }>;

/** Dread Card draft: shown when the squad takes the exit; vote for one card (keys 1-3 or tap). The server resolves on majority / timeout. */
export class CardDraft {
  readonly el = h("div", { class: "cards hidden", role: "dialog", "aria-modal": "true", "aria-label": "Choose a Dread Card" });
  onVote: (id: string) => void = () => {};
  /** Depth C1: the same overlay runs the safe-or-deep shaft vote. */
  kind: "card" | "shaft" = "card";
  private offer: Offer | null = null;
  private mine = "";
  private timer: HTMLElement | null = null;
  private hideT = 0;

  get open() { return !this.el.classList.contains("hidden"); }

  constructor() {
    this.el.addEventListener("keydown", (e) => {
      if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
    });
    window.addEventListener("keydown", (e) => {
      if (!this.open || !this.offer || this.offer.picked || e.repeat) return;
      const i = ["Digit1", "Digit2", "Digit3", "Numpad1", "Numpad2", "Numpad3"].indexOf(e.code) % 3;
      if (i < 0 || e.code === "") return;
      const c = this.offer.offers[i];
      if (c) { e.stopImmediatePropagation(); e.preventDefault(); this.vote(c.id); }
    }, true);
  }

  /** Set for the first floor of a run: the draft opens by saying, plainly, that the player just won something. */
  win = "";
  private vote(id: string) { this.mine = id; this.onVote(id); this.render(); }

  private solo = false;
  show(m: Offer, selfId: string, names: Map<string, string>, kind: "card" | "shaft" = "card") {
    this.solo = names.size <= 1;
    window.clearTimeout(this.hideT);
    const switched = this.kind !== kind;
    this.kind = kind;
    this.el.dataset.kind = kind;
    this.el.setAttribute("aria-label", kind === "card" ? "Choose a Dread Card" : "Choose a shaft");
    if (switched || !this.offer || this.offer.floor !== m.floor || this.el.classList.contains("hidden")) this.mine = "";
    this.offer = m;
    if (m.votes?.[selfId]) this.mine = m.votes[selfId]!;
    this.deadlineAt = performance.now() + m.deadlineMs;
    this.names = names;
    this.el.classList.remove("hidden");
    this.render();
    if (m.picked) this.hideT = window.setTimeout(() => this.hide(), 1800);
  }
  private deadlineAt = 0;
  /** A room pause froze the server's draft timer for `ms`: keep the on-screen countdown in step. */
  shift(ms: number) { this.deadlineAt += ms; }
  private names = new Map<string, string>();

  hide() { window.clearTimeout(this.hideT); this.offer = null; this.mine = ""; this.el.classList.add("hidden"); clear(this.el); }

  tick() {
    if (!this.open || !this.offer || this.offer.picked || !this.timer) return;
    this.timer.textContent = `${Math.max(0, Math.ceil((this.deadlineAt - performance.now()) / 1000))}s`;
  }

  private render() {
    const m = this.offer; if (!m) return;
    const active = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const focusCard = active && this.el.contains(active) ? active.getAttribute("data-card") : null;
    clear(this.el);
    const tally = new Map<string, number>();
    for (const id of Object.values(m.votes ?? {})) tally.set(id, (tally.get(id) ?? 0) + 1);
    if (this.mine && !Object.values(m.votes ?? {}).includes(this.mine)) tally.set(this.mine, (tally.get(this.mine) ?? 0) + 1);
    this.timer = h("b", { class: "cd-time" }, "");
    const cards = m.offers.map((c, i) => h("button", {
      class: `cd-card${c.boon ? " boon" : " curse"}${this.mine === c.id ? " mine" : ""}${m.picked === c.id ? " picked" : ""}${m.picked && m.picked !== c.id ? " lost" : ""}`,
      type: "button", "data-card": c.id, disabled: !!m.picked, on: { click: () => this.vote(c.id) },
    }, h("span", { class: "cd-k" }, String(i + 1)), this.kind === "card" ? renderCardArt(c.id, !!c.boon) : null, h("b", { class: "cd-n" }, c.name), this.kind === "card" ? h("i", { class: "cd-s" }, cardLine(c.id)) : null, h("span", { class: "cd-d" }, c.desc),
      h("span", { class: "cd-v" }, tally.get(c.id) ? `${tally.get(c.id)} vote${tally.get(c.id)! > 1 ? "s" : ""}` : "")));
    this.el.append(h("div", { class: "px cd-box" },
      this.win && this.kind === "card" && m.floor === 1 ? h("div", { class: "cd-win", role: "status" }, h("b", null, "FLOOR 1 CLEARED"), h("span", null, this.win)) : null,
      h("div", { class: "cd-h" }, h("span", { class: "k" }, this.kind === "card" ? "DREAD CARD" : "THE SHAFT"), h("b", null, m.picked ? (this.solo ? "Chosen" : "The squad has chosen") : this.kind === "card" ? "Choose what follows you down" : "Choose the way down"), this.timer),
      h("div", { class: "cd-row" }, ...cards),
      h("div", { class: "cd-f" }, m.picked ? "Descending..." : this.mine ? (this.solo ? "Descending..." : "Vote cast. Majority wins, the host breaks ties.") : this.kind === "card" ? `${touch() ? "Tap" : "Press 1-3 or tap"} a card. ${this.solo ? "Wait and the first is taken." : "No vote picks the first."}` : `${touch() ? "Tap" : "Press 1-2 or tap"} a shaft. ${this.solo ? "Wait and you take the safe one." : "No vote takes the safe one."}`)));
    if (focusCard && !m.picked) {
      const esc = typeof globalThis.CSS?.escape === "function" ? globalThis.CSS.escape(focusCard) : focusCard.replace(/"/g, '\\"');
      const target = this.el.querySelector(`[data-card="${esc}"]`) as HTMLButtonElement | null;
      if (target && !target.disabled) target.focus();
    }
    this.tick();
  }
}
