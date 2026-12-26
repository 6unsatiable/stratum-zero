import assert from "node:assert/strict";

// Minimal DOM stub so client UI/game modules run headlessly in tsx.
class FakeEl {
  tagName: string;
  id = "";
  className = "";
  private _text = "";
  get textContent() { return this._text; }
  set textContent(v: string) { this._text = v; if (v === "") this.children = []; }
  style: Record<string, any> = { setProperty: (k: string, v: string) => { this.style[k] = v; } };
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  listeners: Record<string, Array<(...args: any[]) => void>> = {};
  offsetWidth = 10;
  scrollTop = 0;
  disabled = false;
  focused = false;
  classList = {
    add: (...cs: string[]) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.add(c)); this.className = [...s].join(" "); },
    remove: (...cs: string[]) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); this.className = [...s].join(" "); },
    toggle: (c: string, v?: boolean) => { const has = this.classList.contains(c); const on = v === undefined ? !has : !!v; if (on) this.classList.add(c); else this.classList.remove(c); return on; },
    contains: (c: string) => this.className.split(/\s+/).includes(c),
  };
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  append(...kids: Array<FakeEl | string>) {
    for (const k of kids) {
      if (typeof k === "string") { this.textContent += k; continue; }
      k.parent = this; this.children.push(k);
    }
  }
  appendChild(c: FakeEl) { this.append(c); return c; }
  remove() { if (this.parent) { this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; } }
  removeChild(c: FakeEl) { this.children = this.children.filter((x) => x !== c); c.parent = null; return c; }
  get firstChild() { return this.children[0] ?? null; }
  get firstElementChild() { return this.children[0] ?? null; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; if (k === "id") this.id = v; if (k === "class") this.className = v; if (k.startsWith("data-")) this.dataset[k.slice(5)] = v; }
  getAttribute(k: string) { return this.attrs[k] ?? null; }
  contains(other: FakeEl | null): boolean {
    if (!other) return false;
    if (other === this) return true;
    return this.children.some((c) => c.contains(other));
  }
  focus() { this.focused = true; (globalThis as any).document.activeElement = this; }
  addEventListener(ev: string, fn: (...args: any[]) => void) { (this.listeners[ev] ??= []).push(fn); }
  querySelector(sel: string): FakeEl | null {
    const cls = sel.startsWith(".") ? sel.slice(1).split(/\s+/)[0] : "";
    const idSel = sel.startsWith("#") ? sel.slice(1) : "";
    const attrMatches = [...sel.matchAll(/\[([^=\]]+)="([^"]*)"\]/g)];
    for (const c of this.children) {
      if (cls && c.classList.contains(cls)) return c;
      if (idSel && c.id === idSel) return c;
      if (attrMatches.length && attrMatches.every(([, k, v]) => c.attrs[k!] === v)) return c;
      if (sel.includes(" i") && c.tagName === "I") return c;
      const deep = c.querySelector(sel);
      if (deep) return deep;
    }
    return null;
  }
  querySelectorAll() { return []; }
  getContext() { return { clearRect() {}, fillRect() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {}, closePath() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, ellipse() {}, createImageData(w: number, h: number) { return { data: new Uint8ClampedArray(w * h * 4) }; }, putImageData() {}, fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1, lineCap: "butt", lineJoin: "miter" }; }
  toDataURL() { return "data:image/png;base64,"; }
}
(globalThis as any).Image = class extends FakeEl { src = ""; alt = ""; draggable = false; constructor() { super("img"); } };

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};
(globalThis as any).location = { search: "" };
(globalThis as any).window = { matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} };
(globalThis as any).matchMedia = (globalThis as any).window.matchMedia;
Object.defineProperty(globalThis, "navigator", { value: { maxTouchPoints: 0, userAgent: "node" }, configurable: true });
(globalThis as any).document = {
  body: new FakeEl("body"),
  head: new FakeEl("head"),
  createElement: (t: string) => new FakeEl(t),
  createTextNode: (s: string) => s,
  getElementById: () => null,
};

const { Tutorial, TUTORIAL_STEP_COUNT } = await import("../src/game/tutorial");
const { Hints } = await import("../src/game/hints");
const { prefs } = await import("../src/game/prefs");
const { journal } = await import("../src/game/journal");
const { Hud } = await import("../src/ui/hud");

// 1) B25: Training reaches "done" in exactly 4 do-steps
assert.equal(TUTORIAL_STEP_COUNT, 4, "training has exactly 4 do-steps");
const tut = new Tutorial();
let finishedWith: boolean | null = null;
tut.onFinish = (ok) => { finishedWith = ok; };
tut.start();
assert.equal(tut.active, true);
for (let i = 0; i < 4; i++) tut.next();
assert.equal(tut.active, false, "training finishes after 4 steps");
assert.equal(finishedWith, true, "training marks completed=true");

// 2) B06: Hints suppress immediately during scare window, drop stale (>15s), and persist seen ids
const hints = new Hints();
hints.suppressed = true;
assert.equal(hints.trigger("h_stale", "old tip", 1000), true);
assert.equal(hints.trigger("h_fresh", "fresh tip", 12000), true);
hints.tick(0.1, 13000);
assert.equal(hints.shown.length, 0, "no hint shown while suppressed");
hints.suppressed = false;
hints.tick(0.1, 18000); // h_stale is 17s old (>15s) -> dropped; h_fresh is 6s old -> shown
assert.deepEqual(hints.shown, ["h_fresh"], "stale hint dropped and fresh hint shown after scare");
assert.equal(prefs.hintSeen("h_fresh"), true, "shown hint id persisted as seen");
assert.equal(hints.trigger("h_fresh", "dup", 19000), false, "seen hint id never re-triggers");

// 3) B08: Unnamed first sight until first hit/kill
journal.beginRun();
assert.equal(journal.isRevealed("static_husk"), false, "unseen archetype starts unrevealed");
journal.noteSeen("static_husk", 1);
assert.equal(journal.isRevealed("static_husk"), false, "first sight alone does not reveal name/bar");
journal.reveal("static_husk");
assert.equal(journal.isRevealed("static_husk"), true, "first hit reveals archetype");

// 4) B06 + B08: Hud 1-slot toast queue + scare-window suppression + unknown target mode
const hud = new Hud();
hud.setScareWindow(true);
hud.notice("stale toast", "info", 1000);
hud.notice("queued 1", "info", 14000);
hud.notice("queued 2", "good", 14500);
assert.equal(hud.currentToastText, null, "no toast displayed during scare window");
hud.setScareWindow(false);
hud.tickToasts(0.016, 15000); // stale toast (14s old) dropped; queued 1 shows alone
assert.equal(hud.currentToastText, "queued 1", "first non-stale queued toast shows after scare");
assert.equal(hud.queuedToasts, 1, "second toast waits in 1-slot queue");
hud.tickToasts(5.0, 20000); // expires queued 1, advances to queued 2
assert.equal(hud.currentToastText, "queued 2", "second toast drains after first expires");
// critical (warn) alerts surface during a scare window and do not get dropped; info toasts wait
const hudC = new Hud();
hudC.setScareWindow(true);
hudC.notice("info while scared", "info", 100000);
hudC.notice("Rotten timber snaps underfoot!", "warn", 100100);
assert.equal(hudC.currentToastText, "Rotten timber snaps underfoot!", "warn toast shows through a scare window");
hudC.setScareWindow(true);
assert.equal(hudC.currentToastText, "Rotten timber snaps underfoot!", "scare window does not remove an active warn toast");
hudC.tickToasts(10, 110000);
assert.equal(hudC.currentToastText, null, "info toast still held while scared");
assert.equal(hudC.queuedToasts, 1, "info toast waits for the scare to end");

hud.setTarget({ name: "Static Husk", frac: 1, unknown: true });
const tgtEl = (hud as any).tgt as FakeEl;
const tgtName = (hud as any).tgtName as FakeEl;
assert.equal(tgtEl.classList.contains("hidden"), true, "a creature not yet fought gets no label at all");
// stale floor toast: jumping floors quickly must replace the previous "Floor N" toast instead of leaving it up
const hudF = new Hud();
hudF.notice("Floor 2", "info", 200000);
hudF.dropFloorNotices(); hudF.notice("Floor 3", "info", 200100);
assert.equal(hudF.currentToastText, "Floor 3", "new floor toast replaces the stale on-screen one");
hudF.notice("Floor 4", "info", 200200); hudF.notice("Found a key", "good", 200300);
hudF.dropFloorNotices();
assert.equal(hudF.currentToastText, null, "on-screen floor toast dropped");
assert.equal(hudF.queuedToasts, 1, "queued floor toasts dropped, other toasts kept");

hud.setTarget({ name: "Static Husk", frac: 0.7, unknown: false });
assert.equal(tgtEl.classList.contains("hidden"), false, "revealed target shows its readout");
assert.equal(tgtName.textContent, "Static Husk", "revealed target displays real name");

console.log("hudCalm tests ok (critical warn toasts bypass scare, 4-step training, scare-window queue, no label at first sight)");

// floor opening / a tip on screen: info toasts wait, warnings still surface
const hudH = new Hud();
hudH.setHold(true);
hudH.notice("Event room spotted", "info", 300000);
assert.equal(hudH.currentToastText, null, "info toast waits while held");
hudH.notice("Rotten timber snaps underfoot!", "warn", 300100);
assert.equal(hudH.currentToastText, "Rotten timber snaps underfoot!", "warn toast passes the hold");
hudH.setHold(false);
hudH.tickToasts(10, 301000);
assert.equal(hudH.currentToastText, "Event room spotted", "held toast shows afterwards");

// a counting line updates in place instead of queueing a toast per step
const hudP = new Hud();
hudP.notice("Side job: mine ore (1/3)", "info", 400000);
hudP.notice("Side job: mine ore (2/3)", "info", 400100);
assert.equal(hudP.currentToastText, "Side job: mine ore (2/3)", "progress replaces the line on screen");
assert.equal(hudP.queuedToasts, 0, "and queues nothing");
// the backlog stays short and a warning goes to the front of it
for (const [i, t] of ["a", "b", "c", "d"].entries()) hudP.notice(t, "info", 400200 + i);
hudP.notice("the roof", "warn", 400300);
assert.equal(hudP.queuedToasts, 3, "at most three waiting");
hudP.tickToasts(10, 401000);
assert.equal(hudP.currentToastText, "the roof", "the warning is next");

// TradePanel: bench displays cash balance, and live redraws preserve scroll position + keyboard focus
const { TradePanel } = await import("../src/ui/tradePanel.js");
const tp = new TradePanel();
tp.setWallet(80, 40);
tp.update({
  t: "trade_state", open: true, kind: "bench", cash: 120,
  stock: [
    { id: "mod:pickaxe:quick_hands", op: "craft", itemId: "pickaxe", label: "Quick Hands", price: 45, soldOut: false, desc: "Faster." },
    { id: "lamp", op: "repair", label: "Refill headlamp cell", price: 30, soldOut: false, desc: "Back to full." },
  ],
});
assert.ok(tp.el.querySelector(".trade-cash"), "workbench displays cash balance for paid mods and lamp refill");
const listBefore = tp.el.querySelector(".trade-list") as any;
listBefore.scrollTop = 72;
const lampBtn = tp.el.querySelector('[data-line="lamp"]') as any;
assert.ok(lampBtn, "lamp button rendered");
lampBtn.focus();
tp.update({
  t: "trade_state", open: true, kind: "bench", cash: 90,
  stock: [
    { id: "mod:pickaxe:quick_hands", op: "craft", itemId: "pickaxe", label: "Quick Hands", price: 45, soldOut: false, desc: "Faster." },
    { id: "lamp", op: "repair", label: "Refill headlamp cell", price: 30, soldOut: false, desc: "Back to full." },
  ],
});
assert.equal((tp.el.querySelector(".trade-list") as any).scrollTop, 72, "trade panel preserves scrollTop across redraws");
assert.equal((document as any).activeElement?.getAttribute?.("data-line"), "lamp", "trade panel restores focus across redraws");

// InventoryPanel: live snapshot redraws preserve keyboard focus on the active slot
const { InventoryPanel } = await import("../src/ui/inventoryPanel.js");
const inv = new InventoryPanel();
inv.open({ hotbar: [{ itemId: "pickaxe", count: 1 }, { itemId: "", count: 0 }], pack: [], packCap: 5, carried: 10, sel: 0 });
const hot0 = inv.el.querySelector('[data-z="hotbar"][data-i="0"]') as any;
assert.ok(hot0, "hotbar slot 0 rendered");
hot0.focus();
inv.update({ hotbar: [{ itemId: "pickaxe", count: 1 }, { itemId: "", count: 0 }], pack: [], packCap: 5, carried: 25, sel: 0 });
assert.equal((document as any).activeElement?.getAttribute?.("data-z"), "hotbar", "inventory panel restores focus zone across redraws");
assert.equal((document as any).activeElement?.getAttribute?.("data-i"), "0", "inventory panel restores focus index across redraws");

// ElevatorPanel: live redraws preserve keyboard/controller focus on the active choice button
const { ElevatorPanel } = await import("../src/ui/overlays.js");
const ep = new ElevatorPanel();
ep.update({ open: true, floor: 2, banked: 0, carried: 50, multiplier: 1.5 });
const pushBtn = ep.el.querySelector('[data-choice="push"]') as any;
assert.ok(pushBtn, "elevator push button rendered");
pushBtn.focus();
ep.update({ open: true, floor: 2, banked: 0, carried: 60, multiplier: 1.5 });
assert.equal((document as any).activeElement?.getAttribute?.("data-choice"), "push", "elevator panel restores focus across redraws");

// Settings: Reset controller settings resets gamepadSens & gamepadDeadzone, and radio choices set aria-checked
const { settingsPanel } = await import("../src/ui/settingsUi.js");
const { DEFAULT_PREFS } = await import("../src/game/prefs.js");
prefs.data.gamepadSens = 2.4;
prefs.data.gamepadDeadzone = 0.35;
(document as any).getElementById = () => null;
const sp = settingsPanel(() => {}, { startTab: "controls" });
const presetRadios = (sp.querySelector('[role="radiogroup"]') as any)?.children ?? [];
assert.ok(presetRadios.length === 3 && presetRadios[0].getAttribute("aria-checked") === "true" && presetRadios[1].getAttribute("aria-checked") === "false", "settings radio buttons set aria-checked");
const resetBtn = sp.querySelector("#reset-pad-binds") as any;
assert.ok(resetBtn, "reset controller settings button rendered");
resetBtn.listeners?.click?.forEach((fn: () => void) => fn());
assert.equal(prefs.data.gamepadSens, DEFAULT_PREFS.gamepadSens, "reset controller settings restores gamepadSens");
assert.equal(prefs.data.gamepadDeadzone, DEFAULT_PREFS.gamepadDeadzone, "reset controller settings restores gamepadDeadzone");

// ChatWheel: aria-hidden toggles with show()/close()
const { ChatWheel } = await import("../src/ui/chatWheel.js");
const cw = new ChatWheel();
assert.equal(cw.el.getAttribute("aria-hidden"), "true", "chat wheel starts aria-hidden=true");
cw.show();
assert.equal(cw.el.getAttribute("aria-hidden"), "false", "chat wheel sets aria-hidden=false when shown");
cw.close();
assert.equal(cw.el.getAttribute("aria-hidden"), "true", "chat wheel restores aria-hidden=true when closed");

// MenuNav: recognizes InventoryPanel (.invp), ChalkWheel (.chalk-wheel.open), and scrolls inner list on LT/RT
const { MenuNav } = await import("../src/ui/menuNav.js");
const origDocQs = (document as any).querySelector;
let scrolledBy = 0;
const fakeScroller = { scrollBy: (o: { top: number }) => { scrolledBy += o.top; } };
const fakeInvp: any = {
  getClientRects: () => [{ left: 0, top: 0, width: 100, height: 100 }],
  querySelector: (s: string) => (s.includes(".invb") ? fakeScroller : null),
  querySelectorAll: () => [],
};
const fakeChalk: any = { getClientRects: () => [{ left: 0, top: 0, width: 100, height: 100 }] };
let chalkOpen = false;
(document as any).querySelector = (sel: string) => {
  if (sel === ".chalk-wheel.open") return chalkOpen ? fakeChalk : null;
  if (sel === "#ui .invp:not(.hidden)") return fakeInvp;
  return null;
};
const nav = new MenuNav(() => true, () => false);
assert.equal(nav.layer(), fakeInvp, "MenuNav finds open InventoryPanel (.invp)");
nav.pad({ up: false, down: false, left: false, right: false, accept: false, back: false, tabPrev: false, tabNext: false, scrollUp: false, scrollDown: true });
assert.equal(scrolledBy, 42, "MenuNav LT/RT scrolls inner scrollable container (.invb)");
chalkOpen = true;
assert.equal(nav.layer(), fakeChalk, "MenuNav finds open ChalkWheel (.chalk-wheel.open)");
(document as any).querySelector = origDocQs;

// Pad: LB/RB hotbar wrap respects hotbarSlots (e.g. 3 under Cramped mutator)
const { Pad } = await import("../src/game/gamepad.js");
const origGetPads = (navigator as any).getGamepads;
const fakeButtons = Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 }));
const fakePad: any = { id: "Xbox Wireless Controller", index: 0, connected: true, axes: [0, 0, 0, 0], buttons: fakeButtons };
(navigator as any).getGamepads = () => [fakePad];
const pad = new Pad();
pad.hotbarSlots = 3;
pad.sel = 2;
fakeButtons[5] = { pressed: true, touched: true, value: 1 }; // RB -> next
assert.equal(pad.frame()?.hotbar, 0, "RB from slot 2 wraps to slot 0 when hotbarSlots=3 (Cramped)");
fakeButtons[5] = { pressed: false, touched: false, value: 0 };
pad.sel = 0;
fakeButtons[4] = { pressed: true, touched: true, value: 1 }; // LB -> prev
assert.equal(pad.frame()?.hotbar, 2, "LB from slot 0 wraps to slot 2 when hotbarSlots=3 (Cramped)");
(navigator as any).getGamepads = origGetPads;

// Social: throttled chat sends return false and keep the typed draft in the input
const { Social } = await import("../src/ui/social.js");
const sentMsgs: unknown[] = [];
const soc = new Social({
  net: { send: (m: unknown) => sentMsgs.push(m) } as any,
  getMode: () => "hub",
  selfId: () => "p1",
  players: () => [],
  join: () => {},
  create: () => {},
});
const chatPanel = soc.chatPanel();
const socIn = chatPanel.querySelector(".soc-in") as any;
const chatIn = socIn?.children?.[0];
const sendBtn = socIn?.children?.[1];
assert.ok(chatIn && sendBtn, "social chat input and send button rendered");
chatIn.value = "first message";
sendBtn.listeners?.click?.forEach((fn: () => void) => fn());
assert.equal(sentMsgs.length, 1, "first chat message sent");
assert.equal(chatIn.value, "", "input cleared after message is sent");
chatIn.value = "too fast draft";
sendBtn.listeners?.click?.forEach((fn: () => void) => fn());
assert.equal(sentMsgs.length, 1, "second message within 400ms is throttled");
assert.equal(chatIn.value, "too fast draft", "throttled chat message stays in the input box");

// ElevatorPanel: when BANK becomes disabled after banking all loot, focus advances to PUSH (or EXTRACT on final floor)
(globalThis as any).requestAnimationFrame ??= () => 1;
(globalThis as any).cancelAnimationFrame ??= () => {};
ep.update({ open: true, floor: 2, banked: 0, carried: 50, multiplier: 1.5 });
const bankBtn = ep.el.querySelector('[data-choice="bank"]') as any;
assert.ok(bankBtn && !bankBtn.disabled, "bank button enabled while carrying loot");
bankBtn.focus();
ep.update({ open: true, floor: 2, banked: 75, carried: 0, multiplier: 1.5 });
assert.equal((document as any).activeElement?.getAttribute?.("data-choice"), "push", "focus moves to Push Deeper when Bank disables after banking");
ep.update({ open: true, floor: 12, banked: 75, carried: 20, multiplier: 3, final: true });
const bankFinal = ep.el.querySelector('[data-choice="bank"]') as any;
bankFinal.focus();
ep.update({ open: true, floor: 12, banked: 135, carried: 0, multiplier: 3, final: true });
assert.equal((document as any).activeElement?.getAttribute?.("data-choice"), "extract", "focus moves to Extract on final floor when Bank disables");
let repPrevented = false;
(ep.el as any).listeners?.keydown?.forEach((fn: (e: any) => void) => fn({ key: "Enter", repeat: true, preventDefault: () => { repPrevented = true; } }));
assert.equal(repPrevented, true, "ElevatorPanel ignores repeated Enter keydowns so held Enter after banking cannot trigger Push/Extract");
let freshPrevented = false;
(ep.el as any).listeners?.keydown?.forEach((fn: (e: any) => void) => fn({ key: "Enter", repeat: false, preventDefault: () => { freshPrevented = true; } }));
assert.equal(freshPrevented, false, "ElevatorPanel allows fresh Enter keydowns");

// helpPanel: switching tabs keeps keyboard/controller focus on the newly active tab
const { helpPanel } = await import("../src/ui/helpUi.js");
const hp = helpPanel("desktop");
const padTab = hp.querySelector("#help-tab-pad") as any;
assert.ok(padTab, "help Gamepad tab rendered");
padTab.focus();
padTab.listeners?.click?.forEach((fn: () => void) => fn());
assert.equal((document as any).activeElement?.id, "help-tab-pad", "helpPanel keeps focus on the clicked tab across redraw");

// TradePanel: when a focused line sells out, focus advances to the next enabled line (or Close), and repeat Enter is ignored
tp.update({
  t: "trade_state", open: true, kind: "trader", cash: 100,
  stock: [
    { id: "road_flare", op: "buy", label: "Road Flare", price: 20, qty: 1, soldOut: false },
    { id: "rx_pills", op: "buy", label: "Rx Pills", price: 30, qty: 2, soldOut: false },
  ],
});
const flareBtn = tp.el.querySelector('[data-line="road_flare"]') as any;
assert.ok(flareBtn, "trade line button rendered");
flareBtn.focus();
tp.update({
  t: "trade_state", open: true, kind: "trader", cash: 80,
  stock: [
    { id: "road_flare", op: "buy", label: "Road Flare", price: 20, qty: 0, soldOut: true },
    { id: "rx_pills", op: "buy", label: "Rx Pills", price: 30, qty: 2, soldOut: false },
  ],
});
assert.equal((document as any).activeElement?.getAttribute?.("data-line"), "rx_pills", "TradePanel advances focus to next enabled line when current sells out");
let tpRepPrevented = false;
(tp.el as any).listeners?.keydown?.forEach((fn: (e: any) => void) => fn({ key: "Enter", repeat: true, preventDefault: () => { tpRepPrevented = true; } }));
assert.equal(tpRepPrevented, true, "TradePanel ignores repeated Enter keydowns");

// InventoryPanel: when focused Drop button disables after dropping the selected item, focus falls back to hotbar slot 0
inv.open({ hotbar: [{ itemId: "pickaxe", count: 1 }, { itemId: "road_flare", count: 1 }], pack: [], packCap: 5, carried: 0, sel: 0 });
const hot1 = inv.el.querySelector('[data-z="hotbar"][data-i="1"]') as any;
hot1.listeners?.click?.forEach((fn: (e: any) => void) => fn({ shiftKey: false }));
const drop1 = inv.el.querySelector("#inv-drop1") as any;
assert.ok(drop1 && !drop1.disabled, "inv-drop1 enabled while item is selected");
drop1.focus();
inv.update({ hotbar: [{ itemId: "pickaxe", count: 1 }, { itemId: "", count: 0 }], pack: [], packCap: 5, carried: 0, sel: 0 });
assert.equal((document as any).activeElement?.getAttribute?.("data-z"), "hotbar", "InventoryPanel falls back to hotbar slot when Drop button disables");
assert.equal((document as any).activeElement?.getAttribute?.("data-i"), "0", "InventoryPanel fallback lands on hotbar slot 0");

// Settings: tab switches preserve focus and cancel any in-progress keybind capture
{
  const winKeyListeners: Array<(e: any) => void> = [];
  const prevAdd = (window as any).addEventListener;
  const prevRem = (window as any).removeEventListener;
  (window as any).addEventListener = (ev: string, fn: any) => { if (ev === "keydown") winKeyListeners.push(fn); };
  (window as any).removeEventListener = (ev: string, fn: any) => {
    if (ev === "keydown") { const i = winKeyListeners.indexOf(fn); if (i >= 0) winKeyListeners.splice(i, 1); }
  };
  try {
    const sp2 = settingsPanel(() => {}, { startTab: "controls" });
    const bindFwd = sp2.querySelector("#bind-forward") as any;
    assert.ok(bindFwd, "forward keybind button rendered");
    bindFwd.listeners?.click?.forEach((fn: () => void) => fn());
    assert.equal(winKeyListeners.length, 1, "clicking keybind button installs capture listener");
    const audioTab = sp2.querySelector("#set-tab-audio") as any;
    assert.ok(audioTab, "Settings Audio tab rendered");
    audioTab.focus();
    audioTab.listeners?.click?.forEach((fn: () => void) => fn());
    assert.equal(winKeyListeners.length, 0, "switching Settings tab cancels in-progress keybind capture");
    assert.equal((document as any).activeElement?.id, "set-tab-audio", "Settings tab switch preserves focus on the clicked tab");
  } finally {
    (window as any).addEventListener = prevAdd;
    (window as any).removeEventListener = prevRem;
  }
}

// AuthScreen: preserves pasted recovery key across failed key-login submits
{
  const { AuthScreen } = await import("../src/ui/auth.js");
  const { account } = await import("../src/net/account.js");
  const prevKeyLogin = account.keyLogin.bind(account);
  account.keyLogin = async () => ({ error: "Invalid key" });
  try {
    const auth = new AuthScreen();
    void auth.show();
    const tabs = (auth.el.querySelector(".tabs") as any)?.children ?? [];
    const keyTab = tabs[2];
    assert.ok(keyTab, "Use key tab rendered");
    keyTab.listeners?.click?.forEach((fn: () => void) => fn());
    const keyIn = auth.el.querySelector("#auth-key") as any;
    assert.ok(keyIn, "auth-key input rendered");
    keyIn.value = "sz-test-draft-key";
    keyIn.listeners?.input?.forEach((fn: () => void) => fn());
    const submitBtn = auth.el.querySelector(".primary") as any;
    submitBtn.listeners?.click?.forEach((fn: () => void) => fn());
    await new Promise((r) => setTimeout(r, 10));
    const keyAfter = auth.el.querySelector("#auth-key") as any;
    assert.equal(keyAfter?.attrs?.value ?? keyAfter?.value, "sz-test-draft-key", "AuthScreen preserves pasted recovery key after failed login");
  } finally {
    account.keyLogin = prevKeyLogin;
  }
}

// Modal.close(): clears modal body so detached panel observers/timers stop immediately on close
{
  const { Modal } = await import("../src/ui/overlays.js");
  (globalThis as any).HTMLElement ??= document.createElement("div").constructor;
  const modal = new Modal();
  const child = document.createElement("div");
  child.id = "modal-body-child";
  modal.open("Test", child);
  assert.ok(modal.el.querySelector("#modal-body-child"), "Modal.open mounts content into modal body");
  modal.close();
  assert.equal(modal.el.querySelector("#modal-body-child"), null, "Modal.close clears modal body so panel content unmounts immediately");
}

// logsPanel(): switching mine log entries preserves keyboard/controller focus on the clicked button
{
  const { logsPanel } = await import("../src/ui/journalUi.js");
  const panel = logsPanel();
  const list = panel.querySelector(".loglist") as any;
  assert.ok(list && list.children.length >= 2, "logsPanel renders mine log buttons");
  const second = list.children[1];
  second.focus();
  second.listeners?.click?.forEach((fn: () => void) => fn());
  assert.equal((document as any).activeElement, second, "logsPanel keeps focus on the clicked mine log button");
  assert.ok(second.classList.contains("on"), "clicked mine log button becomes active");
}

// Screens.cover(): superseded cover cancelled by reveal() does not leave screen covered or card visible
{
  const { Screens } = await import("../src/ui/screens.js");
  const rafs: Array<() => void> = [];
  const prevRaf = (globalThis as any).requestAnimationFrame;
  const prevCancel = (globalThis as any).cancelAnimationFrame;
  (globalThis as any).requestAnimationFrame = (fn: () => void) => { rafs.push(fn); return rafs.length; };
  (globalThis as any).cancelAnimationFrame = () => {};
  try {
    const sc = new Screens();
    const coverP = sc.cover({ title: "FLOOR 1" }, 400);
    const revealP = sc.reveal(0);
    await Promise.all([coverP, revealP]);
    assert.equal(sc.isCovered, false, "cancelled cover does not leave Screens.isCovered true after reveal");
    assert.equal(sc.isActive, false, "reveal hides Screens overlay when cover was superseded");
  } finally {
    (globalThis as any).requestAnimationFrame = prevRaf;
    (globalThis as any).cancelAnimationFrame = prevCancel;
  }
}

// Confirm: restores previous focus when dismissed and does not focus hidden button on same-frame dismiss
{
  const { Confirm } = await import("../src/ui/netUi.js");
  const trigger = document.createElement("button") as any;
  trigger.id = "confirm-trigger";
  trigger.isConnected = true;
  trigger.focus();
  const c = new Confirm();
  const p = c.ask("Abandon?", "Leave the mine?");
  c.dismiss();
  assert.equal(await p, false, "Confirm.dismiss resolves false");
  assert.equal((document as any).activeElement, trigger, "Confirm.dismiss restores focus to triggering button");
}

// Social: chat input ignores repeated Enter keydowns so holding Enter cannot spam messages
{
  const { Social } = await import("../src/ui/social.js");
  const sent: any[] = [];
  const soc = new Social({
    net: { send: (m: any) => sent.push(m) } as any,
    getMode: () => "hub",
    selfId: () => "p1",
    players: () => [],
    join: () => {},
    create: () => {},
  });
  const chat = soc.chatPanel();
  const socIn = chat.querySelector(".soc-in") as any;
  const inp = socIn?.children?.[0];
  assert.ok(inp, "Social chat input rendered");
  inp.value = "hold enter";
  inp.listeners?.keydown?.forEach((fn: (e: any) => void) => fn({ key: "Enter", repeat: true, stopPropagation: () => {} }));
  assert.equal(sent.length, 0, "Social chat ignores repeated Enter keydowns");
  inp.listeners?.keydown?.forEach((fn: (e: any) => void) => fn({ key: "Enter", repeat: false, stopPropagation: () => {} }));
  assert.equal(sent.length, 1, "Social chat sends once on non-repeat Enter");
}

// Input: window blur and setEnabled(false) clear held movement/sprint/crouch keys so Alt-Tab or pausing cannot stick movement
{
  const { Input } = await import("../src/engine/input.js");
  const winEv: Record<string, Array<(e: any) => void>> = {};
  const prevAdd = (window as any).addEventListener;
  const prevRem = (window as any).removeEventListener;
  const prevDocAdd = (document as any).addEventListener;
  const prevDocRem = (document as any).removeEventListener;
  (window as any).addEventListener = (ev: string, fn: any) => { (winEv[ev] ??= []).push(fn); };
  (window as any).removeEventListener = (ev: string, fn: any) => {
    const a = winEv[ev]; if (!a) return; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1);
  };
  (document as any).addEventListener = (ev: string, fn: any) => { (winEv[`doc:${ev}`] ??= []).push(fn); };
  (document as any).removeEventListener = (ev: string, fn: any) => {
    const a = winEv[`doc:${ev}`]; if (!a) return; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1);
  };
  try {
    const inp = new Input({ element: document.createElement("canvas") as any, forceMobile: false });
    inp.setTuning({ sprintToggle: true });
    winEv.keydown?.forEach((fn) => fn({ code: "KeyW", repeat: false, defaultPrevented: false, target: {}, preventDefault() {} }));
    winEv.keydown?.forEach((fn) => fn({ code: "ShiftLeft", repeat: false, defaultPrevented: false, target: {}, preventDefault() {} }));
    winEv.keydown?.forEach((fn) => fn({ code: "ControlLeft", repeat: false, defaultPrevented: false, target: {}, preventDefault() {} }));
    let st = inp.poll();
    assert.equal(st.move[1], 1, "holding W moves forward");
    assert.equal(st.crouch, true, "holding Ctrl crouches");
    winEv.blur?.forEach((fn) => fn({}));
    st = inp.poll();
    assert.deepEqual(st.move, [0, 0], "window blur clears held movement keys");
    assert.equal(st.crouch, false, "window blur clears held crouch");
    assert.equal(st.sprint, false, "window blur clears toggled sprint latch");
    inp.dispose();
  } finally {
    (window as any).addEventListener = prevAdd;
    (window as any).removeEventListener = prevRem;
    (document as any).addEventListener = prevDocAdd;
    (document as any).removeEventListener = prevDocRem;
  }
}

// ChatWheel: keyboard/controller click activation picks the phrase and closes the wheel without double-firing
{
  const { ChatWheel } = await import("../src/ui/chatWheel.js");
  const cw = new ChatWheel();
  const picked: string[] = [];
  cw.onPick = (p) => picked.push(p.id);
  cw.show();
  const firstBtn = cw.el.querySelector(".cbtn") as any;
  assert.ok(firstBtn, "ChatWheel phrase button rendered");
  firstBtn.listeners?.click?.forEach((fn: (e: any) => void) => fn({ stopPropagation() {} }));
  assert.equal(picked.length, 1, "ChatWheel click activates phrase for keyboard/controller users");
  assert.equal(cw.open, false, "ChatWheel closes after click activation");
  // a follow-up click while closed must not double-send
  firstBtn.listeners?.click?.forEach((fn: (e: any) => void) => fn({ stopPropagation() {} }));
  assert.equal(picked.length, 1, "ChatWheel ignores click while closed");
}

// Pad.consumeHeld(): suppresses Start/Inventory/LB/RB edge bounce right after closing a menu
{
  const { Pad } = await import("../src/game/gamepad.js");
  const prevGetGamepads = (globalThis.navigator as any).getGamepads;
  const btns = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  btns[9] = { pressed: true, value: 1 }; // Start (pause)
  btns[13] = { pressed: true, value: 1 }; // D-pad down (inventory)
  (globalThis.navigator as any).getGamepads = () => [{ connected: true, index: 0, id: "Standard", axes: [0, 0, 0, 0], buttons: btns }];
  try {
    const pad = new Pad();
    pad.consumeHeld();
    const e = pad.edges();
    assert.equal(e.start, false, "Pad.consumeHeld prevents Start from bouncing pause open on the next frame");
    assert.equal(e.inventory, false, "Pad.consumeHeld prevents D-pad Down from bouncing inventory open on the next frame");
  } finally {
    (globalThis.navigator as any).getGamepads = prevGetGamepads;
  }
}

// MenuNav: focuses visible <summary> disclosures, recognizes #ending, and preserves focus across LB/RB tab redraws
{
  const { MenuNav } = await import("../src/ui/menuNav.js");
  const prevQ = (document as any).querySelector;
  const prevById = (document as any).getElementById;
  const prevGcs = (globalThis as any).getComputedStyle;
  (globalThis as any).getComputedStyle = () => ({ visibility: "visible" });
  const fakeLayer = document.createElement("div") as any;
  fakeLayer.getClientRects = () => [{}];
  const sum = document.createElement("summary") as any;
  sum.getClientRects = () => [{}];
  sum.getBoundingClientRect = () => ({ left: 10, top: 10, width: 100, height: 30 });
  sum.hasAttribute = (k: string) => k in sum.attrs;
  const tab1 = document.createElement("button") as any;
  tab1.id = "t1"; tab1.className = "tab on"; tab1.isConnected = true;
  tab1.getClientRects = () => [{}];
  tab1.getBoundingClientRect = () => ({ left: 10, top: 60, width: 80, height: 30 });
  tab1.hasAttribute = (k: string) => k in tab1.attrs;
  const tab2 = document.createElement("button") as any;
  tab2.id = "t2"; tab2.className = "tab"; tab2.isConnected = true;
  tab2.getClientRects = () => [{}];
  tab2.getBoundingClientRect = () => ({ left: 100, top: 60, width: 80, height: 30 });
  tab2.hasAttribute = (k: string) => k in tab2.attrs;
  const tab2Rebuilt = document.createElement("button") as any;
  tab2Rebuilt.id = "t2-rebuilt"; tab2Rebuilt.className = "tab on"; tab2Rebuilt.isConnected = true;
  tab2Rebuilt.getClientRects = () => [{}];
  let rebuilt = false;
  tab2.click = () => { rebuilt = true; tab2.isConnected = false; };
  fakeLayer.append(sum, tab1, tab2);
  fakeLayer.querySelectorAll = (sel: string) => {
    if (sel.includes("[role='tab']")) return rebuilt ? [tab1, tab2Rebuilt] : [tab1, tab2];
    if (sel.includes("summary")) return [sum, tab1, tab2];
    return [];
  };
  (document as any).getElementById = (id: string) => (id === "ending" ? fakeLayer : prevById?.(id) ?? null);
  (document as any).querySelector = () => null;
  try {
    const nav = new MenuNav(() => true, () => false);
    assert.equal(nav.layer(), fakeLayer, "MenuNav recognizes #ending dialog layer");
    nav.focusFirst();
    assert.equal((document as any).activeElement, sum, "MenuNav.focusFirst can focus <summary> disclosures");
    nav.pad({ up: false, down: false, left: false, right: false, accept: false, back: false, start: false, tabPrev: false, tabNext: true, scrollUp: false, scrollDown: false });
    assert.equal((document as any).activeElement, tab2Rebuilt, "MenuNav LB/RB focuses rebuilt tab when click replaces the tab bar");
  } finally {
    (document as any).querySelector = prevQ;
    (document as any).getElementById = prevById;
    (globalThis as any).getComputedStyle = prevGcs;
  }
}

// revealUnlocks(): ignores repeated Enter keydowns, supports click on close button, and restores prevFocus on finish
{
  const { revealUnlocks } = await import("../src/ui/unlockReveal.js");
  const { UNLOCK_BY_ID } = await import("@stratum/shared");
  const ids = [...UNLOCK_BY_ID.keys()].slice(0, 2);
  const docKeys: Array<(e: any) => void> = [];
  const prevDocAdd = (document as any).addEventListener;
  const prevDocRem = (document as any).removeEventListener;
  (window as any).setTimeout ??= setTimeout;
  (document as any).addEventListener = (ev: string, fn: any) => { if (ev === "keydown") docKeys.push(fn); };
  (document as any).removeEventListener = (ev: string, fn: any) => {
    if (ev === "keydown") { const i = docKeys.indexOf(fn); if (i >= 0) docKeys.splice(i, 1); }
  };
  try {
    const trigger = document.createElement("button") as any;
    trigger.isConnected = true;
    trigger.focus();
    const host = document.createElement("div") as any;
    const hnd = revealUnlocks(ids, { parent: host, stampMs: 60_000 });
    assert.equal(hnd.done, false, "revealUnlocks active for valid unlock ids");
    // repeated Enter should not skip through stamps
    let prevented = false;
    docKeys.forEach((fn) => fn({ key: "Enter", repeat: true, preventDefault() { prevented = true; }, stopPropagation() {} }));
    assert.equal(hnd.done, false, "revealUnlocks ignores repeated Enter keydowns");
    assert.ok(prevented, "a held Enter must not click the focused close button");
    const closeBtn = host.querySelector(".urv-close") as any;
    assert.ok(closeBtn, "revealUnlocks renders .urv-close button");
    closeBtn.listeners?.click?.forEach((fn: (e: any) => void) => fn({ stopPropagation() {} }));
    assert.equal(hnd.done, true, "revealUnlocks closes on .urv-close click");
    assert.equal((document as any).activeElement, trigger, "revealUnlocks restores previous focus on close");
  } finally {
    (document as any).addEventListener = prevDocAdd;
    (document as any).removeEventListener = prevDocRem;
  }
}

// showDailyInvite(): focuses Play button, dismisses on Escape, and restores prevFocus
{
  const { showDailyInvite } = await import("../src/ui/dailyInvite.js");
  const winKeys: Array<(e: any) => void> = [];
  const prevAdd = (window as any).addEventListener;
  const prevRem = (window as any).removeEventListener;
  (window as any).addEventListener = (ev: string, fn: any) => { if (ev === "keydown") winKeys.push(fn); };
  (window as any).removeEventListener = (ev: string, fn: any) => {
    if (ev === "keydown") { const i = winKeys.indexOf(fn); if (i >= 0) winKeys.splice(i, 1); }
  };
  try {
    const trigger = document.createElement("button") as any;
    trigger.isConnected = true;
    trigger.focus();
    const host = document.createElement("div") as any;
    showDailyInvite({ day: "2026-12-26", floor: 4, by: "Wren" }, () => {}, host);
    const dlg = host.querySelector("#daily-invite") as any;
    assert.ok(dlg, "showDailyInvite mounts #daily-invite dialog");
    dlg.isConnected = true;
    assert.equal((document as any).activeElement?.id, "daily-invite-play", "showDailyInvite focuses primary play button");
    winKeys.forEach((fn) => fn({ code: "Escape", preventDefault() {}, stopPropagation() {} }));
    assert.equal(host.querySelector("#daily-invite"), null, "Escape dismisses #daily-invite dialog");
    assert.equal((document as any).activeElement, trigger, "showDailyInvite restores previous focus on Escape");
    assert.equal(winKeys.length, 0, "showDailyInvite removes keydown listener on close");
  } finally {
    (window as any).addEventListener = prevAdd;
    (window as any).removeEventListener = prevRem;
  }
}

// ColorPicker: stops dragging on lostpointercapture and ignores 0x0 layout rects
{
  const { ColorPicker } = await import("../src/ui/colorPicker.js");
  const emitted: string[] = [];
  const cp = new ColorPicker((hex) => emitted.push(hex));
  const plane = cp.el.querySelector(".cp-plane") as any;
  plane.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 });
  plane.setPointerCapture = () => {};
  plane.listeners?.pointerdown?.forEach((fn: (e: any) => void) => fn({ pointerId: 1, clientX: 50, clientY: 50, stopPropagation() {} }));
  assert.equal(emitted.length, 1, "ColorPicker emits on pointerdown");
  plane.listeners?.lostpointercapture?.forEach((fn: (e: any) => void) => fn({}));
  plane.listeners?.pointermove?.forEach((fn: (e: any) => void) => fn({ clientX: 80, clientY: 20 }));
  assert.equal(emitted.length, 1, "ColorPicker stops dragging after lostpointercapture");
}
