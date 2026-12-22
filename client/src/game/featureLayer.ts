import { journal } from "./journal";
import * as THREE from "three";
import { ACHIEVEMENTS, CELL_SIZE, bestiaryDef, computeDens, midrunCells, type Den, type Level, type ServerMsg, type StatusTag, type Vec3 } from "@stratum/shared";
import type { FxKind } from "@stratum/shared";
import { FEATURE_KINDS, FeatureVisuals } from "../world/featureVisuals";
import type { ItemView } from "@stratum/shared";

type Msg<T extends ServerMsg["t"]> = Extract<ServerMsg, { t: T }>;

/** Everything the layer needs from the game; keeps game.ts hooks to a handful of one-liners. */
export interface FeatureHost {
  scene: THREE.Scene;
  notice(text: string, kind?: "info" | "warn" | "good"): void;
  flash(color: string, ms?: number): void;
  flashScreen(strength: number, color: string): void;
  lampFlicker(seconds: number): void;
  shake(amount: number): void;
  playFx(kind: FxKind, pos?: Vec3): void;
  playHallu(soundId: string, offset: Vec3, pitch: number, ms: number): void;
  dissolve(pos: Vec3, kind: "graphite" | "chalk" | "spark", n: number): void;
  /** metres from the local player to a world position (999 when unknown) */
  dist(pos: Vec3 | undefined): number;
  /** reduced-flicker accessibility preference */
  calm(): boolean;
  /** a one-time lesson, shown once per device */
  hint(id: string, text: string): void;
}

// ───────── den lookup (fx den_tell carries only the den position; den_open carries the id) ─────────
let dens: readonly Pick<Den, "id" | "cx" | "cy">[] = [];
/** Wiring may pass the exact list given to `entities.buildDens` (e.g. computeDens(level, midrunCells)) so ids always match the props. */
export function setDenList(list: readonly Pick<Den, "id" | "cx" | "cy">[]): void { dens = list; }
/** Id of the den nearest `pos` (within 1.8 m), or -1. Allocation free. */
export function denIdAt(pos: Vec3): number {
  let best = -1, bd = 1.8 * 1.8;
  for (let i = 0; i < dens.length; i++) {
    const d = dens[i]!, dx = (d.cx + 0.5) * CELL_SIZE - pos[0], dz = (d.cy + 0.5) * CELL_SIZE - pos[2], q = dx * dx + dz * dz;
    if (q < bd) { bd = q; best = d.id; }
  }
  return best;
}

const STATUS: Record<StatusTag, { label: string; cls: string }> = {
  gas: { label: "TOXIC GAS - MOVE", cls: "bad" }, masked: { label: "FILTERED", cls: "good" }, flooded: { label: "WADING", cls: "info" },
  lamp: { label: "LAMP OVERCHARGED", cls: "warm" }, warded: { label: "WARDED", cls: "good" }, blackout: { label: "BLACKOUT", cls: "bad" }, smoke: { label: "SMOKE COVER", cls: "info" },
};

const CSS = `
.fl-strip{position:fixed;top:calc(env(safe-area-inset-top,0px) + 54px);left:50%;transform:translateX(-50%);z-index:22;display:flex;flex-wrap:wrap;gap:6px;justify-content:center;max-width:92vw;pointer-events:none;font:700 11px/1 monospace;letter-spacing:.08em}
.fl-chip{padding:4px 8px;background:rgba(10,9,7,.78);border:2px solid #3a362c;color:#d8d0b8;text-transform:uppercase;box-shadow:0 0 0 2px #000}
.fl-chip.bad{border-color:#b3402e;color:#ffb8a8;animation:fl-pulse .8s steps(2) infinite}.fl-chip.good{border-color:#4f8a5a;color:#bfe8c8}.fl-chip.info{border-color:#4a6a86;color:#bcd8ee}.fl-chip.warm{border-color:#b8902c;color:#ffe49a}.fl-chip.quest{border-color:#c0a040;color:#ffe08a}
@keyframes fl-pulse{50%{opacity:.55}}
.fl-dark{position:fixed;inset:0;z-index:14;background:#000;opacity:0;pointer-events:none}
.fl-storm{position:fixed;inset:0;z-index:13;opacity:0;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 35%,rgba(110,50,150,.55) 100%);mix-blend-mode:screen}
.fl-surge{position:fixed;inset:0;z-index:13;opacity:0;pointer-events:none;background:rgba(255,226,170,.55)}
`;

export class FeatureLayer {
  private vis: FeatureVisuals | null = null;
  private readonly strip = document.createElement("div");
  private readonly dark = document.createElement("div");
  private readonly storm = document.createElement("div");
  private readonly surge = document.createElement("div");
  private static styled = false;
  private blackoutUntil = 0; private blackoutStart = 0;
  private stormUntil = 0;
  private flickerUntil = 0;
  private fstate: Msg<"floor_state"> | null = null;
  private status: StatusTag[] = [];
  private lastKey = "";
  private scan = 0;
  private active = false;

  constructor(private readonly host: FeatureHost, root: HTMLElement) {
    if (!FeatureLayer.styled) { FeatureLayer.styled = true; const st = document.createElement("style"); st.textContent = CSS; document.head.append(st); }
    this.strip.className = "fl-strip"; this.dark.className = "fl-dark"; this.storm.className = "fl-storm"; this.surge.className = "fl-surge";
    root.append(this.dark, this.storm, this.surge, this.strip);
  }

  /** New floor: rebuild decor, forget the previous floor's state. */
  onFloor(level: Level, biome: string, scanLevel: number) {
    this.clear();
    this.active = true;
    this.vis = new FeatureVisuals(level, biome);
    this.host.scene.add(this.vis.group);
    this.scan = scanLevel;
    dens = computeDens(level, midrunCells(level)); // default; wiring may override with setDenList when midrun cells are excluded
    this.fstate = null; this.lastKey = ""; this.render();
  }

  /** Leave the run (or swap floors): dispose visuals and overlays. */
  clear() {
    this.vis?.dispose(); this.vis = null; dens = [];
    this.blackoutUntil = this.stormUntil = this.flickerUntil = 0;
    this.dark.style.opacity = this.storm.style.opacity = this.surge.style.opacity = "0";
    this.status = []; this.fstate = null; this.active = false; this.strip.textContent = ""; this.lastKey = "";
  }

  get floorState() { return this.fstate; }
  setScanLevel(n: number) { this.scan = n; }

  // ───────── messages ─────────
  onMsg(m: ServerMsg) {
    switch (m.t) {
      case "floor_state": this.fstate = m; this.render(); break;
      case "event": this.onEvent(m); break;
      case "achievement": {
        const def = ACHIEVEMENTS.find((a) => a.id === m.id);
        this.host.notice(`Achievement: ${m.name}`, "good");
        if (def?.description) this.host.notice(def.description, "info");
        this.host.flash("#ffe08a", 260);
        break;
      }
      case "bestiary": {
        const d = bestiaryDef(m.id);
        if (!d) break;
        if (m.how === "seen" && journal.unsighted.has(m.id)) break; // the first-sight card says it (fx/firstSight)
        this.host.notice(m.how === "seen" ? `Bestiary: ${d.name} discovered` : `Bestiary: ${d.name} slain`, "good");
        if (m.how === "seen") this.host.notice(d.tip, "info");
        break;
      }
      default: break;
    }
  }

  private onEvent(m: Msg<"event">) {
    const now = performance.now(), h = this.host;
    switch (m.kind) {
      case "blackout":
        if (m.ms > 0) { this.blackoutStart = now; this.blackoutUntil = now + m.ms; h.notice(m.text, "warn"); h.playHallu("static", [0, 1, -1], 0.5, 1400); h.lampFlicker(1.2); h.shake(0.4); }
        else { this.blackoutUntil = 0; h.notice(m.text, "info"); }
        break;
      case "whisper_storm":
        if (m.ms > 0) { this.stormUntil = now + m.ms; h.notice(m.text, "warn"); } else { this.stormUntil = 0; h.notice(m.text, "info"); }
        break;
      case "power_flicker":
        if (m.ms > 0) { this.flickerUntil = now + m.ms; h.notice(m.text, "warn"); h.lampFlicker(m.ms / 1000); h.playFx("banked"); h.shake(0.5); }
        else { this.flickerUntil = 0; h.notice(m.text, "good"); }
        break;
      case "mini_boss": h.notice(m.text, "warn"); h.shake(0.6); h.flashScreen(0.3, "#601008"); h.playHallu("breath", [0, 1.2, -2], 0.55, 1600); break;
      case "ambush": h.notice(m.text, "warn"); h.shake(0.8); h.playFx("break_barricade", m.pos); break;
      default: break;
    }
  }

  /** feat:* fx. Returns true when consumed (the game's generic fx switch is skipped). */
  onFx(m: Msg<"fx">): boolean {
    if (!m.text?.startsWith("feat:")) return false;
    const h = this.host, pos = m.pos, d = h.dist(pos), near = Math.max(0, 1 - d / 22);
    switch (m.text.slice(5)) {
      case "tremor": h.shake(0.35 * near + 0.1); if (pos && d < 16) h.dissolve(pos, "graphite", 16); h.playFx("break_barricade", pos); break;
      case "cave_in": h.shake(1.0 * near); if (pos) h.dissolve(pos, "graphite", 64); h.playFx("dust_pop", pos); if (d < 6) { h.flash("#b5ad98", 450); h.flashScreen(0.5, "#6a6456"); } break;
      case "unlock": case "fuse": h.playFx("banked", pos); if (pos) h.dissolve(pos, "spark", 22); if (d < 6) h.flash("#ffe08a", 260); break;
      case "ore_break": if (pos) h.dissolve(pos, "spark", 36); h.playFx("shatter", pos); break;
      case "secret": h.shake(0.5 * near + 0.1); h.playFx("break_barricade", pos); break;
      case "rubble": if (pos) h.dissolve(pos, "graphite", 36); h.playFx("break_barricade", pos); break;
      case "timber": if (pos) h.dissolve(pos, "graphite", 14); h.playFx("hit", pos); h.shake(0.15 * near); break;
      case "blast": if (pos) h.dissolve(pos, "spark", 70); h.flash("#ffb060", 200); h.shake(0.6 * Math.max(near, 0.3)); break;
      case "smoke": if (pos) h.dissolve(pos, "graphite", 40); h.playFx("flare_burst", pos); break;
      case "ward": if (pos) h.dissolve(pos, "chalk", 44); h.playFx("revive", pos); if (d < 6) h.flash("#e8f0ff", 260); break;
      case "decoy": h.playFx("pickup", pos); break;
      case "slam": h.shake(0.8 * Math.max(near, 0.3)); h.playFx("break_barricade", pos); break;
      case "surge": h.lampFlicker(1.2); h.flash("#ffe2aa", 300); break;
      case "battery": h.playFx("pickup"); h.flash("#fff2c0", 240); break;
      case "altar": case "arc": break; // nothing to add here, and the generic flash sound is not wanted
      default: return false; // not a world effect (e.g. charge_broken, nail_jam): let the fx registry have it
    }
    return true;
  }

  // ───────── per frame ─────────
  sync(items: readonly ItemView[], dt: number, cam: THREE.Vector3) {
    this.vis?.sync(items, dt, cam, this.scan);
    if (items.some((i) => i.scan)) this.host.hint("scanner", "A SCAN diamond is your Ore Scanner: an ore vein behind that rock.");
  }

  update(self: { status?: StatusTag[] } | null) {
    const now = performance.now(), calm = this.host.calm();
    // blackout: fast fade-in, flickering hold, slow fade-out
    let dark = 0;
    if (this.blackoutUntil > now) {
      const t = now - this.blackoutStart, left = this.blackoutUntil - now;
      dark = Math.min(1, t / 350) * Math.min(1, left / 1200) * 0.94;
      if (!calm && t > 600 && left > 1500) dark *= 0.88 + 0.12 * Math.sin(now * 0.05) * Math.sin(now * 0.017);
    }
    // power surge: stuttering light
    let surge = 0;
    if (this.flickerUntil > now && !calm) surge = Math.sin(now * 0.04) * Math.sin(now * 0.013) > 0.55 ? 0.35 : 0;
    if (this.flickerUntil > now) dark = Math.max(dark, !calm && Math.sin(now * 0.021) * Math.sin(now * 0.0073) < -0.5 ? 0.82 : 0);
    this.dark.style.opacity = dark.toFixed(3);
    this.surge.style.opacity = surge.toFixed(3);
    this.storm.style.opacity = this.stormUntil > now ? (0.35 + 0.25 * Math.sin(now * 0.004)).toFixed(3) : "0";
    const st = self?.status ?? [];
    const key = st.join(",");
    if (key !== this.lastKey) { this.status = st; this.lastKey = key; this.render(); }
  }

  private render() {
    if (!this.active) { this.strip.textContent = ""; return; }
    const chips: Array<[string, string]> = [];
    for (const s of this.status) chips.push([STATUS[s].label, STATUS[s].cls]);
    const f = this.fstate;
    if (f) {
      for (const k of f.keys) chips.push([`${k} key`, "quest"]);
      if (f.breaker) chips.push([f.powered ? "BREAKER RESTORED" : `FUSES ${f.fuses} HELD - INSERT AT PANEL (${f.fusesNeeded} NEEDED)`, f.powered ? "good" : "quest"]);
    }
    this.strip.textContent = "";
    for (const [t, c] of chips) { const el = document.createElement("span"); el.className = `fl-chip ${c}`; el.textContent = t; this.strip.append(el); }
  }

  /** Items the layer draws; everything else belongs to the regular entity renderer. */
  static owns(kind: string): boolean { return FEATURE_KINDS.has(kind); }

  dispose() { this.clear(); this.dark.remove(); this.storm.remove(); this.surge.remove(); this.strip.remove(); }
}
