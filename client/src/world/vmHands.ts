/**
 * First-person arms: a sleeve with folds and a strapped cuff, and a gloved fist whose jointed fingers wrap the grip.
 * Each material is merged into one mesh, so a whole arm costs a handful of draw calls.
 * Hand space: fist centre (0,0,-0.03), -Z = where the knuckles point, a held handle runs roughly along Y.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Vec3 } from "@stratum/shared";
import type { Kit } from "./characterMesh";

export interface ArmMats { glove: THREE.Material; pad: THREE.Material; sleeve: THREE.Material; cuff: THREE.Material; strap: THREE.Material; metal: THREE.Material }

const Y = new THREE.Vector3(0, 1, 0);
const place = (g: THREE.BufferGeometry, p: Vec3, r: Vec3 = [0, 0, 0], s: Vec3 = [1, 1, 1]) =>
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)));
/** A tapered segment from a to b. */
function limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, seg = 8): THREE.BufferGeometry {
  const d = b.clone().sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(rb, ra, len, seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
const ball = (p: THREE.Vector3, r: number) => new THREE.SphereGeometry(r, 8, 6).translate(p.x, p.y, p.z);
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** side: 1 = right hand, -1 = left hand. Returns the hand group (items hang off it). */
export function buildArm(kit: Kit, root: THREE.Group, side: number, m: ArmMats): THREE.Group {
  const arm = new THREE.Group(); root.add(arm);
  const hand = new THREE.Group(); hand.position.set(0, 0.005, 0); arm.add(hand);

  // ── forearm: elbow is down and back, following the old rig's line ──
  const at = (z: number) => v3(0, -0.012 - (z - 0.07) * 0.12, z);
  const sleeve: THREE.BufferGeometry[] = [], cuff: THREE.BufferGeometry[] = [], strap: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = [];
  const profile: Array<[number, number]> = [[0.085, 0.041], [0.13, 0.05], [0.16, 0.045], [0.215, 0.056], [0.25, 0.05], [0.34, 0.063], [0.52, 0.068], [0.98, 0.074]]; // bunched cloth; long enough that the end never shows on a wide screen
  for (let i = 0; i + 1 < profile.length; i++) sleeve.push(limb(at(profile[i]![0]), at(profile[i + 1]![0]), profile[i]![1], profile[i + 1]![1], 10));
  cuff.push(limb(at(0.04), at(0.095), 0.044, 0.048, 10));
  strap.push(limb(at(0.058), at(0.076), 0.0495, 0.0505, 10));
  metal.push(place(new RoundedBoxGeometry(0.024, 0.012, 0.024, 1, 0.003), [side * 0.012, at(0.067).y + 0.048, 0.067], [0.12, 0, -side * 0.2]));

  // the forearm leaves the wrist outward, toward its own bottom corner, so it shows as an arm instead of pointing back into the lens
  const fore = new THREE.Group(), pivot = at(0.045);
  fore.position.copy(pivot); fore.rotation.y = side * 0.5; arm.add(fore);
  const inner = new THREE.Group(); inner.position.copy(pivot).negate(); fore.add(inner);

  // ── glove ──
  const glove: THREE.BufferGeometry[] = [], pad: THREE.BufferGeometry[] = [];
  glove.push(limb(at(0.045), v3(side * 0.012, -0.004, 0.0), 0.037, 0.035, 10)); // wrist
  glove.push(place(new RoundedBoxGeometry(0.046, 0.098, 0.074, 2, 0.02), [side * 0.028, -0.004, -0.018], [0, side * 0.12, 0])); // palm
  // four fingers stacked down the grip, each three bones wrapping front to back
  const C = -0.036;
  for (let i = 0; i < 4; i++) {
    const y = 0.033 - i * 0.0245, rad = 0.0105 - (i === 3 ? 0.0018 : 0), R = 0.037 - (i === 3 ? 0.003 : 0);
    const pts = [12, 68, 132, 192].map((deg, j) => { const a = (deg * Math.PI) / 180; return v3(side * Math.cos(a) * R, y - j * 0.0022, C - Math.sin(a) * R); });
    for (let j = 0; j < 3; j++) glove.push(limb(pts[j]!, pts[j + 1]!, rad * (1 - j * 0.07), rad * (1 - (j + 1) * 0.07), 7));
    for (let j = 0; j < 4; j++) glove.push(ball(pts[j]!, rad * (j === 0 ? 1.15 : 1 - j * 0.07)));
    pad.push(place(new RoundedBoxGeometry(0.014, 0.017, 0.02, 1, 0.005), [pts[0]!.x + side * 0.008, y, pts[0]!.z - 0.002], [0, side * 0.2, 0])); // knuckle guard
  }
  // thumb over the top
  const t = [v3(side * 0.03, 0.03, 0.012), v3(side * 0.012, 0.052, -0.012), v3(side * -0.012, 0.052, -0.034), v3(side * -0.028, 0.045, -0.052)];
  for (let j = 0; j < 3; j++) glove.push(limb(t[j]!, t[j + 1]!, 0.0165 - j * 0.0028, 0.0165 - (j + 1) * 0.0028, 8));
  for (let j = 1; j < 4; j++) glove.push(ball(t[j]!, 0.0165 - j * 0.0028));
  pad.push(place(new RoundedBoxGeometry(0.012, 0.06, 0.045, 1, 0.005), [side * 0.052, -0.004, -0.012], [0, side * 0.12, 0])); // back-of-hand patch

  // darken toward the elbow so the arm recedes into the dark instead of reading as a flat slab
  const fade = (p: THREE.Vector3) => 1 - 0.55 * THREE.MathUtils.smoothstep(p.z, 0.08, 0.45);
  kit.merged(inner, m.sleeve, sleeve, fade);
  kit.merged(inner, m.cuff, cuff);
  kit.merged(inner, m.strap, strap);
  kit.merged(inner, m.metal, metal);
  kit.merged(hand, m.glove, glove);
  kit.merged(hand, m.pad, pad);
  return hand;
}
