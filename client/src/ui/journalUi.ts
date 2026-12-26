import { ACHIEVEMENTS as SERVER_ACHIEVEMENTS, ENEMY_STATS, LAMP_TAGS, NOTES, STORY_OPENING, SURVEY_LOG, loreThreadProgress, type EnemyId } from "@stratum/shared";
import { archetypeFrameCount, archetypeSketch } from "../world/entityVisuals";
import { GROUND_TRUTH_ENTRIES, JOURNAL_BEASTS as BEASTS, journal, variantSummary } from "../game/journal";
import { ACHIEVEMENTS, MINE_LOGS, statRows, type BeastEntry } from "../game/lore";
import { h, clear } from "./dom";
import { surveyFound } from "../game/surveyLog";
import { tagsHeld } from "../game/story";

/** Bestiary (ink sketches reuse the in-game sprite painter), mine-log viewer and achievements list. */

const sketchCache = new Map<string, HTMLCanvasElement>();
function sketch(id: EnemyId, frame = 0, scale = 1): HTMLCanvasElement {
  const key = `${id}:${frame}`;
  let src = sketchCache.get(key);
  if (!src) { src = archetypeSketch(id, frame); sketchCache.set(key, src); }
  const c = document.createElement("canvas"); c.width = src.width; c.height = src.height; c.className = "sketch";
  const g = c.getContext("2d")!;
  g.fillStyle = "#d8cfb4"; g.fillRect(0, 0, c.width, c.height); // paper
  g.drawImage(src, 0, 0);
  c.style.width = `${src.width * scale}px`; c.style.height = `${src.height * scale}px`;
  return c;
}

/** Slowly stepped stop-motion animation of the sketch, like in-game (4-6 FPS jitter). Returns the canvas and a stopper. */
function animatedSketch(id: EnemyId, scale: number): { el: HTMLCanvasElement; stop: () => void } {
  const n = archetypeFrameCount(id);
  const el = document.createElement("canvas");
  let f = 0;
  const draw = () => {
    const c = sketch(id, f % n, scale);
    el.width = c.width; el.height = c.height; el.className = "sketch"; el.style.width = c.style.width; el.style.height = c.style.height;
    el.getContext("2d")!.drawImage(c, 0, 0);
  };
  draw();
  let mounted = false;
  const t = window.setInterval(() => {
    if (document.body.contains(el)) { mounted = true; f++; draw(); }
    else if (mounted) clearInterval(t);
  }, 190);
  return { el, stop: () => clearInterval(t) };
}

const CSS_ID = "p9-journal-css";
function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const st = document.createElement("style"); st.id = CSS_ID;
  st.textContent = ".vtags{display:flex;flex-wrap:wrap;gap:.4em;margin:.3em 0}.vtag{min-height:44px;min-width:44px;padding:.3em .8em;background:transparent;border:0;border-bottom:3px solid #d8cfb4;color:#e8e0c8;font:inherit;letter-spacing:.06em;text-transform:uppercase;cursor:pointer;pointer-events:auto}.vtag.locked{color:#6d6656;border-bottom-style:dotted}.vtag.on{background:#2a2208;color:var(--amber)}.vblurb{min-height:2.6em;margin:.3em 0}.vmeta{color:#9a917a;font-size:.85em}.bcard{min-height:44px}";
  document.head.append(st);
}

const stars = (n: number) => h("span", { class: "danger", "aria-label": `danger ${n} of 5` }, ...Array.from({ length: 5 }, (_, i) => h("i", { class: i < n ? "on" : "" })));

/** "Variants" section: discovered mutations as chalk tags (tap one for its note), `?` for unknown ones, apex kills and first-seen floor. */
function variantsSection(b: BeastEntry, known: boolean): HTMLElement {
  if (b.id === "foreman" || b.id === "occupant") return h("span");
  const rec = journal.data.seen[b.id];
  const v = variantSummary(b.id, rec?.muts);
  if (v.total === 0) return h("span");
  const blurb = h("p", { class: "vblurb dim" }, known ? "Tap a tag to read what you learned." : "Meet this creature to start filling these in.");
  const tags = h("div", { class: "vtags" }, ...v.tags.map((t) => {
    const btn = h("button", { class: `vtag${t.known ? "" : " locked"}`, type: "button", id: `variant-${b.id}-${t.idx}`, "aria-label": t.known ? t.label : "Unknown variant", on: { click: () => {
      for (const o of Array.from(tags.children)) o.classList.remove("on");
      btn.classList.add("on"); blurb.textContent = t.blurb;
    } } }, t.label);
    return btn;
  }));
  const apex = rec?.apex ?? 0;
  return h("div", { class: "dsec", id: `variants-${b.id}` },
    h("div", { class: "shead" }, `Variants (${v.found}/${v.total})`), tags, blurb,
    known && rec ? h("div", { class: "vmeta" }, `First met on floor ${rec.floor}${apex > 0 ? ` | apex felled: ${apex}` : ""}`) : null);
}

export function bestiaryPanel(): HTMLElement {
  ensureCss();
  const root = h("div", { class: "bestiary sx" });
  const list = h("div", { class: "bgrid" });
  const detail = h("div", { class: "bdetail" });
  let stop: (() => void) | null = null;
  let selected: EnemyId = BEASTS.find((b) => journal.hasSeen(b.id))?.id ?? BEASTS[0]!.id;

  const showDetail = (b: BeastEntry) => {
    stop?.(); clear(detail);
    const known = journal.hasSeen(b.id);
    const a = animatedSketch(b.id, 1); stop = a.stop;
    const rec = journal.data.seen[b.id];
    detail.append(
      h("div", { class: "dhead" }, a.el, h("div", { class: "dtitle" },
        h("div", { class: "dname" }, b.name), h("div", { class: "dalias" }, `"${b.alias}"`),
        h("div", { class: "dmeta" }, h("span", { class: "k" }, "REALITY"), h("b", null, b.reality)),
        h("div", { class: "dmeta" }, h("span", { class: "k" }, "DANGER"), stars(b.danger)),
        h("div", { class: "dmeta" }, h("span", { class: "k" }, "ENCOUNTERS"), h("b", null, known ? String(rec?.count ?? 1) : "none yet")),
        known && b.id !== "foreman" && b.id !== "occupant" && ENEMY_STATS[b.id].hp > 0 ? h("div", { class: "dmeta" }, h("span", { class: "k" }, "DEFEATED"), h("b", null, String(rec?.kills ?? 0))) : null)),
      h("div", { class: "dsec" }, h("div", { class: "shead" }, "How to survive"), h("ul", { class: "tips" }, ...b.counter.map((c) => h("li", null, c)))),
      h("div", { class: "dsec" }, h("div", { class: "shead" }, "Telltale"), h("p", null, b.tell)),
      variantsSection(b, known),
      b.id === "occupant" ? h("span") : h("div", { class: "dsec" }, h("div", { class: "shead" }, "Statistics"),
        h("table", { class: "stats-t" }, h("tbody", null, ...statRows(b.id).map((r) => h("tr", null, h("td", null, r[0]), h("td", null, r[1])))))),
      h("div", { class: "dsec" }, h("div", { class: "shead" }, "Field notes"),
        known ? h("div", { class: "lore" }, h("p", { class: "motif" }, b.motif), ...b.lore.map((p) => h("p", null, p)))
          : h("div", { class: "lore sealed" }, "The page is torn out. Survive an encounter and the notes will turn up in your journal.")));
  };
  const buttons = new Map<EnemyId, HTMLElement>();
  const syncActive = () => { for (const [id, btn] of buttons) btn.classList.toggle("on", id === selected); };
  for (const b of BEASTS) {
    const known = journal.hasSeen(b.id);
    const btn = h("button", { class: `bcard${b.id === selected ? " on" : ""}${known ? "" : " unknown"}`, id: `beast-${b.id}`, type: "button", on: { click: () => { selected = b.id; syncActive(); showDetail(b); } } },
      (() => { const c = sketch(b.id, 0, 0.42); return c; })(), h("span", { class: "bn" }, b.name), h("em", null, known ? "met" : "unmet"));
    buttons.set(b.id, btn);
    list.append(btn);
  }
  showDetail(BEASTS.find((b) => b.id === selected)!);
  root.append(h("div", { class: "bhead" }, `${journal.seenCount()}/${BEASTS.length} creatures encountered`), h("div", { class: "bwrap" }, list, detail));
  const obs = new MutationObserver(() => { if (!document.body.contains(root)) { stop?.(); obs.disconnect(); } });
  obs.observe(document.body, { childList: true, subtree: true });
  return root;
}

function surveySection(): HTMLElement {
  const have = new Set(surveyFound());
  return h("div", { class: "dsec", id: "survey-log" },
    h("div", { class: "shead" }, `Survey log (${SURVEY_LOG.filter((s) => have.has(s.id)).length}/${SURVEY_LOG.length})`),
    h("ul", { class: "notelist" }, ...SURVEY_LOG.map((s) => h("li", { class: "wnote", style: have.has(s.id) ? undefined : { opacity: "0.55" } },
      h("b", null, have.has(s.id) ? s.title : `Floor ${s.floor}: not found`), have.has(s.id) ? h("p", null, s.text) : null))));
}

function lastShiftSection(): HTMLElement {
  const have = new Set(tagsHeld());
  return h("div", { class: "dsec", id: "last-shift" },
    h("div", { class: "shead" }, `The last shift (${have.size}/${LAMP_TAGS.length} lamp tags)`),
    h("p", { class: "dim" }, STORY_OPENING),
    h("ul", { class: "notelist" }, ...LAMP_TAGS.map((t) => h("li", { class: "wnote", style: have.has(t.floor) ? undefined : { opacity: "0.55" } },
      h("b", null, have.has(t.floor) ? t.name : `Floor ${t.floor}: still down there`), have.has(t.floor) ? h("p", null, t.memory) : null))));
}

export function groundTruthPanel(): HTMLElement {
  const unlocked = journal.groundTruthCount();
  return h("div", { class: "gt-panel", id: "ground-truth-panel" },
    h("div", { class: "bhead" }, `${unlocked}/${GROUND_TRUTH_ENTRIES.length} notes verified`),
    h("p", { class: "dim", style: { marginBottom: "0.7em" } }, "Wren's notebook: things noticed in the dark that turned out true. Perception is an instrument."),
    lastShiftSection(),
    surveySection(),
    h("ul", { class: "notelist", id: "ground-truth-list" },
      ...GROUND_TRUTH_ENTRIES.map((g) => {
        const has = journal.hasGroundTruth(g.id);
        return h("li", { class: `wnote${has ? " gt-got" : " gt-locked"}`, id: `gt-${g.id}`, style: has ? undefined : { opacity: "0.55" } },
          h("b", null, has ? g.label : "Unverified margin note"),
          h("span", { class: "k" }, has ? "VERIFIED" : "PENDING"),
          h("p", { style: has ? { fontStyle: "italic" } : undefined }, has ? `"${g.note}"` : g.hint));
      })));
}

function loreThreadsSection(): HTMLElement {
  const threads = loreThreadProgress(journal.data.notes);
  const foundTotal = threads.reduce((a, t) => a + t.foundCount, 0);
  const allTotal = threads.reduce((a, t) => a + t.total, 0);
  return h("div", { class: "dsec", id: "lore-threads" },
    h("div", { class: "shead" }, `Lore threads across floors (${foundTotal}/${allTotal})`),
    ...threads.map((t) => h("div", { class: "lthread", id: `thread-${t.thread.id}`, style: { marginBottom: "0.7em" } },
      h("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "0.5em" } },
        h("b", null, t.thread.title),
        h("span", { class: "k" }, `${t.thread.author} · ${t.foundCount}/${t.total}`)),
      h("p", { class: "dim", style: { margin: "0.15em 0 0.35em" } }, t.thread.blurb),
      h("ul", { class: "notelist" }, ...t.parts.map(({ note, found }) => h("li", { class: "wnote", style: found ? undefined : { opacity: "0.5" } },
        h("b", null, found ? note.title : `Part ${note.part ?? "?"} — floors ${note.minFloor ?? 1}-${note.maxFloor ?? 12}`),
        found ? h("p", null, note.text) : null))))));
}

export function logsPanel(): HTMLElement {
  const root = h("div", { class: "logs sx" });
  const body = h("div", { class: "logs-body", role: "tabpanel" });
  let tab: "logs" | "truth" = "logs";
  let sel = MINE_LOGS.find((l) => journal.hasLog(l.id))?.id ?? MINE_LOGS[0]!.id;

  const renderTab = () => {
    clear(body);
    tabLogs.classList.toggle("on", tab === "logs");
    tabTruth.classList.toggle("on", tab === "truth");
    tabLogs.setAttribute("aria-selected", String(tab === "logs"));
    tabTruth.setAttribute("aria-selected", String(tab === "truth"));
    body.setAttribute("aria-labelledby", tab === "logs" ? "tab-mine-logs" : "tab-ground-truth");
    if (tab === "truth") {
      body.append(groundTruthPanel());
      return;
    }
    const list = h("div", { class: "loglist" }), page = h("div", { class: "logpage" });
    const btns = new Map<string, HTMLElement>();
    const showPage = () => {
      for (const [id, btn] of btns) btn.classList.toggle("on", id === sel);
      clear(page);
      const l = MINE_LOGS.find((x) => x.id === sel)!;
      if (journal.hasLog(l.id)) page.append(h("div", { class: "lp-t" }, l.title), h("div", { class: "lp-by" }, `${l.by} - ${l.day}`), ...l.lines.map((t) => h("p", null, t)));
      else page.append(h("div", { class: "lp-t" }, "Unrecovered page"), h("p", { class: "dim" }, "Pick up a Redacted Mine Log in the mine to read this page. Each one you bring back opens the next."));
    };
    for (const l of MINE_LOGS) {
      const has = journal.hasLog(l.id);
      const btn = h("button", { class: `logbtn${l.id === sel ? " on" : ""}${has ? "" : " locked"}`, id: `log-${l.id}`, type: "button", on: { click: () => { sel = l.id; showPage(); } } },
        h("span", { class: "k" }, l.day), h("b", null, has ? l.title : "Unrecovered page"));
      btns.set(l.id, btn);
      list.append(btn);
    }
    showPage();
    body.append(h("div", { class: "bhead" }, `${journal.data.logs.length}/${MINE_LOGS.length} pages recovered`), h("div", { class: "logwrap" }, list, page));
    body.append(loreThreadsSection());
    // wall notes found in the mine (P17): scraps of the crew's last days, plus the warnings that teach
    const found = NOTES.filter((n) => !n.thread && journal.hasNote(n.id));
    const standaloneTotal = NOTES.filter((n) => !n.thread).length;
    body.append(h("div", { class: "shead", id: "notes-head" }, `Wall notes: ${found.length}/${standaloneTotal} found`),
      found.length ? h("ul", { class: "notelist", id: "notes-list" }, ...found.map((n) => h("li", { class: "wnote" }, h("b", null, n.title), h("span", { class: "k" }, n.by), h("p", null, n.text))))
        : h("p", { class: "dim" }, "Scraps of paper and scratched chalk lie on the walls of the mine. Read one to keep it here."));
  };

  const tabLogs = h("button", { class: "btn on", id: "tab-mine-logs", type: "button", role: "tab", "aria-selected": "true", on: { click: () => { tab = "logs"; renderTab(); } } }, `Mine Logs (${journal.data.logs.length}/${MINE_LOGS.length})`);
  const tabTruth = h("button", { class: "btn", id: "tab-ground-truth", type: "button", role: "tab", "aria-selected": "false", on: { click: () => { tab = "truth"; renderTab(); } } }, `Ground Truth (${journal.groundTruthCount()}/${GROUND_TRUTH_ENTRIES.length})`);
  root.append(h("div", { class: "log-tabs", role: "tablist", "aria-label": "Mine log sections", style: { display: "flex", gap: "0.5em", marginBottom: "0.65em", flexWrap: "wrap" } }, tabLogs, tabTruth), body);
  renderTab();
  return root;
}

export function achievementsPanel(): HTMLElement {
  const row = (id: string, name: string, desc: string, goal: number, secret: boolean) => {
    const has = journal.hasAch(id), pr = journal.progress(id), hide = secret && !has;
    return h("li", { class: `ach${has ? " got" : ""}`, id: `ach-${id}` },
      h("span", { class: "amark" }, has ? "X" : ""),
      h("div", { class: "atxt" }, h("b", null, hide ? "???" : name), h("span", null, hide ? "A secret. Keep exploring." : desc),
        !has && !hide && goal > 1 ? h("div", { class: "abar", title: `${pr}/${goal}` }, h("i", { style: { width: `${Math.round(Math.min(1, pr / goal) * 100)}%` } })) : null),
      has && journal.data.ach[id] ? h("em", null, new Date(journal.data.ach[id]!.at).toLocaleDateString()) : h("em", null, goal > 1 && !hide ? `${Math.min(pr, goal)}/${goal}` : ""));
  };
  return h("div", { class: "achs sx" },
    h("div", { class: "bhead" }, `${journal.unlockedCount()}/${journal.total()} marks earned`),
    h("div", { class: "shead" }, "Expedition marks"),
    h("ul", { class: "achlist" }, ...SERVER_ACHIEVEMENTS.map((a) => row(a.id, a.name, a.description, 1, !!a.secret))),
    h("div", { class: "shead" }, "Field marks"),
    h("ul", { class: "achlist" }, ...ACHIEVEMENTS.map((a) => row(a.id, a.name, a.desc, a.goal, !!a.secret))));
}
