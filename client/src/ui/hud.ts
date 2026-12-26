import { prefs } from "../game/prefs";
import { ITEMS, floorQuotaFor, stackMax, type InventorySlot } from "@stratum/shared";
import { quotaChipElement } from "./quotaChip";
import { getLastStandScars } from "../fx/feedback";
import { h, money, clear } from "./dom";
import { itemIcon } from "./icons";
import { isMobileDevice } from "../engine/device";
import { evoNotice } from "../game/journal";
import { formatPromptText, SQUAD_CARDS_CSS, type RosterEntry } from "./squadCards";
export type { RosterEntry };
export { formatPromptText };

/** Reticle target readout: name + health bar. `unknown` = first sight ("something", no bar until first hit). */
export interface TargetView { name: string; frac: number; elite?: 0 | 1 | 2; unknown?: boolean }

const CSS_ID = "p9-hud-css";
const HUD_CSS = `
.hud .bossbar{position:absolute;left:50%;top:9%;transform:translateX(-50%);width:min(30em,46vw);text-align:center;pointer-events:none;text-transform:uppercase;letter-spacing:.22em;font-size:.85em;color:#e8dcc0;text-shadow:1px 1px 0 #000,0 0 8px #000}
.hud .bossbar.hidden{display:none}
.hud .bossbar div{height:.55em;margin-top:.35em;border:1px solid #6b2a20;background:rgba(0,0,0,.7)}
.hud .bossbar i{display:block;height:100%;background:linear-gradient(#d0402c,#7a1c12);transition:width .25s}
body.mobile #ui .hud .bossbar{top:24%;width:44vw;font-size:.7em}
.hud .tgt{position:absolute;left:50%;top:calc(50% + 30px);transform:translateX(-50%);min-width:84px;max-width:42vw;text-align:center;pointer-events:none;font-size:.72em;letter-spacing:.08em;text-transform:uppercase;color:#d8cfb4;text-shadow:1px 1px 0 #000}
.hud .tgt.hidden{display:none}
.hud .tgt .tn{padding-bottom:3px;border-bottom:2px solid transparent;display:inline-block}
.hud .tgt.elite .tn{border-bottom:2px dashed #e8e0c8}
.hud .tgt.apex .tn{border-bottom:4px double #e8e0c8;color:#fff}
.hud .tgt .tb{height:5px;margin-top:3px;background:#1a1612;border:1px solid #000;box-shadow:0 0 0 1px #3a362c}
.hud .tgt .tb i{display:block;height:100%;background:#b3392b;width:100%}
.hud .vitals,.hud .pack,.hud .collapse,.hud .floorinfo{transition:opacity .35s linear}
.hud .vitals.calm,.hud .pack.calm:not(.open),.hud .collapse.calm,.hud .floorinfo.calm{opacity:0}
.hud .pack.calm:not(.open){pointer-events:none}
.hud.mobile .pack.calm:not(.open){opacity:.3;pointer-events:auto}.hud.mobile .pack.calm.loot:not(.open){opacity:.85}
.hud .tgt.elite .tb i{background:#c9892b}.hud .tgt.apex .tb i{background:#d8cfb4}
.hud.mobile .toasts .toast:nth-last-child(n+3){display:none}
.hud.mobile .subs .sub:nth-last-child(n+3){display:none}
.hud.mobile .tgt{top:calc(50% + 22px);font-size:.62em}
@media (max-height:430px){.hud.mobile .vitals .brow.sta{display:none}.hud.mobile .itemname{display:none}}` + SQUAD_CARDS_CSS;
function ensureCss() {
  if (typeof document === "undefined" || document.getElementById(CSS_ID)) return;
  const st = document.createElement("style"); st.id = CSS_ID; st.textContent = HUD_CSS; document.head.append(st);
}

export interface TagView { id: string; name: string; x: number; y: number; state: "alive" | "down" | "dead"; fakeHp?: number; dist: number }
export interface MarkerView { id: string; label: string; x: number; y: number; onScreen: boolean; kind: "ping" | "reality" | "mate"; tone?: string }
export interface HudState {
  hp: number; maxHp: number; stamina: number; lucidity: number;
  state: "alive" | "down" | "dead"; bleedMs: number;
  hotbar: InventorySlot[]; sel: number; pack: InventorySlot[]; packCap: number; carried: number; banked: number;
  prompt: string; collapse: number; floor: number; biomeName: string;
  noise?: number; lamp?: number;
  fakeAmmo?: number; fakeTeammateHp?: Record<string, number>;
  roster: RosterEntry[];
  tags: TagView[]; markers: MarkerView[];
  rtt: number; fps: number; showStats: boolean;
  checking: boolean; spectating?: string; offline: boolean; hasElevator: boolean;
  fireSlotCooldown?: boolean;
}

const BIOME_NAMES: Record<string, string> = { timber_shafts: "Timber Shafts", seepage: "Seepage Levels", sub_basalt: "Sub-Basalt Bore", scribble_core: "The Scribble Core" };
export const biomeName = (b: string) => BIOME_NAMES[b] ?? b;

const SUBS: Record<string, string> = {
  whisper: "whispering", footsteps: "footsteps", breath: "breathing", scratch: "scratching", reverse_voice: "a voice, played backwards",
  knock: "knocking", chain: "chain dragging", static: "static hiss",
};
export function subtitleFor(soundId: string): string {
  if (SUBS[soundId]) return SUBS[soundId]!;
  if (soundId.startsWith("whisper")) return SUBS.whisper!;
  if (soundId.includes("step") || soundId.includes("foot")) return SUBS.footsteps!;
  if (soundId.includes("voice") || soundId.includes("mimic")) return SUBS.reverse_voice!;
  return soundId.replace(/_/g, " ");
}

const SEGS = 12;
const MAX_QUEUED = 3;
const progressKey = (t: string) => t.replace(/ \(\d+\/\d+\)$/, "");

/** DOM HUD: diegetic-minimal, pixel styled. All writes are change-detected. */
export class Hud {
  readonly el = h("div", { class: "hud hidden" });
  private mobile = isMobileDevice;
  // vitals
  private eye = h("canvas", { class: "eye", width: 28, height: 28 });
  private eyeCtx = this.eye.getContext("2d")!;
  private hpSegs: HTMLElement[] = []; private lucSegs: HTMLElement[] = [];
  private hpNum = h("span", { class: "num" }); private lucNum = h("span", { class: "num" });
  private stFill = h("div", { class: "stfill" });
  private vitals = h("div", { class: "vitals" });
  private earRing = h("div", { class: "earring hidden", title: "Noise" }); private lampPip = h("div", { class: "lamppip hidden", title: "Lamp battery" }, h("i"));
  // hotbar
  private hotbar = h("div", { class: "hotbar" });
  private slotEls: Array<{ root: HTMLElement; icon: HTMLElement; cnt: HTMLElement; key: HTMLElement }> = [];
  private itemName = h("div", { class: "itemname" });
  private slotKey: string[] = [];
  // pack
  private packEl = h("div", { class: "pack" });
  private packGrid = h("div", { class: "packgrid" });
  private cashRow = h("div", { class: "cashrow" });
  private lootEl = h("div", { class: "lootpop", role: "status" });
  private lootRun = 0; private lootAt = 0;
  private packKey = "";
  private chipCash = h("b", { class: "pchipcash" }, "$0");
  private packCount = h("span", { class: "pcount" });
  private packOpenT = 0;
  /** the PACK readout / bag button was tapped */
  onOpenInventory: () => void = () => {};
  // top
  private floorEl = h("div", { class: "floorinfo" });
  private collapseEl = h("div", { class: "collapse" });
  private collapseFill = h("div", { class: "cfill" });
  private collapseTxt = h("div", { class: "ctxt" });
  private roster = h("div", { class: "roster" });
  private net = h("div", { class: "netstat" });
  private conn = h("div", { class: "conn hidden" });
  // center
  private cross = h("div", { class: "cross" });
  private tgt = h("div", { class: "tgt hidden" }, h("div", { class: "tn" }), h("div", { class: "tb" }, h("i")));
  private tgtName = this.tgt.firstElementChild as HTMLElement; private tgtFill = this.tgt.querySelector(".tb i") as HTMLElement;
  private lastTier = 0;
  private bossFill = h("i");
  private bossName = h("span");
  private bossEl = h("div", { class: "bossbar hidden" }, this.bossName, h("div", null, this.bossFill));
  private promptEl = h("div", { class: "prompt hidden" });
  private subs = h("div", { class: "subs" });
  private toasts = h("div", { class: "toasts" });
  private vignette = h("div", { class: "vig" });
  private lowvig = h("div", { class: "lowvig" });
  private flashEl = h("div", { class: "hudflash" });
  private downEl = h("div", { class: "down hidden" });
  private downBar = h("div", { class: "dfill" });
  private downTitle = h("div", { class: "dt" });
  private downSub = h("div", { class: "ds" });
  private card = h("div", { class: "floorcard" });
  private realityEl = h("div", { class: "reality hidden" });
  private tagsEl = h("div", { class: "tags" });
  private markersEl = h("div", { class: "markers" });
  private tagPool = new Map<string, HTMLElement>();
  private markPool = new Map<string, HTMLElement>();
  private tagSeen = new Set<string>();
  private markSeen = new Set<string>();
  private cache = new Map<string, unknown>();
  /** accessibility: scales the full-screen colour flashes (0 = off) */
  flashScale = 1;
  private hurtT = 0; private desatT = 0; private t = 0; private eyeT = 0; private lastLuc = 100;
  /** B06: 1-slot toast queue + scare-window suppression */
  private toastQueue: Array<{ text: string; kind: "info" | "warn" | "good"; at: number }> = [];
  private activeToast: { el: HTMLElement; text: string; left: number; fading: boolean; crit: boolean } | null = null;
  private scareWindow = false;
  private hold = false;
  private vitT = 0; private packT = 0; private seenHp = -1; private seenLuc = 100; private seenPack = "";
  private nameT = 0; private lastSel = -1; private dtLast = 0.016;

  constructor() {
    ensureCss();
    this.el.classList.toggle("mobile", this.mobile);
    // vitals
    const bar = (segs: HTMLElement[], cls: string) => {
      const row = h("div", { class: `segs ${cls}` });
      for (let i = 0; i < SEGS; i++) { const s = h("i"); segs.push(s); row.append(s); }
      return row;
    };
    this.vitals.append(
      h("div", { class: "eyewrap", title: "Lucidity" }, this.eye),
      h("div", { class: "bars" },
        h("div", { class: "brow" }, h("span", { class: "lbl" }, "HP"), bar(this.hpSegs, "hp"), this.hpNum),
        h("div", { class: "brow sta" }, h("span", { class: "lbl" }, "STA"), h("div", { class: "stbar" }, this.stFill)),
        h("div", { class: "brow" }, h("span", { class: "lbl" }, "LUC"), bar(this.lucSegs, "luc"), this.lucNum)));
    // hotbar
    for (let i = 0; i < 4; i++) {
      const icon = h("div", { class: "sicon" }), cnt = h("b"), key = h("i", null, String(i + 1));
      const root = h("div", { class: "slot" }, key, icon, cnt);
      this.hotbar.append(root); this.slotEls.push({ root, icon, cnt, key });
    }
    this.hotbar.append(this.itemName);
    // phones: the pack is a small corner chip (PACK n/m + carried cash) that expands on tap and folds itself away again
    // tapping the PACK readout (or the bag button beside it) opens the inventory screen; the old fold-out grid is gone on phones
    this.packEl.append(h("div", { class: "packh", role: this.mobile ? "button" : undefined, "aria-label": this.mobile ? "Open inventory" : undefined }, h("span", { class: "k" }, "PACK"), this.packCount, this.chipCash,
      h("button", { class: "invbtn", type: "button", id: "hud-inv", "aria-label": "Open inventory", on: { click: (e: Event) => { e.stopPropagation(); this.onOpenInventory(); } } }, h("span", null, "BAG"))), this.packGrid, this.cashRow);
    if (this.mobile) this.packEl.addEventListener("click", () => this.onOpenInventory());
    this.collapseEl.append(h("div", { class: "cbar" }, this.collapseFill), this.collapseTxt);
    this.promptEl.append(h("span", { class: "pk" }, "E"), h("span", { class: "pt" }));
    this.downEl.append(this.downTitle, h("div", { class: "dbar" }, this.downBar), this.downSub);
    this.el.append(this.vignette, this.lowvig, this.flashEl, this.tagsEl, this.markersEl, this.cross, this.tgt, this.bossEl, this.promptEl, this.earRing, this.lampPip, this.realityEl, this.subs,
      this.floorEl, this.collapseEl, this.roster, this.net, this.toasts, this.card, this.downEl, this.conn, this.vitals, this.hotbar, this.packEl);
  }
  mount(parent: HTMLElement) { parent.append(this.el); }
  show(v: boolean) { this.el.classList.toggle("hidden", !v); if (!v) { this.togglePack(false); this.subs.textContent = ""; this.toasts.textContent = ""; this.toastQueue = []; this.activeToast = null; this.scareWindow = false; this.lastTier = 0; this.setTarget(null); this.setBoss(null); } }

  private setText(key: string, el: HTMLElement, v: string) { if (this.cache.get(key) !== v) { this.cache.set(key, v); el.textContent = v; } }
  private setStyle(key: string, el: HTMLElement, prop: string, v: string) { const k = key + prop; if (this.cache.get(k) !== v) { this.cache.set(k, v); el.style.setProperty(prop, v); } }
  private setClass(key: string, el: HTMLElement, cls: string, on: boolean) { const k = key + cls; if (this.cache.get(k) !== on) { this.cache.set(k, on); el.classList.toggle(cls, on); } }

  // ───────── transient events ─────────
  /** B10: cap full-screen hurt wash at 0.35 opacity + brief desaturate pulse (honours reducedFlicker). */
  hurt(amount: number) {
    this.hurtT = Math.min(0.35, 0.14 + amount / 120);
    this.vignette.style.opacity = String(this.hurtT);
    if (!prefs.data.reducedFlicker && prefs.data.scare === 0) { // the desaturate pulse is a Full-scares flourish; Soft/Off keep only the capped red wash
      this.desatT = 0.22;
      document.body.classList.add("hurt-desat");
    }
  }
  flash(color: string, ms = 160) { this.flashEl.style.transition = "none"; this.flashEl.style.background = color; this.flashEl.style.opacity = String(0.55 * this.flashScale); requestAnimationFrame(() => { this.flashEl.style.transition = `opacity ${ms}ms linear`; this.flashEl.style.opacity = "0"; }); }
  subtitle(text: string) {
    const d = h("div", { class: "sub" }, `[${text}]`);
    this.subs.append(d);
    while (this.subs.children.length > 3) this.subs.firstChild?.remove();
    setTimeout(() => d.classList.add("out"), 1800); setTimeout(() => d.remove(), 2400);
  }
  /** B06: suppress non-critical toasts while a hostile is near or recently seen; drain queued ones after. */
  setScareWindow(active: boolean) {
    if (this.scareWindow === active) return;
    this.scareWindow = active;
    if (active && this.activeToast && !this.activeToast.crit) { // warn toasts are critical alerts: they stay visible through a scare window
      this.activeToast.el.remove();
      this.activeToast = null;
    }
  }
  /** Something else is talking (floor opening, a tip): info toasts wait their turn, warnings still surface. */
  setHold(on: boolean) { this.hold = on; }
  /** 1-slot toast queue: deduplicates, caps at 3, drops stale (>12 s) entries, pauses during scare windows. */
  notice(text: string, kind: "info" | "warn" | "good" = "info", now = performance.now(), urgent = false) {
    if (this.activeToast?.text === text && !this.activeToast.fading) return;
    if (urgent) { // a life-threatening warning never waits behind flavour text
      this.toastQueue = [{ text, kind, at: now }, ...this.toastQueue.filter((q) => q.text !== text)];
      this.activeToast?.el.remove();
      this.activeToast = null;
      this.pumpToast(now);
      return;
    }
    if (this.toastQueue.some((q) => q.text === text)) return;
    // "Side job: x (1/3)" then "(2/3)" is one line that updates, not two toasts
    const key = progressKey(text);
    if (key !== text) {
      if (this.activeToast && !this.activeToast.fading && progressKey(this.activeToast.text) === key) { this.activeToast.el.textContent = this.activeToast.text = text; return; }
      this.toastQueue = this.toastQueue.filter((q) => progressKey(q.text) !== key);
    }
    // warnings go ahead of chatter; a backlog of chatter is worth less than the screen it costs
    const item = { text, kind, at: now };
    const firstChat = kind === "warn" ? this.toastQueue.findIndex((q) => q.kind !== "warn") : -1;
    if (firstChat >= 0) this.toastQueue.splice(firstChat, 0, item); else this.toastQueue.push(item);
    while (this.toastQueue.length > MAX_QUEUED) this.toastQueue.splice(Math.max(0, this.toastQueue.findIndex((q) => q.kind !== "warn")), 1);
    if (!this.activeToast) this.pumpToast(now);
  }
  /** Advance active toast timer and drain queue one at a time. Called per frame from update() (and directly in unit tests). */
  tickToasts(dt: number, now = performance.now()) {
    if (this.activeToast) {
      this.activeToast.left -= dt;
      if (this.activeToast.left <= 0.5 && !this.activeToast.fading) {
        this.activeToast.fading = true;
        this.activeToast.el.classList.add("out");
      }
      if (this.activeToast.left <= 0) {
        this.activeToast.el.remove();
        this.activeToast = null;
      }
    }
    if (!this.activeToast) this.pumpToast(now);
  }
  private pumpToast(now: number) {
    this.toastQueue = this.toastQueue.filter((q) => now - q.at <= 12_000);
    // during a scare window only critical (warn) alerts may surface; the rest wait in the queue
    const qi = this.scareWindow || this.hold ? this.toastQueue.findIndex((q) => q.kind === "warn") : (this.toastQueue.length ? 0 : -1);
    if (qi < 0) return;
    const next = this.toastQueue.splice(qi, 1)[0]!;
    const d = h("div", { class: `toast ${next.kind}` }, next.text);
    this.toasts.textContent = "";
    this.toasts.append(d);
    this.activeToast = { el: d, text: next.text, left: this.mobile ? 2.8 : 4.2, fading: false, crit: next.kind === "warn" };
  }
  /** Drop the previous floor-change toast (queued or on screen) so a quick floor jump never shows a stale "Floor N" under the new floor card. */
  dropFloorNotices() {
    this.toastQueue = this.toastQueue.filter((q) => !/^Floor \d+$/.test(q.text));
    if (this.activeToast && /^Floor \d+$/.test(this.activeToast.text)) { this.activeToast.el.remove(); this.activeToast = null; }
  }
  get queuedToasts() { return this.toastQueue.length; }
  get currentToastText() { return this.activeToast?.text ?? null; }
  /** Reticle target bar (null hides it). Change-detected; call every frame with the aimed shared enemy, or null. */
  setTarget(t: TargetView | null) {
    const show = !!t && !t.unknown; // a creature you have not fought yet gets no label at all
    this.setClass("tg", this.tgt, "hidden", !show);
    if (!show) return;
    const el = t.elite === 2 ? 2 : t.elite === 1 ? 1 : 0;
    this.setClass("tg1", this.tgt, "elite", el === 1); this.setClass("tg2", this.tgt, "apex", el === 2);
    this.setText("tgn", this.tgtName, el === 2 ? `${t.name} - apex` : el === 1 ? `${t.name} - elite` : t.name);
    this.setStyle("tgf", this.tgtFill, "width", `${Math.round(Math.max(0, Math.min(1, Number.isFinite(t.frac) ? t.frac : 0)) * 100)}%`);
  }
  /** The floor's boss: name and health, up for as long as you are in its fight. */
  setBoss(b: { name: string; frac: number } | null) {
    this.setClass("bs", this.bossEl, "hidden", !b);
    if (!b) return;
    this.setText("bsn", this.bossName, b.name);
    this.setStyle("bsf", this.bossFill, "width", `${Math.round(Math.max(0, Math.min(1, b.frac)) * 100)}%`);
  }
  /** `floor_init.evo`: one-line flavour on a tier change (once per tier, none for tier 0). Returns true if a notice was shown. */
  evolution(tier: number): boolean {
    const text = evoNotice(tier, this.lastTier);
    this.lastTier = Number.isInteger(tier) ? tier : 0;
    if (!text) return false;
    this.notice(text, "info"); // flavour: it waits for the floor card
    return true;
  }
  /** any key / tap dismisses the floor card early */
  dismissFloorCard() { this.card.classList.remove("show"); }
  floorCard(floor: number, biome: string, hint: string, name?: string) {
    clear(this.card);
    this.card.append(h("div", { class: "fc1" }, `FLOOR ${floor}`), h("div", { class: "fc2" }, name ?? biomeName(biome)), h("div", { class: "fc3" }, hint));
    this.seenHp = -1; this.seenPack = ""; this.vitT = this.packT = 0; // a new floor starts with a clear screen
    this.card.classList.remove("show"); void this.card.offsetWidth; this.card.classList.add("show");
    // the server's floor notices land right behind this card: hold them now, not on the next frame
    this.hold = true;
    const t = this.activeToast;
    if (t && !t.crit) { t.el.remove(); this.activeToast = null; this.toastQueue.unshift({ text: t.text, kind: "info", at: performance.now() }); }
  }
  realityResult(outcome: "real" | "dissolved" | "spread") {
    const txt = outcome === "real" ? "REAL" : outcome === "dissolved" ? "IT WAS NOT THERE" : "IT SPREADS";
    this.realityEl.textContent = txt; this.realityEl.className = `reality ${outcome}`; void this.realityEl.offsetWidth; this.realityEl.classList.add("go");
  }
  private chargeEl = h("div", { class: "chargebar" }, h("i"));
  /** Fill a short bar under the crosshair over `ms`; 0 takes it away. */
  charge(ms: number) {
    this.chargeEl.remove(); this.holdCharge(false);
    if (ms <= 0) return;
    this.chargeEl.style.setProperty("--ms", `${ms}ms`);
    this.cross.parentElement?.append(this.chargeEl);
  }
  holdCharge(on: boolean) { this.chargeEl.classList.toggle("held", on); }
  hitMarker(kind: "hit" | "crit" | "kill" = "hit") {
    this.cross.classList.remove("hit"); this.hitX.remove(); void this.cross.offsetWidth; this.cross.classList.add("hit");
    this.hitX.className = `hitx ${kind}`; this.cross.append(this.hitX);
  }
  private hitX = h("div", { class: "hitx" }, h("i"), h("i"), h("i"), h("i"));
  setConnection(msg: string | null) { this.conn.classList.toggle("hidden", !msg); if (msg) this.conn.textContent = msg; }

  // ───────── per-frame ─────────
  update(dt: number, s: HudState) {
    this.dtLast = dt; this.t += dt; this.hurtT = Math.max(0, this.hurtT - dt * 1.4);
    this.tickToasts(dt);
    this.vignette.style.opacity = String(this.hurtT);
    if (this.desatT > 0) {
      this.desatT = Math.max(0, this.desatT - dt);
      if (this.desatT <= 0) document.body.classList.remove("hurt-desat");
    }
    const hpF = s.maxHp > 0 ? s.hp / s.maxHp : 0;
    this.lowvig.style.opacity = s.state === "alive" && hpF < 0.3 ? String(0.25 + Math.sin(this.t * (4 + (0.3 - hpF) * 14)) * 0.15 + (0.3 - hpF)) : "0";

    // lucidity glitch: segments drop out, digits scramble
    const luc = s.lucidity, ins = Math.max(0, (60 - luc) / 60);
    this.setClass("hud", this.el, "glitch", luc < 30);
    this.setClass("hud", this.el, "shaky", luc < 15);
    const lucSegsOn = Math.round((luc / 100) * SEGS);
    for (let i = 0; i < SEGS; i++) {
      let on = i < lucSegsOn;
      if (ins > 0.3 && Math.random() < ins * 0.04) on = !on; // flickering segments
      this.lucSegs[i]!.className = on ? "on" : "";
      if (luc < 40) this.lucSegs[i]!.classList.toggle("bad", true);
    }
    const hpOn = Math.ceil(hpF * SEGS);
    for (let i = 0; i < SEGS; i++) this.setClass(`hp${i}`, this.hpSegs[i]!, "on", i < hpOn);
    this.setText("hpn", this.hpNum, String(Math.max(0, Math.round(s.hp))));
    let lt = String(Math.round(luc));
    if (luc < 25 && Math.random() < 0.08 + ins * 0.1) lt = String(Math.floor(Math.random() * 100));
    this.lucNum.textContent = lt;
    this.setStyle("st", this.stFill, "width", `${Math.max(0, Math.min(100, s.stamina))}%`);
    this.setClass("st", this.stFill, "low", s.stamina < 25);
    this.eyeT += dt; if (this.eyeT > 0.09 || Math.abs(luc - this.lastLuc) > 0.5) { this.eyeT = 0; this.lastLuc = luc; this.drawEye(luc); }

    if (s.noise !== undefined) { // noise ear-ring: grows and reddens as you get louder
      this.setClass("ear", this.earRing, "hidden", s.state !== "alive" || s.noise < 0.08);
      this.setStyle("ear", this.earRing, "--n", s.noise.toFixed(2));
    }
    if (s.lamp !== undefined) { // lamp battery pip, pulses on the last round
      this.setClass("lamp", this.lampPip, "hidden", s.state !== "alive" || s.lamp > 0.6); // a full battery is not news
      this.setStyle("lamp", this.lampPip, "--l", Math.max(0, Math.min(1, s.lamp)).toFixed(2));
      this.setClass("lamp", this.lampPip, "low", s.lamp < 0.2);
    }
    this.updateHotbar(s);
    this.updatePack(s);
    this.fadeQuietPanels(dt, s);

    // top
    this.setStyle("fn", this.el, "--floor", `"${Math.max(0, Math.round(s.floor))}"`); // objective line's F<n> tag
    this.setText("floor", this.floorEl, `FLOOR ${s.floor} · ${Math.max(1, Math.round(s.floor)) * 60} m  ${s.biomeName}`);
    this.curFloor = s.floor;
    this.curSquad = Math.max(1, (s.roster?.length ?? 0) + 1);
    const cf = Math.max(0, Math.min(1, s.collapse));
    this.setClass("cq", this.collapseEl, "calm", cf > 0.75);
    this.setClass("fq", this.floorEl, "calm", true); // the floor card and the objective's F tag already say where you are
    this.setStyle("cf", this.collapseFill, "width", `${cf * 100}%`);
    this.setClass("cf", this.collapseEl, "warn", cf < 0.25 && cf > 0);
    this.setClass("cf", this.collapseEl, "dead", cf <= 0);
    const mins = Math.floor((cf * 9 * 60) / 60); void mins;
    this.setText("ct", this.collapseTxt, cf <= 0 ? "COLLAPSE - THE FOREMAN IS COMING" : cf < 0.25 ? "STRUCTURE FAILING" : "STRUCTURAL INTEGRITY");
    this.setClass("hud", this.el, "collapsing", cf <= 0);

    // prompt / crosshair
    const p = s.prompt;
    const showP = !!p && s.state === "alive";
    const breakHint = showP && /: (Break \(pickaxe\)|needs a pickaxe)$/.test(p!);
    // touch uses the interact button for real prompts, but a break hint has no button (nothing to press), so it is shown as text
    this.setClass("pr", this.promptEl, "hidden", !showP || (this.mobile && !breakHint));
    if (showP) {
      const progress = breakHint || /^(Applying|Stabilising)/.test(p!); // status/hint lines: no [E] badge
      const fmt = formatPromptText(p!);
      this.setText("pt", this.promptEl.querySelector(".pt") as HTMLElement, fmt.text);
      this.setClass("pk", this.promptEl, "progress", progress);
      this.setClass("pc", this.promptEl, "clasp", fmt.kind === "clasp");
      this.setClass("pv", this.promptEl, "revive", fmt.kind === "revive");
    }
    this.setClass("cr", this.cross, "active", showP);
    this.setClass("cr", this.cross, "check", s.checking);
    this.setClass("cr", this.cross, "gone", s.state !== "alive");

    // roster
    this.updateRoster(s);
    this.net.classList.toggle("hidden", !s.showStats); // connection quality lives in the signal bars (ui/netUi.ts)
    if (s.showStats) this.setText("net", this.net, `${s.rtt}ms  ${Math.round(s.fps)}fps`);
    this.setClass("net", this.net, "bad", s.rtt > 150);

    // down / dead overlay
    const down = s.state === "down", dead = s.state === "dead";
    this.setClass("dn", this.downEl, "hidden", !(down || dead));
    if (down) {
      this.setText("dt", this.downTitle, "YOU ARE DOWN");
      this.setStyle("db", this.downBar, "width", `${Math.max(0, Math.min(100, (s.bleedMs / 45000) * 100))}%`);
      this.setText("ds", this.downSub, `Bleeding out in ${Math.ceil(s.bleedMs / 1000)}s. A teammate can stabilise you.`);
      this.downEl.classList.remove("dead");
    } else if (dead) {
      this.setText("dt", this.downTitle, "YOU DIED");
      this.setStyle("db", this.downBar, "width", "0%");
      this.setText("ds", this.downSub, s.spectating ? `Spectating ${s.spectating}  ${this.mobile ? "(tap interact)" : "[E] next"}` : "Waiting for the squad...");
      this.downEl.classList.add("dead");
    }

    this.updateTags(s);
    this.updateMarkers(s);
  }

  /** Vitals and pack stay out of the way until they change or matter. */
  private fadeQuietPanels(dt: number, s: HudState) {
    const packSig = `${s.pack.map((p) => `${p.itemId}:${p.count}`).join(",")}|${Math.round(s.carried)}|${Math.round(s.banked)}`;
    if (this.seenHp < 0) { this.seenHp = s.hp; this.seenLuc = s.lucidity; this.seenPack = packSig; }
    this.vitT = Math.max(0, this.vitT - dt); this.packT = Math.max(0, this.packT - dt);
    if (Math.abs(s.hp - this.seenHp) >= 1 || Math.abs(s.lucidity - this.seenLuc) >= 5) { this.vitT = 4; this.seenHp = s.hp; this.seenLuc = s.lucidity; }
    if (packSig !== this.seenPack) { this.packT = 4; this.seenPack = packSig; }
    const matters = s.state !== "alive" || s.hp < s.maxHp * 0.5 || s.lucidity < 60 || s.stamina < 40;
    this.setClass("vq", this.vitals, "calm", !matters && this.vitT <= 0);
    this.setClass("pq", this.packEl, "calm", s.pack.length < s.packCap && this.packT <= 0);
    this.setClass("pl", this.packEl, "loot", s.pack.length > 0);
  }

  private drawEye(luc: number) {
    const g = this.eyeCtx, W = 28, H = 28;
    const ins = Math.max(0, (100 - luc) / 100);
    g.clearRect(0, 0, W, H);
    const px = (x: number, y: number, w: number, hh: number, c: string) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, hh); };
    const jit = luc < 35 ? (Math.random() < 0.3 ? Math.round((Math.random() - 0.5) * 3) : 0) : 0;
    // almond outline
    const rows = [[9, 19], [6, 22], [3, 25], [2, 26], [3, 25], [6, 22], [9, 19]];
    const wcol = luc > 60 ? "#e8e0c8" : luc > 30 ? "#d8c9a8" : "#c9a79a";
    rows.forEach(([a, b], i) => { px(a! + jit, 7 + i * 2, b! - a!, 2, wcol); });
    // veins
    const veins = Math.floor(ins * ins * 14);
    for (let i = 0; i < veins; i++) { const vy = 7 + ((i * 7) % 14), vx = (i % 2 ? 4 : 20) + ((i * 5) % 4); px(vx + jit, vy, 3, 1, "#b3402e"); }
    // iris + pupil
    const ir = luc > 60 ? "#6fb7c2" : luc > 30 ? "#a8985a" : "#b3402e";
    px(10 + jit, 8, 8, 12, ir); px(9 + jit, 10, 10, 8, ir);
    const pw = 3 + Math.round(ins * 4);
    const lookX = luc < 40 ? Math.round(Math.sin(this.t * 3) * 2) : 0;
    px(14 - Math.floor(pw / 2) + lookX + jit, 11, pw, 6, "#050403");
    px(11 + jit, 10, 2, 2, "#fff"); // glint
    if (luc < 18) { px(14 + jit + 3, 8, 1, 12, "#050403"); px(5, 14, 18, 1, "#050403"); } // cracked
    // outline
    g.strokeStyle = "#050403"; g.lineWidth = 1;
    rows.forEach(([a, b], i) => { px(a! - 1 + jit, 7 + i * 2, 1, 2, "#050403"); px(b! + jit, 7 + i * 2, 1, 2, "#050403"); });
    px(9, 6, 10, 1, "#050403"); px(9, 21, 10, 1, "#050403");
  }

  private updateHotbar(s: HudState) {
    for (let i = 0; i < 4; i++) {
      const sl = s.hotbar[i]; const e = this.slotEls[i]!;
      const id = sl?.itemId ?? "";
      let count = sl?.count ?? 0;
      const ranged = ITEMS[id]?.category === "ranged";
      if (i === s.sel && ranged && s.fakeAmmo !== undefined) count = s.fakeAmmo;
      const key = `${id}|${count}`;
      if (this.slotKey[i] !== key) {
        this.slotKey[i] = key;
        clear(e.icon); if (id) e.icon.append(itemIcon(id));
        e.cnt.textContent = id && (count > 1 || ranged) ? String(count) : "";
      }
      e.root.classList.toggle("sel", i === s.sel);
      e.root.classList.toggle("empty", !id);
      e.root.classList.toggle("hidden", i >= s.hotbar.length);
    }
    if (s.sel !== this.lastSel) {
      this.lastSel = s.sel; this.nameT = 1.6;
    }
    const cur = s.hotbar[s.sel];
    this.nameT = Math.max(0, this.nameT - this.dtLast);
    this.setText("iname", this.itemName, cur?.itemId ? (ITEMS[cur.itemId]?.name ?? cur.itemId) : "");
    this.itemName.style.opacity = this.nameT > 0 ? "1" : "0";
  }

  private updatePack(s: HudState) {
    const key = s.pack.map((p) => `${p.itemId}:${p.count}`).join(",") + `|${s.packCap}`;
    if (key !== this.packKey) {
      this.packKey = key;
      clear(this.packGrid);
      for (let i = 0; i < s.packCap; i++) {
        const sl = s.pack[i];
        const c = h("div", { class: `pc${sl?.itemId ? " full" : ""}`, title: sl?.itemId ? ITEMS[sl.itemId]?.name : "empty" });
        if (sl?.itemId) c.append(itemIcon(sl.itemId));
        if (sl && sl.count > 1 && stackMax(sl.itemId) > 1) c.append(h("b", { class: "pn" }, `x${sl.count}`));
        this.packGrid.append(c);
      }
      this.packCount.textContent = `${s.pack.length}/${s.packCap}`;
    }
    this.tweenCash(s.carried, s.banked);
    if (this.packOpenT > 0 && (this.packOpenT -= this.dtLast) <= 0) this.togglePack(false);
  }
  get packOpen() { return this.packEl.classList.contains("open"); }
  private togglePack(open = !this.packEl.classList.contains("open")) {
    this.packEl.classList.toggle("open", open);
    this.packEl.firstElementChild?.setAttribute("aria-expanded", String(open));
    this.packOpenT = open ? 7 : 0;
  }

  // cash count-up tween, +$ popups and the BANKED card
  private curFloor = 1;
  private curSquad = 1;
  private fixedQuotaTarget = 0;
  setQuotaTarget(target: number) { this.fixedQuotaTarget = target > 0 ? Math.round(target) : 0; this.lastQuotaKey = ""; }
  private quotaHost: HTMLElement | null = null;
  private lastQuotaKey = "";
  private cashEls: { c: HTMLElement; b: HTMLElement } | null = null;
  private cashTarget = { c: 0, b: 0 }; private cashShown = { c: 0, b: 0 }; private cashInit = false;
  private bankCard = h("div", { class: "bankcard hidden" });
  private bankCardTimer = 0;
  private tweenCash(carried: number, banked: number) {
    if (!this.cashEls) {
      const c = h("b", { class: "carried" }, "$0"), b = h("b", { class: "banked" }, "$0");
      this.quotaHost = h("div", { class: "quota-host" });
      this.cashRow.append(h("div", null, h("span", { class: "k" }, "AT RISK"), c), h("div", null, h("span", { class: "k" }, "BANKED"), b), this.quotaHost);
      this.cashEls = { c, b }; this.el.append(this.bankCard);
    }
    const baseQ = floorQuotaFor(this.curFloor, this.curSquad);
    const q = this.fixedQuotaTarget > 0 ? { ...baseQ, target: this.fixedQuotaTarget } : baseQ;
    const totalVal = Math.round(carried);
    const scars = getLastStandScars();
    const qKey = `${this.curFloor}:${this.curSquad}:${q.target}:${totalVal}:${scars}`;
    if (this.quotaHost && qKey !== this.lastQuotaKey) {
      this.lastQuotaKey = qKey;
      clear(this.quotaHost);
      this.quotaHost.append(quotaChipElement(totalVal, q));
      if (scars > 0) {
        const pct = scars >= 2 ? "-28%" : "-15%";
        const scarEl = h("span", {
          class: "scar-chip",
          title: `Last Stand Scar: max HP ${pct} for the rest of this run.`,
          style: {
            marginLeft: "0.4em", padding: "0.1em 0.45em", borderRadius: "3px",
            border: "1px solid #a84232", color: "#ffb8a8", background: "rgba(90,20,16,0.65)",
            fontSize: "0.78em", letterSpacing: "0.04em",
          },
        }, scars >= 2 ? "SCAR II" : "SCAR I");
        this.quotaHost.append(scarEl);
      }
    }
    if (!this.cashInit) { this.cashInit = true; this.cashShown = { c: carried, b: banked }; this.cashTarget = { c: carried, b: banked }; }
    const t = this.cashTarget;
    if (banked > t.b) this.showBanked(banked - t.b);
    t.c = carried; t.b = banked;
    const k = 1 - Math.exp(-this.dtLast * 9), reduce = prefs.data.reducedFlicker;
    for (const key of ["c", "b"] as const) {
      const sh = this.cashShown, d = t[key] - sh[key];
      sh[key] = reduce || Math.abs(d) < 1 ? t[key] : sh[key] + d * k;
      const txt = money(sh[key]); const el = this.cashEls[key];
      if (el.textContent !== txt) { el.textContent = txt; if (key === "c") this.chipCash.textContent = txt; }
      if (key === "c") this.chipCash.classList.toggle("risk", t.c > 0);
      el.classList.toggle("tick", Math.abs(d) >= 1);
    }
  }
  /** The pickup, where the eyes are: what it was, what it is worth, and how much is now riding on getting out. */
  lootPop(value: number, name: string) {
    if (!this.lootEl.isConnected) this.el.append(this.lootEl);
    const now = performance.now();
    // several grabs in a row add up into one growing figure
    this.lootRun = now - this.lootAt < 2200 ? this.lootRun + value : value; this.lootAt = now;
    clear(this.lootEl);
    this.lootEl.append(h("b", { class: this.lootRun >= 150 ? "rich" : "" }, `+${money(this.lootRun)}`), h("span", null, name));
    this.lootEl.classList.remove("go"); void this.lootEl.offsetWidth; this.lootEl.classList.add("go");
  }
  private popup(text: string, near: HTMLElement) {
    if (this.mobile && !this.packEl.classList.contains("open")) near = this.chipCash; // cash row is folded away: pop from the chip
    const r = near.getBoundingClientRect(), hr = this.el.getBoundingClientRect();
    const d = h("div", { class: "cashpop" }, text);
    d.style.left = `${r.left - hr.left}px`; d.style.top = `${r.top - hr.top}px`;
    this.el.append(d); setTimeout(() => d.remove(), 1200);
  }
  private showBanked(n: number) {
    this.bankCard.textContent = `BANKED ${money(n)}`;
    this.bankCard.classList.remove("hidden", "go"); void this.bankCard.offsetWidth; this.bankCard.classList.add("go");
    clearTimeout(this.bankCardTimer);
    this.bankCardTimer = window.setTimeout(() => this.bankCard.classList.add("hidden"), 2200);
  }

  private updateRoster(s: HudState) {
    const key = s.roster.map((r) => `${r.id}|${r.state}|${r.fakeHp ?? ""}|${r.connected}|${r.held ?? ""}|${r.bleedMs ? Math.ceil(r.bleedMs / 1000) : ""}|${r.reviveFrac !== undefined ? Math.round(r.reviveFrac * 20) : ""}|${r.claspReady ? 1 : 0}`).join(";");
    if (this.cache.get("roster") === key) return;
    this.cache.set("roster", key);
    clear(this.roster);
    for (const r of s.roster) {
      const heldItem = r.held && ITEMS[r.held] ? ITEMS[r.held]! : null;
      const statusEl = r.state === "down"
        ? h("em", null, r.bleedMs ? `DOWN ${Math.ceil(r.bleedMs / 1000)}s` : "DOWN")
        : r.state === "dead" ? h("em", null, "LOST")
        : !r.connected ? h("em", null, "...")
        : r.fakeHp !== undefined ? h("em", { class: "hp" }, `HP ${Math.round(r.fakeHp)}`) : null;
      const revPct = r.reviveFrac !== undefined ? Math.max(0, Math.min(100, Math.round(r.reviveFrac * 100))) : null;
      this.roster.append(h("div", { class: `rm ${r.state}${r.connected ? "" : " away"}` },
        h("span", { class: "dot" }),
        h("b", null, r.name),
        heldItem ? h("span", { class: "rm-held", title: heldItem.name }, itemIcon(r.held!)) : null,
        statusEl,
        r.claspReady && r.state === "alive" && r.connected ? h("span", { class: "rm-clasp" }, "CLASP") : null,
        revPct !== null ? h("span", { class: "rm-rev" }, h("i", { style: { width: `${revPct}%` } })) : null));
    }
  }

  private updateTags(s: HudState) {
    const seen = this.tagSeen;
    seen.clear();
    for (const t of s.tags) {
      seen.add(t.id);
      let el = this.tagPool.get(t.id);
      if (!el) { el = h("div", { class: "tag" }); this.tagsEl.append(el); this.tagPool.set(t.id, el); }
      const txt = t.name + (t.state === "down" ? " (down)" : t.fakeHp !== undefined ? `  HP ${Math.round(t.fakeHp)}` : "");
      if (el.textContent !== txt) el.textContent = txt;
      el.style.transform = `translate(${t.x.toFixed(0)}px,${t.y.toFixed(0)}px) translate(-50%,-100%)`;
      el.style.opacity = String(t.state === "down" ? 1 : Math.max(0.25, Math.min(1, 1.4 - t.dist / 12)));
      el.classList.toggle("down", t.state === "down");
      el.classList.toggle("lie", t.fakeHp !== undefined);
    }
    for (const [id, el] of this.tagPool) if (!seen.has(id)) { el.remove(); this.tagPool.delete(id); }
  }

  private updateMarkers(s: HudState) {
    const seen = this.markSeen;
    seen.clear();
    for (const m of s.markers) {
      seen.add(m.id);
      let el = this.markPool.get(m.id);
      if (!el) { el = h("div", { class: `marker ${m.kind}${m.tone ? ` ${m.tone}` : ""}` }, h("i"), h("span")); this.markersEl.append(el); this.markPool.set(m.id, el); }
      const lbl = el.lastChild as HTMLElement;
      if (lbl.textContent !== m.label) lbl.textContent = m.label;
      el.style.transform = `translate(${m.x.toFixed(0)}px,${m.y.toFixed(0)}px)`;
      el.style.display = m.onScreen ? "" : "none";
    }
    for (const [id, el] of this.markPool) if (!seen.has(id)) { el.remove(); this.markPool.delete(id); }
  }
}
