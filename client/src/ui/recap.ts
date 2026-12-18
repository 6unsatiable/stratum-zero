import { ITEMS, type RunStats } from "@stratum/shared";
import type { PlayerStat, RunSummary } from "../game/runTracker";
import { archetypeSketch } from "../world/entityVisuals";
import { h, clear, money } from "./dom";
import { itemIcon } from "./icons";

export interface RecapData {
  /** "extract" / "wipe" = the run is over; "died" = you are out but the squad fights on */
  kind: "extract" | "wipe" | "died";
  floor: number; earned: number; banked: number; carried: number; stash: number;
  summary: RunSummary;
  /** authoritative server stats for this player (run_end.stats), when the server sent them */
  stats?: RunStats;
  /** names of achievements earned this run */
  marks?: string[];
}

const fmtTime = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const stateWord: Record<PlayerStat["state"], string> = { alive: "ALIVE", down: "DOWN", dead: "LOST" };

/** Squad table (also reused as the in-run scoreboard). */
export function squadTable(players: PlayerStat[], extra?: (p: PlayerStat) => string): HTMLElement {
  return h("table", { class: "squad" },
    h("thead", null, h("tr", null, h("th", null, "Miner"), h("th", null, "Status"), h("th", null, "Walked"), h("th", null, "Downs"), extra ? h("th", null, "") : null)),
    h("tbody", null, ...players.map((p) => h("tr", { class: `${p.self ? "self " : ""}${p.state}` },
      h("td", null, p.name + (p.self ? " (you)" : "")), h("td", { class: "st" }, stateWord[p.state]), h("td", null, `${Math.round(p.distance)} m`), h("td", null, String(p.downs)), extra ? h("td", null, extra(p)) : null))));
}

/** Recap shown when the run ends, or when you die while the squad plays on. Keeps the e2e-facing ids/classes of the old summary. */
export class RecapPanel {
  readonly el = h("div", { class: "runend recap hidden" });
  onLobby: () => void = () => {};
  onLeave: () => void = () => {};
  onSpectate: () => void = () => {};
  private raf = 0;
  private kind: RecapData["kind"] | null = null;

  show(r: RecapData, canLobby: boolean) {
    cancelAnimationFrame(this.raf); clear(this.el);
    this.kind = r.kind;
    const sm = r.summary, ok = r.kind === "extract", died = r.kind === "died";
    const earned = h("b", { class: "big" }, money(0));
    const stash = h("b", null, money(r.stash - r.earned));
    const killer = sm.killedBy;
    const killId = killer?.id;
    const cause = h("div", { class: "cause" },
      killId ? (() => { const c = document.createElement("canvas"); const src = archetypeSketch(killId, 0); c.width = src.width; c.height = src.height; c.className = "cause-art"; const g = c.getContext("2d")!; g.fillStyle = "#d8cfb4"; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0); return c; })() : null,
      h("div", null, h("span", { class: "k" }, ok ? "HOW YOU SURVIVED" : "WHAT KILLED YOU"), h("b", null, ok ? (sm.collapsed ? "You beat the collapse" : "You made the lift") : killer ? killer.label : r.kind === "wipe" ? "The squad fell around you" : "The mine"),
        killer?.kind === "phantom" ? h("small", null, "Hallucinations bruise only the one who sees them.") : killer?.kind === "bleed" ? h("small", null, "A teammate with a Med Kit could have stabilised you.") : null));
    const luc = sm.lucidityLoss.slice(0, 4);
    const maxL = Math.max(1, ...luc.map((l) => l.amount));
    const lostItems = sm.lostItems.filter((i) => i.itemId);
    const title = ok ? "EXTRACTED" : died ? "YOU DIED" : "SQUAD LOST";
    const sub = ok ? "The lift groans upward. Daylight, finally." : died ? "The squad is still down there. Watch over them." : "The mine keeps what you carried. Only banked loot comes home.";
    this.el.append(h("div", { class: `px runbox ${ok ? "good" : "bad"}${died ? " died" : ""}` },
      h("div", { class: "rtitle" }, title), h("div", { class: "rsub" }, sub), cause,
      h("div", { class: "rgrid" },
        h("div", null, h("span", { class: "k" }, "DEEPEST FLOOR"), h("b", null, String(r.floor))),
        h("div", null, h("span", { class: "k" }, "BANKED"), h("b", { class: "banked" }, money(r.banked))),
        h("div", null, h("span", { class: "k" }, ok ? "CARRIED OUT" : "LOST CARRYING"), h("b", { class: ok ? "carried" : "lost" }, money(r.carried)))),
      lostItems.length && !ok ? h("div", { class: "lostitems" }, h("span", { class: "k" }, "LEFT BEHIND"), ...lostItems.map((i) => h("span", { class: "kititem", title: ITEMS[i.itemId]?.name }, itemIcon(i.itemId)))) : null,
      h("div", { class: "rstats" },
        h("div", null, h("span", { class: "k" }, "TIME"), h("b", null, fmtTime(sm.durationMs))),
        h("div", null, h("span", { class: "k" }, "LOOT TAKEN"), h("b", null, String(sm.lootCount))),
        h("div", null, h("span", { class: "k" }, "LOWEST LUCIDITY"), h("b", null, String(sm.lowestLucidity))),
        h("div", null, h("span", { class: "k" }, "TIMES DOWN"), h("b", null, String(r.stats?.downs ?? sm.downs)))),
      r.stats ? h("div", { class: "rstats five" },
        h("div", null, h("span", { class: "k" }, "KILLS"), h("b", null, String(r.stats.killsTotal))), h("div", null, h("span", { class: "k" }, "REVIVES"), h("b", null, String(r.stats.revives))),
        h("div", null, h("span", { class: "k" }, "ORE MINED"), h("b", null, String(r.stats.oreMined))), h("div", null, h("span", { class: "k" }, "SECRETS"), h("b", null, String(r.stats.secretsFound))),
        h("div", null, h("span", { class: "k" }, "DAMAGE TAKEN"), h("b", null, String(Math.round(r.stats.damageTaken))))) : null,
      r.marks && r.marks.length ? h("div", { class: "newmarks" }, h("span", { class: "k" }, "MARKS EARNED"), h("b", null, r.marks.join(", "))) : null,
      luc.length ? h("div", { class: "lucloss" }, h("span", { class: "k" }, "WHERE YOUR LUCIDITY WENT"),
        ...luc.map((l) => h("div", { class: "lrow" }, h("span", null, l.cause), h("div", { class: "lbar" }, h("i", { style: { width: `${Math.round((l.amount / maxL) * 100)}%` } })), h("em", null, `-${Math.round(l.amount)}`)))) : null,
      sm.players.length > 1 ? h("div", { class: "squadwrap" }, h("span", { class: "k" }, "SQUAD"), squadTable(sm.players)) : null,
      died ? null : h("div", { class: "rmoney" }, h("div", { class: "rearn" }, h("span", { class: "k" }, "EARNED"), earned), h("div", { class: "rstash" }, h("span", { class: "k" }, "STASH"), stash)),
      h("div", { class: "rbtns" },
        died ? h("button", { class: "btn primary", type: "button", id: "recap-spectate", "data-autofocus": "1", on: { click: () => this.onSpectate() } }, "Spectate squad") : null,
        !died && canLobby ? h("button", { class: "btn primary", type: "button", id: "back-lobby", "data-autofocus": "1", on: { click: () => this.onLobby() } }, "Back to Squad") : null,
        h("button", { class: "btn", type: "button", id: "leave-hub", on: { click: () => this.onLeave() } }, died ? "Leave run" : "Surface Hub (Shop)"))));
    this.el.classList.remove("hidden");
    if (!died) {
      const t0 = performance.now();
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / 1400), e = 1 - (1 - k) ** 3;
        earned.textContent = money(r.earned * e); stash.textContent = money(r.stash - r.earned + r.earned * e);
        if (k < 1) this.raf = requestAnimationFrame(step);
      };
      this.raf = requestAnimationFrame(step);
    }
  }
  hide() { cancelAnimationFrame(this.raf); this.el.classList.add("hidden"); this.kind = null; }
  get visible() { return !this.el.classList.contains("hidden"); }
  get isDeathCard() { return this.visible && this.kind === "died"; }
}

/** Hold-to-show squad scoreboard during a run. */
export class Scoreboard {
  readonly el = h("div", { class: "scoreboard hidden" });
  private key = "";
  show(on: boolean) { this.el.classList.toggle("hidden", !on); if (!on) this.key = ""; }
  get visible() { return !this.el.classList.contains("hidden"); }
  update(players: PlayerStat[], floor: number, elapsed: number, rtts: Map<string, number>) {
    const key = JSON.stringify([players.map((p) => [p.id, p.state, Math.round(p.distance / 5), p.downs]), floor, Math.floor(elapsed / 1000)]);
    if (key === this.key) return; this.key = key;
    clear(this.el);
    this.el.append(h("div", { class: "px sbox" }, h("div", { class: "sbh" }, h("b", null, "SQUAD"), h("span", { class: "k" }, `FLOOR ${floor} - ${fmtTime(elapsed)}`)),
      squadTable(players, (p) => { const r = rtts.get(p.id); return r ? `${r}ms` : ""; })));
  }
}
