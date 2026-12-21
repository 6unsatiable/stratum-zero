/**
 * Draw-call budget: anything the fog has already swallowed is not drawn. Containers opt in with `userData.fogCull = true`; their
 * children are hidden for the duration of one render and restored right after, so game logic never sees the change.
 * Things drawn without fog (enemy rigs, glows, the ore scan) are never culled, and neither are lights or point clouds.
 */
import * as THREE from "three";

/** exp(-(2.4)^2) ≈ 0.3% of the original colour is left: indistinguishable from the fog itself. */
const FOG_REACH = 2.4;
const _c = new THREE.Vector3();

function ignoresFog(root: THREE.Object3D): boolean {
  const m = (root as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (m && root.visible && (Array.isArray(m) ? m : [m]).some((x) => (x as THREE.MeshBasicMaterial).fog === false || !x.depthTest)) return true;
  return root.visible && root.children.some(ignoresFog);
}

export function fogReach(density: number): number {
  return FOG_REACH / Math.max(0.01, density);
}

/** Hides out-of-reach children of every opted-in container under `scene`; push them to `hidden` so the caller can restore them. */
export function fogCull(scene: THREE.Object3D, cam: THREE.Vector3, reach: number, hidden: THREE.Object3D[]): void {
  for (const container of scene.children) if (container.userData.fogCull) cullChildren(container, cam, reach, hidden);
}

function cullChildren(container: THREE.Object3D, cam: THREE.Vector3, reach: number, hidden: THREE.Object3D[]): void {
  for (const o of container.children) {
    if (!o.visible) continue;
    if (o.userData.fogCull) { cullChildren(o, cam, reach, hidden); continue; }
    const mesh = o as THREE.Mesh;
    let radius = 3; // a prop or figure around its own origin
    if (mesh.isMesh) {
      if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh || !mesh.frustumCulled) continue;
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      if (mesh.matrixAutoUpdate) mesh.updateMatrix();
      const s = mesh.geometry.boundingSphere!;
      _c.copy(s.center).applyMatrix4(mesh.matrix);
      radius = s.radius * mesh.matrix.getMaxScaleOnAxis();
    } else if (o.type === "Group" || o.type === "Object3D") _c.copy(o.position);
    else continue; // lights, points, sprites
    const limit = reach + radius;
    if ((_c.x - cam.x) ** 2 + (_c.z - cam.z) ** 2 <= limit * limit || ignoresFog(o)) continue;
    o.visible = false;
    hidden.push(o);
  }
}
