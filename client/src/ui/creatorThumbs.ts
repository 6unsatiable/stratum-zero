import * as THREE from "three";
import type { CharacterConfig } from "@stratum/shared";
import { Avatar } from "../world/characterMesh";

/**
 * Item thumbnails for the creator grid: the REAL avatar renders (one shared offscreen WebGL context, unlit-ish, no PS1 snap)
 * cropped around the body region the item lives on. Queued + chunked per frame so tab switches never hitch; cached by the
 * subset of the loadout that is visible in that crop, so recolouring one thing only refreshes the tiles it affects.
 */
export type ThumbView = "full" | "head" | "face" | "torso" | "hands" | "hips" | "legs" | "feet" | "back";
const VIEWS: Record<ThumbView, { y: number; h: number; yaw: number }> = {
  full: { y: 0.98, h: 2.15, yaw: 0.35 }, head: { y: 1.82, h: 0.78, yaw: 0.5 }, face: { y: 1.83, h: 0.52, yaw: 0.28 },
  torso: { y: 1.38, h: 1.3, yaw: 0.35 }, hands: { y: 0.9, h: 0.7, yaw: 0.7 }, hips: { y: 0.95, h: 0.6, yaw: 0.3 },
  legs: { y: 0.55, h: 1.15, yaw: 0.35 }, feet: { y: 0.22, h: 0.62, yaw: 0.7 }, back: { y: 1.3, h: 1.35, yaw: Math.PI + 0.35 },
};
const IGNORE: Record<ThumbView, string[]> = {
  full: ["trait"], head: ["pn", "pc", "bt", "bk", "gloveStyle", "charm", "sh", "pa", "tp", "tc", "trait", "ht", "wd", "bodyBuild"],
  face: ["pn", "pc", "bt", "bk", "gloveStyle", "charm", "sh", "pa", "tp", "tc", "trait", "ht", "wd", "bodyBuild", "outerwear", "coatColor", "nk", "lampTint", "lp"],
  torso: ["pn", "pc", "bt", "bk", "charm", "trait", "ht", "wd", "lampTint", "lp", "hairStyle", "hc", "ey", "sc", "tt", "bd", "mk", "headStyle"],
  hands: ["pn", "pc", "bt", "bk", "charm", "trait", "ht", "wd", "lampTint", "lp", "hairStyle", "hc", "ey", "sc", "tt", "bd", "mk", "headStyle", "helmet", "sh", "pa", "nk"],
  hips: ["bt", "bk", "trait", "ht", "wd", "lampTint", "lp", "hairStyle", "hc", "ey", "sc", "tt", "bd", "mk", "headStyle", "helmet", "sh", "pa", "nk", "gloveStyle"],
  legs: ["bk", "trait", "ht", "wd", "lampTint", "lp", "hairStyle", "hc", "ey", "sc", "tt", "bd", "mk", "headStyle", "helmet", "sh", "pa", "nk", "gloveStyle", "charm", "tp"],
  feet: ["bk", "trait", "ht", "wd", "lampTint", "lp", "hairStyle", "hc", "ey", "sc", "tt", "bd", "mk", "headStyle", "helmet", "sh", "pa", "nk", "gloveStyle", "charm", "tp", "tc", "outerwear", "coatColor"],
  back: ["trait", "ht", "wd", "lampTint", "lp", "ey", "sc", "tt", "bd", "mk", "headStyle", "gloveStyle", "charm", "pn", "pc", "bt"],
};

interface Job { key: string; cfg: CharacterConfig; view: ThumbView; px: number; cb: (url: string) => void }

export class Thumbs {
  private r: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(20, 1, 0.1, 30);
  private cache = new Map<string, string>();
  private queue: Job[] = [];
  private raf = 0;
  private failed = false;
  constructor() {
    this.scene.add(new THREE.AmbientLight(0xfff4e0, 1.25));
    const d = new THREE.DirectionalLight(0xfff0d0, 2.3); d.position.set(2, 3.5, 4); this.scene.add(d);
    const rim = new THREE.DirectionalLight(0x8fb0d0, 1.0); rim.position.set(-3, 2, -3); this.scene.add(rim);
  }

  static keyOf(cfg: CharacterConfig, view: ThumbView) {
    const o: Record<string, unknown> = { ...cfg }; for (const k of IGNORE[view]) delete o[k];
    return view + JSON.stringify(o);
  }
  cached(cfg: CharacterConfig, view: ThumbView): string | undefined { return this.cache.get(Thumbs.keyOf(cfg, view)); }

  /** Calls `cb` with a data-URL (immediately if cached). Newest requests render first so the visible tab wins. */
  request(cfg: CharacterConfig, view: ThumbView, px: number, cb: (url: string) => void) {
    const key = Thumbs.keyOf(cfg, view);
    const hit = this.cache.get(key); if (hit) { cb(hit); return; }
    if (this.failed) return;
    this.queue.push({ key, cfg, view, px, cb });
    if (!this.raf) this.raf = requestAnimationFrame(() => this.pump());
  }
  /** drop queued work (tab changed) */
  cancel() { this.queue = []; }

  private ensure(px: number) {
    if (!this.r) {
      try {
        this.r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, powerPreference: "low-power" });
        this.r.setClearColor(0x000000, 0);
      } catch { this.failed = true; return null; }
    }
    this.r.setPixelRatio(1); this.r.setSize(px, px, false);
    return this.r;
  }

  private pump() {
    this.raf = 0;
    for (let n = 0; n < 3 && this.queue.length; n++) {
      const j = this.queue.pop()!; // LIFO: latest tab first
      const hit = this.cache.get(j.key); if (hit) { j.cb(hit); continue; }
      const r = this.ensure(j.px); if (!r) { this.queue = []; return; }
      let av: Avatar | null = null;
      try {
        av = new Avatar(j.cfg, { beam: false, ps1: false });
        const v = VIEWS[j.view];
        av.update(0, { pos: [0, 0, 0], yaw: v.yaw + Math.PI, pitch: 0, headlamp: true, crouch: false, state: "alive" });
        this.scene.add(av.group);
        const dist = 5, fov = THREE.MathUtils.radToDeg(2 * Math.atan(v.h / 2 / dist));
        this.cam.fov = fov; this.cam.aspect = 1; this.cam.position.set(0, v.y, dist); this.cam.lookAt(0, v.y, 0); this.cam.updateProjectionMatrix();
        r.render(this.scene, this.cam);
        const url = r.domElement.toDataURL("image/png");
        this.cache.set(j.key, url); if (this.cache.size > 400) this.cache.delete(this.cache.keys().next().value as string);
        j.cb(url);
      } catch { /* a bad tile just stays blank */ }
      finally { if (av) { this.scene.remove(av.group); av.dispose(); } }
    }
    if (this.queue.length) this.raf = requestAnimationFrame(() => this.pump());
  }

  dispose() { cancelAnimationFrame(this.raf); this.queue = []; this.r?.dispose(); this.r?.forceContextLoss(); this.r = null; this.cache.clear(); }
}
export const thumbs = new Thumbs();
