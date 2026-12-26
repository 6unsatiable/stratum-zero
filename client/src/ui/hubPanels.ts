import "./hubPanels.css";
import { MAX_RANK, UNLOCKS, type UnlockDef, daysWorked } from "@stratum/shared";
import { h, clear } from "./dom";
import { meta, mutatorCatalog, togglePick, prunePicks, scoreMultOf, rankTitle, xpFill, unlockName, nextUnlockTease, MAX_PICKED_MUTATORS, type MutatorInfo } from "../game/meta";

/** Hub depth panels: rank, orders, mutator picker, xp bar. Pure DOM; state that must survive lobby re-renders lives at module level. */

let picked: string[] = [];
/** Mutators the host has chosen for the next run (already rank-pruned). Read by the start button wiring. */
export const selectedMutators = (): string[] => { picked = prunePicks(picked, meta.progress.rank); return [...picked]; };

const pct = (x: number) => `${Math.round(x * 100)}%`;
const multText = (m: number) => `x${m.toFixed(2).replace(/0$/, "").replace(/\.0$/, "")}`;

/** Thin XP bar. `fill` 0..1. */
export function xpBarEl(fill: number, label?: string): HTMLElement {
  return h("div", { class: "xpbar", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(fill * 100) },
    h("i", { style: { width: pct(fill) } }), label ? h("span", null, label) : null);
}

/** B22: Full 60-rank unlock track overlay (earned vs locked, kind badges, closes via 44px X, backdrop, or Esc). */
export function buildRankTrack(currentRank: number, onClose?: () => void): HTMLElement {
  const byRank = new Map<number, UnlockDef[]>();
  for (const u of UNLOCKS) {
    const list = byRank.get(u.rank) ?? [];
    list.push(u);
    byRank.set(u.rank, list);
  }
  const rows: HTMLElement[] = [];
  for (let r = 1; r <= MAX_RANK; r++) {
    const items = byRank.get(r);
    if (!items && r !== currentRank && r % 10 !== 0 && r !== 1) continue;
    const done = r <= currentRank, now = r === currentRank;
    rows.push(h("div", { class: `rt-row${done ? " done" : ""}${now ? " now" : ""}`, "data-rank": String(r) },
      h("div", { class: "rt-r" }, h("b", null, `R${r}`), h("small", null, rankTitle(r))),
      h("div", { class: "rt-items" }, ...(items ? items.map((u) =>
        h("div", { class: "rt-u" }, h("span", { class: "rt-k" }, u.kind.replace("_", " ")), h("b", null, u.name), h("small", null, u.desc))
      ) : [h("span", { class: "rt-mil" }, now ? "Current rank" : `Milestone — ${rankTitle(r)}`)]))));
  }
  const list = h("div", { class: "rt-list" }, ...rows);
  const closeBtn = h("button", { class: "btn small rt-close", id: "rank-track-close", type: "button", "aria-label": "Close rank track", on: { click: () => onClose?.() } }, "× Close");
  return h("div", { class: "px rt-box", role: "dialog", "aria-modal": "true", "aria-label": "Rank unlock track" },
    h("div", { class: "rt-head" }, h("div", null, h("span", { class: "k" }, `PROGRESSION (1-${MAX_RANK})`), h("b", null, `RANK ${currentRank} · ${rankTitle(currentRank)}`)), closeBtn),
    list);
}

let trackOverlay: HTMLElement | null = null;
let closeTrack: (() => void) | null = null;
export function openRankTrack(currentRank: number) {
  closeTrack?.();
  const prevFocus = typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const close = () => {
    trackOverlay?.remove(); trackOverlay = null; closeTrack = null;
    window.removeEventListener("keydown", onKey, true);
    if (prevFocus && prevFocus.isConnected) prevFocus.focus();
  };
  const onKey = (e: KeyboardEvent) => { if (e.code === "Escape") { e.stopPropagation(); close(); } };
  const wrap = h("div", { class: "rt-overlay", id: "rank-track-modal" }, buildRankTrack(currentRank, close));
  wrap.addEventListener("pointerdown", (e) => { if (e.target === wrap) close(); });
  window.addEventListener("keydown", onKey, true);
  (document.getElementById("ui") ?? document.body).append(wrap);
  trackOverlay = wrap;
  closeTrack = close;
  (wrap.querySelector("#rank-track-close") as HTMLElement | null)?.focus();
  const cur = wrap.querySelector(`.rt-row[data-rank="${Math.max(1, currentRank)}"]`) as HTMLElement | null;
  cur?.scrollIntoView?.({ block: "center" });
}

/** Compact rank chip for the top of the Descend tab: rank, title, xp bar, streak flame, and 60-rank track button. */
export function rankChip(loggedIn: boolean): HTMLElement {
  const p = meta.progress;
  const trackBtn = h("button", { class: "rt-btn", id: "rank-track-btn", type: "button", on: { click: () => openRankTrack(loggedIn ? p.rank : 0) } }, "60 Ranks");
  if (!loggedIn) return h("div", { class: "rankchip guest" }, h("div", { class: "rc-top" }, h("span", { class: "k" }, "RANK"), h("span", null, "Sign in to earn rank and unlocks"), trackBtn));
  const tease = nextUnlockTease(p.rank);
  const st = p.streak && p.streak.n > 0 ? p.streak : null;
  return h("div", { class: "rankchip" },
    h("div", { class: "rc-top" },
      h("b", { class: "rc-rank" }, `RANK ${p.rank}`), h("span", { class: "rc-title" }, rankTitle(p.rank)),
      st ? h("span", { class: "rc-streak", title: "Days you have finished today's mine" }, `${daysWorked(st)} days worked`) : null,
      trackBtn),
    xpBarEl(xpFill(p.xpInto, p.xpNeed), p.xpNeed > 0 ? `${Math.round(p.xpInto)} / ${p.xpNeed} xp` : undefined),
    tease ? h("div", { class: "rc-next" }, `Next unlock: rank ${tease.rank} - ${tease.name}`) : null);
}

/** Shift orders (daily/weekly quests) with progress bars. Returns null when there is nothing to show. */
export function ordersPanel(): HTMLElement | null {
  const q = meta.progress.quests;
  if (!q || !q.active.length) return null;
  return h("div", { class: "orders" }, h("span", { class: "k" }, "SHIFT ORDERS"),
    ...q.active.slice(0, 6).map((o) => h("div", { class: `order${o.done ? " done" : ""}` },
      h("span", { class: "o-name" }, `${o.weekly ? "Weekly: " : ""}${unlockName(o.id)}`),
      xpBarEl(xpFill(o.progress, o.target), `${Math.min(o.progress, o.target)} / ${o.target}`),
      o.done ? h("em", null, o.claimed ? "claimed" : "done") : null)));
}

/** Mutator picker: collapsed chip row with a score multiplier; expands to a grid of 44px toggles. Max 3, locked ones show their rank. */
/** Picker disclosure state lives at module level: the lobby re-renders on every roster/profile message and used to snap the picker shut mid-selection. */
let pickerOpen = false;
export function mutatorPicker(onChange?: (ids: string[]) => void): HTMLElement {
  const root = h("div", { class: "mutpick" });
  root.addEventListener("keydown", (e) => {
    if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault();
  });
  let note = "";
  const paint = () => {
    const active = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const focusKey = active && root.contains(active) ? (active.getAttribute("data-mut") ?? (active.classList.contains("mp-head") ? "__head__" : null)) : null;
    clear(root);
    const rank = meta.progress.rank;
    const cat = mutatorCatalog();
    picked = prunePicks(picked, rank, cat);
    const mult = scoreMultOf(picked, cat);
    const today = meta.today?.mutators ?? [];
    root.append(h("button", { class: `mp-head${pickerOpen ? " open" : ""}`, type: "button", "aria-expanded": String(pickerOpen), on: { click: () => { pickerOpen = !pickerOpen; note = ""; paint(); } } },
      h("span", { class: "k" }, "MUTATORS"),
      h("span", { class: "mp-sum" }, picked.length ? picked.map((id) => cat.find((m) => m.id === id)?.name ?? id).join(" + ") : "none"),
      h("b", { class: `mp-mult${picked.length ? " on" : ""}` }, multText(mult))));
    if (today.length) root.append(h("div", { class: "mp-today" }, "Today: " + today.map((id) => cat.find((m) => m.id === id)?.name ?? unlockName(id)).join(" + ")));
    if (pickerOpen) {
      const grid = h("div", { class: "mp-grid" });
      for (const m of cat) grid.append(chip(m, rank));
      root.append(grid, h("div", { class: "hint mp-note" }, note || `Pick up to ${MAX_PICKED_MUTATORS}. Harder run, bigger cash and xp payout (max x3).`));
    }
    if (focusKey) {
      const target = focusKey === "__head__"
        ? root.querySelector(".mp-head")
        : root.querySelector(`[data-mut="${focusKey.replace(/"/g, '\\"')}"]`) ?? root.querySelector(".mp-head");
      (target as HTMLElement | null)?.focus();
    }
  };
  const chip = (m: MutatorInfo, rank: number): HTMLElement => {
    const locked = m.unlockRank > rank, on = picked.includes(m.id);
    return h("button", {
      class: `mp-chip${on ? " on" : ""}${locked ? " locked" : ""}`, type: "button", "data-mut": m.id, "aria-pressed": String(on), title: m.desc,
      on: { click: () => {
        const r = togglePick(picked, m.id, rank, cat0());
        picked = r.next;
        note = r.why === "locked" ? `${m.name} unlocks at rank ${m.unlockRank}.` : r.why === "full" ? `Max ${MAX_PICKED_MUTATORS} mutators.` : r.why === "conflict" ? `${m.name} conflicts with a picked mutator.` : on ? "" : m.desc;
        onChange?.([...picked]); paint();
      } },
    }, h("span", { class: "mc-n" }, locked ? `Rank ${m.unlockRank}` : m.name), locked ? h("small", null, m.name) : h("small", null, `+${Math.round(m.scoreMult * 100)}%`));
  };
  const cat0 = () => mutatorCatalog();
  paint();
  let seen = false;
  queueMicrotask(() => { seen = true; });
  const unsub = meta.subscribe(() => { if (root.isConnected) { seen = true; paint(); } else if (seen) unsub(); }); // drop the listener once the lobby re-rendered it away
  return root;
}

/** Read-only chip row of the mutators the host picked (non-host squad members, from `lobby.mutators`). */
export function mutatorChips(ids: readonly string[] | undefined): HTMLElement | null {
  if (!ids || !ids.length) return null;
  const cat = mutatorCatalog();
  return h("div", { class: "mp-readonly" }, h("span", { class: "k" }, "MUTATORS"),
    ...ids.slice(0, MAX_PICKED_MUTATORS).map((id) => h("span", { class: "mp-tag" }, cat.find((m) => m.id === id)?.name ?? unlockName(id))),
    h("b", { class: "mp-mult on" }, multText(scoreMultOf(ids, cat))));
}

/** Names of unlocks for the recap reveal. */
export const unlockNames = (ids: readonly string[]): string[] => ids.map(unlockName);
