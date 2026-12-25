import { ITEMS, bestMismatch, formatMismatchShare, formatShareRecapCard, formatWhatYouNoticed, pickEpitaph, sightingLine, type RunStats, type RunRewards, type PrivateSighting } from "@stratum/shared";
import { challengeLine, dailyLinkQuery } from "@stratum/shared";
import { playerName } from "../net/account";
import { nextGoal } from "./deathBeat";
import { meta } from "../game/meta";
import { Social } from "./social";
import { getLastStandScars, resetLastStandScars } from "../fx/feedback";
import type { PlayerStat, RunSummary } from "../game/runTracker";
import { archetypeSketch } from "../world/entityVisuals";
import { h, clear, money } from "./dom";
import { itemIcon } from "./icons";
import { xpBarEl, unlockNames } from "./hubPanels";
import { rankTitle, xpFill, nextUnlockTease } from "../game/meta";
import { BEAST_BY_ID } from "../game/lore";
import { OCCUPANT_BEAST, journal } from "../game/journal";

export interface RecapData {
  /** "extract" / "wipe" = the run is over; "died" = you are out but the squad fights on */
  kind: "extract" | "wipe" | "died";
  floor: number; earned: number; banked: number; carried: number; stash: number; salvaged?: number;
  summary: RunSummary;
  mode?: string; dailyId?: string;
  /** authoritative server stats for this player (run_end.stats), when the server sent them */
  stats?: RunStats;
  /** names of achievements earned this run */
  marks?: string[];
  /** run_end.rewards: xp / rank / unlock result (accounts only). Absent for guests and old servers: no XP section is drawn. */
  rewards?: RunRewards;
  /** run_end.score: mutator-weighted score */
  score?: number;
  /** run_end.sightings: private sights of every miner, revealed at the end ("What did you see?") */
  sightings?: PrivateSighting[];
  selfId?: string;
  /** squad room code for the join link on the share card (absent for solo) */
  roomCode?: string;
}

/** The "WHAT DID YOU SEE?" block: private sights listed side by side. Null when nothing was logged. */
export function sightingsSection(r: RecapData): HTMLElement | null {
  const list = r.sightings ?? [];
  if (!list.length) return null;
  const squad = Math.max(1, r.summary.players.length);
  const shown = [...list].sort((a, b) => (a.playerId === r.selfId ? -1 : 0) - (b.playerId === r.selfId ? -1 : 0) || a.tMs - b.tMs).slice(0, 6);
  return h("div", { class: "recap-sights", id: "recap-sights" },
    h("span", { class: "k" }, "WHAT DID YOU SEE?"),
    ...shown.map((x) => h("div", { class: `sight${x.caught ? " caught" : ""}` }, sightingLine(x, r.selfId ?? "", squad), x.caught ? " You caught it." : "")));
}

/** Build the XP section: bar fills from where the run started, flashes and wraps on each rank-up, then stamps each unlock. Tap to skip. */
function xpSection(r: RunRewards, setRaf: (id: number) => void): HTMLElement {
  const span = Math.max(1, r.xpNeed ?? 1);
  const from = r.xpFrom !== undefined ? xpFill(r.xpFrom, span) : 0;
  const to = r.xpTo !== undefined ? xpFill(r.xpTo, span) : 1;
  const ups = Math.max(0, Math.min(6, r.rankTo - r.rankFrom));
  const bar = xpBarEl(from, r.xpTo !== undefined && r.xpNeed ? `${Math.round(r.xpTo)} / ${r.xpNeed} xp` : undefined);
  const fillEl = bar.querySelector("i") as HTMLElement;
  const rankEl = h("b", null, `RANK ${r.rankFrom}`);
  const titleEl = h("span", { class: "rc-title" }, rankTitle(r.rankFrom));
  const b = r.breakdown;
  const src: Array<[string, number | undefined]> = b ? [["floors", b.floor], ["loot", b.loot], ["kills", b.kills], ["orders", b.contracts], ["marks", b.achievements], ["days worked", b.streak]] : [];
  const tease = nextUnlockTease(r.rankTo);
  const stamps = h("div", { class: "rxp-unlocks" });
  const names = unlockNames(r.unlocks.slice(0, 8));
  const el = h("div", { class: "rxp", id: "recap-xp", title: "Tap to skip" },
    h("div", { class: "rxp-top" }, rankEl, titleEl, h("span", { class: "gain" }, `+${Math.round(r.xp)} xp`), r.mult && r.mult > 1.001 ? h("span", { class: "rxp-mult" }, `mutators x${r.mult.toFixed(2)}`) : null),
    bar,
    src.some(([, v]) => v) ? h("div", { class: "rxp-src" }, ...src.filter(([, v]) => v).map(([n, v]) => h("span", null, `${n} +${Math.round(v!)}`))) : null,
    stamps,
    tease ? h("div", { class: "rxp-next" }, `Next unlock: rank ${tease.rank} - ${tease.name}`) : null);
  const showStamps = (animate: boolean) => {
    clear(stamps);
    names.forEach((n, i) => stamps.append(h("span", { class: "stamp", style: animate ? { animationDelay: `${i * 0.35}s` } : { animation: "none" } }, `Unlocked: ${n}`)));
  };
  let done = false, rank = r.rankFrom;
  const finish = () => {
    done = true; fillEl.style.transition = "none"; fillEl.style.width = `${Math.round(to * 100)}%`;
    rank = r.rankTo; rankEl.textContent = `RANK ${rank}`; titleEl.textContent = rankTitle(rank); showStamps(false);
  };
  el.addEventListener("click", () => { if (!done) finish(); });
  // segments: [startFill, endFill, rankAfter]
  const segs: Array<[number, number, number]> = [];
  let a = from;
  for (let i = 0; i < ups; i++) { segs.push([a, 1, r.rankFrom + i + 1]); a = 0; }
  segs.push([a, to, r.rankTo]);
  const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) { finish(); return el; }
  let si = 0, t0 = performance.now() + 250; const SEG = 650;
  const step = () => {
    if (done) return;
    const now = performance.now();
    if (now >= t0) {
      const seg = segs[si]!; const k = Math.min(1, (now - t0) / SEG), e = 1 - (1 - k) ** 2;
      fillEl.style.transition = "none"; fillEl.style.width = `${Math.round((seg[0] + (seg[1] - seg[0]) * e) * 100)}%`;
      if (k >= 1) {
        if (si < segs.length - 1) { bar.classList.remove("flash"); void bar.offsetWidth; bar.classList.add("flash"); rank = seg[2]; rankEl.textContent = `RANK ${rank}`; titleEl.textContent = rankTitle(rank); si++; t0 = now + 200; }
        else { finish(); showStamps(true); return; }
      }
    }
    setRaf(requestAnimationFrame(step));
  };
  setRaf(requestAnimationFrame(step));
  return el;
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
let chalkSessionCounts: Partial<Record<"safe" | "danger" | "verified" | "question", number>> = {};
export function noteChalkPlaced(kind: "safe" | "danger" | "verified" | "question") {
  chalkSessionCounts[kind] = (chalkSessionCounts[kind] ?? 0) + 1;
}
export function resetChalkCounts() { chalkSessionCounts = {}; }

/** S21: compact chalk summary card for recap when marks were placed this run. */
export function chalkRecapCard(counts: Partial<Record<"safe" | "danger" | "verified" | "question", number>>): HTMLElement | null {
  const s = counts.safe ?? 0, d = counts.danger ?? 0, v = counts.verified ?? 0, q = counts.question ?? 0;
  const total = s + d + v + q;
  if (total <= 0) return null;
  return h("div", { class: "recap-chalk", style: { fontSize: "0.84em", opacity: "0.88", marginBottom: "0.35em", color: "#e8dfc8" } },
    `Chalk left on the walls (${total}): ${s} safe · ${d} danger · ${v} verified · ${q} ?`);
}

export class RecapPanel {
  readonly el = h("div", { class: "runend recap hidden" });
  /** `again` = the player asked for another descent straight from a wipe */
  onLobby: (again: boolean) => void = () => {};
  /** squad recap: back to the room, ready up (host: go once everyone has) */
  onSameCrew: () => void = () => {};
  onLeave: () => void = () => {};
  onSpectate: () => void = () => {};
  /** set by the game: when it returns true the guest sees a "Save your progress" button that opens account creation. */
  canSaveProgress: () => boolean = () => false;
  onSaveProgress: () => void = () => {};
  private raf = 0;
  private xpRaf = 0;
  private kind: RecapData["kind"] | null = null;

  show(r: RecapData, canLobby: boolean) {
    cancelAnimationFrame(this.raf); cancelAnimationFrame(this.xpRaf); clear(this.el);
    this.kind = r.kind;
    const sm = r.summary, ok = r.kind === "extract", died = r.kind === "died";
    const earned = h("b", { class: "big" }, money(0));
    const stash = h("b", null, money(r.stash - r.earned));
    const killer = sm.killedBy;
    const killId = killer?.id;
    const beast = killId ? BEAST_BY_ID.get(killId) ?? (killId === "occupant" ? OCCUPANT_BEAST : undefined) : undefined;
    const lone = sm.players.length <= 1;
    const beastTip = (lone ? beast?.soloCounter : undefined) ?? beast?.counter[killId === "mimic" && lone ? 1 : 0]; // the Doppelganger's first tip needs a teammate
    const oneTip = ok
      ? (r.carried > 0 ? "Bank at the Freight Elevator on even floors before pushing deeper." : "Higher floors multiply banked loot — bring flares to steady Lucidity.")
      : beastTip ?? (killer?.kind === "phantom" ? sm.players.length <= 1 ? "Hold Reality Check on anything that looks wrong." : "Hold Reality Check with a clear-minded teammate to shatter hallucinations."
        : killer?.kind === "bleed" ? sm.players.length <= 1 ? "Keep a Med Kit on your toolbar and use it before you bleed out." : "A teammate with a Med Kit can stabilise you before you bleed out."
        : "Bank carried loot at the Freight Elevator. A wipe salvages only a quarter of what you carry.");
    const cause = h("div", { class: "cause" },
      killId ? (() => { const c = document.createElement("canvas"); const src = archetypeSketch(killId, 0); c.width = src.width; c.height = src.height; c.className = "cause-art"; const g = c.getContext("2d")!; g.fillStyle = "#d8cfb4"; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0); return c; })() : null,
      h("div", null, h("span", { class: "k" }, ok ? "HOW YOU SURVIVED" : "WHAT KILLED YOU"), h("b", null, ok ? (sm.collapsed ? "You beat the collapse" : "You made the lift") : killer ? killer.label : r.kind === "wipe" && sm.players.length > 1 ? "The squad fell around you" : "The mine"),
        h("div", { class: "recap-tip" }, oneTip)));
    const luc = sm.lucidityLoss.slice(0, 4);
    const maxL = Math.max(1, ...luc.map((l) => l.amount));
    const lostItems = sm.lostItems.filter((i) => i.itemId);
    const alone = sm.players.length <= 1;
    const title = ok ? "EXTRACTED" : died ? "YOU DIED" : alone ? "LOST BELOW" : "SQUAD LOST";
    const sub = ok ? "The lift groans upward. Daylight, finally." : died ? (alone ? "The mine keeps you." : "The squad is still down there. Watch over them.") : r.salvaged ? `Banked loot comes home. ${money(r.salvaged)} was salvaged from your pack; the mine keeps the rest.` : "The mine keeps what you carried. Only banked loot comes home.";
    const epitaph = pickEpitaph(r.kind, r.floor * 31 + r.earned + Math.round(sm.durationMs / 1000), {
      killId,
      killKind: killer?.kind,
      collapsed: sm.collapsed,
      solo: sm.players.length <= 1,
      lowestLucidity: sm.lowestLucidity,
    });
    const noticedLine = formatWhatYouNoticed({
      fakesTotal: r.stats?.fakesTotal ?? sm.fakesTotal,
      fakesSpotted: r.stats?.fakesSpotted ?? sm.fakesSpotted,
      anchored: r.stats?.anchored ?? sm.anchored,
      secretsFound: r.stats?.secretsFound,
    });
    journal.recordRunGroundTruth({
      floor: r.floor,
      extracted: ok,
      collapsed: sm.collapsed,
      foremanSeen: sm.foremanSeen,
      fakesSpotted: r.stats?.fakesSpotted ?? sm.fakesSpotted,
      anchored: r.stats?.anchored ?? sm.anchored,
      clasps: r.stats?.clasps,
    });
    const scars = getLastStandScars();
    resetLastStandScars();
    const chalkCard = chalkRecapCard(chalkSessionCounts);
    resetChalkCounts();
    const shareText = formatShareRecapCard({
      kind: r.kind, floor: r.floor, earned: r.earned, banked: r.banked,
      kills: r.stats?.killsTotal, revives: r.stats?.revives, clasps: r.stats?.clasps,
      causeLabel: ok ? undefined : killer?.label,
      solo: sm.players.length <= 1,
    });
    // today's mine: the link leads a friend into the same tunnels; it carries the day, the floor and the sharer's name, nothing else
    const daily = r.mode === "daily" && r.dailyId ? `${location.origin}${location.pathname}?${dailyLinkQuery({ day: r.dailyId, floor: r.floor, by: playerName() })}` : null;
    const joinUrl = daily ?? (r.roomCode && sm.players.length > 1 ? Social.inviteUrl(r.roomCode) : `${location.origin}${location.pathname}`);
    const best = r.sightings?.length ? bestMismatch(r.sightings, r.selfId ?? "", r.floor * 31 + r.earned) : null;
    const bestLine = best ? sightingLine(best, r.selfId ?? "", Math.max(1, sm.players.length)) : null;
    const fullShare = bestLine ? formatMismatchShare(bestLine, r.floor, joinUrl) + `\n${shareText.split("\n").slice(1, 2).join("")}` : `${shareText}\n${joinUrl}`;
    const shareLabel = daily ? "Challenge a friend" : "Share Recap";
    let shareTimer = 0;
    const shareBtn = h("button", {
      class: "btn", type: "button", id: "recap-share",
      on: {
        click: () => {
          const say = (t: string) => {
            if (shareTimer) clearTimeout(shareTimer);
            shareBtn.textContent = t;
            shareTimer = window.setTimeout(() => { shareBtn.textContent = shareLabel; shareTimer = 0; }, 1800);
          };
          const card = daily ? { headline: challengeLine(r.floor), sub: `"${epitaph}"`, floor: r.floor, joinUrl, ask: "Can you get deeper?" }
            : { headline: bestLine ?? `"${epitaph}"`, sub: bestLine ? `"${epitaph}"` : shareText.split("\n")[1] ?? "", floor: r.floor, joinUrl };
          void import("./shareCard")
            .then(({ shareCard }) => shareCard(card, daily ? `${challengeLine(r.floor)}\n${joinUrl}` : fullShare))
            .then((how) => say(how === "shared" ? "Shared!" : how === "downloaded" ? "Saved + copied!" : how === "copied" ? "Copied!" : "Share unavailable"));
        },
      },
    }, shareLabel);
    const sights = sightingsSection(r);
    const details = h("details", { class: "recap-details" },
      h("summary", null, `Run breakdown (${fmtTime(sm.durationMs)} · ${sm.lootCount} loot)`),
      h("div", { class: "rstats" },
        h("div", null, h("span", { class: "k" }, "TIME"), h("b", null, fmtTime(sm.durationMs))),
        h("div", null, h("span", { class: "k" }, "LOOT TAKEN"), h("b", null, String(sm.lootCount))),
        h("div", null, h("span", { class: "k" }, "LOWEST LUCIDITY"), h("b", null, String(sm.lowestLucidity))),
        h("div", null, h("span", { class: "k" }, "TIMES DOWN"), h("b", null, String(r.stats?.downs ?? sm.downs)))),
      r.stats ? h("div", { class: "rstats six" },
        h("div", null, h("span", { class: "k" }, "KILLS"), h("b", null, String(r.stats.killsTotal))), h("div", null, h("span", { class: "k" }, "REVIVES"), h("b", null, String(r.stats.revives))),
        h("div", null, h("span", { class: "k" }, "ORE MINED"), h("b", null, String(r.stats.oreMined))), h("div", null, h("span", { class: "k" }, "SECRETS"), h("b", null, String(r.stats.secretsFound))),
        h("div", null, h("span", { class: "k" }, "DAMAGE TAKEN"), h("b", null, String(Math.round(r.stats.damageTaken)))),
        h("div", null, h("span", { class: "k" }, "CLASPS"), h("b", null, String(r.stats.clasps ?? 0)))) : null,
      luc.length ? h("div", { class: "lucloss" }, h("span", { class: "k" }, "WHERE YOUR LUCIDITY WENT"),
        ...luc.map((l) => h("div", { class: "lrow" }, h("span", null, l.cause), h("div", { class: "lbar" }, h("i", { style: { width: `${Math.round((l.amount / maxL) * 100)}%` } })), h("em", null, `-${Math.round(l.amount)}`)))) : null,
      sm.players.length > 1 ? h("div", { class: "squadwrap" }, h("span", { class: "k" }, "SQUAD"), squadTable(sm.players),
        (r.stats?.clasps ?? 0) === 0 ? h("p", { class: "clasp-tip" }, "Tip: Stand beside a squadmate and press E to clasp hands and steady each other's nerve.") : null) : null);
    const marks = [...new Set([...(r.marks ?? []), ...journal.runUnlocks])];
    const titleEl = h("div", { class: "rtitle" }, title);
    const subEl = h("div", { class: "rsub" }, sub);
    const flavour = [
      h("div", { class: "recap-epitaph", style: { fontStyle: "italic", opacity: "0.82" } }, `"${epitaph}"`),
      noticedLine ? h("div", { class: "recap-noticed", id: "recap-noticed", style: { color: "#d8e6b8", fontSize: "0.9em" } }, noticedLine) : null,
      scars > 0 ? h("div", { class: "recap-scar", style: { color: "#ffb8a8", fontSize: "0.88em" } }, `Last Stand: ${scars >= 2 ? "Scar II (twice back up)" : "Scar I (once back up)"}`) : null,
    ];
    const haul = h("div", { class: "rgrid" },
      h("div", null, h("span", { class: "k" }, "FLOOR"), h("b", null, String(r.floor))),
      h("div", null, h("span", { class: "k" }, "BANKED"), h("b", { class: "banked" }, money(r.banked))),
      h("div", null, h("span", { class: "k" }, ok ? "CARRIED OUT" : "LOST CARRYING"), h("b", { class: ok ? "carried" : "lost" }, money(r.carried - (r.salvaged ?? 0)))));
    const rest = [
      lostItems.length && !ok ? h("div", { class: "lostitems" }, h("span", { class: "k" }, "LEFT BEHIND"), ...lostItems.map((i) => h("span", { class: "kititem", title: ITEMS[i.itemId]?.name }, itemIcon(i.itemId)))) : null,
      marks.length ? h("div", { class: "newmarks" }, h("span", { class: "k" }, "MARKS EARNED"), h("b", null, marks.join(", "))) : null,
      r.rewards && !died ? xpSection(r.rewards, (id) => { this.xpRaf = id; }) : null,
    ];
    const payout = died ? null : h("div", { class: "rmoney" }, h("div", { class: "rearn" }, h("span", { class: "k" }, "EARNED"), earned), h("div", { class: "rstash" }, h("span", { class: "k" }, "STASH"), stash));
    // Death card: what killed you, what you saw, one next goal. Everything else waits under Details.
    // a lost run still says what it paid, on the card itself (the full haul stays under Details)
    const lost = Math.max(0, r.carried - (r.salvaged ?? 0));
    const kept = died ? null : h("div", { class: "recap-kept", id: "recap-kept" },
      h("b", { class: r.earned > 0 ? "got" : "none" }, r.earned > 0 ? `+${money(r.earned)} came home` : "Nothing came home"),
      h("span", null, [r.salvaged ? `${money(r.salvaged)} salvaged from your pack` : "", lost > 0 ? `the mine kept ${money(lost)}` : "", `stash ${money(r.stash)}`].filter(Boolean).join(" · ")));
    let body: Array<HTMLElement | null>;
    if (ok) body = [titleEl, subEl, payout, haul, ...rest.slice(1, 2), cause, ...flavour, sights, chalkCard, rest[0]!, rest[2]!, details]; // you got out: the pay comes first, on screen without scrolling
    else {
      const firstStat = details.querySelector(".rstats");
      for (const n of [subEl, ...flavour, chalkCard, haul, ...rest, payout]) if (n) details.insertBefore(n, firstStat);
      details.querySelector("summary")!.textContent = `Details (${fmtTime(sm.durationMs)} · ${sm.lootCount} loot)`;
      body = [titleEl, cause, kept, sights, h("div", { class: "recap-goal", id: "recap-goal" }, nextGoal(r.floor, meta.runStats().deepest, meta.grudge)), details];
    }
    const crew = sm.players.length > 1;
    this.el.append(h("div", { class: `px runbox split ${ok ? "good" : "bad death"}${died ? " died" : ""}` },
      h("div", { class: "rbody" }, ...body),
      h("div", { class: "rbtns" },
        died ? h("button", { class: "btn primary big", type: "button", id: "recap-spectate", "data-autofocus": "1", on: { click: () => this.onSpectate() } }, "Spectate squad") : null,
        !died && canLobby ? h("button", { class: "btn primary big", type: "button", id: "back-lobby", "data-autofocus": "1", on: { click: () => (crew ? this.onSameCrew() : this.onLobby(r.kind === "wipe")) } }, crew ? "SAME CREW AGAIN" : "DESCEND AGAIN") : null,
        !died && canLobby && r.roomCode && sm.players.length < 4 ? h("button", { class: "btn", type: "button", id: "recap-invite", on: { click: () => { void Social.shareInvite(r.roomCode!); this.onLobby(false); } } }, "Invite friend") : null,
        this.canSaveProgress() ? h("button", { class: "btn primary", type: "button", id: "save-progress", on: { click: () => this.onSaveProgress() } }, "Save progress") : null,
        h("button", { class: "btn", type: "button", id: "leave-hub", on: { click: () => this.onLeave() } }, died ? "Leave run" : "Shop"),
        shareBtn)));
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
  hide() { cancelAnimationFrame(this.raf); cancelAnimationFrame(this.xpRaf); this.el.classList.add("hidden"); this.kind = null; }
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
