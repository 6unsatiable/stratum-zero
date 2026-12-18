import type { PadFrame } from "../engine/input";
import { prefs } from "./prefs";

/**
 * Basic Gamepad API support ("standard" mapping): sticks move/look, triggers act, buttons mirror the keyboard.
 *
 *   L stick move (push past 88% to sprint)   R stick look        RT primary   LT reality check (hold)
 *   A interact   X use item   Y headlamp   B crouch   LB/RB hotbar -/+   D-pad up ping   D-pad down hold: quick-chat wheel
 *   L3 sprint (hold)   Start pause   Back (hold) scoreboard
 * `frame()` feeds Input.poll(); `menu()` feeds the menu navigator (separate edge memory so the two never steal each other's presses).
 */
const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;

export interface MenuPad { up: boolean; down: boolean; left: boolean; right: boolean; accept: boolean; back: boolean; start: boolean }
export interface GameEdges { start: boolean; backHeld: boolean; chatHeld: boolean; chatStick: [number, number]; spectatePrev: boolean; spectateNext: boolean }

export class Pad {
  /** current hotbar selection so LB/RB can step relative to it */
  sel = 0;
  private lastGame = new Array<boolean>(17).fill(false);
  private lastMenu: Record<string, boolean> = {};
  private lastMenuAt: Record<string, number> = {};
  private t = performance.now();
  private lastGameEdge = new Array<boolean>(17).fill(false);
  connected = false;
  private onConnect: Array<(name: string | null) => void> = [];

  constructor() {
    window.addEventListener("gamepadconnected", (e) => { this.connected = true; this.onConnect.forEach((f) => f(e.gamepad.id)); });
    window.addEventListener("gamepaddisconnected", () => { this.connected = !!this.pad(); this.onConnect.forEach((f) => f(this.connected ? "pad" : null)); });
  }
  onConnection(f: (name: string | null) => void) { this.onConnect.push(f); }

  private pad(): Gamepad | null {
    const list = navigator.getGamepads?.();
    if (!list) return null;
    for (const g of list) if (g && g.connected) return g;
    return null;
  }
  private btn(g: Gamepad, i: number) { const b = g.buttons[i]; return !!b && (b.pressed || b.value > 0.5); }
  private dz(v: number, dead: number) { const a = Math.abs(v); return a < dead ? 0 : Math.sign(v) * (a - dead) / (1 - dead); }

  /** Gameplay frame (called from Input.poll, once per rendered frame). */
  frame(): PadFrame | null {
    const g = this.pad(); if (!g) return null;
    const now = performance.now(), dt = Math.min(0.1, (now - this.t) / 1000); this.t = now;
    const p = prefs.data, dead = p.gamepadDeadzone;
    const edge = (i: number) => { const d = this.btn(g, i); const e = d && !this.lastGame[i]; this.lastGame[i] = d; return e; };
    const lx = this.dz(g.axes[0] ?? 0, dead), ly = this.dz(g.axes[1] ?? 0, dead);
    const rx = this.dz(g.axes[2] ?? 0, dead), ry = this.dz(g.axes[3] ?? 0, dead);
    const mag = Math.hypot(lx, ly);
    const chatHeld = this.btn(g, B.DOWN);
    const rate = 2.6 * p.gamepadSens; // rad/s at full deflection
    // squared response curve: fine aim near the centre, fast turns at the rim
    const curve = (v: number) => Math.sign(v) * v * v;
    const lb = edge(B.LB), rb = edge(B.RB);
    const rt = this.btn(g, B.RT), rtEdge = rt && !this.lastGameEdge[B.RT]; this.lastGameEdge[B.RT] = rt;
    let hotbar: number | undefined;
    if (lb) hotbar = (this.sel + 3) % 4; else if (rb) hotbar = (this.sel + 1) % 4;
    const lt = this.btn(g, B.LT), ltEdge = lt && !this.lastGameEdge[B.LT]; this.lastGameEdge[B.LT] = lt;
    const frame: PadFrame = {
      move: [lx, -ly], yaw: chatHeld ? 0 : -curve(rx) * rate * dt, pitch: chatHeld ? 0 : -curve(ry) * rate * dt * (p.invertY ? -1 : 1),
      sprint: mag > 0.92 || this.btn(g, B.L3),
      primary: rtEdge, primaryHeld: rt, secondary: edge(B.X), interact: edge(B.A), ping: edge(B.UP),
      realityHeld: lt, realityEdge: ltEdge, lamp: edge(B.Y), crouch: edge(B.B), hotbar,
    };
    return frame;
  }

  /** Shared edges the game itself cares about (pause, scoreboard, chat wheel, spectate cycling). */
  edges(): GameEdges {
    const g = this.pad();
    if (!g) return { start: false, backHeld: false, chatHeld: false, chatStick: [0, 0], spectatePrev: false, spectateNext: false };
    const e = (i: number) => { const d = this.btn(g, i); const r = d && !this.lastGameEdge[i]; this.lastGameEdge[i] = d; return r; };
    return {
      start: e(B.START), backHeld: this.btn(g, B.BACK), chatHeld: this.btn(g, B.DOWN),
      chatStick: [this.dz(g.axes[2] ?? 0, 0.3), this.dz(g.axes[3] ?? 0, 0.3)],
      spectatePrev: e(B.LB), spectateNext: e(B.RB),
    };
  }

  /** Menu navigation (d-pad / left stick = move, A = accept, B = back). Repeats while held. */
  menu(): MenuPad | null {
    const g = this.pad(); if (!g) return null;
    const now = performance.now();
    const rep = (i: string, down: boolean) => {
      if (!down) { this.lastMenu[i] = false; return false; }
      if (!this.lastMenu[i]) { this.lastMenu[i] = true; this.lastMenuAt[i] = now + 330; return true; }
      if (now >= this.lastMenuAt[i]!) { this.lastMenuAt[i] = now + 110; return true; }
      return false;
    };
    const lx = g.axes[0] ?? 0, ly = g.axes[1] ?? 0;
    const out: MenuPad = {
      up: rep("u", this.btn(g, B.UP) || ly < -0.6), down: rep("d", this.btn(g, B.DOWN) || ly > 0.6),
      left: rep("l", this.btn(g, B.LEFT) || lx < -0.6), right: rep("r", this.btn(g, B.RIGHT) || lx > 0.6),
      accept: false, back: false, start: false,
    };
    const once = (i: number) => { const d = this.btn(g, i); const was = this.menuOnce[i] ?? false; this.menuOnce[i] = d; return d && !was; };
    out.accept = once(B.A); out.back = once(B.B); out.start = once(B.START);
    return out;
  }
  private menuOnce: Record<number, boolean> = {};

  /** Short haptic pulse where the browser supports it (hurt, shriek). */
  rumble(strength = 0.6, ms = 160) {
    const g = this.pad() as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null;
    try { void g?.vibrationActuator?.playEffect?.("dual-rumble", { startDelay: 0, duration: ms, weakMagnitude: strength * 0.7, strongMagnitude: strength }); } catch { /* unsupported */ }
  }
}
