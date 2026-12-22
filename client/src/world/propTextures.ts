// Rock, wood and metal for the small set pieces (event rooms, boss rigs): painted once per session and shared, so swapping floors
// never uploads them again. The material matches featureVisuals' own, so it adds no shader program.
import * as THREE from "three";
import { capPropLight } from "../fx/closeLight";
import { TextureSet, type TexKind } from "./textures";

let set: TextureSet | null = null;
export function propMaterial(color: number, kind: TexKind, glow = 0.05): THREE.MeshLambertMaterial {
  set ??= new TextureSet(7);
  return capPropLight(new THREE.MeshLambertMaterial({ color, map: set.get(kind), emissive: new THREE.Color(color).multiplyScalar(glow) }));
}
