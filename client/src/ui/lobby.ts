import { modeSelectEl, runSummary } from "./modeSelect";

import { grudgeTitle, UPGRADES, ITEMS, type CharacterConfig, type LobbyPlayer } from "@stratum/shared";
import { meta } from "../game/meta";
import type { HubScene, StageEntry } from "../game/hubScene";
import type { Creator } from "./creator";
import "./creator.css"; // stays in the first load: a late stylesheet would override studio.css
import { h, clear, money } from "./dom";
import { itemIcon } from "./icons";
import { isMobileDevice } from "../engine/device";
import { Social } from "./social";

import { account, playerName } from "../net/account";
import { rankChip, ordersPanel, mutatorChips } from "./hubPanels";
import { lazyPanel } from "./lazy";
import { memorialWallPanel } from "./memorialWall";
import { todayCard } from "./today";

/** Hub run-setup disclosure state (module-level so it survives lobby re-renders). */
let runSetupOpen = false;
let moreOpen = false;

export interface RoomView { code: string; hostId: string; selfId: string; players: LobbyPlayer[]; public?: boolean; /** mutators the host picked (server echo) */ mutators?: string[] }
export interface LobbyCallbacks {
  solo(): void; daily(weekly: boolean): void; resume(): void; logout(): void; saveProgress?(): void; canSaveProgress?(): boolean; create(): void; join(code: string): void; start(): void; leave(): void;
  openSettings(): void; openHelp(): void; openMenu?(): void; training?(): void; gesture(): void;
  social: Social; ready(ready: boolean): void; kick(id: string): void; setPublic(isPublic: boolean): void;
}

type Tab = "play" | "character" | "shop";

const UPGRADE_FX: Record<string, string[]> = {
  headlamp: ["Beam reaches +3m and burns brighter", "Beam reaches +6m", "Beam reaches +10m", "Beam reaches +13m, full brightness"],
  backpack: ["Pack grows 6 -> 8 slots", "Pack grows 8 -> 10 slots"],
  grounding_kit: ["Start every run with Rx Pills", "...and an extra Road Flare"],
  boots: ["Sprint footsteps carry 18% less far", "Sprint footsteps carry 36% less far"],
  cosmetics: ["Unlocks Cloth Cap, Gas-Mask Hood, Trench Coat, Canvas Vest, Brass Cross and Key"],
};


/** Mini pixel portrait (avatar preview chip). */
export function portrait(cfg: CharacterConfig, size = 48): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = c.height = 16; c.className = "portrait";
  c.style.width = c.style.height = `${size}px`;
  const g = c.getContext("2d")!;
  const px = (x: number, y: number, w: number, hh: number, col: string) => { g.fillStyle = col; g.fillRect(x, y, w, hh); };
  const dark = (col: string, k: number) => { const n = parseInt(col.slice(1), 16); const r = Math.round(((n >> 16) & 255) * k), gg = Math.round(((n >> 8) & 255) * k), b = Math.round((n & 255) * k); return `rgb(${r},${gg},${b})`; };
  px(0, 0, 16, 16, "#14120e");
  // shoulders / coat
  const coat = cfg.outerwear === 3 ? "#2e3036" : cfg.coatColor;
  px(1, 12, 14, 4, coat); px(0, 14, 16, 2, dark(coat, 0.8));
  if (cfg.outerwear === 1) for (let x = 1; x < 15; x += 2) px(x, 12, 1, 4, dark(coat, 0.7));
  if (cfg.outerwear === 2) { px(5, 12, 1, 4, "#111"); px(10, 12, 1, 4, "#111"); }
  // head
  const w = cfg.headStyle === 3 ? 8 : cfg.headStyle === 1 ? 6 : 7;
  const x0 = 8 - Math.floor(w / 2);
  px(x0, 5, w, 7, cfg.skinTone); px(7, 11, 2, 2, dark(cfg.skinTone, 0.85));
  // hair
  const hairCols = ["#1d1511", "#3a2618", "#6d4a2a", "#a58a55", "#c9c2b4", "#5a1f18"];
  const hc = hairCols[(cfg.headStyle * 3 + cfg.hairStyle) % hairCols.length]!;
  if (cfg.helmet === 2 || cfg.helmet === 1 || cfg.helmet === 0) { /* hair hidden under hard shells */ }
  if (cfg.helmet === 2) {
    if (cfg.hairStyle === 1) px(x0, 4, w, 1, hc);
    if (cfg.hairStyle === 2) { px(x0 - 1, 4, w + 2, 2, hc); px(x0 - 1, 6, 1, 4, hc); px(x0 + w, 6, 1, 4, hc); }
    if (cfg.hairStyle === 3) { px(x0, 4, w, 1, hc); px(x0 + w - 1, 6, 2, 5, hc); }
  }
  // helmets
  let lampY = 3;
  switch (cfg.helmet) {
    case 0: px(x0 - 1, 4, w + 2, 1, "#8a7f66"); px(x0 + 1, 2, w - 2, 2, "#8a7f66"); break;
    case 1: px(x0 - 1, 4, w + 2, 1, "#d4a017"); px(x0, 2, w, 2, "#d4a017"); px(7, 1, 2, 1, "#b58612"); break;
    case 2: px(x0, 3, w, 2, "#3b4038"); px(x0, 5, w, 1, "#2e332c"); lampY = 3; break;
    default: px(x0 - 1, 3, w + 2, 9, "#232a22"); px(6, 9, 4, 3, "#6c7078"); px(x0 + 1, 7, 2, 2, "#10161a"); px(x0 + w - 3, 7, 2, 2, "#10161a"); break;
  }
  if (cfg.helmet !== 3) { px(x0 + 1, 7, 1, 1, "#050505"); px(x0 + w - 2, 7, 1, 1, "#050505"); }
  px(7, lampY, 2, 1, cfg.lampTint);
  g.globalAlpha = 0.25; px(0, 0, 16, 16, cfg.lampTint); g.globalAlpha = 1;
  return c;
}

const campWings = lazyPanel(() => import("./campWings"));

const CREW_KEY = "stratum-zero/crew";
/** Remember a squad of two or more for "Same Crew Again". Solo room codes (S...) are only kept once someone joined. */
export const rememberCrew = (code: string): void => { try { localStorage.setItem(CREW_KEY, code); } catch { /* ignore */ } };

/** Surface Hub: tabs for lobby / character creator / shop+stash, wrapped around the 3D stage. */
export class Lobby {
  readonly el = h("div", { class: "hub" });
  readonly stageEl = h("div", { class: "hub-stage" });
  private plates = h("div", { class: "plates" });
  private panel = h("section", { class: "hub-panel px" });
  private body = h("div", { class: "hub-content" });
  private tabsEl = h("nav", { class: "tabs" });
  private cashEl = h("div", { class: "stash" });
  private errEl = h("div", { class: "hub-err" });
  private acctEl = h("div", { class: "acctchip" });
  private tab: Tab = "play";
  private room: RoomView | null = null;
  private busy: string | null = null;
  private codeIn!: HTMLInputElement;
  /** The code box and its button are built once and never taken out of the page by a re-render: detaching a focused input drops
   *  what is being typed (and closes a phone keyboard), and a rebuilt button swallows the press in flight. */
  private joinRow!: HTMLElement;
  private joinBtn!: HTMLButtonElement;
  private readonly playEl = h("div", { class: "play" });
  private invited = false; // arrived by invite link: joining is the main action
  /** the locker: loaded the first time its tab is opened */
  private creator: Creator | null = null;
  private creatorLoading = false;
  private ro: ResizeObserver;
  private plateEls = new Map<string, HTMLElement>();

  constructor(private hub: HubScene, private cb: LobbyCallbacks) {
    if (!meta.data.name || !/^Guest \d+$/.test(meta.data.name)) meta.setName(`Guest ${Math.floor(Math.random() * 9000 + 1000)}`);
    const qroom = new URLSearchParams(location.search).get("room");
    this.codeIn = h("input", { class: "inp code", id: "code-in", type: "text", maxLength: 8, placeholder: "CODE", autocomplete: "off", spellcheck: false, value: (qroom ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "") });
    this.invited = this.codeIn.value.length >= 3;
    this.codeIn.addEventListener("input", () => { this.codeIn.value = this.codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); });
    this.codeIn.addEventListener("keydown", (e) => { if (e.key === "Enter") this.doJoin(); });
    this.joinBtn = h("button", { class: "btn", id: "join-btn", type: "button", on: { click: () => this.doJoin() } }, "Join Room");
    this.joinRow = h("div", { class: "joinrow" }, this.codeIn, this.joinBtn);

    const top = h("header", { class: "hub-top" },
      h("div", { class: "logo" }, h("span", { class: "l1" }, "STRATUM"), h("span", { class: "l2" }, "ZERO")),
      this.cashEl,
      this.acctEl,
      h("div", { class: "top-btns" },
        this.cb.openMenu ? h("button", { class: "btn small", id: "hub-menu", type: "button", on: { click: () => this.cb.openMenu?.() } }, "Menu") : null,
        h("button", { class: "btn small hub-controls", type: "button", on: { click: () => this.cb.openHelp() } }, "Controls"),
        h("button", { class: "btn small", type: "button", on: { click: () => this.cb.openSettings() } }, "Settings")));
    this.panel.append(this.tabsEl, this.body);
    this.el.append(top, h("div", { class: "hub-main" }, this.panel, h("div", { class: "hub-right" }, this.stageEl, this.errEl)));
    this.stageEl.append(this.plates);
    // drag to spin; two-finger pinch / wheel to zoom (creator)
    const ptrs = new Map<number, { x: number; y: number }>(); let pinch0 = 0, zoom0 = 1;
    this.stageEl.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest(".cr-stage")) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.hub.autoSpin = false; this.stageEl.setPointerCapture(e.pointerId);
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a!.x - b!.x, a!.y - b!.y); zoom0 = this.hub.zoom; }
    });
    this.stageEl.addEventListener("pointermove", (e) => {
      const p = ptrs.get(e.pointerId); if (!p) return;
      if (ptrs.size >= 2) {
        p.x = e.clientX; p.y = e.clientY; const [a, b] = [...ptrs.values()];
        if (pinch0 > 10 && this.hub.inCreator) this.hub.zoom = Math.max(0.6, Math.min(2.6, zoom0 * (Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch0)));
        return;
      }
      this.hub.addSpin((e.clientX - p.x) * 0.012); p.x = e.clientX; p.y = e.clientY;
    });
    const up = (e: PointerEvent) => { ptrs.delete(e.pointerId); };
    this.stageEl.addEventListener("pointerup", up); this.stageEl.addEventListener("pointercancel", up);
    this.stageEl.addEventListener("wheel", (e) => { if (!this.hub.inCreator) return; e.preventDefault(); this.hub.zoom = Math.max(0.6, Math.min(2.6, this.hub.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); }, { passive: false });
    this.stageEl.addEventListener("dblclick", () => { this.hub.autoSpin = true; if (this.hub.inCreator) this.hub.zoom = 1; });
    this.ro = new ResizeObserver(() => this.syncRect());
    this.ro.observe(this.stageEl);
    meta.subscribe(() => this.renderStash());
    void meta.refreshToday();
    this.renderTabs(); this.renderBody(); this.renderStash(); this.refreshStage();
  }

  private syncRect() {
    const r = this.stageEl.getBoundingClientRect();
    if (r.width > 0) this.hub.setStageRect({ x: r.left, y: r.top, w: r.width, h: r.height });
  }
  mount(parent: HTMLElement) { parent.append(this.el); requestAnimationFrame(() => this.syncRect()); }
  show() { this.el.classList.remove("hidden"); this.syncRect(); this.refreshStage(); this.syncCreatorStage(); }
  hide() { this.el.classList.add("hidden"); this.creator?.setActive(false); this.stageEl.classList.remove("creating"); }
  get name() { return playerName(); }
  get roomView() { return this.room; }

  setRoom(r: RoomView | null) {
    const changed = (!!r) !== (!!this.room);
    this.room = r;
    // the server accepts set_character while the room is in its hub phase (and shows it to the squad), so the locker stays editable in a room
    this.creator?.setLocked(false);
    if (changed && r) this.tab = "play";
    this.syncCreatorStage();
    this.renderTabs(); this.renderBody(); this.refreshStage();
  }
  setBusy(msg: string | null) { this.busy = msg; this.renderBody(); }
  setError(msg: string) { this.errEl.textContent = msg; this.errEl.classList.toggle("show", !!msg); if (msg) { clearTimeout((this.errEl as unknown as { _t?: number })._t); (this.errEl as unknown as { _t?: number })._t = window.setTimeout(() => this.errEl.classList.remove("show"), 6000); } }
  setTab(t: Tab) { if (t !== this.tab) this.body.scrollTop = 0; this.tab = t; this.syncCreatorStage(); this.renderTabs(); this.renderBody(); this.refreshStage(); }
  private syncCreatorStage() {
    const on = this.tab === "character" && !this.el.classList.contains("hidden");
    this.creator?.setActive(on); if (on) this.loadCreator(); this.stageEl.classList.toggle("creating", on); this.el.classList.toggle("is-creator", this.tab === "character");
  }

  private loadCreator() {
    if (this.creator || this.creatorLoading) return;
    this.creatorLoading = true;
    import("./creator").then(({ Creator }) => {
      this.creator = new Creator(meta.data.character, () => meta.data.upgrades, (c) => { meta.setCharacter(c); this.refreshStage(); this.renderStash(); }, () => this.setTab("shop"));
      this.creator.attachHub(this.hub);
      this.stageEl.append(this.creator.stageControls);
      this.syncCreatorStage(); this.renderBody(); this.refreshStage();
    }).catch(() => this.setError("Could not load the locker. Reload the page and try again.")).finally(() => { this.creatorLoading = false; });
  }

  /** An invite link's code: keep it in the box (if the join fails or they back out) and make Join Room the main button. */
  setInvite(code: string) {
    this.codeIn.value = code.slice(0, 8);
    this.invited = true;
    this.renderBody();
  }

  /** Room code of the last squad: everyone who taps it lands in the same room again. */
  private lastCrew(): string | null {
    try { const c = localStorage.getItem(CREW_KEY); return c && /^[A-Z0-9_-]{3,8}$/.test(c) ? c : null; } catch { return null; }
  }

  private doJoin() {
    const code = this.codeIn.value.trim();
    if (code.length < 3) { this.setError("Enter a room code (3-8 letters or digits)"); this.codeIn.focus(); return; }
    this.cb.gesture(); this.cb.join(code);
  }

  private refreshStage() {
    const list: StageEntry[] = [];
    // in the locker the stage shows only your own (live, unsent-yet) look, even inside a room
    if (this.room && this.tab !== "character") for (const p of this.room.players) list.push({ id: p.id, cfg: p.character, self: p.id === this.room.selfId, connected: p.connected });
    else list.push({ id: "me", cfg: meta.data.character, self: true });
    this.hub.setEntries(list);
    // name plates
    const keep = new Set(list.map((l) => l.id));
    for (const [id, el] of [...this.plateEls]) if (!keep.has(id)) { el.remove(); this.plateEls.delete(id); }
    list.forEach((l) => {
      let el = this.plateEls.get(l.id);
      if (!el) { el = h("div", { class: "plate" }); this.plates.append(el); this.plateEls.set(l.id, el); }
      const nm = this.room && this.tab !== "character" ? this.room.players.find((p) => p.id === l.id)?.name ?? "" : this.name;
      const host = this.room && this.tab !== "character" && this.room.hostId === l.id;
      el.className = `plate${l.self ? " self" : ""}${l.connected === false ? " away" : ""}`;
      el.textContent = (host ? "* " : "") + nm;
    });
  }
  /** project avatar slots to screen (called by the game loop) */
  updatePlates(project: (index: number, count: number) => [number, number] | null) {
    const n = this.plateEls.size; let i = 0;
    const r = this.stageEl.getBoundingClientRect();
    for (const el of this.plateEls.values()) {
      const p = project(i++, n);
      if (!p) { el.style.visibility = "hidden"; continue; }
      el.style.visibility = "visible"; el.style.left = `${p[0] - r.left}px`; el.style.top = `${p[1] - r.top}px`;
    }
  }

  // ───────── rendering ─────────
  private renderTabs() {
    const active = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const hadTabFocus = !!(active && this.tabsEl.contains(active));
    clear(this.tabsEl);
    const mk = (id: Tab, label: string) => h("button", { class: `tab${this.tab === id ? " on" : ""}`, type: "button", "data-tab": id, on: { click: () => { this.cb.gesture(); this.setTab(id); } } }, label);
    this.tabsEl.append(mk("play", this.room ? "Squad" : "Descend"), mk("character", "Character"), mk("shop", "Shop"));
    if (hadTabFocus) (this.tabsEl.querySelector(`[data-tab="${this.tab}"]`) as HTMLButtonElement | null)?.focus({ preventScroll: true });
  }

  refreshAccount() { if (!this.room) this.creator?.setConfig(meta.data.character); this.renderStash(); this.renderBody(); this.refreshStage(); }

  private renderStash() {
    clear(this.cashEl);
    this.cashEl.append(h("span", { class: "k" }, "STASH"), h("span", { class: "cash" }, money(meta.data.cash)));
    clear(this.acctEl);
    this.acctEl.append(account.loggedIn
      ? h("span", null, h("b", null, account.username), " ", h("button", { class: "btn small ghost", type: "button", on: { click: () => this.cb.logout() } }, "Logout"))
      : h("span", { class: "k" }, "GUEST ",
        this.cb.canSaveProgress?.() ? h("button", { class: "btn small primary", type: "button", id: "hub-save-progress", on: { click: () => this.cb.saveProgress?.() } }, "Save progress") : null,
        h("button", { class: "btn small ghost", type: "button", on: { click: () => this.cb.logout() } }, "Sign in")));
    if (this.tab === "shop") this.renderBody();
  }

  private renderBody() {
    const keepScroll = this.body.scrollTop;
    if (this.tab === "play" && !this.room) { this.renderOffline(); this.body.scrollTop = keepScroll; return; }
    const active = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const inBody = !!(active && this.body.contains(active));
    const focusUp = this.tab === "shop" && inBody ? active!.getAttribute("data-upgrade") : null;
    const roomActive = this.tab === "play" && inBody ? active : null;
    const selStart = roomActive instanceof HTMLInputElement ? roomActive.selectionStart : null;
    const selEnd = roomActive instanceof HTMLInputElement ? roomActive.selectionEnd : null;
    const focusId = roomActive?.id || null;
    const focusKick = roomActive?.getAttribute("data-kick") || null;
    const focusAttr = roomActive ? (["data-mode", "data-dread", "data-mut"].map((a) => [a, roomActive.getAttribute(a)] as const).find(([, v]) => v) ?? null) : null;
    const wasMutHead = !!roomActive?.classList.contains("mp-head");
    clear(this.body);
    if (this.tab === "play") {
      this.body.append(this.renderRoom());
      if (roomActive) {
        if (roomActive.isConnected) {
          roomActive.focus({ preventScroll: true });
          if (selStart !== null && roomActive instanceof HTMLInputElement) {
            try { roomActive.setSelectionRange(selStart, selEnd ?? selStart); } catch { /* non-text input */ }
          }
        } else {
          const esc = (v: string) => v.replace(/"/g, '\\"');
          const next = (focusId ? this.body.querySelector<HTMLElement>(`#${esc(focusId)}`) : null)
            ?? (focusKick ? this.body.querySelector<HTMLElement>(`[data-kick="${esc(focusKick)}"]`) ?? this.body.querySelector<HTMLElement>("#start-btn") ?? this.body.querySelector<HTMLElement>("#ready-btn") : null)
            ?? (focusAttr ? this.body.querySelector<HTMLElement>(`[${focusAttr[0]}="${esc(focusAttr[1]!)}"]`) : null)
            ?? (wasMutHead ? this.body.querySelector<HTMLElement>(".mp-head") : null);
          next?.focus({ preventScroll: true });
        }
      }
    }
    else if (this.tab === "character") { if (this.creator) { this.creator.refresh(); this.body.append(this.creator.el); } else this.loadCreator(); }
    else {
      this.body.append(this.renderShop());
      if (focusUp) {
        const next = this.body.querySelector<HTMLButtonElement>(`[data-upgrade="${focusUp}"]:not(:disabled)`)
          ?? this.body.querySelector<HTMLButtonElement>(".shop .buy:not(:disabled)")
          ?? this.tabsEl.querySelector<HTMLButtonElement>(".tab.on");
        next?.focus({ preventScroll: true });
      }
    }
    this.body.scrollTop = keepScroll;
  }

  /** Run setup (mode, Dread, contracts), collapsed to one line that says what is currently picked. */
  private runSetup(...extra: (HTMLElement | null)[]): HTMLElement {
    const now = h("b", null, runSummary());
    const el = h("details", { class: "runsetup", open: runSetupOpen, on: { toggle: (e: Event) => { runSetupOpen = (e.target as HTMLDetailsElement).open; } } },
      h("summary", null, "Run setup: ", now), modeSelectEl(), ...extra.filter((c): c is HTMLElement => !!c));
    el.addEventListener("click", () => { now.textContent = runSummary(); });
    return el;
  }

  /** Collapsed "More" drawer: secondary hub panels (rank, orders, mutators, camp wings, memorial wall). */
  private moreDrawer(...children: (HTMLElement | null)[]): HTMLElement {
    return h("details", { class: "more", open: moreOpen, on: { toggle: (e: Event) => { moreOpen = (e.target as HTMLDetailsElement).open; } } },
      h("summary", null, "More"),
      ...children.filter((c): c is HTMLElement => !!c));
  }

  private renderOffline(): void {
    const s = meta.runStats();
    const busy = this.busy;
    const invited = this.invited;
    const join = this.joinRow;
    join.classList.toggle("invited", invited);
    this.joinBtn.className = `btn${invited ? " big primary" : ""}`;
    this.joinBtn.disabled = !!busy;
    this.joinBtn.toggleAttribute("data-autofocus", invited);
    const kids: Array<HTMLElement | null> = [
      busy ? h("div", { class: "busy" }, h("span", { class: "spin" }), busy) : null,
      invited ? join : null,
      meta.grudge ? h("p", { class: "grudge", role: "note" }, `${grudgeTitle(meta.grudge)} took you on floor ${meta.grudge.floor}. It is still down there${meta.grudge.pack ? ` with your $${meta.grudge.pack}` : ""}.`) : null,
      meta.resume ? h("button", { class: `btn big${invited ? "" : " primary"}`, id: "resume-btn", type: "button", disabled: !!busy, on: { click: () => { this.cb.gesture(); this.cb.resume(); } } }, `Resume Run (Floor ${meta.resume.floor})`) : null,
      h("button", { class: `btn big${meta.resume || invited ? "" : " primary"}`, type: "button", disabled: !!busy, on: { click: () => { this.cb.gesture(); this.cb.solo(); } } }, meta.resume ? "New Solo Descent" : "Solo Descent"),
      invited ? null : todayCard((w) => { this.cb.gesture(); this.cb.daily(w); }, !!busy),
      h("button", { class: "btn", type: "button", disabled: !!busy, on: { click: () => { this.cb.gesture(); this.cb.create(); } } }, "Create Room"),
      this.lastCrew() && !invited ? h("button", { class: "btn", type: "button", id: "same-crew-btn", disabled: !!busy, on: { click: () => { this.cb.gesture(); this.cb.join(this.lastCrew()!); } } }, `Same Crew Again (${this.lastCrew()})`) : null,
      invited ? null : join,
      // Solo starts honour the same run setup as a room host (mode, Dread tier, mutators)
      this.runSetup(),
      this.moreDrawer(
        this.cb.training ? h("button", { class: "btn small", id: "hub-training", type: "button", disabled: !!busy, on: { click: () => { this.cb.gesture(); this.cb.training?.(); } } }, "Training (guided first floor)") : null,
        busy ? null : this.cb.social.browser(),
        rankChip(account.loggedIn),
        account.loggedIn ? ordersPanel() : null,
        campWings((m) => m.campWingsPanel()),
        account.loggedIn ? memorialWallPanel(meta.echoes) : null,
        h("div", { class: "stats" },
          h("div", null, h("b", null, String(s.runs)), "runs"), h("div", null, h("b", null, String(s.extracts)), "extracted"),
          h("div", null, h("b", null, String(s.deepest)), "deepest floor"), h("div", null, h("b", null, money(s.totalEarned)), "lifetime")),
        meta.settled.length ? h("p", { class: "grudge settled" }, `Scores settled: ${meta.settled.join(", ")}`) : null,
        h("div", { class: "kit" }, h("span", { class: "k" }, "STARTING KIT"), ...this.kitIcons()),
      ),
    ];
    this.placeAround(kids.filter((k): k is HTMLElement => !!k), join);
  }

  /** Swap the offline panel's contents for `kids`, leaving `keep` (one of them) attached where it is. */
  private placeAround(kids: HTMLElement[], keep: HTMLElement): void {
    if (keep.parentNode !== this.playEl) this.playEl.replaceChildren(...kids);
    else {
      for (const c of Array.from(this.playEl.children)) if (c !== keep) c.remove();
      const at = kids.indexOf(keep);
      keep.before(...kids.slice(0, at));
      keep.after(...kids.slice(at + 1));
    }
    if (this.body.firstChild !== this.playEl || this.body.childNodes.length !== 1) { clear(this.body); this.body.append(this.playEl); }
  }

  private kitIcons() {
    const g = meta.upgradeLevel("grounding_kit");
    const ids = ["pickaxe", ...(g >= 1 ? ["rx_pills"] : []), ...(g >= 2 ? ["road_flare"] : [])];
    return ids.map((id) => h("span", { class: "kititem", title: ITEMS[id]?.name }, itemIcon(id), h("em", null, ITEMS[id]?.name ?? id)));
  }

  private renderRoom() {
    const r = this.room!;
    const isHost = r.hostId === r.selfId;
    const me = r.players.find((p) => p.id === r.selfId);
    const waiting = r.players.filter((p) => p.id !== r.hostId && p.connected && !p.ready).length;
    const copy = async (txt: string, btn: HTMLButtonElement) => {
      try { await navigator.clipboard.writeText(txt); } catch {
        const t = h("textarea", { value: txt, style: { position: "fixed", opacity: "0" } }); document.body.append(t); t.select(); try { document.execCommand("copy"); } catch { /* ignore */ } t.remove();
      }
      const orig = (btn.dataset.orig ??= btn.textContent || "Copy Code");
      const prevTimer = Number(btn.dataset.copyTimer || 0);
      if (prevTimer) clearTimeout(prevTimer);
      btn.textContent = "Copied";
      btn.dataset.copyTimer = String(window.setTimeout(() => { btn.textContent = orig; delete btn.dataset.copyTimer; }, 1200));
    };
    let cb1!: HTMLButtonElement, cb2!: HTMLButtonElement;
    return h("div", { class: "play room" },
      h("div", { class: "roomcode" },
        h("span", { class: "k" }, "ROOM CODE"), h("div", { class: "code-big", id: "room-code" }, r.code),
        h("div", { class: "row" },
          (cb1 = h("button", { class: "btn small", id: "copy-code-btn", type: "button", on: { click: () => copy(r.code, cb1) } }, "Copy Code")),
          (cb2 = h("button", { class: "btn small primary", type: "button", id: "invite-btn", on: { click: () => void Social.shareInvite(r.code, cb2) } }, "Invite Friends")))),
      h("div", { class: "plist-h" }, h("span", { class: "k" }, "SQUAD"), h("span", { class: "cnt" }, `${r.players.length}/4`)),
      h("ul", { class: "plist" }, ...r.players.map((p) => h("li", { class: `pl${p.id === r.selfId ? " self" : ""}${p.connected ? "" : " away"}` },
        portrait(p.character, 44),
        h("div", { class: "pn" }, h("b", null, p.name || "Miner"), h("span", null, `${p.id === r.selfId ? "you" : p.connected ? "here" : "reconnecting..."}`)),
        p.id === r.hostId ? h("span", { class: "host" }, "HOST") : h("span", { class: `rdy${p.ready ? "" : " no"}` }, p.ready ? "READY" : "not ready"),
        isHost && p.id !== r.selfId ? h("button", { class: "btn small kickb", type: "button", "data-kick": p.id, title: "Remove from room", on: { click: () => this.cb.kick(p.id) } }, "Kick") : null))),
      !isHost && me ? h("button", { class: `btn ${me.ready ? "" : "primary"}`, id: "ready-btn", type: "button", on: { click: () => this.cb.ready(!me.ready) } }, me.ready ? "Not Ready" : "Ready Up") : null,
      meta.grudge ? h("p", { class: "grudge", role: "note" }, `${grudgeTitle(meta.grudge)} is waiting on floor ${meta.grudge.floor}${meta.grudge.pack ? ` with your $${meta.grudge.pack}` : ""}. It took you there.`) : null,
      isHost && meta.resume
        ? h("button", { class: "btn primary big", id: "resume-btn", type: "button", on: { click: () => { this.cb.gesture(); this.cb.resume(); } } }, `Resume Run (Floor ${meta.resume.floor}${meta.resume.mode && meta.resume.mode !== "normal" ? `, ${meta.resume.mode}` : ""})`)
        : null,
      isHost
        ? h("button", { class: `btn big${meta.resume ? "" : " primary"}`, id: "start-btn", type: "button", on: { click: () => { this.cb.gesture(); this.cb.start(); } } }, r.players.length > 1 ? (waiting ? `Start Descent (${waiting} not ready)` : "Start Descent") : "Start Solo Descent")
        : h("div", { class: "waiting" }, h("span", { class: "spin" }), "Waiting for the host to start..."),
      isHost
        ? this.runSetup(h("label", { class: "soc-pub" }, h("input", { type: "checkbox", id: "room-pub", checked: !!r.public, on: { change: (e) => this.cb.setPublic((e.target as HTMLInputElement).checked) } }), "List room in the public browser"))
        : mutatorChips(r.mutators),
      this.cb.social.chatPanel(),
      this.moreDrawer(rankChip(account.loggedIn)),
      h("button", { class: "btn small ghost", id: "leave-room-btn", type: "button", on: { click: () => this.cb.leave() } }, "Leave Room"),
    );
  }

  private renderShop() {
    const shop = h("div", { class: "shop" },
      h("div", { class: "shop-h" }, h("span", { class: "k" }, "SURFACE SUPPLY"), h("span", { class: "cash" }, money(meta.data.cash))),
      !account.loggedIn ? h("div", { class: "cnote" }, "Guest: cash and upgrades are saved on this device. Create an account to use them anywhere.") : null,
      ...UPGRADES.map((u) => {
        const lv = meta.upgradeLevel(u.id), max = u.costs.length;
        const cost = meta.nextCost(u.id);
        const can = cost !== null && meta.data.cash >= cost;
        const fx = UPGRADE_FX[u.id]?.[lv] ?? "";
        return h("div", { class: `up${cost === null ? " maxed" : ""}` },
          h("div", { class: "up-t" }, h("b", null, u.name), h("span", { class: "pips" }, ...Array.from({ length: max }, (_, i) => h("i", { class: i < lv ? "on" : "" })))),
          h("div", { class: "up-d" }, u.desc),
          fx && cost !== null ? h("div", { class: "up-fx" }, "Next: " + fx) : null,
          h("button", {
            class: `btn small buy${can ? " primary" : ""}`, type: "button", disabled: !can, "data-upgrade": u.id,
            on: { click: () => { void meta.buy(u.id).then((ok) => { if (ok) { this.cb.gesture(); this.creator?.refresh(); } }); } },
          }, cost === null ? "Maxed" : money(cost)));
      }),
      h("div", { class: "hint" }, "Cash is only earned by extracting at a Freight Elevator. Banked loot survives a wipe."),
    );
    shop.addEventListener("keydown", (e) => { if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault(); });
    return shop;
  }
}
