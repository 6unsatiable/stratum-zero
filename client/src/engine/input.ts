import { isMobileDevice } from "./device";

/** One frame of gamepad intent (see game/gamepad.ts). Edge flags are true for a single poll. */
export interface PadFrame {
  move: [number, number]; yaw: number; pitch: number; sprint: boolean;
  primary: boolean; primaryHeld: boolean; secondary: boolean; interact: boolean; ping: boolean;
  realityHeld: boolean; realityEdge: boolean; lamp: boolean; crouch: boolean; hotbar?: number;
}
/** Runtime-configurable input options (settings screen). Action ids match game/prefs.ts ActionId. */
export interface InputTuning {
  bindings?: Record<string, string>; invertY?: boolean; sprintToggle?: boolean; crouchHold?: boolean; realityToggle?: boolean;
  leftHanded?: boolean; buttonSize?: number;
}

/**
 * Unified desktop (PointerLock + keyboard) and mobile (floating thumbstick + look drag + buttons) input.
 *
 *   const input = new Input({ element: canvas });
 *   // every frame:
 *   const s = input.poll();   // edge flags + accumulated deltas are consumed
 *   input.setInteractPrompt("Loot Quartz");   // null hides the mobile interact button
 *   input.setHotbar([{ itemId: "pickaxe", count: 1 }, ...], selectedIndex);
 *
 * move = [strafe (+right), forward (+forward)] — feed directly into shared stepPlayer / "input" packets.
 * yawDelta/pitchDelta are radians: add yawDelta to yaw (positive = turn left) and pitchDelta to pitch (positive = look up).
 */
export interface InputState {
  move: [number, number];
  yawDelta: number;
  pitchDelta: number;
  /** playing on touch or a gamepad right now (aim assist applies; a mouse never gets it) */
  analogAim: boolean;
  sprint: boolean;
  /** crouch state (hold Ctrl / toggle C / mobile toggle) */
  crouch: boolean;
  /** headlamp state (toggled by F / bulb button) */
  headlamp: boolean;
  /** light model v1: lamp on LOW (B) */
  lampLow: boolean;
  /** true only on the poll where the toggle happened (for click sfx) */
  headlampToggled: boolean;
  /** primary pressed this poll (edge) */
  primary: boolean;
  primaryHeld: boolean;
  /** use/secondary edge (Q, or tapping the already-selected hotbar slot on mobile) */
  secondary: boolean;
  interact: boolean;
  ping: boolean;
  /** edge: ask the solo radio */
  radio: boolean;
  /** drop request this poll: the held hotbar item (from "hotbar", slot omitted), the newest pack item ("pack"), or an explicit hotbar slot (mobile long-press) */
  drop?: { from: "hotbar" | "pack"; slot?: number };
  /** requested hotbar slot 0..3 (keys 1-4, scroll, hotbar tap) */
  hotbar?: number;
  /** reality check / watch held (RMB / eye button) */
  realityCheck: boolean;
  /** edge: reality check button went down this poll */
  realityCheckPressed: boolean;
}

export interface HotbarSlotView { itemId?: string; count?: number }

export interface InputOptions {
  element: HTMLElement;
  /** where to mount the touch overlay (default document.body) */
  container?: HTMLElement;
  sensitivity?: number;
  forceMobile?: boolean;
}

export const ITEM_ABBR: Record<string, string> = {
  pickaxe: "PICK", shovel: "SHVL", flare_gun: "FLRG", rivet_gun: "RVT", rusty_revolver: "REVO",
  road_flare: "FLRE", rx_pills: "RX", pocket_watch: "WTCH", med_kit: "MED",
  nail_gun: "NAIL", rebar_crossbow: "XBOW", dynamite: "DYNA", pipe_wrench: "WRCH", arc_prod: "ARC",
};

const ICONS: Record<string, string[]> = {
  drop: ["........", "...##...", "...##...", "...##...", ".######.", "..####..", "...##...", "........"],
  eye: ["........", "..####..", ".#....#.", "#..##..#", "#.####.#", ".#.##.#.", "..####..", "........"],
  bulb: ["..####..", ".######.", ".######.", ".######.", "..####..", "..#..#..", "..####..", "...##..."],
  crouch: ["........", "..##....", "..##....", ".####...", ".#.##...", "...####.", "...#..#.", "..##..##"],
  hit: ["#......#", ".#....#.", "..#..#..", "...##...", "...##...", "..#..#..", ".#....#.", "#......#"],
  hand: ["...#....", "..###.#.", "..###.#.", ".#####..", "#######.", "#######.", ".######.", "..####.."],
};
/** Optional resolver so the host app can draw real item icons in the mobile hotbar (returns inner HTML or undefined). */
let itemIconResolver: ((itemId: string) => string | undefined) | null = null;
export function setItemIconResolver(fn: ((itemId: string) => string | undefined) | null) { itemIconResolver = fn; }
function pixIcon(name: string, color = "#e8e0c8"): string {
  const rows = ICONS[name]!;
  let rects = "";
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === "#") rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`; }));
  return `<svg viewBox="0 0 8 8" shape-rendering="crispEdges" fill="${color}" style="width:62%;height:62%;image-rendering:pixelated">${rects}</svg>`;
}

const LONG_PRESS_MS = 600;
const CSS = `
.sz-touch,.sz-touch *{box-sizing:border-box;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;touch-action:none}
.sz-touch{position:fixed;inset:0;z-index:30;pointer-events:none;--bs:1;--u:calc(min(100vw,100vh)/100);font-family:"Courier New",monospace;font-weight:bold;image-rendering:pixelated}
.sz-zone{position:absolute;inset:0;pointer-events:auto}
.sz-btn{position:absolute;pointer-events:auto;display:flex;align-items:center;justify-content:center;color:#e8e0c8;
 background:rgba(18,16,12,.5);border:calc(var(--u)*.7) solid #8d8670;box-shadow:calc(var(--u)*.7) calc(var(--u)*.7) 0 #000,inset 0 0 0 calc(var(--u)*.4) rgba(0,0,0,.5);
 border-radius:0;font-size:calc(var(--u)*3.4);letter-spacing:.05em;text-transform:uppercase;text-shadow:1px 1px #000;transform:scale(var(--bs));transform-origin:center}
.sz-btn.on{background:rgba(120,100,50,.65);border-color:#f0e6b0}
.sz-btn.dn{background:rgba(160,150,110,.55);border-color:#fff}
.sz-primary{width:calc(var(--u)*20);height:calc(var(--u)*20);right:calc(var(--u)*4 + env(safe-area-inset-right,0px));bottom:calc(var(--u)*17 + env(safe-area-inset-bottom,0px))}
.sz-eye{width:calc(var(--u)*13);height:calc(var(--u)*13);right:calc(var(--u)*8 + env(safe-area-inset-right,0px));bottom:calc(var(--u)*40 + env(safe-area-inset-bottom,0px))}
.sz-interact{width:calc(var(--u)*17);height:calc(var(--u)*17);right:calc(var(--u)*26 + env(safe-area-inset-right,0px));bottom:calc(var(--u)*34 + env(safe-area-inset-bottom,0px));flex-direction:column;gap:2px;padding:3px 4px;box-sizing:border-box;overflow:hidden;border-color:#e8d070;background:rgba(60,50,10,.6);display:none}
.sz-interact svg{width:32%!important;height:32%!important;flex:none}
.sz-interact span{flex:none;font-size:clamp(8px,calc(var(--u)*2.0),11px);max-width:100%;text-align:center;line-height:1.05;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;text-overflow:ellipsis;word-break:break-word}
.sz-lamp{width:calc(var(--u)*11);height:calc(var(--u)*11);right:calc(var(--u)*3 + env(safe-area-inset-right,0px));top:calc(var(--u)*3 + env(safe-area-inset-top,0px))}
.sz-radio{width:calc(var(--u)*11);height:calc(var(--u)*11);right:calc(var(--u)*9 + env(safe-area-inset-right,0px));bottom:calc(var(--u)*56 + env(safe-area-inset-bottom,0px));font-size:calc(var(--u)*2.2);overflow:hidden}
.sz-radio.busy{color:#7d7a6c;border-color:#5d5a4c}
.sz-radio u{position:absolute;left:0;bottom:0;height:calc(var(--u)*1.2);width:0;background:#e8d070}
.sz-radio.busy u{animation:szradio var(--cd,20s) linear forwards}
@keyframes szradio{from{width:100%}to{width:0}}
.sz-crouch{width:calc(var(--u)*13);height:calc(var(--u)*13);right:calc(var(--u)*26 + env(safe-area-inset-right,0px));bottom:calc(var(--u)*17 + env(safe-area-inset-bottom,0px))}
.sz-drop{width:calc(var(--u)*9.5);height:calc(var(--u)*9.5);left:calc(50% + var(--u)*31);bottom:calc(var(--u)*2.4 + env(safe-area-inset-bottom,0px));font-size:calc(var(--u)*2.2);color:#d8c9a0}
.sz-eye::after,.sz-lamp::after,.sz-crouch::after,.sz-drop::after,.sz-primary:has(svg)::after{position:absolute;left:0;right:0;bottom:1px;text-align:center;font-size:max(8px,calc(var(--u)*1.9));letter-spacing:0;line-height:1;color:#d8cfb4}
.sz-eye::after{content:"check"}.sz-lamp::after{content:"lamp"}.sz-crouch::after{content:"crouch"}.sz-drop::after{content:"drop"}.sz-primary:has(svg)::after{content:"hit"}
.sz-hotbar{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(var(--u)*2 + env(safe-area-inset-bottom,0px));display:flex;gap:calc(var(--u)*1.2);pointer-events:none}
.sz-slot{pointer-events:auto;position:relative;width:calc(var(--u)*12);height:calc(var(--u)*12);display:flex;align-items:center;justify-content:center;color:#cfc7a8;background:rgba(18,16,12,.55);
 border:calc(var(--u)*.6) solid #5d5a4c;box-shadow:calc(var(--u)*.6) calc(var(--u)*.6) 0 #000;font-size:calc(var(--u)*2.6)}
.sz-slot u{position:absolute;inset:0;pointer-events:none;display:none;background:conic-gradient(rgba(232,112,80,.55) var(--lp,0deg),transparent 0)}
.sz-slot.lp u{display:block;animation:szlp 600ms linear forwards}
@property --lp{syntax:"<angle>";inherits:false;initial-value:0deg}
@keyframes szlp{from{--lp:0deg}to{--lp:360deg}}
.sz-slot.sel{border-color:#f0e6b0;color:#fff;background:rgba(110,92,44,.6)}
.sz-slot b{position:absolute;right:calc(var(--u)*.6);bottom:calc(var(--u)*.2);font-size:calc(var(--u)*2.4);color:#e8d070}
.sz-slot i{position:absolute;left:calc(var(--u)*.7);top:calc(var(--u)*.2);font-style:normal;font-size:calc(var(--u)*2.2);color:#7d7a6c}
.sz-stick-base{position:absolute;pointer-events:none;border:calc(var(--u)*.7) dashed rgba(200,192,160,.55);border-radius:50%;background:rgba(10,10,8,.28);display:none}
.sz-stick-base.sprint{border-color:rgba(255,220,120,.9);background:rgba(80,60,10,.3)}
.sz-stick-knob{position:absolute;left:50%;top:50%;width:42%;height:42%;margin:-21% 0 0 -21%;border:calc(var(--u)*.7) solid #e8e0c8;background:rgba(232,224,200,.35);border-radius:50%}
.sz-touch.lefty .sz-primary{right:auto;left:calc(var(--u)*4 + env(safe-area-inset-left,0px))}
.sz-touch.lefty .sz-eye{right:auto;left:calc(var(--u)*8 + env(safe-area-inset-left,0px));bottom:calc(var(--u)*34 + env(safe-area-inset-bottom,0px))}
.sz-touch.lefty .sz-radio{right:auto;left:calc(var(--u)*9 + env(safe-area-inset-left,0px));bottom:calc(var(--u)*50 + env(safe-area-inset-bottom,0px))}
.sz-touch.lefty .sz-interact{right:auto;left:calc(var(--u)*26 + env(safe-area-inset-left,0px))}
.sz-touch.lefty .sz-crouch{right:auto;left:calc(var(--u)*26 + env(safe-area-inset-left,0px))}
.sz-stick-idle{position:absolute;pointer-events:none;border:calc(var(--u)*.5) dashed rgba(200,192,160,.18);border-radius:50%}
`;

export class Input {
  readonly isMobile: boolean;
  readonly element: HTMLElement;
  sensitivity: number;
  /** mobile look sensitivity multiplier */
  touchSensitivity = 1;
  /** gamepad source polled once per poll() (set by the game); null on devices without one */
  padSource: (() => PadFrame | null) | null = null;
  /** called as gameplay input comes back, so a button still held from the menu is not read as a new press */
  padResume: (() => void) | null = null;
  private invertY = false; private sprintToggle = false; private realityToggle = false; private lefty = false;
  private sprintLatch = false; private latchAt = 0;
  private codeToAction = new Map<string, string>();

  private enabled = true;
  private keys = new Set<string>();
  private yaw = 0; private pitch = 0;
  private primaryEdge = false; private primaryDown = false;
  private padAimAt = -1e9; private secondaryEdge = false; private interactEdge = false; private pingEdge = false; private radioEdge = false; private radioTimer = 0;
  private realityDown = false; private realityEdge = false;
  private crouchToggle = false; private crouchHold = false;
  private lamp = true; private lampEdge = false; private lampLowOn = false; private lampTapAt = 0;
  private hotbarReq: number | undefined;
  private dropReq: { from: "hotbar" | "pack"; slot?: number } | undefined;
  private hotbarSel = 0;
  private hotbarSlots: HotbarSlotView[] = [];
  private locked = false;
  private gestureCbs: Array<() => void> = [];
  private gestured = false;
  private cleanups: Array<() => void> = [];

  // mobile
  private root?: HTMLDivElement;
  private zone?: HTMLDivElement;
  private stickBase?: HTMLDivElement; private stickKnob?: HTMLDivElement; private stickIdle?: HTMLDivElement;
  private interactBtn?: HTMLDivElement; private interactLabel?: HTMLSpanElement;
  private dropBtn?: HTMLDivElement; private lampBtn?: HTMLDivElement; private crouchBtn?: HTMLDivElement; private radioBtn?: HTMLDivElement; private primaryBtn?: HTMLDivElement; private eyeBtn?: HTMLDivElement;
  private slotEls: HTMLDivElement[] = [];
  private stickId = -1; private stickOrigin: [number, number] = [0, 0]; private stickVec: [number, number] = [0, 0]; private stickSprint = false; private stickR = 60;
  private lookId = -1; private lookLast: [number, number] = [0, 0];
  private styleEl?: HTMLStyleElement;

  constructor(opts: InputOptions) {
    this.element = opts.element;
    this.isMobile = opts.forceMobile ?? isMobileDevice;
    this.sensitivity = opts.sensitivity ?? 0.0022;
    this.setTuning({ bindings: { forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD", sprint: "ShiftLeft", crouch: "KeyC", lamp: "KeyF", lampLow: "KeyB", interact: "KeyE", use: "KeyQ", ping: "KeyV", slot1: "Digit1", slot2: "Digit2", slot3: "Digit3", slot4: "Digit4", drop: "KeyZ" } });
    this.element.style.touchAction = "none";
    if (this.isMobile) this.buildTouch(opts.container ?? document.body);
    else this.bindDesktop();
    const g = () => this.fireGesture();
    window.addEventListener("pointerdown", g, true); window.addEventListener("keydown", g, true); window.addEventListener("touchend", g, true);
    this.cleanups.push(() => { window.removeEventListener("pointerdown", g, true); window.removeEventListener("keydown", g, true); window.removeEventListener("touchend", g, true); });
    const onBlur = () => { this.keys.clear(); this.realityDown = false; this.primaryDown = false; };
    window.addEventListener("blur", onBlur); document.addEventListener("visibilitychange", onBlur);
    this.cleanups.push(() => { window.removeEventListener("blur", onBlur); document.removeEventListener("visibilitychange", onBlur); });
  }

  // ── public api ──
  /** Called once on the first user gesture (pointerdown/keydown/touchend). Use to unlock audio. */
  onFirstGesture(cb: () => void) { if (this.gestured) cb(); else this.gestureCbs.push(cb); }
  private fireGesture() { if (this.gestured) return; this.gestured = true; this.gestureCbs.splice(0).forEach((c) => c()); }

  get pointerLocked() { return this.locked; }
  /** Resolves true if the browser accepted the request (promise or legacy void return); never rejects. */
  requestPointerLock(): Promise<boolean> {
    if (this.isMobile) return Promise.resolve(false);
    try {
      const r = (this.element as HTMLElement).requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (r && typeof r.then === "function") return r.then(() => true, () => false); // rejects without a gesture / during Chrome's post-Esc cooldown
      return Promise.resolve(true); // older engines return void; pointerlockchange tells the truth
    } catch { return Promise.resolve(false); }
  }
  exitPointerLock() { if (document.pointerLockElement) document.exitPointerLock(); }

  private clearHeld() {
    this.keys.clear();
    this.primaryDown = false;
    this.realityDown = false;
    this.crouchHold = false;
    this.sprintLatch = false;
    this.stickVec = [0, 0];
    this.stickSprint = false;
    this.stickId = -1;
    this.lookId = -1;
    this.hideStick();
    this.yaw = this.pitch = 0;
    for (const b of [this.primaryBtn, this.eyeBtn, this.interactBtn, this.lampBtn, this.crouchBtn, this.radioBtn, this.dropBtn]) b?.classList.remove("dn");
  }

  /** Disable gameplay input (menus). Clears held state. */
  setEnabled(on: boolean) {
    if (on && !this.enabled) this.padResume?.();
    this.enabled = on;
    if (!on) this.clearHeld();
    if (this.root) this.root.style.display = on ? "" : "none";
  }
  /** Show/hide the touch overlay without disabling input. */
  setOverlayVisible(v: boolean) { if (this.root) this.root.style.display = v ? "" : "none"; }

  /** Apply settings (key bindings, invert Y, hold/toggle modes, mobile layout). Safe to call any time. */
  setTuning(t: InputTuning) {
    if (t.bindings) { this.codeToAction.clear(); for (const [a, c] of Object.entries(t.bindings)) this.codeToAction.set(c, a); }
    if (t.invertY !== undefined) this.invertY = t.invertY;
    if (t.sprintToggle !== undefined) { this.sprintToggle = t.sprintToggle; if (!t.sprintToggle) this.sprintLatch = false; }
    if (t.crouchHold !== undefined) this.crouchHold_ = t.crouchHold;
    if (t.realityToggle !== undefined) this.realityToggle = t.realityToggle;
    if (t.leftHanded !== undefined) { this.lefty = t.leftHanded; this.root?.classList.toggle("lefty", t.leftHanded); this.layoutIdle?.(); }
    if (t.buttonSize !== undefined) this.root?.style.setProperty("--bs", String(t.buttonSize));
  }
  private crouchHold_ = false;
  private layoutIdle?: () => void;

  setHeadlamp(on: boolean) { this.lamp = on; this.syncButtons(); }
  setCrouchToggle(on: boolean) { this.crouchToggle = on; this.syncButtons(); }

  /** The solo radio button (mobile): hidden with a squad. */
  setRadio(on: boolean) { if (this.radioBtn) this.radioBtn.style.display = on ? "flex" : "none"; }
  /** Grey the radio button out for `ms`, with a bar that runs down. */
  radioCooldown(ms: number) {
    const b = this.radioBtn; if (!b) return;
    clearTimeout(this.radioTimer);
    b.classList.remove("busy"); void b.offsetWidth; // restart the bar
    if (ms <= 0) return;
    b.style.setProperty("--cd", `${ms}ms`); b.classList.add("busy");
    this.radioTimer = window.setTimeout(() => b.classList.remove("busy"), ms);
  }

  /** Contextual interact button (mobile). null hides it. */
  setInteractPrompt(text: string | null) {
    if (!this.interactBtn) return;
    if (text === null || text === "") { this.interactBtn.style.display = "none"; return; }
    this.interactBtn.style.display = "flex";
    const label = text.replace(/^Trade with .*/i, "Trade").replace(/\b(the|a|an) /gi, "").replace(/\s+/g, " ").trim(); // the trader prompt is just "Trade"
    if (this.interactLabel!.textContent !== label) {
      this.interactLabel!.textContent = label;
      // auto-fit: the longest word must fit the 16u label box (uppercase bold monospace is ~0.8u wide per char per unit of font size), and long labels shrink a bit more
      const longest = Math.max(...label.split(" ").map((w) => w.length), 1);
      const size = Math.max(1.4, Math.min(2.5, 15.5 / (1.15 * longest), label.length > 10 ? 2.0 : 2.5));
      this.interactLabel!.style.fontSize = `calc(var(--u)*${size.toFixed(2)})`;
    }
  }
  /** Update mobile hotbar visuals; also lets scroll-wheel know the current slot. */
  setHotbar(slots: HotbarSlotView[], selected: number) {
    this.hotbarSlots = slots; this.hotbarSel = selected;
    this.slotEls.forEach((el, i) => {
      const s = slots[i];
      // never reassign className/innerHTML of a slot mid-gesture: this runs every snapshot and used to wipe the "dn" press state
      // (so release never fired: no select, and the long-press timer dropped the item)
      el.classList.toggle("sel", i === selected);
      el.style.display = i < slots.length ? "" : "none";
      const abbr = s?.itemId ? (itemIconResolver?.(s.itemId) ?? ITEM_ABBR[s.itemId] ?? s.itemId.slice(0, 4).toUpperCase()) : "";
      const html = `<i>${i + 1}</i>${abbr}${s?.count && s.count > 1 ? `<b>${s.count}</b>` : ""}<u></u>`;
      if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
    });
  }
  setPrimaryLabel(text: string) { if (this.primaryBtn) this.primaryBtn.innerHTML = text ? `<span>${text}</span>` : pixIcon("hit"); }

  /** Consume accumulated input. Call once per render/sim frame. */
  poll(): InputState {
    let mx = 0, mf = 0, sprint = false;
    if (this.enabled) {
      if (this.isMobile) { mx = this.stickVec[0]; mf = this.stickVec[1]; sprint = this.stickSprint; }
      else {
        const k = this.keys;
        const down = (a: string) => { for (const [c, act] of this.codeToAction) if (act === a && k.has(c)) return true; return false; };
        mf = (down("forward") || k.has("ArrowUp") ? 1 : 0) - (down("back") || k.has("ArrowDown") ? 1 : 0);
        mx = (down("right") || k.has("ArrowRight") ? 1 : 0) - (down("left") || k.has("ArrowLeft") ? 1 : 0);
        if (this.sprintLatch && mx === 0 && mf === 0 && performance.now() - this.latchAt > 400) this.sprintLatch = false; // stopping ends a toggled sprint
        sprint = this.sprintToggle ? this.sprintLatch : (down("sprint") || k.has("ShiftRight"));
        this.crouchHold = k.has("ControlLeft") || k.has("ControlRight") || (this.crouchHold_ && down("crouch"));
      }
    }
    // gamepad merges in as another device
    const pad = this.enabled ? this.padSource?.() ?? null : null;
    if (pad) {
      if (Math.hypot(pad.move[0], pad.move[1]) > Math.hypot(mx, mf)) { mx = pad.move[0]; mf = pad.move[1]; }
      sprint = sprint || pad.sprint;
      if (pad.lamp) { this.lamp = !this.lamp; this.lampEdge = true; }
      if (pad.crouch) this.crouchToggle = !this.crouchToggle;
      if (pad.primary) { this.primaryEdge = true; }
      if (pad.secondary) this.secondaryEdge = true;
      if (pad.interact) this.interactEdge = true;
      if (pad.ping) this.pingEdge = true;
      if (pad.realityEdge) this.realityEdge = true;
      if (pad.hotbar !== undefined) this.hotbarReq = pad.hotbar;
      this.yaw += pad.yaw; this.pitch += pad.pitch;
      if (pad.yaw || pad.pitch || pad.primaryHeld) this.padAimAt = performance.now();
    }
    const crouch = this.crouchToggle || this.crouchHold;
    if (crouch) sprint = false;
    const s: InputState = {
      move: [mx, mf], yawDelta: this.yaw, pitchDelta: this.pitch, analogAim: this.isMobile || performance.now() - this.padAimAt < 4000, sprint, crouch, headlamp: this.lamp, lampLow: this.lampLowOn, headlampToggled: this.lampEdge,
      primary: this.primaryEdge, primaryHeld: this.primaryDown || !!pad?.primaryHeld, secondary: this.secondaryEdge, interact: this.interactEdge, ping: this.pingEdge, radio: this.radioEdge,
      hotbar: this.hotbarReq, drop: this.dropReq, realityCheck: this.realityDown || !!pad?.realityHeld, realityCheckPressed: this.realityEdge,
    };
    this.yaw = this.pitch = 0; this.primaryEdge = this.secondaryEdge = this.interactEdge = this.pingEdge = this.radioEdge = this.realityEdge = this.lampEdge = false;
    this.hotbarReq = undefined; this.dropReq = undefined;
    return s;
  }

  dispose() {
    clearTimeout(this.radioTimer);
    this.cleanups.forEach((c) => c());
    this.cleanups = [];
    this.root?.remove(); this.styleEl?.remove();
    this.exitPointerLock();
  }

  // ── desktop ──
  private bindDesktop() {
    const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void, target: Window | Document | HTMLElement = window) => {
      (target as Window).addEventListener(t, f as EventListener); this.cleanups.push(() => (target as Window).removeEventListener(t, f as EventListener));
    };
    on("keydown", (e) => {
      if (!this.enabled || e.defaultPrevented) return;
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "TEXTAREA") return;
      if (e.repeat) { if (this.locked) e.preventDefault(); return; }
      this.keys.add(e.code);
      switch (this.codeToAction.get(e.code)) {
        case "lamp": this.lamp = !this.lamp; this.lampEdge = true; break;
        case "lampLow": this.lampLowOn = !this.lampLowOn; break;
        case "interact": this.interactEdge = true; break;
        case "use": this.secondaryEdge = true; break;
        case "ping": this.pingEdge = true; break;
        case "radio": this.radioEdge = true; break;
        case "drop": this.dropReq = { from: e.shiftKey ? "pack" : "hotbar" }; break;
        case "crouch": if (!this.crouchHold_) this.crouchToggle = !this.crouchToggle; break;
        case "sprint": if (this.sprintToggle) { this.sprintLatch = !this.sprintLatch; this.latchAt = performance.now(); } break;
        case "slot1": this.hotbarReq = 0; break;
        case "slot2": this.hotbarReq = 1; break;
        case "slot3": this.hotbarReq = 2; break;
        case "slot4": this.hotbarReq = 3; break;
      }
      if ((e.code === "Tab" || e.code === "Space") && this.locked) e.preventDefault();
      if (this.locked && (e.code === "ControlLeft" || e.code.startsWith("Arrow"))) e.preventDefault();
    });
    on("keyup", (e) => { this.keys.delete(e.code); });
    on("blur", () => { this.clearHeld(); });
    on("visibilitychange" as keyof WindowEventMap, (() => { if (document.hidden) this.clearHeld(); }) as never, document);
    // Ctrl is hold-to-crouch and Ctrl+W (crouch-walking forward) closes the tab; the page cannot swallow it, but it can ask first.
    on("beforeunload", (e) => { if (this.enabled && (this.keys.has("ControlLeft") || this.keys.has("ControlRight"))) { e.preventDefault(); e.returnValue = ""; } });
    const el = this.element;
    on("mousedown", (e) => {
      if (!this.enabled) return;
      if (!this.locked) { if (e.button === 0 && e.target === el) this.requestPointerLock(); return; }
      if (e.button === 0) { this.primaryEdge = true; this.primaryDown = true; }
      else if (e.button === 2) { this.realityDown = this.realityToggle ? !this.realityDown : true; this.realityEdge = true; }
    });
    on("mouseup", (e) => { if (e.button === 0) this.primaryDown = false; else if (e.button === 2 && !this.realityToggle) this.realityDown = false; });
    on("contextmenu", (e) => { if (this.locked || e.target === el) e.preventDefault(); });
    on("mousemove", (e) => {
      if (!this.locked || !this.enabled) return;
      if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return; // chrome pointer-lock spikes
      this.padAimAt = -1e9;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch -= e.movementY * this.sensitivity * (this.invertY ? -1 : 1);
    });
    on("wheel", (e) => {
      if (!this.locked || !this.enabled) return;
      const n = Math.max(1, this.hotbarSlots.length || 4);
      this.hotbarReq = (((this.hotbarReq ?? this.hotbarSel) + (e.deltaY > 0 ? 1 : -1)) % n + n) % n;
      e.preventDefault();
    }, window);
    on("pointerlockchange" as keyof WindowEventMap, (() => { this.locked = document.pointerLockElement === el; if (!this.locked) { this.primaryDown = false; this.realityDown = false; } }) as never, document);
  }

  // ── mobile ──
  private buildTouch(container: HTMLElement) {
    this.styleEl = document.createElement("style"); this.styleEl.textContent = CSS; document.head.appendChild(this.styleEl);
    const root = this.root = document.createElement("div"); root.className = "sz-touch";
    const zone = this.zone = document.createElement("div"); zone.className = "sz-zone"; root.appendChild(zone);
    this.stickIdle = document.createElement("div"); this.stickIdle.className = "sz-stick-idle"; root.appendChild(this.stickIdle);
    this.stickBase = document.createElement("div"); this.stickBase.className = "sz-stick-base";
    this.stickKnob = document.createElement("div"); this.stickKnob.className = "sz-stick-knob"; this.stickBase.appendChild(this.stickKnob);
    root.appendChild(this.stickBase);

    const mkBtn = (cls: string, html: string) => { const d = document.createElement("div"); d.className = `sz-btn ${cls}`; d.innerHTML = html; root.appendChild(d); return d; };
    this.primaryBtn = mkBtn("sz-primary", pixIcon("hit"));
    this.eyeBtn = mkBtn("sz-eye", pixIcon("eye"));
    this.interactBtn = mkBtn("sz-interact", `${pixIcon("hand")}<span></span>`);
    this.interactLabel = this.interactBtn.querySelector("span") as HTMLSpanElement;
    this.lampBtn = mkBtn("sz-lamp", pixIcon("bulb"));
    this.crouchBtn = mkBtn("sz-crouch", pixIcon("crouch"));
    this.radioBtn = mkBtn("sz-radio", "<span>RADIO</span><u></u>");
    this.radioBtn.setAttribute("aria-label", "Ask the radio");
    this.radioBtn.style.display = "none";
    this.hold(this.radioBtn, () => { this.radioEdge = true; });
    this.dropBtn = mkBtn("sz-drop", pixIcon("drop"));
    const hb = document.createElement("div"); hb.className = "sz-hotbar"; root.appendChild(hb);
    for (let i = 0; i < 4; i++) {
      const s = document.createElement("div"); s.className = "sz-slot"; s.innerHTML = `<i>${i + 1}</i>`; hb.appendChild(s); this.slotEls.push(s);
      // tap (released < LONG_PRESS_MS, finger still) = select / use; deliberate still long-press (>=600ms) = drop that slot,
      // shown by a radial fill; moving the finger or a cancelled touch aborts with no action. Own pointer tracking: DOM class state is not trusted.
      let timer = 0, pid = -1, sx = 0, sy = 0, longPressed = false, downTs = 0;
      const abort = () => { window.clearTimeout(timer); pid = -1; s.classList.remove("dn", "lp"); };
      s.addEventListener("pointerdown", (e) => {
        e.preventDefault(); e.stopPropagation();
        if (pid >= 0) return;
        pid = e.pointerId; sx = e.clientX; sy = e.clientY; longPressed = false;
        try { s.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        s.classList.add("dn", "lp");
        window.clearTimeout(timer);
        downTs = e.timeStamp;
        const t0 = performance.now();
        let graced = false;
        const fire = () => {
          if (pid < 0) return;
          // A stalled main thread (slow frame, GC, swiftshader) runs this timer late with the finger's release (or slide-off) still queued behind it, and a
          // frame can be drawn in between: a tap must never become a drop because of that. Running late = the decision is unreliable, so give the queued
          // input one grace window to land (a real hold is still down afterwards and drops a moment later).
          if (!graced && performance.now() - t0 > LONG_PRESS_MS + 80) { graced = true; timer = window.setTimeout(fire, 250); return; }
          longPressed = true; s.classList.remove("lp"); this.dropReq = { from: "hotbar", slot: i }; navigator.vibrate?.(15);
        };
        timer = window.setTimeout(fire, LONG_PRESS_MS);
      });
      s.addEventListener("pointermove", (e) => {
        if (e.pointerId !== pid) return;
        const slid = Math.hypot(e.clientX - sx, e.clientY - sy) > 12;
        if (longPressed && slid && e.timeStamp - downTs < LONG_PRESS_MS - 30 && this.dropReq?.slot === i) this.dropReq = undefined, longPressed = false; // the slide happened before the (late) timer: not a hold
        if (!longPressed && slid) { abort(); s.classList.remove("dn"); pid = -2; }
      });
      const up = (e: PointerEvent) => {
        e.stopPropagation();
        if (e.pointerId !== pid && !(pid === -2 && e.type !== "pointerdown")) return;
        let act = pid >= 0 && !longPressed && e.type === "pointerup";
        // A stalled main thread (slow frame, GC, swiftshader) runs the 600 ms timer late with this release still queued behind it. The release's own
        // hardware timestamp says the finger lifted in time: it was a tap, so retract the drop the timer just asked for (it is only consumed on the next poll).
        if (pid >= 0 && longPressed && e.type === "pointerup" && e.timeStamp - downTs < LONG_PRESS_MS - 30 && this.dropReq?.slot === i) { this.dropReq = undefined; act = true; }
        abort();
        if (act) { if (i === this.hotbarSel) this.secondaryEdge = true; else this.hotbarReq = i; }
      };
      s.addEventListener("pointerup", up); s.addEventListener("pointercancel", up);
    }
    this.hold(this.primaryBtn, () => { this.primaryEdge = true; this.primaryDown = true; }, () => { this.primaryDown = false; });
    this.dragLook(this.primaryBtn);
    this.hold(this.eyeBtn, () => { this.realityDown = this.realityToggle ? !this.realityDown : true; this.realityEdge = true; }, () => { if (!this.realityToggle) this.realityDown = false; });
    this.hold(this.interactBtn, () => { this.interactEdge = true; });
    // drop button fires on release inside the button (a slid-off or cancelled touch does nothing)
    this.dropBtn.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); this.dropBtn!.setPointerCapture(e.pointerId); this.dropBtn!.classList.add("dn"); });
    this.dropBtn.addEventListener("pointerup", (e) => {
      e.stopPropagation(); const b = this.dropBtn!; if (!b.classList.contains("dn")) return; b.classList.remove("dn");
      const r = b.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) this.dropReq = { from: "hotbar" };
    });
    this.dropBtn.addEventListener("pointercancel", (e) => { e.stopPropagation(); this.dropBtn!.classList.remove("dn"); });
    this.hold(this.lampBtn, () => { this.lamp = !this.lamp; this.lampEdge = true; const now = performance.now(); if (now - this.lampTapAt < 350) { this.lampLowOn = !this.lampLowOn; this.lampTapAt = 0; } else this.lampTapAt = now; this.syncButtons(); }); // double-tap = bright/low
    this.hold(this.crouchBtn, () => { this.crouchToggle = !this.crouchToggle; this.syncButtons(); });

    // stick + look zone
    zone.addEventListener("pointerdown", (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      zone.setPointerCapture(e.pointerId);
      const w = window.innerWidth, h = window.innerHeight;
      const stickSide = this.lefty ? e.clientX >= w * 0.5 : e.clientX < w * 0.5;
      if (stickSide && this.stickId < 0 && e.clientY > h * 0.18) {
        this.stickId = e.pointerId; this.stickOrigin = [e.clientX, e.clientY];
        this.stickR = Math.max(44, Math.min(78, Math.min(w, h) * 0.17));
        const b = this.stickBase!; const d = this.stickR * 2;
        b.style.display = "block"; b.style.width = b.style.height = `${d}px`; b.style.left = `${e.clientX - this.stickR}px`; b.style.top = `${e.clientY - this.stickR}px`;
        this.stickIdle!.style.display = "none";
        this.updateStick(e.clientX, e.clientY);
      } else if (!stickSide && this.lookId < 0) {
        this.lookId = e.pointerId; this.lookLast = [e.clientX, e.clientY];
      }
    });
    zone.addEventListener("pointermove", (e) => {
      if (e.pointerId === this.stickId) { e.preventDefault(); this.updateStick(e.clientX, e.clientY); }
      else if (e.pointerId === this.lookId) {
        e.preventDefault();
        const dx = e.clientX - this.lookLast[0], dy = e.clientY - this.lookLast[1];
        this.lookLast = [e.clientX, e.clientY];
        this.lookBy(dx, dy);
      }
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.stickId) { this.stickId = -1; this.stickVec = [0, 0]; this.stickSprint = false; this.hideStick(); }
      if (e.pointerId === this.lookId) this.lookId = -1;
    };
    zone.addEventListener("pointerup", end); zone.addEventListener("pointercancel", end); zone.addEventListener("lostpointercapture", end);
    root.addEventListener("contextmenu", (e) => e.preventDefault());
    const stop = (e: Event) => e.preventDefault();
    root.addEventListener("touchmove", stop, { passive: false });
    document.addEventListener("gesturestart", stop as EventListener);
    this.cleanups.push(() => document.removeEventListener("gesturestart", stop as EventListener));
    container.appendChild(root);
    const layoutIdle = () => {
      const w = window.innerWidth, h = window.innerHeight, r = Math.max(44, Math.min(78, Math.min(w, h) * 0.17));
      const i = this.stickIdle!; i.style.width = i.style.height = `${r * 2}px`; i.style.left = `${(this.lefty ? w - Math.min(w * 0.25, w * 0.5 - r - 6) : Math.min(w * 0.25, w * 0.5 - r - 6)) - r}px`; i.style.top = `${h - r * 2 - Math.max(16, h * 0.08) - (w < h ? h * 0.07 : 0)}px`;
    };
    this.layoutIdle = layoutIdle; layoutIdle(); window.addEventListener("resize", layoutIdle); this.cleanups.push(() => window.removeEventListener("resize", layoutIdle));
    this.syncButtons();
    this.setHotbar([], 0);
  }
  private lookBy(dx: number, dy: number) {
    const k = 0.0052 * this.touchSensitivity;
    this.yaw -= dx * k; this.pitch -= dy * k * (this.invertY ? -1 : 1);
  }
  /** The attack thumb also aims: dragging from the button turns the view, so tracking a monster never means letting go. */
  private dragLook(el: HTMLElement) {
    let id = -1, x = 0, y = 0;
    el.addEventListener("pointerdown", (e) => { id = e.pointerId; x = e.clientX; y = e.clientY; });
    el.addEventListener("pointermove", (e) => { if (e.pointerId !== id || !this.enabled) return; e.preventDefault(); this.lookBy(e.clientX - x, e.clientY - y); x = e.clientX; y = e.clientY; });
    const end = (e: PointerEvent) => { if (e.pointerId === id) id = -1; };
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end); el.addEventListener("lostpointercapture", end); el.addEventListener("lostpointercapture", end);
  }
  private hold(el: HTMLElement, down: () => void, up?: () => void) {
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId); el.classList.add("dn"); down(); });
    const end = (e: PointerEvent) => { if (el.classList.contains("dn")) { el.classList.remove("dn"); up?.(); } e.stopPropagation(); };
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end); el.addEventListener("lostpointercapture", end);
  }
  private updateStick(x: number, y: number) {
    const R = this.stickR;
    let dx = x - this.stickOrigin[0], dy = y - this.stickOrigin[1];
    const len = Math.hypot(dx, dy);
    if (len > R) { dx = (dx / len) * R; dy = (dy / len) * R; }
    const m = Math.min(1, len / R);
    this.stickVec = m < 0.1 ? [0, 0] : [dx / R, -dy / R];
    this.stickSprint = m > 0.88;
    this.stickBase!.classList.toggle("sprint", this.stickSprint);
    this.stickKnob!.style.transform = `translate(${dx}px,${dy}px)`;
  }
  private hideStick() { if (this.stickBase) { this.stickBase.style.display = "none"; this.stickKnob!.style.transform = ""; } if (this.stickIdle) this.stickIdle.style.display = ""; }
  private syncButtons() {
    this.lampBtn?.classList.toggle("on", this.lamp);
    this.crouchBtn?.classList.toggle("on", this.crouchToggle);
  }
}
