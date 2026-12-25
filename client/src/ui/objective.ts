import { CELL_SIZE, guideCostFn, guideRoute, pathCrumbs, pathWaypoint, routeMeters, worldToCell, type GuideRoute, type Level } from "@stratum/shared";
import { h } from "./dom";
import { prefs } from "../game/prefs";

/** Minimal shape of the server's floor_state (all optional so D can extend it: `objective` overrides the derived text). */
export interface ObjFloorState {
  /** D's floor_state: `breaker` = this floor requires the breaker, `powered` = restored, `fuses` = fuses currently held, `fusesInserted` = seated in the panel. */
  keys?: string[]; fuses?: number; fusesInserted?: number; fusesNeeded?: number; breaker?: boolean; powered?: boolean;
  job?: "fuses" | "generator" | "core"; genPct?: number; genStalled?: boolean; coreAt?: [number, number];
  objective?: { text?: string; progress?: string; locked?: boolean; target?: [number, number] };
}
export interface ObjCtx {
  level: Level; floorState: ObjFloorState | null; needsBreaker: boolean; hasElevator: boolean;
  px: number; pz: number; yaw: number; elevOpen: boolean; floorTime: number; alive: boolean;
  /** guide inputs (all optional so older callers keep working): lock colours held or already used, known barricade/rubble cells, pickaxe, collected fuse cells */
  keys?: ReadonlySet<string>; blockers?: ReadonlySet<number>; hasPickaxe?: boolean; fuseGone?: ReadonlySet<number>;
  /** pack / inventory / trade panel open: the arrow gets out of the way */
  panelOpen?: boolean; newPlayer?: boolean;
}
/** `targets` are world positions; the guide routes to the cheapest one. */
interface Step { id: string; text: string; name: string; progress?: string; locked?: boolean; targets: Array<[number, number]>; override: boolean }

const AUTO_NEW = 30, AUTO_OLD = 60, STUCK_AFTER = 20, NEAR_PATH = 14, HIDE_WITHIN = 3, PEEK_TAP = 8;

const CELL = CELL_SIZE;
const cellPos = (cx: number, cy: number): [number, number] => [(cx + 0.5) * CELL, (cy + 0.5) * CELL];

/** Persistent objective tracker: current goal, progress, exit state, a delayed rim arrow, and a completion moment. */
export class Objective {
  readonly el = h("div", { class: "objective hidden", role: "status" });
  private title = h("div", { class: "ob-t" }); private prog = h("div", { class: "ob-p" }); private exit = h("div", { class: "ob-x" });
  private key = h("i", { class: "ob-key" }, "T GUIDE");
  private arrow = h("div", { class: "ob-arrow hidden" }, h("i"));
  private lbl = h("div", { class: "ob-lbl hidden" });
  private done = h("div", { class: "ob-done hidden" });
  private lastId = ""; private stepStartedAt = 0; private doneT = 0;
  /** fired when a step completes, so game.ts can play a sound / flash */
  onComplete: (text: string) => void = () => {};

  constructor() {
    this.el.append(h("i", { class: "ob-pip" }), this.title, this.prog, this.exit, this.key);
    this.el.addEventListener("pointerdown", () => this.peek()); // phone: tap the objective for the guide arrow
  }
  mount(parent: HTMLElement) { parent.append(this.el, this.arrow, this.lbl, this.done); }
  reset() {
    this.lastId = ""; this.stepStartedAt = 0; this.routeSig = ""; this.route = null; this.routeTarget = null; this.bestM = 1e9; this.peekUntil = 0; this.holding = false; this.routePts = null; this.setCrumbs(null);
    this.el.classList.add("hidden"); this.arrow.classList.add("hidden"); this.lbl.classList.add("hidden"); this.done.classList.add("hidden");
  }

  /** world direction -> screen angle relative to facing (forward = -z when yaw 0; 0 = straight ahead, + = right) */
  private angleTo(dx: number, dz: number, yaw: number): number {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    return Math.atan2(dx * fz - dz * fx, dx * fx + dz * fz);
  }

  private derive(c: ObjCtx): Step {
    const fs = c.floorState, lv = c.level, ov = fs?.objective;
    const exitT = cellPos(lv.exit.x, lv.exit.y);
    const feat = lv.features;
    const ovT: Array<[number, number]> | null = ov?.target ? [ov.target] : null;
    if (c.needsBreaker && fs && !fs.powered) {
      const panelT: Array<[number, number]> = feat?.panel ? [cellPos(feat.panel.cx, feat.panel.cy)] : [];
      if (fs.job === "generator") {
        if (fs.genPct === undefined) return { id: "gen", text: "Start the generator", name: "Generator", locked: true, targets: panelT, override: false };
        return { id: "genrun", text: fs.genStalled ? "Get back to the generator" : "Stay by the generator", name: "Generator", progress: `${fs.genPct}%`, locked: true, targets: panelT, override: false };
      }
      if (fs.job === "core") {
        if (!fs.fuses) return { id: "core", text: "Find the power core", name: "Power core", locked: true, targets: fs.coreAt ? [fs.coreAt] : [], override: false };
        return { id: "corecarry", text: "Carry the core to the breaker", name: "Breaker panel", locked: true, targets: panelT, override: false };
      }
      const need = fs.fusesNeeded ?? feat?.fuses.length ?? 0, held = fs.fuses ?? 0, ins = fs.fusesInserted ?? 0, have = held + ins;
      if (have < need) {
        // every fuse spot not known to be taken; the guide routes to the nearest by walking distance (a nudge, not a wallhack)
        const spots: Array<[number, number]> = [];
        for (const f of feat?.fuses ?? []) if (!c.fuseGone?.has(f.cy * lv.w + f.cx)) spots.push(cellPos(f.cx, f.cy));
        return { id: "fuses", text: "Find the breaker fuses", name: "Fuse", progress: `${have}/${need}`, locked: true, targets: ovT ?? spots, override: !!ovT };
      }
      return { id: "panel", text: "Install the fuses at the breaker panel", name: "Breaker panel", progress: `seated ${ins}/${need}`, locked: true, targets: ovT ?? (feat?.panel ? [cellPos(feat.panel.cx, feat.panel.cy)] : []), override: !!ovT };
    }
    const label = c.hasElevator ? "Reach the Freight Elevator" : "Reach the Descent Lift";
    return { id: "exit", text: ov?.text ?? label, name: c.hasElevator ? "Elevator" : "Exit", progress: ov?.progress, locked: ov?.locked ?? false, targets: ovT ?? [exitT], override: !!ovT };
  }

  /** Route cache: recomputed only when the player's cell, the target set or the known blockers/keys change (never per frame). */
  private routeSig = ""; private route: GuideRoute | null = null; private routePts: Array<[number, number]> | null = null; private routeTarget: [number, number] | null = null; private routeName = "";
  private bestM = 1e9; private lastProgressT = 0; private peekUntil = 0; private lastFloorT = 0;
  /** held by the guide key; the phone taps the objective panel instead (see `peek`) */
  holding = false;
  /** test/debug: last arrow aim (waypoint + straight target + label) */
  debug: { wx: number; wz: number; tx: number; tz: number; label: string; shown: boolean; routed: boolean } | null = null;
  /** breadcrumb dots for the renderer while the arrow is up (null = none); `crumbVer` bumps when they change */
  crumbs: Array<[number, number]> | null = null; crumbVer = 0;
  private setCrumbs(p: Array<[number, number]> | null) { if (p !== this.crumbs) { this.crumbs = p; this.crumbVer++; } }
  /** show the arrow for a few seconds (phone tap on the objective panel) */
  peek(seconds = PEEK_TAP) { this.peekUntil = this.lastFloorT + seconds; prefs.markHint("guide_key"); }

  private computeRoute(c: ObjCtx, s: Step, sig: string) {
    const prevName = this.routeName, prevT = this.routeTarget;
    this.routeSig = sig; this.route = null; this.routeTarget = null; this.routeName = s.name;
    const lv = c.level, from = worldToCell(c.px, c.pz);
    const ctx = { keys: c.keys, blockers: c.blockers, hasPickaxe: c.hasPickaxe };
    let best: GuideRoute | null = null, bestT: [number, number] | null = null, bestCost = Infinity, nearest: [number, number] | null = null, nd = 1e9;
    for (const t of s.targets) {
      const d = Math.hypot(t[0] - c.px, t[1] - c.pz); if (d < nd) { nd = d; nearest = t; }
      const r = guideRoute(lv, from, worldToCell(t[0], t[1]), ctx);
      if (r && r.path.cost < bestCost) { bestCost = r.path.cost; best = r; bestT = t; }
    }
    this.route = best; this.routeTarget = bestT ?? nearest;
    this.routePts = best ? pathCrumbs(best.path.cells, lv.w) : null;
    if (best?.viaKey) { this.routeName = "Key"; this.routeTarget = cellPos(best.viaKey.cx, best.viaKey.cy); }
    // a different destination (fuse picked up, key fetched) restarts the stuck clock
    if (prevName !== this.routeName || !prevT || !this.routeTarget || prevT[0] !== this.routeTarget[0] || prevT[1] !== this.routeTarget[1]) { this.bestM = 1e9; this.lastProgressT = c.floorTime; }
  }

  update(dt: number, c: ObjCtx | null) {
    if (!c || !c.alive) { this.el.classList.add("hidden"); this.arrow.classList.add("hidden"); this.lbl.classList.add("hidden"); this.setCrumbs(null); return; }
    const s = this.derive(c);
    this.el.classList.remove("hidden");
    if (s.id !== this.lastId) {
      if (this.lastId) this.complete(s.id === "exit" && this.lastId !== "exit" ? (this.lastId === "panel" || this.lastId === "genrun" || this.lastId === "corecarry" ? "Power restored" : this.lastId === "fuses" ? "Fuses collected" : "Objective updated") : "Objective updated");
      this.lastId = s.id; this.stepStartedAt = c.floorTime; this.bestM = 1e9; this.lastProgressT = c.floorTime; this.routeSig = "";
    }
    if (this.title.textContent !== s.text) this.title.textContent = s.text;
    const pt = s.progress ?? ""; if (this.prog.textContent !== pt) this.prog.textContent = pt;
    this.prog.classList.toggle("hidden", !pt);
    const exitLocked = c.needsBreaker && !(c.floorState?.powered ?? false);
    const xt = exitLocked ? "EXIT LOCKED" : c.elevOpen ? "EXIT OPEN" : "EXIT UNLOCKED";
    if (this.exit.textContent !== xt) this.exit.textContent = xt;
    this.exit.classList.toggle("locked", exitLocked);
    // guide arrow: follows the walkable route, not the straight line. Shows on demand (hold T / tap the panel),
    // after a delay, when stuck, or when close; never uses anything the client could not already know.
    this.lastFloorT = c.floorTime;
    if (this.holding) prefs.markHint("guide_key");
    this.key.classList.toggle("hidden", prefs.hintSeen("guide_key")); // learned once, never shown again
    const sinceStep = c.floorTime - this.stepStartedAt;
    let show = false;
    if (s.targets.length && !c.panelOpen) {
      const [cx, cy] = worldToCell(c.px, c.pz);
      const manual = this.holding || c.floorTime < this.peekUntil;
      {
        let tsum = 0; for (const t of s.targets) tsum += t[0] * 31 + t[1];
        const keysSig = c.keys && c.keys.size ? [...c.keys].join() : "";
        const sig = `${s.id}|${cx},${cy}|${s.targets.length}:${tsum}|${keysSig}|${c.blockers?.size ?? 0}|${c.fuseGone?.size ?? 0}|${c.hasPickaxe ? 1 : 0}`;
        if (sig !== this.routeSig) this.computeRoute(c, s, sig);
        const tgt = this.routeTarget;
        if (tgt) {
          const straight = Math.hypot(tgt[0] - c.px, tgt[1] - c.pz);
          let ang = 0, meters = straight, label = "", wp: [number, number] = tgt;
          if (this.route) {
            meters = routeMeters(this.route.path.cells, c.level.w, c.px, c.pz);
            wp = pathWaypoint(c.level, this.route.path.cells, c.px, c.pz);
            ang = this.angleTo(wp[0] - c.px, wp[1] - c.pz, c.yaw);
            label = `${this.routeName.toUpperCase()} ${Math.round(meters)} m`;
          } else {
            ang = this.angleTo(tgt[0] - c.px, tgt[1] - c.pz, c.yaw);
            label = `${this.routeName.toUpperCase()} - no route`;
          }
          // progress / stuck tracking (route length shrinking by 2 m counts as progress)
          if (meters < this.bestM - 2 || this.bestM === 1e9) { this.bestM = Math.min(this.bestM, meters); this.lastProgressT = c.floorTime; }
          const stuck = c.floorTime - this.lastProgressT > STUCK_AFTER && sinceStep > STUCK_AFTER;
          const auto = sinceStep > (c.newPlayer ? AUTO_NEW : AUTO_OLD) || stuck || meters < NEAR_PATH;
          show = (manual || auto) && straight > HIDE_WITHIN;
          if (show) {
            this.debug = { wx: wp[0], wz: wp[1], tx: tgt[0], tz: tgt[1], label, shown: true, routed: !!this.route };
            this.arrow.style.setProperty("--a", `${ang}rad`);
            this.arrow.style.setProperty("--d", `${Math.min(1, meters / 60).toFixed(2)}`);
            if (this.lbl.textContent !== label) this.lbl.textContent = label;
          }
        }
      }
    }
    this.setCrumbs(show ? this.routePts : null);
    this.arrow.classList.toggle("hidden", !show);
    this.lbl.classList.toggle("hidden", !show);
    this.doneT = Math.max(0, this.doneT - dt);
    if (this.doneT <= 0) this.done.classList.add("hidden");
  }

  private complete(text: string) {
    this.done.textContent = `\u2713 ${text.toUpperCase()}`;
    this.done.classList.remove("hidden", "go"); void this.done.offsetWidth; this.done.classList.add("go");
    this.doneT = 2.4; this.el.classList.remove("pop"); void this.el.offsetWidth; this.el.classList.add("pop");
    this.onComplete(text);
  }
}
