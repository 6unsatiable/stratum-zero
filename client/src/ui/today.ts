/** "Today in the mine": the front-screen entry to the daily, and the weekly contract beside it. */
import { MUTATORS, dailyId, dailyMutators, dailyName, daysWorked, seasonalMutatorForDate, seasonalMutatorNames, seasonalScoreMult, weeklyId, weeklyMutators } from "@stratum/shared";
import { meta } from "../game/meta";
import { account } from "../net/account";
import { h, money } from "./dom";

const KEY = "stratum.todayBest";
const names = (ids: string[]) => ids.map((id) => MUTATORS.find((m) => m.id === id)?.name ?? id).join(" + ");
const day = () => meta.today?.dayId || dailyId();

/** Deepest floor this device has reached in today's mine (guests have no board place, so this is theirs). */
function localBest(id: string): number {
  try { const j = JSON.parse(localStorage.getItem(KEY) ?? "null") as { day?: string; floor?: number } | null; return j?.day === id ? Number(j.floor) || 0 : 0; } catch { return 0; }
}
export function recordTodayBest(id: string, floor: number): void {
  if (floor <= localBest(id)) return;
  try { localStorage.setItem(KEY, JSON.stringify({ day: id, floor })); } catch { /* private mode */ }
}

type Row = { name: string; floor: number };
let board: { day: string; at: number; rows: Row[] } | null = null;

/** Name, twists and your best in one line each: used by the title button. */
export function todaySummary(): { name: string; line: string } {
  const id = day(), best = localBest(id);
  return { name: dailyName(id), line: names(dailyMutators(id)) + (best ? ` - your best: floor ${best}` : "") };
}

export function todayCard(play: (weekly: boolean) => void, busy: boolean): HTMLElement {
  const id = day(), week = meta.today?.weekId || weeklyId();
  const boardEl = h("div", { class: "today-board" });
  const paintBoard = () => {
    const rows = board?.day === id ? board.rows : [];
    const mine = account.loggedIn ? rows.find((r) => r.name === account.username)?.floor ?? 0 : 0;
    const best = Math.max(localBest(id), mine);
    const days = account.loggedIn ? daysWorked(meta.progress.streak) : 0;
    const you = [best ? `Your best: floor ${best}` : "Not tried yet", days ? `${days} day${days === 1 ? "" : "s"} worked` : ""].filter(Boolean).join(" - ");
    boardEl.replaceChildren(
      h("div", { class: best || days ? "" : "today-none" }, you),
      rows.length ? h("div", { class: "dim" }, rows.slice(0, 3).map((r, i) => `${i + 1}. ${String(r.name).slice(0, 16)} F${Math.round(r.floor)}`).join("  ")) : "",
      !account.loggedIn ? h("div", { class: "dim today-signin" }, "Sign in to put your name on the board.") : "");
  };
  paintBoard();
  if (!board || board.day !== id || Date.now() - board.at > 30_000) {
    fetch("/api/daily/board", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j: { rows?: Row[] } | null) => {
      if (!j?.rows) return;
      board = { day: id, at: Date.now(), rows: j.rows }; paintBoard();
    }).catch(() => {});
  }
  const weekBest = meta.career?.weeklyBest?.[week] ?? 0;
  const season = seasonalMutatorForDate();
  const seasonMult = seasonalScoreMult();
  return h("div", { class: "today" },
    h("span", { class: "k" }, "TODAY IN THE MINE"),
    h("b", { class: "today-name" }, dailyName(id)),
    h("div", { class: "today-twists" }, names(meta.today?.mutators.length ? meta.today.mutators : dailyMutators(id))),
    boardEl,
    h("button", { class: "btn", id: "today-play", type: "button", disabled: busy, on: { click: () => play(false) } }, "Go down today's mine"),
    h("div", { class: "today-week" },
      h("span", null, h("b", null, "Weekly contract: "), names(meta.today?.weeklyMutators?.length ? meta.today.weeklyMutators : weeklyMutators(week)), weekBest ? ` - best ${money(weekBest)}` : ""),
      h("button", { class: "btn small ghost", id: "weekly-play", type: "button", disabled: busy, on: { click: () => play(true) } }, "Take it")),
    h("div", { class: "today-season dim", id: "today-season", title: season.tagline, style: { marginTop: "0.45em", fontSize: "0.86em" } },
      h("b", null, `Seasonal shift (${season.name}): `), `${seasonalMutatorNames(season)} (x${seasonMult.toFixed(2)})`));
}
