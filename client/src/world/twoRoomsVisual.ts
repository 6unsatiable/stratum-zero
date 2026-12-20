import * as THREE from "three";
import { CELL_SIZE, CEILING_HEIGHT } from "@stratum/shared";
import type { GhostFeature } from "@stratum/shared";

/**
 * SOUL B2 client half: the per-viewer Two Rooms facade. The server sends `ghostFeatures[].facade` only to the viewer who
 * sees the false room, and drops it when a Reality Check or clasp resolves it. "collapsed_tunnel" draws a rubble choke in
 * the cell (visual only: the real cell stays walkable, so walking into it is the tell); "open_hall" draws nothing.
 * Fades in/out so a resolve reads as the dust settling. One shared geometry/material set, disposed with the floor.
 */
export type TwoRoomsEvent = "appear" | "resolve";

export class TwoRoomsVisual {
  readonly group = new THREE.Group();
  private mound: THREE.Group | null = null;
  private mats: THREE.MeshLambertMaterial[] = [];
  private geo = new THREE.BoxGeometry(1, 1, 1);
  private target = 0;
  private alpha = 0;
  private lastId = "";

  constructor(private readonly onEvent?: (e: TwoRoomsEvent, facade?: string) => void) {
    this.group.name = "two-rooms";
  }

  /** Feed each snapshot's private ghost features (undefined/empty = no facade). */
  sync(gf: readonly GhostFeature[] | undefined): void {
    const f = gf?.find((g) => g.facade);
    if (!f) {
      if (this.target > 0) { this.target = 0; this.onEvent?.("resolve"); }
      return;
    }
    if (f.id !== this.lastId) {
      this.lastId = f.id;
      this.build(f.pos ?? [0, 0, 0]);
    }
    if (f.facade === "collapsed_tunnel") {
      if (this.target === 0) this.onEvent?.("appear", f.facade);
      this.target = 1;
    } else if (this.target === 0 && this.alpha === 0) {
      this.onEvent?.("appear", f.facade); // open hall: cue line only
      this.target = 0.0001;
    }
  }

  private build(pos: readonly number[]): void {
    this.clear();
    const g = new THREE.Group();
    g.position.set(pos[0]! + CELL_SIZE / 2, 0, pos[2]! + CELL_SIZE / 2);
    let s = 0x2f1a;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 14; i++) {
      const m = new THREE.MeshLambertMaterial({ color: 0x4a4038 + ((rnd() * 16) | 0) * 0x010101, transparent: true, opacity: 0 });
      this.mats.push(m);
      const b = new THREE.Mesh(this.geo, m);
      const w = 0.5 + rnd() * 1.0;
      b.scale.set(w, 0.4 + rnd() * (CEILING_HEIGHT * 0.5), w);
      b.position.set((rnd() - 0.5) * CELL_SIZE * 0.8, b.scale.y / 2, (rnd() - 0.5) * CELL_SIZE * 0.8);
      b.rotation.set((rnd() - 0.5) * 0.4, rnd() * 3, (rnd() - 0.5) * 0.4);
      g.add(b);
    }
    this.mound = g;
    this.group.add(g);
  }

  update(dt: number): void {
    if (!this.mound) return;
    const d = this.target - this.alpha;
    this.alpha = Math.abs(d) < 0.01 ? this.target : this.alpha + Math.sign(d) * Math.min(Math.abs(d), dt * 0.9);
    for (const m of this.mats) m.opacity = this.alpha;
    this.mound.visible = this.alpha > 0.01;
    if (this.target === 0 && this.alpha === 0) { this.clear(); this.lastId = ""; }
  }

  get active(): boolean { return this.target > 0; }

  private clear(): void {
    if (this.mound) this.group.remove(this.mound);
    for (const m of this.mats) m.dispose();
    this.mats = []; this.mound = null; this.alpha = 0;
  }

  dispose(): void { this.clear(); this.geo.dispose(); this.target = 0; }
}
