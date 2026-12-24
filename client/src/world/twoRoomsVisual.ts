import * as THREE from "three";
import { propMaterial } from "./propTextures";
import { capPropLight } from "../fx/closeLight";
import { rockSkin } from "./surfaces";
import { CELL_SIZE, CEILING_HEIGHT } from "@stratum/shared";
import type { GhostFeature, ScarePref, Vec3 } from "@stratum/shared";

/**
 * SOUL B2 client half: the per-viewer Two Rooms facade. The server sends `ghostFeatures[].facade` only to the viewer who
 * sees the false room, and drops it when a Reality Check or clasp resolves it. "collapsed_tunnel" draws a rubble choke in
 * the cell (visual only: the real cell stays walkable, so walking into it is the tell); "open_hall" draws no geometry
 * (the tell is bumping into solid stone where the doorway looked open). Fades in/out so a resolve reads as the dust
 * settling. Respects Scares Soft (gentler translucent facade) and Off (hidden). One shared geometry/material set,
 * disposed with the floor.
 */
export type TwoRoomsEvent = "appear" | "bump" | "resolve";

const BUMP_RADIUS = CELL_SIZE * 0.48;
const BUMP_COOLDOWN_MS = 5000;

export class TwoRoomsVisual {
  readonly group = new THREE.Group();
  private mound: THREE.Group | null = null;
  private mats: THREE.MeshLambertMaterial[] = [];
  private geo = new THREE.BoxGeometry(1, 1, 1);
  private skin: THREE.CanvasTexture | null = null;
  private target = 0;
  private alpha = 0;
  private lastId = "";
  private activeFacade: "collapsed_tunnel" | "open_hall" | null = null;
  private centerPos: Vec3 | null = null;
  private lastBumpAt = -1e9;

  constructor(private readonly onEvent?: (e: TwoRoomsEvent, facade?: string, pos?: Vec3) => void) {
    this.group.name = "two-rooms";
  }

  /** Feed each snapshot's private ghost features (undefined/empty = no facade). Respects Scares Full/Soft/Off. */
  sync(gf: readonly GhostFeature[] | undefined, scare: ScarePref = 0): void {
    if (scare === 2) {
      // Scares Off: never show private facade; fade out silently if toggled mid-run
      if (this.target > 0) this.target = 0;
      this.activeFacade = null;
      return;
    }
    const f = gf?.find((g) => g.facade);
    if (!f) {
      if (this.target > 0) {
        const prevFacade = this.activeFacade ?? undefined;
        const prevPos = this.centerPos ?? undefined;
        this.target = 0;
        this.activeFacade = null;
        this.onEvent?.("resolve", prevFacade, prevPos);
      }
      return;
    }
    const pos = f.pos ?? [0, 0, 0];
    this.centerPos = [pos[0]! + CELL_SIZE / 2, 0.8, pos[2]! + CELL_SIZE / 2];
    if (f.id !== this.lastId) {
      this.lastId = f.id;
      this.lastBumpAt = -1e9;
      this.build(pos);
    }
    this.activeFacade = f.facade ?? null;
    const maxOpacity = scare === 1 ? 0.62 : 1;
    if (f.facade === "collapsed_tunnel") {
      if (this.target === 0) this.onEvent?.("appear", f.facade, this.centerPos);
      this.target = maxOpacity;
    } else if (this.target === 0 && this.alpha === 0) {
      this.onEvent?.("appear", f.facade, this.centerPos); // open hall: cue line + bump tell
      this.target = 0.0001;
    }
  }

  /** Non-harmful bump check when the local player walks into their private facade cell. */
  checkBump(px: number, pz: number, nowMs: number, scare: ScarePref = 0): boolean {
    if (scare === 2 || !this.activeFacade || !this.centerPos || this.target <= 0) return false;
    if (nowMs - this.lastBumpAt < BUMP_COOLDOWN_MS) return false;
    const d = Math.hypot(px - this.centerPos[0], pz - this.centerPos[2]);
    if (d > BUMP_RADIUS) return false;
    this.lastBumpAt = nowMs;
    this.onEvent?.("bump", this.activeFacade, this.centerPos);
    return true;
  }

  private build(pos: readonly number[]): void {
    this.clear();
    const g = new THREE.Group();
    g.position.set(pos[0]! + CELL_SIZE / 2, 0, pos[2]! + CELL_SIZE / 2);
    let s = 0x2f1a;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    this.skin ??= rockSkin();
    for (let i = 0; i < 14; i++) {
      const m = capPropLight(new THREE.MeshLambertMaterial({ color: (this.skin ? 0xb0a290 : 0x4a4038) + ((rnd() * 16) | 0) * 0x010101, map: this.skin, transparent: true, opacity: 0 }));
      this.mats.push(m);
      const b = new THREE.Mesh(this.geo, m);
      const w = 0.5 + rnd() * 1.0;
      b.scale.set(w, 0.4 + rnd() * (CEILING_HEIGHT * 0.5), w);
      b.position.set((rnd() - 0.5) * CELL_SIZE * 0.8, b.scale.y / 2, (rnd() - 0.5) * CELL_SIZE * 0.8);
      b.rotation.set((rnd() - 0.5) * 0.4, rnd() * 3, (rnd() - 0.5) * 0.4);
      g.add(b);
    }
    // Snapped mine timber cross-beam across the rubble so it reads unmistakably as a cave-in
    const beamMat = propMaterial(0xb89c7c, "timber"); // grain, or it reads as a smooth beige slab
    beamMat.transparent = true; beamMat.opacity = 0;
    this.mats.push(beamMat);
    const beam = new THREE.Mesh(this.geo, beamMat);
    beam.scale.set(CELL_SIZE * 0.86, 0.24, 0.26);
    beam.position.set(0, CEILING_HEIGHT * 0.42, 0);
    beam.rotation.set(0.12, 0.35, -0.22);
    g.add(beam);
    this.mound = g;
    this.group.add(g);
  }

  update(dt: number): void {
    if (!this.mound) return;
    const d = this.target - this.alpha;
    this.alpha = Math.abs(d) < 0.01 ? this.target : this.alpha + Math.sign(d) * Math.min(Math.abs(d), dt * 0.9);
    for (const m of this.mats) m.opacity = this.alpha;
    this.mound.visible = this.alpha > 0.01;
    if (this.target === 0 && this.alpha === 0) { this.clear(); this.lastId = ""; this.centerPos = null; }
  }

  get active(): boolean { return this.target > 0; }
  get opacity(): number { return this.alpha; }

  private clear(): void {
    if (this.mound) this.group.remove(this.mound);
    for (const m of this.mats) m.dispose();
    this.mats = []; this.mound = null; this.alpha = 0;
  }

  dispose(): void { this.clear(); this.group.removeFromParent(); this.geo.dispose(); this.skin?.dispose(); this.skin = null; this.target = 0; this.activeFacade = null; this.centerPos = null; }
}
