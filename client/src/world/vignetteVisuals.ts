/**
 * SOUL_PLAN S13: Lightweight, non-solid visual renderer for biome landmarks and scene vignettes.
 * Uses zero extra lights (emissive/basic materials only for mobile budget) and disposes cleanly on floor swap.
 * Ready to be called from featureVisuals.ts / game.ts once server/feature placement hook is wired.
 */
import * as THREE from "three";
import type { BiomeLandmark, SceneVignette } from "@stratum/shared";

export interface PlacedVignette {
  def: BiomeLandmark | SceneVignette;
  kind: "landmark" | "vignette";
  x: number;
  z: number;
  yaw?: number;
}

export class VignetteVisuals {
  readonly group = new THREE.Group();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly placed: Array<{ item: PlacedVignette; obj: THREE.Group; seen: boolean }> = [];

  constructor(scene: THREE.Scene) {
    this.group.name = "vignettes";
    scene.add(this.group);
  }

  /** Build all non-solid landmark & vignette props for the current floor. */
  load(items: readonly PlacedVignette[]) {
    this.clear();
    const baseGeo = new THREE.BoxGeometry(0.9, 0.24, 0.9);
    const lmGeo = new THREE.CylinderGeometry(0.55, 0.72, 2.3, 6);
    const markerGeo = new THREE.BoxGeometry(0.28, 0.42, 0.28);
    this.geos.push(baseGeo, lmGeo, markerGeo);

    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const root = new THREE.Group();
      root.position.set(item.x, 0, item.z);
      if (item.yaw) root.rotation.y = item.yaw;

      const mat = new THREE.MeshLambertMaterial({
        color: "#2b2620",
        emissive: item.def.accentHex,
        emissiveIntensity: item.kind === "landmark" ? 0.35 : 0.24,
      });
      this.mats.push(mat);

      if (item.kind === "landmark") {
        const plinth = new THREE.Mesh(baseGeo, mat);
        plinth.position.y = 0.12;
        const spire = new THREE.Mesh(lmGeo, mat);
        spire.position.y = 1.3;
        root.add(plinth, spire);
      } else {
        const plinth = new THREE.Mesh(baseGeo, mat);
        plinth.position.y = 0.12;
        const prop = new THREE.Mesh(markerGeo, mat);
        prop.position.y = 0.45;
        root.add(plinth, prop);
      }

      this.group.add(root);
      this.placed.push({ item, obj: root, seen: false });
    }
  }

  /**
   * Check if the player walked within `radius` (default 3.2 m) of an unseen vignette/landmark.
   * Returns the triggered definition once so the caller can show a grounded line and/or play its subtle cue.
   */
  pollNearby(px: number, pz: number, scarePref: 0 | 1 | 2, radius = 3.2): (BiomeLandmark | SceneVignette) & { muteAudio?: boolean } | null {
    const r2 = radius * radius;
    for (let i = 0; i < this.placed.length; i++) {
      const p = this.placed[i]!;
      if (p.seen) continue;
      const dx = px - p.item.x, dz = pz - p.item.z;
      if (dx * dx + dz * dz > r2) continue;
      p.seen = true;
      const v = p.item.def as SceneVignette;
      const muteAudio = !!(v.scareSensitive && scarePref === 2);
      return { ...p.item.def, muteAudio };
    }
    return null;
  }

  clear() {
    for (const p of this.placed) p.obj.removeFromParent();
    this.placed.length = 0;
    for (const m of this.mats) m.dispose();
    this.mats.length = 0;
    for (const g of this.geos) g.dispose();
    this.geos.length = 0;
  }

  dispose() {
    this.clear();
    this.group.removeFromParent();
  }
}
