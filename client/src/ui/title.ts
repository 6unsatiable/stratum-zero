import { h, clear } from "./dom";
import { InkTunnel } from "./inkTunnel";
import { prefs } from "../game/prefs";
import { account } from "../net/account";
import { journal } from "../game/journal";
import { meta } from "../game/meta";
import { versionLabel } from "../version";
import { todaySummary } from "./today";

export interface TitleCallbacks {
  play(): void; daily(): void; coop(): void; help(): void; training(): void; settings(): void; bestiary(): void; journal(): void; achievements(): void; credits(): void; changelog(): void;
}

const TAGLINES = [
  "The mine remembers what you take.",
  "Your eyes lie. Count what you can touch.",
  "Do you see that tall thing by the track?",
  "Bank it before the ground gives out.",
  "Check what you see. Then check who is checking.",
];

/** Photosensitivity / content notice shown once on first launch. */
export class WarnScreen {
  readonly el = h("div", { class: "warn-screen hidden" });
  onDone: () => void = () => {};
  constructor() {
    const go = (reduce: boolean) => {
      if (reduce) { prefs.data.reducedFlicker = true; prefs.data.reducedShake = true; }
      prefs.data.photoAck = true; prefs.save(); this.hide(); this.onDone();
    };
    this.el.append(h("div", { class: "px warnbox" },
      h("div", { class: "warn-icon" }, h("span", null, "!")),
      h("div", { class: "rtitle" }, "PHOTOSENSITIVITY WARNING"),
      h("p", null, "STRATUM ZERO contains flashing lights, strobing static, screen shake, sudden loud noises and disturbing imagery. Some players may experience seizures or discomfort."),
      h("p", { class: "dim" }, "You can change this at any time in Settings > Accessibility."),
      h("button", { class: "btn primary big", id: "warn-reduce", type: "button", "data-autofocus": "1", on: { click: () => go(true) } }, "Reduce flashing and shake"),
      h("button", { class: "btn", id: "warn-ok", type: "button", on: { click: () => go(false) } }, "Continue as is")));
  }
  show() { this.el.classList.remove("hidden"); }
  hide() { this.el.classList.add("hidden"); }
  get visible() { return !this.el.classList.contains("hidden"); }
}

/** Title screen: ink tunnel backdrop, logo, menu. Sits above the hub lobby until the player picks a path. */
export class TitleScreen {
  readonly el = h("div", { class: "title hidden" });
  readonly tunnel = new InkTunnel();
  private menu = h("nav", { class: "tmenu", "aria-label": "Main menu" });
  private tag = h("div", { class: "ttag" });
  private foot = h("div", { class: "tfoot" });
  private tagI = 0; private tagTimer = 0; private swapTimer = 0;
  private moreOpen = false;
  private today: HTMLButtonElement | null = null;

  constructor(private cb: TitleCallbacks) {
    const logo = h("div", { class: "tlogo" }, h("div", { class: "t1" }, "STRATUM"), h("div", { class: "t2", "data-text": "ZERO" }, "ZERO"));
    this.el.append(this.tunnel.canvas, h("div", { class: "tshade" }), h("div", { class: "tcol" }, logo, this.tag, this.menu, this.foot), h("button", { class: "tver", id: "title-version", type: "button", title: "Changelog", on: { click: () => this.cb.changelog() } }, versionLabel()));
    this.buildMenu();
    meta.subscribe(() => this.refreshFoot()); journal.subscribe(() => this.refreshFoot());
    prefs.subscribe((p) => this.tunnel.setReduced(p.reducedFlicker));
    this.tunnel.setReduced(prefs.data.reducedFlicker);
    this.refreshFoot();
  }

  private buildMenu() {
    clear(this.menu);
    const b = (id: string, label: string, sub: string, fn: () => void, cls = "") =>
      h("button", { class: `btn tbtn ${cls}`, id: `menu-${id}`, type: "button", ...(id === "play" ? { "data-autofocus": "1" } : {}), on: { click: () => fn() } }, h("b", null, label), h("small", null, sub));
    const extras = h("div", { class: `tmore${this.moreOpen ? " open" : ""}`, id: "menu-extras" },
      b("training", "Training", "Learn the mine", this.cb.training),
      b("bestiary", "Bestiary", "What lives down there", this.cb.bestiary),
      b("journal", "Mine Logs", "Recovered pages", this.cb.journal),
      b("achievements", "Achievements", "Your marks", this.cb.achievements),
      b("credits", "Credits", "", this.cb.credits),
      b("changelog", "Changelog", "What changed", this.cb.changelog));
    const more = b("more", "More", "Training, codex, credits", () => {
      this.moreOpen = !this.moreOpen; extras.classList.toggle("open", this.moreOpen); more.setAttribute("aria-expanded", String(this.moreOpen));
    }, "minor");
    more.setAttribute("aria-expanded", String(this.moreOpen));
    this.menu.append(
      b("play", "Play", "Begin a run", this.cb.play, "primary"),
      (this.today = b("today", "Today in the mine", "", this.cb.daily, "today-btn")),
      b("coop", "Co-op", "Squad of 1-4", this.cb.coop),
      b("settings", "Settings", "Graphics, controls, access", this.cb.settings),
      b("help", "Help", "How to play", this.cb.help),
      more, extras);
  }

  /** Re-read account / career numbers (after sign-in, logout or a profile update). */
  refresh() { this.refreshFoot(); }

  private refreshFoot() {
    const s = meta.runStats();
    const who = account.loggedIn ? `Signed in: ${account.username}` : "Guest (saved on this device)";
    if (this.today) {
      const t = todaySummary();
      // a brand new player gets one choice: Play
      this.today.classList.toggle("hidden", !prefs.data.tutorialDone && s.runs === 0);
      this.today.querySelector("b")!.textContent = `Today: ${t.name}`;
      this.today.querySelector("small")!.textContent = t.line;
    }
    this.foot.textContent = `${who} - ${s.runs} descents - deepest floor ${s.deepest || "none"}`;
  }

  get visible() { return !this.el.classList.contains("hidden"); }
  show() {
    this.el.classList.remove("hidden"); this.tunnel.start();
    this.tag.classList.remove("swap");
    this.tag.textContent = TAGLINES[this.tagI % TAGLINES.length]!;
    clearInterval(this.tagTimer); clearTimeout(this.swapTimer);
    this.tagTimer = window.setInterval(() => {
      this.tagI++; this.tag.classList.add("swap");
      clearTimeout(this.swapTimer);
      this.swapTimer = window.setTimeout(() => { this.tag.textContent = TAGLINES[this.tagI % TAGLINES.length]!; this.tag.classList.remove("swap"); }, 420);
    }, 6500);
    this.refreshFoot();
  }
  hide() { this.el.classList.add("hidden"); this.tunnel.stop(); clearInterval(this.tagTimer); clearTimeout(this.swapTimer); this.tag.classList.remove("swap"); }
}

export function creditsPanel(): HTMLElement {
  const row = (a: string, b: string) => h("div", { class: "cr-row" }, h("span", { class: "k" }, a), h("b", null, b));
  return h("div", { class: "credits" },
    h("div", { class: "tlogo small" }, h("div", { class: "t1" }, "STRATUM"), h("div", { class: "t2" }, "ZERO")),
    h("p", { class: "dim" }, "A co-op split-reality extraction horror game."),
    row("Design and engineering", "The Stratum Survey Company"),
    row("Renderer", "Three.js, one low-res target, one Bayer blit"),
    row("Networking", "Authoritative Node server, 20 Hz, zero-leak split reality"),
    row("Art direction", "Outsider charcoal, ballpoint ink, PS1 dither"),
    row("Sound", "Procedural Web Audio: drones, drips, whispers"),
    h("p", { class: "quote" }, "\"Keep the lamp lit. Check what you see with someone you trust. And when the ground shakes, do not look back for the pack. Just go up.\""),
    h("p", { class: "dim" }, "- Last mine log, unsigned"),
    h("p", { class: "dim" }, "Thank you for descending."));
}

/** Scrollable release notes, generated from CHANGELOG.md (client/src/changelog.ts). */
export function changelogPanel(): HTMLElement {
  const root = h("div", { class: "changelog", tabindex: "0" });
  // the notes are a large file most visits never open: fetched on demand so they are not part of the first load
  import("../changelog").then(({ CHANGELOG }) => CHANGELOG.forEach((r, i) => {
    const rel = h("section", { class: "cl-rel" },
      h("div", { class: "cl-head" }, h("b", { class: "cl-ver" }, /^\d/.test(r.version) ? `v${r.version}` : r.version), h("span", { class: "cl-date" }, r.date), i === CHANGELOG.findIndex((x) => /^\d/.test(x.version)) ? h("span", { class: "cl-cur" }, "current") : ""));
    for (const sec of r.sections) {
      rel.append(h("div", { class: "cl-sec" }, sec.title), h("ul", { class: "cl-list" }, ...sec.items.map((it) => h("li", null, it))));
    }
    root.append(rel);
  })).catch(() => root.append(h("p", { class: "dim" }, "Could not load the release notes.")));
  return root;
}
