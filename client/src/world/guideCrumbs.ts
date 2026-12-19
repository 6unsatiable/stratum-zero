import * as THREE from "three";

/** Faint floor dots along the next ~12 m of the guide route: ONE InstancedMesh (1 draw call), unlit, no new lights. */
const MAX = 10;
export class GuideCrumbs {
  readonly mesh: THREE.InstancedMesh;
  private geo = new THREE.CircleGeometry(0.16, 8);
  private mat = new THREE.MeshBasicMaterial({ color: 0xece9dd, transparent: true, opacity: 0.32, depthWrite: false });
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)); private v = new THREE.Vector3(); private sc = new THREE.Vector3(1, 1, 1);
  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, MAX);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.renderOrder = -1; this.mesh.visible = false;
    scene.add(this.mesh);
  }
  /** null / empty hides them (floor swap, arrow hidden, panel open) */
  set(pts: ReadonlyArray<[number, number]> | null) {
    const n = pts ? Math.min(MAX, pts.length) : 0;
    this.mesh.count = n; this.mesh.visible = n > 0;
    for (let i = 0; i < n; i++) { this.m4.compose(this.v.set(pts![i]![0], 0.07, pts![i]![1]), this.q, this.sc); this.mesh.setMatrixAt(i, this.m4); }
    if (n) this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.mesh.parent?.remove(this.mesh); this.geo.dispose(); this.mat.dispose(); this.mesh.dispose(); }
}
