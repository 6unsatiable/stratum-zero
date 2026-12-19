import assert from "node:assert/strict";
import { register } from "node:module";
import * as THREE from "three";

// Ignore Vite CSS imports when running client UI modules under Node tsx.
register("data:text/javascript," + encodeURIComponent(
  "export async function load(u,c,n){return u.endsWith('.css')?{format:'module',shortCircuit:true,source:''}:n(u,c);}"
));

class FakeEl {
  tagName: string; id = ""; className = ""; textContent = "";
  style: Record<string, any> = {};
  children: FakeEl[] = []; parent: FakeEl | null = null;
  attrs: Record<string, string> = {};
  classList = {
    add: (...cs: string[]) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.add(c)); this.className = [...s].join(" "); },
    remove: (...cs: string[]) => { const s = new Set(this.className.split(/\s+/).filter(Boolean)); cs.forEach((c) => s.delete(c)); this.className = [...s].join(" "); },
    toggle: (c: string, v?: boolean) => { const has = this.classList.contains(c); const on = v === undefined ? !has : !!v; if (on) this.classList.add(c); else this.classList.remove(c); return on; },
    contains: (c: string) => this.className.split(/\s+/).includes(c),
  };
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  append(...kids: Array<FakeEl | string>) { for (const k of kids) { if (typeof k === "string") this.textContent += k; else { k.parent = this; this.children.push(k); } } }
  remove() { if (this.parent) { this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; } }
  removeChild(c: FakeEl) { this.children = this.children.filter((x) => x !== c); c.parent = null; return c; }
  get firstChild() { return this.children[0] ?? null; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; if (k === "id") this.id = v; if (k === "class") this.className = v; }
  addEventListener() {}
  querySelector(sel: string): FakeEl | null {
    for (const c of this.children) {
      if (sel.startsWith("#") && c.id === sel.slice(1)) return c;
      if (sel.startsWith(".") && c.classList.contains(sel.slice(1))) return c;
      const d = c.querySelector(sel); if (d) return d;
    }
    return null;
  }
  getContext() {
    const noop = () => {};
    return {
      clearRect: noop, fillRect: noop, strokeRect: noop, beginPath: noop, closePath: noop, arc: noop, ellipse: noop,
      moveTo: noop, lineTo: noop, quadraticCurveTo: noop, fill: noop, stroke: noop, drawImage: noop,
      save: noop, restore: noop, clip: noop, translate: noop, rotate: noop,
      createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: noop,
      createRadialGradient: () => ({ addColorStop: noop }),
      fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "", lineJoin: "", globalAlpha: 1,
    };
  }
}

const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
(globalThis as any).location = { search: "" };
(globalThis as any).window = { matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} };
(globalThis as any).matchMedia = (globalThis as any).window.matchMedia;
(globalThis as any).requestAnimationFrame = () => 1;
(globalThis as any).cancelAnimationFrame = () => {};
(globalThis as any).document = { body: new FakeEl("body"), head: new FakeEl("head"), createElement: (t: string) => new FakeEl(t), createTextNode: (s: string) => s, getElementById: () => null };

// 1) B22: HubScene.project clamps name plates inside stage rect (never overlaps bottom tab bar at 390px)
const { HubScene } = await import("../src/game/hubScene");
const hs = new HubScene();
const cam = new THREE.PerspectiveCamera(50, 390 / 844, 0.1, 50);
cam.position.set(0, 1.4, 3.6); cam.lookAt(0, 0.9, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
hs.setStageRect({ x: 0, y: 50, w: 390, h: 240 }); // bottom of stage = y 290 (CHARACTER tab sits at y 290+)
const pt = hs.project(0, 1, cam, 390, 844);
assert.ok(pt !== null, "avatar projects to screen");
assert.ok(pt![1] <= 290 - 28, `name plate clamped above stage bottom (${pt![1]} <= 262)`);
assert.ok(pt![0] >= 36 && pt![0] <= 354, `name plate clamped horizontally (${pt![0]})`);
hs.dispose();

// 2) B22: Rank track renders all unlock milestones through rank 60
const { buildRankTrack } = await import("../src/ui/hubPanels");
const track = buildRankTrack(5) as unknown as FakeEl;
const closeBtn = track.querySelector("#rank-track-close");
assert.ok(closeBtn !== null, "rank track has close button");
const list = track.querySelector(".rt-list")!;
assert.ok(list.children.length >= 10, `rank track lists milestones/unlocks (${list.children.length})`);
assert.ok(list.children.some((r) => r.attrs["data-rank"] === "60"), "rank 60 milestone present");
assert.ok(list.children.some((r) => r.attrs["data-rank"] === "5" && r.classList.contains("now")), "current rank highlighted");

// 3) B24: Recap shows killer + tip + DESCEND AGAIN + collapsible breakdown
const { RecapPanel } = await import("../src/ui/recap");
const recap = new RecapPanel();
recap.show({
  kind: "wipe", floor: 2, earned: 40, banked: 40, carried: 120, stash: 200,
  summary: { durationMs: 49_000, lootCount: 3, lowestLucidity: 62, downs: 1, collapsed: false, killedBy: { id: "static_husk", label: "Static Husk", kind: "enemy" }, lucidityLoss: [], lostItems: [], players: [] } as any,
}, true);
const root = recap.el as unknown as FakeEl;
assert.equal(root.querySelector("#back-lobby")?.textContent, "DESCEND AGAIN", "primary button says DESCEND AGAIN");
assert.ok((root.querySelector(".recap-tip")?.textContent.length ?? 0) > 10, "recap includes actionable survival tip");
assert.ok(root.querySelector(".recap-details") !== null, "detailed stats tucked into collapsible breakdown");

console.log("rankRecap tests ok (hub plate clamp, 60-rank track, DESCEND AGAIN recap)");
