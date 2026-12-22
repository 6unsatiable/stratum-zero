/**
 * The once-ever moments (shared/scareMemory.ts): each happens a single time in a miner's career. Harmless, owner-only,
 * loaded on demand; the server says when (fx "once"). They make the world doubtful, never the miner.
 */
import type { CharacterConfig, OnceId } from "@stratum/shared";
import type * as THREE from "three";
import { Avatar } from "../world/characterMesh";
import { clearRunM, scareHeading, type LampScareEnv } from "./lampScare";

export interface OnceEnv extends Pick<LampScareEnv, "pose" | "yaw" | "turn" | "open" | "lamp" | "audio" | "say"> {
  scene: THREE.Scene;
  me: { name: string; character: CharacterConfig };
  floor: number;
  /** Scares: Soft (or reduced flicker): no blackouts around it */
  soft: boolean;
}

const WALK_FROM_M = 4, WALK_MS = 1.1;

export class OnceMoment {
  private t = 0;
  private step = 0;
  private readonly steps: Array<[number, () => void]>;
  private walker: { a: Avatar; x: number; z: number; yaw: number; max: number; gone: number } | null = null;
  private el: HTMLElement | null = null;
  done = false;
  /** the game draws the lobby in place of the mine while this is true */
  lobby = false;

  constructor(private readonly env: OnceEnv, id: OnceId) {
    const { lamp, audio, say, me } = env;
    const dark = (s: number) => { if (!env.soft) lamp.blackout(s, 1); };
    if (id === "double") this.steps = [
      [0, () => dark(0.8)],
      [0.7, () => { this.stand(); audio.playHallucination("footsteps", [0, 0, -4], 1, 2600); }],
      [4.2, () => { lamp.flicker(0.5); this.removeWalker(); }],
      [4.8, () => { say("That was your coat."); this.end(); }],
    ];
    else if (id === "plate") this.steps = [
      [0, () => { dark(0.6); audio.playHallucination("knock", [0, 0, -2], 0.7, 1600); }],
      [0.5, () => this.plate()],
      [4.5, () => { lamp.flicker(0.4); this.clearEl(); }],
      [5, () => this.end()],
    ];
    else if (id === "lift") this.steps = [
      [0, () => { this.doors(); audio.playHallucination("chain", [0, 1, -2], 0.8, 1400); }],
      [0.6, () => { this.lobby = true; this.el?.classList.add("open"); }],
      [3.6, () => this.el?.classList.remove("open")],
      [4.3, () => { this.lobby = false; this.clearEl(); lamp.flicker(0.4); }],
      [4.9, () => { say("You are still down here."); this.end(); }],
    ];
    else this.steps = [
      [0, () => { audio.playHallucination("static", [1, 0, 1], 1, 1200); say("RADIO: Roll call. Marl. Pask. Vane."); }],
      [2.6, () => say(`RADIO: ${me.name}. Up top. Signed off at six.`)],
      [5.4, () => { audio.playHallucination("static", [1, 0, 1], 0.7, 900); say("RADIO: ...then whose lamp is that?"); }],
      [6, () => this.end()],
    ];
  }

  /** Someone in your outfit, a few metres off, with their back to you. */
  private stand() {
    const { x, z } = this.env.pose();
    const h = scareHeading(this.env.open, x, z, this.env.yaw());
    this.env.turn(h.yaw);
    const d = Math.min(WALK_FROM_M, Math.max(1.5, h.run - 0.5));
    const a = new Avatar(this.env.me.character, { beam: false });
    const wx = x - Math.sin(h.yaw) * d, wz = z - Math.cos(h.yaw) * d;
    this.walker = { a, x: wx, z: wz, yaw: h.yaw, max: clearRunM(this.env.open, wx, wz, h.yaw), gone: 0 };
    this.env.scene.add(a.group);
  }

  private overlay(css: string, html: string): HTMLElement {
    this.clearEl();
    const el = document.createElement("div");
    el.className = "sz-once";
    el.innerHTML = `<style>${css}</style>${html}`;
    document.body.appendChild(el);
    return (this.el = el);
  }
  private plate() {
    const el = this.overlay(
      `.sz-once{position:fixed;inset:0;z-index:30;display:grid;place-items:center;pointer-events:none}
.sz-once .p{min-width:min(70vw,300px);padding:18px 28px;text-align:center;color:#241806;background:linear-gradient(160deg,#c9a45c,#7d5c24 55%,#b08c48);border:3px solid #3d2c10;box-shadow:0 0 0 2px #a98a4a,0 12px 40px #000;font-family:serif;letter-spacing:.08em}
.sz-once .p b{display:block;font-size:24px;margin:8px 0}`,
      `<div class="p"><small>IN MEMORY</small><b></b><small></small></div>`);
    el.querySelector("b")!.textContent = this.env.me.name;
    el.querySelectorAll("small")[1]!.textContent = `LOST ON FLOOR ${this.env.floor + 1}`;
  }
  private doors() {
    this.overlay(
      `.sz-once{position:fixed;inset:0;z-index:30;pointer-events:none;overflow:hidden}
.sz-once i{position:absolute;top:0;bottom:0;width:50.5%;background:repeating-linear-gradient(90deg,#1c1a17 0 18px,#2b2721 18px 22px);box-shadow:inset 0 0 60px #000;transition:transform .7s ease-in}
.sz-once i:nth-of-type(1){left:0;border-right:3px solid #6b5a2c}.sz-once i:nth-of-type(2){right:0;border-left:3px solid #6b5a2c}
.sz-once.open i:nth-of-type(1){transform:translateX(-86%)}.sz-once.open i:nth-of-type(2){transform:translateX(86%)}`,
      `<i></i><i></i>`);
  }

  private clearEl() { this.el?.remove(); this.el = null; }
  private removeWalker() { const w = this.walker; if (!w) return; this.env.scene.remove(w.a.group); w.a.dispose(); this.walker = null; }
  private end() { this.done = true; this.dispose(); }
  /** Also the way out when the floor changes, the miner goes down or a vote opens. */
  dispose() { this.lobby = false; this.clearEl(); this.removeWalker(); }

  update(dt: number) {
    this.t += dt;
    while (!this.done && this.step < this.steps.length && this.t >= this.steps[this.step]![0]) this.steps[this.step++]![1]();
    const w = this.walker;
    if (!w) return;
    w.gone = Math.min(Math.max(0, w.max - 0.5), w.gone + dt * WALK_MS);
    w.a.update(dt, { pos: [w.x - Math.sin(w.yaw) * w.gone, 0, w.z - Math.cos(w.yaw) * w.gone], yaw: w.yaw, pitch: 0, headlamp: true, crouch: false, state: "alive" });
  }
}
