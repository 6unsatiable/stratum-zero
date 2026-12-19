import type { Level } from "@stratum/shared";
import { h } from "./dom";

/** Minimal shape of the server's floor_state (all optional so D can extend it: `objective` overrides the derived text). */
export interface ObjFloorState {
  /** D's floor_state: `breaker` = this floor requires the breaker, `powered` = restored, `fuses` = fuses currently held, `fusesInserted` = seated in the panel. */
  keys?: string[]; fuses?: number; fusesInserted?: number; fusesNeeded?: number; breaker?: boolean; powered?: boolean;
  objective?: { text?: string; progress?: string; locked?: boolean; target?: [number, number] };
}
export interface ObjCtx {
  level: Level; floorState: ObjFloorState | null; needsBreaker: boolean; hasElevator: boolean;
  px: number; pz: number; yaw: number; elevOpen: boolean; floorTime: number; alive: boolean;
}
interface Step { id: string; text: string; progress?: string; locked?: boolean; target: [number, number] | null; hintAfter: number }

const CELL = 4;
const cellPos = (cx: number, cy: number): [number, number] => [(cx + 0.5) * CELL, (cy + 0.5) * CELL];

/** Persistent objective tracker: current goal, progress, exit state, a delayed rim arrow, and a completion moment. */
export class Objective {
  readonly el = h("div", { class: "objective hidden", role: "status" });
  private title = h("div", { class: "ob-t" }); private prog = h("div", { class: "ob-p" }); private exit = h("div", { class: "ob-x" });
  private arrow = h("div", { class: "ob-arrow hidden" }, h("i"));
  private done = h("div", { class: "ob-done hidden" });
  private lastId = ""; private stepStartedAt = 0; private doneT = 0;
  /** fired when a step completes, so game.ts can play a sound / flash */
  onComplete: (text: string) => void = () => {};

  constructor() { this.el.append(h("i", { class: "ob-pip" }), this.title, this.prog, this.exit); }
  mount(parent: HTMLElement) { parent.append(this.el, this.arrow, this.done); }
  reset() { this.lastId = ""; this.stepStartedAt = 0; this.el.classList.add("hidden"); this.arrow.classList.add("hidden"); this.done.classList.add("hidden"); }

  private derive(c: ObjCtx): Step {
    const fs = c.floorState, lv = c.level, ov = fs?.objective;
    const exitT = cellPos(lv.exit.x, lv.exit.y);
    const feat = lv.features;
    if (c.needsBreaker && fs && !fs.powered) {
      const need = fs.fusesNeeded ?? feat?.fuses.length ?? 0, held = fs.fuses ?? 0, ins = fs.fusesInserted ?? 0, have = held + ins;
      if (have < need) {
        // point at the nearest fuse spot the player has not collected (hint is delayed, so this is a nudge, not a wallhack)
        let best: [number, number] | null = null, bd = 1e9;
        for (const f of feat?.fuses ?? []) { const p = cellPos(f.cx, f.cy), d = Math.hypot(p[0] - c.px, p[1] - c.pz); if (d < bd) { bd = d; best = p; } }
        return { id: "fuses", text: "Find the breaker fuses", progress: `${have}/${need}`, locked: true, target: ov?.target ?? best, hintAfter: 75 };
      }
      return { id: "panel", text: "Install the fuses at the breaker panel", progress: `seated ${ins}/${need}`, locked: true, target: ov?.target ?? (feat?.panel ? cellPos(feat.panel.cx, feat.panel.cy) : null), hintAfter: 45 };
    }
    const label = c.hasElevator ? "Reach the Freight Elevator" : "Reach the Descent Lift";
    return { id: "exit", text: ov?.text ?? label, progress: ov?.progress, locked: ov?.locked ?? false, target: ov?.target ?? exitT, hintAfter: 90 };
  }

  update(dt: number, c: ObjCtx | null) {
    if (!c || !c.alive) { this.el.classList.add("hidden"); this.arrow.classList.add("hidden"); return; }
    const s = this.derive(c);
    this.el.classList.remove("hidden");
    if (s.id !== this.lastId) {
      if (this.lastId) this.complete(s.id === "exit" && this.lastId !== "exit" ? (this.lastId === "panel" ? "Power restored" : "Fuses collected") : "Objective updated");
      this.lastId = s.id; this.stepStartedAt = c.floorTime;
    }
    if (this.title.textContent !== s.text) this.title.textContent = s.text;
    const pt = s.progress ?? ""; if (this.prog.textContent !== pt) this.prog.textContent = pt;
    this.prog.classList.toggle("hidden", !pt);
    const exitLocked = c.needsBreaker && !(c.floorState?.powered ?? false);
    const xt = exitLocked ? "EXIT LOCKED" : c.elevOpen ? "EXIT OPEN" : "EXIT UNLOCKED";
    if (this.exit.textContent !== xt) this.exit.textContent = xt;
    this.exit.classList.toggle("locked", exitLocked);
    // rim arrow: appears after a delay or when close, so it nudges rather than reveals
    const sinceStep = c.floorTime - this.stepStartedAt;
    let show = false;
    if (s.target) {
      const dx = s.target[0] - c.px, dz = s.target[1] - c.pz, dist = Math.hypot(dx, dz);
      show = sinceStep > s.hintAfter || dist < 14;
      if (show && dist > 3) {
        // world direction -> screen angle relative to facing (forward = -z when yaw 0)
        const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
        const ang = Math.atan2(dx * fz - dz * fx, dx * fx + dz * fz); // 0 = straight ahead, + = to the right
        this.arrow.style.setProperty("--a", `${ang}rad`);
        this.arrow.style.setProperty("--d", `${Math.min(1, dist / 60).toFixed(2)}`);
      } else show = false;
    }
    this.arrow.classList.toggle("hidden", !show);
    this.mergeFuseBanner(dt);
    this.doneT = Math.max(0, this.doneT - dt);
    if (this.doneT <= 0) this.done.classList.add("hidden");
  }

  /** The feature layer's "FUSES n HELD - INSERT AT PANEL" banner says what this one line already says: hide it (twice a second, not per frame). */
  private bannerT = 0;
  private mergeFuseBanner(dt: number) {
    this.bannerT -= dt; if (this.bannerT > 0) return;
    this.bannerT = 0.5;
    for (const c of Array.from(document.querySelectorAll<HTMLElement>(".fl-chip.quest"))) {
      const dup = /^FUSES \d/i.test(c.textContent ?? "");
      if (c.hidden !== dup) c.hidden = dup;
    }
  }

  private complete(text: string) {
    this.done.textContent = `\u2713 ${text.toUpperCase()}`;
    this.done.classList.remove("hidden", "go"); void this.done.offsetWidth; this.done.classList.add("go");
    this.doneT = 2.4; this.el.classList.remove("pop"); void this.el.offsetWidth; this.el.classList.add("pop");
    this.onComplete(text);
  }
}
