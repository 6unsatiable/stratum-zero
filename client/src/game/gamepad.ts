import type { PadFrame } from "../engine/input";
import {
  PAD_BUTTONS,
  applyDeadzone,
  applyResponseCurve,
  detectPadKind,
  glyphForAction,
  resolveSticks,
  type PadAction,
  type PadKind,
} from "./padProfile";
import { prefs } from "./prefs";

/**
 * Full Gamepad API support ("standard" mapping + non-standard fallback):
 *   Default: L stick move, R stick look (deadzone, squared curve, X/Y sens, invert Y),
 *            RT primary, LT Reality Check, A interact/loot/revive, X lamp, Y use item,
 *            B crouch/back, L3 sprint, R3 crouch, LB/RB hotbar -/+ (menus: switch tabs),
 *            D-pad up ping, D-pad down inventory, D-pad right quick-chat,
 *            Start pause, Back scoreboard.
 * Supports Xbox, PlayStation (DualShock/DualSense), Switch Pro, and generic pads,
 * hot-plug connect/disconnect, last-active multi-pad selection, visibility guard,
 * haptic strength scaling, and automatic last-device tracking for prompt glyphs.
 */
const B = PAD_BUTTONS;

export type InputDevice = "keyboard" | "mouse" | "touch" | "gamepad";

export interface MenuPad {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  accept: boolean;
  back: boolean;
  start: boolean;
  tabPrev: boolean;
  tabNext: boolean;
  scrollUp: boolean;
  scrollDown: boolean;
}

export interface GameEdges {
  start: boolean;
  backHeld: boolean;
  chatHeld: boolean;
  chatStick: [number, number];
  spectatePrev: boolean;
  spectateNext: boolean;
  inventory?: boolean;
}

export interface PadDebugSnapshot {
  connected: boolean;
  id: string;
  kind: PadKind;
  axes: [number, number, number, number];
  pressedButtons: number[];
}

export class Pad {
  /** current hotbar selection so LB/RB can step relative to it */
  sel = 0;
  hotbarSlots = 4;
  private lastGame = new Array<boolean>(17).fill(false);
  private lastMenu: Record<string, boolean> = {};
  private lastMenuAt: Record<string, number> = {};
  private menuOnce: Record<number, boolean> = {};
  private t = performance.now();
  private lastGameEdge = new Array<boolean>(17).fill(false);
  private lastActiveIndex = -1;
  connected = false;
  lastDevice: InputDevice = "keyboard";
  private onConnect: Array<(name: string | null) => void> = [];
  private onDevice: Array<(dev: InputDevice, kind: PadKind) => void> = [];

  constructor() {
    window.addEventListener("gamepadconnected", (e) => {
      this.connected = true;
      this.lastActiveIndex = e.gamepad.index;
      this.setDevice("gamepad");
      this.onConnect.forEach((f) => f(e.gamepad.id));
    });
    window.addEventListener("gamepaddisconnected", (e) => {
      if (this.lastActiveIndex === e.gamepad.index) this.lastActiveIndex = -1;
      const next = this.pad();
      this.connected = !!next;
      if (!this.connected && this.lastDevice === "gamepad") this.setDevice("keyboard");
      this.onConnect.forEach((f) => f(next ? next.id : null));
    });
    window.addEventListener("keydown", () => this.setDevice("keyboard"), true);
    window.addEventListener("pointerdown", (e) => this.setDevice(e.pointerType === "touch" ? "touch" : "mouse"), true);
  }

  private setDevice(dev: InputDevice) {
    if (this.lastDevice === dev) return;
    this.lastDevice = dev;
    this.onDevice.forEach((f) => f(dev, this.padKind));
  }

  onConnection(f: (name: string | null) => void) { this.onConnect.push(f); }
  onDeviceChange(f: (dev: InputDevice, kind: PadKind) => void) { this.onDevice.push(f); }

  private pad(): Gamepad | null {
    if (typeof document !== "undefined" && document.hidden) return null; // visibility guard
    const list = navigator.getGamepads?.();
    if (!list) return null;
    if (this.lastActiveIndex >= 0) {
      const preferred = list[this.lastActiveIndex];
      if (preferred && preferred.connected) return preferred;
    }
    for (const g of list) {
      if (g && g.connected) {
        this.lastActiveIndex = g.index;
        return g;
      }
    }
    return null;
  }

  get padKind(): PadKind {
    return detectPadKind(this.pad()?.id);
  }

  glyph(action: PadAction): string {
    return glyphForAction(this.padKind, action, prefs.data.gamepadMap);
  }

  private btn(g: Gamepad, i: number) {
    const b = g.buttons[i];
    return !!b && (b.pressed || b.value > 0.5);
  }

  private dz(v: number, dead: number) {
    return applyDeadzone(v, dead);
  }

  private isActive(g: Gamepad, dead: number): boolean {
    if (g.axes.some((a) => Math.abs(a ?? 0) > dead + 0.08)) return true;
    return g.buttons.some((b) => !!b && (b.pressed || b.value > 0.5));
  }

  /** Detect multi-pad switches: whichever connected pad moved last takes over. */
  private pickActivePad(): Gamepad | null {
    if (typeof document !== "undefined" && document.hidden) return null;
    const list = navigator.getGamepads?.();
    if (!list) return null;
    const dead = prefs.data.gamepadDeadzone;
    for (const g of list) {
      if (g && g.connected && this.isActive(g, dead)) {
        if (this.lastActiveIndex !== g.index) this.lastActiveIndex = g.index;
        this.setDevice("gamepad");
        return g;
      }
    }
    return this.pad();
  }

  /** Live snapshot for the Settings controller test readout. */
  debugSnapshot(): PadDebugSnapshot {
    const g = this.pad();
    if (!g) return { connected: false, id: "", kind: "generic", axes: [0, 0, 0, 0], pressedButtons: [] };
    const pressed: number[] = [];
    for (let i = 0; i < g.buttons.length; i++) if (this.btn(g, i)) pressed.push(i);
    return {
      connected: true,
      id: g.id,
      kind: detectPadKind(g.id),
      axes: [g.axes[0] ?? 0, g.axes[1] ?? 0, g.axes[2] ?? 0, g.axes[3] ?? 0],
      pressedButtons: pressed,
    };
  }

  /** Treat every button that is down now as already seen: it was pressed for a menu, not for the game. */
  consumeHeld() {
    const g = this.pad();
    if (!g) return;
    for (let i = 0; i < g.buttons.length; i++) {
      const d = this.btn(g, i);
      this.lastGame[i] = d;
      this.lastGameEdge[i] = d;
    }
  }

  /** Treat every menu button that is down now as already seen: it was pressed to open the panel, not to activate inside it. */
  consumeMenuHeld() {
    const g = this.pad();
    if (!g) return;
    for (let i = 0; i < g.buttons.length; i++) this.menuOnce[i] = this.btn(g, i);
  }

  /** Gameplay frame (called from Input.poll, once per rendered frame). */
  frame(): PadFrame | null {
    const g = this.pickActivePad();
    if (!g) return null;
    const now = performance.now(), dt = Math.min(0.1, (now - this.t) / 1000);
    this.t = now;
    const p = prefs.data, dead = p.gamepadDeadzone, map = p.gamepadMap;
    const edge = (i: number) => {
      const d = this.btn(g, i);
      const e = d && !this.lastGame[i];
      this.lastGame[i] = d;
      return e;
    };
    const rawLx = this.dz(g.axes[0] ?? 0, dead), rawLy = this.dz(g.axes[1] ?? 0, dead);
    const rawRx = this.dz(g.axes[2] ?? 0, dead), rawRy = this.dz(g.axes[3] ?? 0, dead);
    const { moveX, moveY, lookX, lookY } = resolveSticks(rawLx, rawLy, rawRx, rawRy, p.gamepadPreset);
    const mag = Math.hypot(moveX, moveY);
    const chatHeld = this.btn(g, map.chat);
    const rateX = 2.6 * p.gamepadSens * p.gamepadSensX;
    const rateY = 2.6 * p.gamepadSens * p.gamepadSensY;
    const lb = edge(map.hotbarPrev), rb = edge(map.hotbarNext);
    const rt = this.btn(g, map.primary), rtEdge = rt && !this.lastGameEdge[map.primary];
    this.lastGameEdge[map.primary] = rt;
    const n = Math.max(1, this.hotbarSlots || 4);
    let hotbar: number | undefined;
    if (lb) hotbar = (this.sel + n - 1) % n;
    else if (rb) hotbar = (this.sel + 1) % n;
    const lt = this.btn(g, map.reality), ltEdge = lt && !this.lastGameEdge[map.reality];
    this.lastGameEdge[map.reality] = lt;
    return {
      move: [moveX, -moveY],
      yaw: chatHeld ? 0 : -applyResponseCurve(lookX) * rateX * dt,
      pitch: chatHeld ? 0 : -applyResponseCurve(lookY) * rateY * dt * (p.invertY ? -1 : 1),
      sprint: mag > 0.92 || this.btn(g, map.sprint),
      primary: rtEdge,
      primaryHeld: rt,
      secondary: edge(map.secondary),
      interact: edge(map.interact),
      ping: edge(map.ping),
      realityHeld: lt,
      realityEdge: ltEdge,
      lamp: edge(map.lamp),
      crouch: edge(map.crouch),
      hotbar,
    };
  }

  /** Shared edges the game itself cares about (pause, scoreboard, chat wheel, inventory, spectate cycling). */
  edges(): GameEdges {
    const g = this.pickActivePad();
    if (!g) {
      this.lastGameEdge.fill(false);
      return { start: false, backHeld: false, chatHeld: false, chatStick: [0, 0], spectatePrev: false, spectateNext: false, inventory: false };
    }
    const map = prefs.data.gamepadMap;
    const e = (i: number) => {
      const d = this.btn(g, i);
      const r = d && !this.lastGameEdge[i];
      this.lastGameEdge[i] = d;
      return r;
    };
    return {
      start: e(map.pause),
      backHeld: this.btn(g, map.scoreboard),
      chatHeld: this.btn(g, map.chat),
      chatStick: [this.dz(g.axes[2] ?? 0, 0.3), this.dz(g.axes[3] ?? 0, 0.3)],
      spectatePrev: e(map.hotbarPrev),
      spectateNext: e(map.hotbarNext),
      inventory: e(map.inventory),
    };
  }

  /** Menu navigation (d-pad / left stick = move, A = accept, B = back, LB/RB = tabs, LT/RT = scroll). Repeats while held. */
  menu(): MenuPad | null {
    const g = this.pickActivePad();
    if (!g) {
      this.lastMenu = {};
      this.menuOnce = {};
      return null;
    }
    const now = performance.now();
    const rep = (i: string, down: boolean) => {
      if (!down) { this.lastMenu[i] = false; return false; }
      if (!this.lastMenu[i]) { this.lastMenu[i] = true; this.lastMenuAt[i] = now + 330; return true; }
      if (now >= this.lastMenuAt[i]!) { this.lastMenuAt[i] = now + 110; return true; }
      return false;
    };
    const once = (i: number) => {
      const d = this.btn(g, i);
      const was = this.menuOnce[i] ?? false;
      this.menuOnce[i] = d;
      return d && !was;
    };
    const lx = g.axes[0] ?? 0, ly = g.axes[1] ?? 0;
    return {
      up: rep("u", this.btn(g, B.UP) || ly < -0.6),
      down: rep("d", this.btn(g, B.DOWN) || ly > 0.6),
      left: rep("l", this.btn(g, B.LEFT) || lx < -0.6),
      right: rep("r", this.btn(g, B.RIGHT) || lx > 0.6),
      accept: once(B.A),
      back: once(B.B),
      start: once(B.START),
      tabPrev: once(B.LB),
      tabNext: once(B.RB),
      scrollUp: this.btn(g, B.LT),
      scrollDown: this.btn(g, B.RT),
    };
  }

  /** Short haptic pulse where the browser supports it (honours haptics toggle & strength). */
  rumble(strength = 0.6, ms = 160) {
    if (!prefs.data.haptics) return;
    const scaled = Math.max(0, Math.min(1, strength * prefs.data.gamepadVibStrength));
    if (scaled <= 0.01) return;
    const g = this.pad() as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null;
    try {
      void g?.vibrationActuator?.playEffect?.("dual-rumble", {
        startDelay: 0,
        duration: ms,
        weakMagnitude: scaled * 0.7,
        strongMagnitude: scaled,
      });
    } catch { /* unsupported */ }
  }
}
