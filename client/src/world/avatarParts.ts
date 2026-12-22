import * as THREE from "three";
import { boot, chest, coat as shell, head as skull, limb, loft } from "./bodyShapes";
import { accentOf, hairColorOf, pantsColorOf, topColorOf, type CharacterConfig, type Vec3 } from "@stratum/shared";
import type { Kit } from "./characterMesh";

/**
 * Modular wardrobe for the low-poly Avatar. Every static primitive is queued with `kit.batch = true` and merged per
 * (parent group, material) in `kit.flush()`, so a fully dressed miner costs ~25 draw calls instead of ~90. Only animated
 * bits (eyes, lamp, swaying accessories) live in their own groups. Shared by the in-game avatars, the hub and the creator.
 */
const HEX = /^#[0-9a-fA-F]{6}$/;
export const col = (hex: string | undefined, fallback: string) => new THREE.Color(hex && HEX.test(hex) ? hex : fallback);
const shade = (c: THREE.Color, k: number) => c.clone().multiplyScalar(k);
const at = <T,>(a: readonly T[], i: number | undefined, d: T): T => a[i ?? 0] ?? d;

export interface Rig {
  kit: Kit; torso: THREE.Group; head: THREE.Group;
  armL: THREE.Group; armR: THREE.Group; legL: THREE.Group; legR: THREE.Group;
  /** width factor from bodyBuild */ b: number; withBeam: boolean;
}
export interface Sway { o: THREE.Object3D; amp: number; ph: number; axis: "x" | "z"; speed: number }
export interface DressResult {
  lampPos: Vec3; lampMat: THREE.MeshBasicMaterial; lampBase: THREE.Color; eyes: THREE.Mesh[]; sway: Sway[];
  /** right hand anchor (child of armR) for held items */ hand: THREE.Group; blink?: THREE.MeshBasicMaterial;
}

// ── shared colour logic (also used by the first-person ViewModel so sleeves/gloves match) ──
const GLOVES = ["#7a5230", "#1a1a1c", "#b9b19b", "#2a2a2c", "#d8d4c0"];
export function gloveColor(c: CharacterConfig): THREE.Color { return c.gloveStyle === 5 ? col(c.skinTone, "#c68642") : col(GLOVES[c.gloveStyle], "#7a5230"); }
const SHORT_TOPS = new Set([0, 2, 6, 7]);
/** How the forearm is dressed: sleeve colour (null = bare skin forearm). */
export function sleeveInfo(c: CharacterConfig): { sleeve: THREE.Color | null; cuff: THREE.Color } {
  const coat = col(c.coatColor, "#5a6b4a");
  const ow = c.outerwear;
  if (ow === 8 || ow === 3) {
    const shirt = c.tc ? col(c.tc, "#c9c2b0") : ow === 3 ? new THREE.Color("#2e3036") : topColorC(c);
    return SHORT_TOPS.has(c.tp ?? 0) ? { sleeve: null, cuff: shirt } : { sleeve: shirt, cuff: shade(shirt, 0.7) };
  }
  const sl = ow === 1 ? shade(coat, 0.8) : coat;
  return { sleeve: sl, cuff: shade(coat, 0.55) };
}
const topColorC = (c: CharacterConfig) => col(topColorOf(c), "#c9c2b0");

/** near-white weave, creases and pit grime, multiplied over cloth colours so a jacket is not one flat swatch */
function fabric(kit: Kit): THREE.Texture | undefined {
  if (typeof document === "undefined") return undefined; // headless tests build avatars without a canvas
  const cv = document.createElement("canvas"); cv.width = cv.height = 64;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#e6e4e0"; g.fillRect(0, 0, 64, 64);
  let s = 71; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 360; i++) { const v = 150 + r() * 105; g.fillStyle = `rgba(${v},${v - 3},${v - 7},0.35)`; g.fillRect(r() * 64, r() * 64, 1 + r() * 3, 1 + r() * 2); }
  for (let i = 0; i < 16; i++) { g.fillStyle = r() < 0.7 ? "rgba(30,24,18,0.3)" : "rgba(255,255,255,0.45)"; g.fillRect(r() * 64, r() * 64, 6 + r() * 16, 1); } // creases
  const t = new THREE.CanvasTexture(cv); t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  kit.texs.push(t);
  return t;
}

function checker(kit: Kit, base: THREE.Color): THREE.Texture {
  const cv = document.createElement("canvas"); cv.width = cv.height = 16;
  const g = cv.getContext("2d")!;
  g.fillStyle = `#${base.getHexString()}`; g.fillRect(0, 0, 16, 16);
  g.fillStyle = "rgba(0,0,0,0.38)"; for (let i = 0; i < 16; i += 8) { g.fillRect(i, 0, 4, 16); g.fillRect(0, i, 16, 4); }
  g.fillStyle = "rgba(255,255,255,0.12)"; g.fillRect(0, 4, 16, 1); g.fillRect(4, 0, 1, 16);
  const t = new THREE.CanvasTexture(cv); t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  kit.texs.push(t);
  return t;
}

/** A flat strap running from one point to another, so cords and straps always join what they hang from. */
function strap(k: Kit, parent: THREE.Object3D, a: Vec3, b: Vec3, w: number, t: number, m: THREE.Material) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length();
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  k.box(parent, w, len + t, t, m, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [e.x, e.y, e.z]);
}

const FRONT_Z = [0.13, 0.13, 0.15, 0.145, 0.14, 0.14, 0.17, 0.16, 0.13];
const BACK_Z = [0.13, 0.13, 0.15, 0.145, 0.14, 0.14, 0.17, 0.16, 0.13];
const HEAD_FZ = [0.12, 0.112, 0.11, 0.125];
const PANTS_DEFAULT = ["#2b2f3a", "#3a4a6a", "#4a5238", "#2b2f3a", "#18181a", "#2b2f3a"];

export function dressAvatar(rig: Rig, c: CharacterConfig): DressResult {
  const { kit: k, torso, head, armL, armR, legL, legR, b } = rig;
  const sway: Sway[] = [];
  const skin = col(c.skinTone, "#c68642"), coat = col(c.coatColor, "#5a6b4a"), accent = col(accentOf(c), "#c9a227");
  const weave = fabric(k);
  const mSkin = k.mat(skin), mCoat = k.mat(coat, { map: weave }), mDark = k.mat("#161616"), mBelt = k.mat("#1c1612");
  const ow = c.outerwear, tw = 0.44 * b;
  const fz = FRONT_Z[ow] ?? 0.13, bz = BACK_Z[ow] ?? 0.13;
  const topC = c.tc ? col(c.tc, "#c9c2b0") : null;
  k.batch = true;

  // ───────── legs + boots ─────────
  const coverall = ow === 0 && !c.pc; // coveralls tint the legs like the jacket unless pants are coloured explicitly
  const pStyle = c.pn ?? 0;
  const pantsC = coverall ? coat : col(c.pc ?? PANTS_DEFAULT[pStyle], pantsColorOf(c));
  const mPants = k.mat(pantsC, { map: weave }), mPantsD = k.mat(shade(pantsC, 0.7));
  const bs = c.bt ?? 0;
  const bootC = [new THREE.Color("#151210"), new THREE.Color("#d8d4c8"), new THREE.Color("#3b4a22"), new THREE.Color("#1a1612"), new THREE.Color("#c8c4b8"), new THREE.Color("#2a2622")][bs] ?? new THREE.Color("#151210");
  const mBoot = k.mat(bootC), mSole = k.mat(bs === 1 || bs === 4 ? "#6a6a62" : "#0a0908");
  for (const [leg, x] of [[legL, -0.12], [legR, 0.12]] as const) {
    leg.position.set(x * b, 0.92, 0);
    const wide = pStyle === 4 ? 0.23 : 0.17;
    if (pStyle === 3) { // shorts: thigh cloth + bare shin
      k.geo(leg, limb(0.03, -0.43, wide * b * 0.54, wide * b * 0.45), mPants);
      k.geo(leg, limb(-0.4, -0.84, 0.07 * b, 0.048 * b, 1.1, 1.14), mSkin);
    } else {
      k.geo(leg, limb(0.03, -0.42, wide * b * 0.55, wide * b * 0.42), mPants); // thigh, then a knee and a calf
      k.geo(leg, limb(-0.38, -0.82, wide * b * 0.45, pStyle === 4 ? 0.12 * b : 0.062 * b, 1.12, 1.1), mPants);
      if (pStyle === 4) k.geo(leg, shell(0.25 * b, -0.755, -0.685, 0.25), mPantsD);
    }
    if (pStyle === 2) k.box(leg, 0.04, 0.14, 0.14, mPantsD, [x < 0 ? -0.1 * b : 0.1 * b, -0.3, -0.01]);
    if (pStyle === 5) k.box(leg, 0.18 * b, 0.13, 0.05, mDark, [0, -0.55, -0.11]);
    // boots
    const bw = 0.19 * b;
    if (bs === 2) { k.geo(leg, limb(-0.36, -0.88, bw * 0.55, bw * 0.47, 1.14, 1.02), mBoot); k.geo(leg, boot(bw, 0.13, 0.31), mBoot, [0, -0.875, -0.04]); k.box(leg, bw + 0.01, 0.025, 0.31, mSole, [0, -0.945, -0.04]); k.box(leg, bw + 0.02, 0.04, 0.24, k.mat(shade(bootC, 1.4)), [0, -0.36, 0]); }
    else if (bs === 3) { k.geo(leg, limb(-0.64, -0.92, bw * 0.52, bw * 0.52, 1.2, 1), mBoot); k.geo(leg, boot(bw, 0.13, 0.32), mBoot, [0, -0.875, -0.05]); k.box(leg, bw + 0.01, 0.03, 0.31, mSole, [0, -0.945, -0.04]); for (let i = 0; i < 3; i++) k.box(leg, 0.12 * b, 0.012, 0.012, k.mat("#8a8470"), [0, -0.7 - i * 0.05, -0.125]); }
    else if (bs === 1) { k.geo(leg, boot(bw + 0.01, 0.22, 0.28), mBoot, [0, -0.83, -0.02]); k.box(leg, bw + 0.02, 0.04, 0.32, mSole, [0, -0.935, -0.04]); k.box(leg, 0.12 * b, 0.03, 0.02, k.mat("#c0392b"), [0, -0.84, -0.145]); }
    else if (bs === 4) { k.geo(leg, boot(bw, 0.11, 0.31), mBoot, [0, -0.875, -0.04]); k.box(leg, bw + 0.01, 0.03, 0.31, mSole, [0, -0.935, -0.04]); k.box(leg, 0.15 * b, 0.05, 0.1, k.mat("#c0392b"), [0, -0.85, -0.12]); }
    else { k.geo(leg, boot(bw, 0.17, 0.31), mBoot, [0, -0.855, -0.04]); k.box(leg, bw + 0.01, 0.025, 0.31, mSole, [0, -0.935, -0.04]); if (bs === 5) k.box(leg, bw + 0.01, 0.07, 0.1, k.mat("#8a8d92"), [0, -0.85, -0.17]); }
  }

  // ───────── torso / jackets ─────────
  const tpS = c.tp ?? 0;
  const shirtC = c.tc ? col(c.tc, "#c9c2b0") : ow === 3 ? new THREE.Color("#2e3036") : topC ?? new THREE.Color("#c9c2b0");
  const mShirt = k.mat(shirtC, { map: weave });
  let jacket: THREE.Material = mCoat;
  if (ow === 1) jacket = k.mat(0xffffff, { map: checker(k, coat) });
  const hasJacket = ow !== 8 && ow !== 3;
  const bodyMat = hasJacket ? jacket : mShirt;
  k.geo(torso, chest(tw, 0.01, 0.655, 0.132), bodyMat);
  k.geo(torso, shell(tw * 0.84, -0.1, 0.06, 0.235, 0.96), mPants); // seat: closes the gap over the hips
  if (!hasJacket && tpS === 5) for (let i = 0; i < 5; i++) k.box(torso, tw + 0.004, 0.035, 0.264, k.mat(accent), [0, 0.08 + i * 0.1, 0]);
  if (!hasJacket && tpS === 7) { k.box(torso, 0.2, 0.2, 0.012, k.mat(accent), [0, 0.3, -0.135]); k.box(torso, 0.12, 0.04, 0.014, mDark, [0, 0.3, -0.138]); }
  if (!hasJacket && tpS === 6) { k.box(torso, tw + 0.006, 0.05, 0.264, k.mat(accent), [0, 0.54, 0]); k.box(torso, 0.14, 0.18, 0.012, k.mat("#e8e0c8"), [0, 0.3, bz + 0.002]); k.box(torso, 0.04, 0.12, 0.014, mDark, [0.025, 0.3, bz + 0.004]); }
  if (!hasJacket && tpS === 4) { k.box(torso, 0.04, 0.2, 0.012, k.mat(shade(shirtC, 0.65)), [0, 0.5, -0.135]); for (let i = 0; i < 3; i++) k.box(torso, 0.018, 0.018, 0.014, mDark, [0, 0.56 - i * 0.06, -0.138]); }
  if (tpS === 3 || (c.tc && tpS)) k.box(torso, 0.15, 0.1, 0.16, mShirt, [0, 0.62, 0]); // turtle-neck / collar
  else if (c.tc || c.tp) k.box(torso, 0.13, 0.04, 0.15, mShirt, [0, 0.61, 0]);
  k.geo(torso, shell(tw * 0.95, -0.025, 0.07, 0.268, 1, 1), mBelt); // belt
  k.box(torso, 0.05, 0.05, 0.012, k.mat("#8a8470"), [0, 0.02, -0.146]); // buckle

  if (ow === 2) { // trench: long skirt + collar + dark front seam
    k.geo(torso, shell(tw + 0.02, -0.55, 0.0, 0.29, 1.14), mCoat);
    k.geo(torso, shell(tw + 0.06, 0.55, 0.65, 0.29, 0.96, 0.72), k.mat(shade(coat, 0.6)));
    k.box(torso, 0.04, 0.55, 0.012, k.mat("#111"), [0, 0.25, -0.146]);
  } else if (ow === 3) { // canvas vest
    k.geo(torso, shell(tw + 0.03, 0.04, 0.58, 0.285), mCoat);
    k.box(torso, 0.06, 0.58, 0.29, mDark, [-tw / 3, 0.3, 0]); k.box(torso, 0.06, 0.58, 0.29, mDark, [tw / 3, 0.3, 0]);
    k.box(torso, 0.1, 0.1, 0.06, k.mat("#2b2418"), [tw / 4, 0.15, -0.16]);
  } else if (ow === 0 && !c.pa) { k.box(torso, 0.1, 0.12, 0.05, k.mat("#c9a227"), [-0.1, 0.45, -0.14]); }
  else if (ow === 4) { // hoodie: pocket, hood bundle, drawstrings
    k.box(torso, tw - 0.08, 0.14, 0.04, k.mat(shade(coat, 0.85)), [0, 0.14, -0.145]);
    k.box(torso, 0.24, 0.12, 0.1, mCoat, [0, 0.62, 0.13]); k.box(torso, 0.3, 0.06, 0.16, mCoat, [0, 0.62, 0.02]);
    k.box(torso, 0.014, 0.16, 0.014, k.mat("#d8d4c0"), [-0.05, 0.5, -0.14]); k.box(torso, 0.014, 0.16, 0.014, k.mat("#d8d4c0"), [0.05, 0.5, -0.14]);
    k.box(torso, tw + 0.02, 0.05, 0.28, k.mat(shade(coat, 0.7)), [0, 0.04, 0]);
  } else if (ow === 5) { // bomber: ribbed hem + collar + zip
    k.box(torso, tw + 0.03, 0.07, 0.29, k.mat(shade(coat, 0.65)), [0, 0.0, 0]);
    k.box(torso, tw + 0.03, 0.09, 0.29, k.mat(shade(coat, 0.65)), [0, 0.6, 0]);
    k.box(torso, 0.016, 0.5, 0.01, mDark, [0, 0.3, -0.136]);
    
  } else if (ow === 6) { // puffer: stacked quilted slabs
    for (let i = 0; i < 4; i++) { const w = tw + 0.09 - (i % 2) * 0.02, y = 0.005 + i * 0.15; k.geo(torso, loft([[y, w * 0.42, 0.13], [y + 0.03, w * 0.5, 0.166], [y + 0.12, w * 0.5, 0.166], [y + 0.155, w * 0.42, 0.13]], 3.4, 18), mCoat); }
    k.box(torso, tw + 0.1, 0.08, 0.34, k.mat(shade(coat, 0.7)), [0, 0.62, 0]);
  } else if (ow === 7) { // slicker: long, shiny, hood bundle
    k.geo(torso, shell(tw + 0.07, -0.335, 0.615, 0.32, 1.1), mCoat);
    k.box(torso, tw + 0.08, 0.1, 0.34, k.mat(shade(coat, 0.75)), [0, 0.62, 0]);
    k.box(torso, 0.28, 0.14, 0.14, mCoat, [0, 0.6, 0.18]); k.box(torso, 0.02, 0.8, 0.006, mDark, [0, 0.14, -0.168]);
    for (let i = 0; i < 3; i++) k.box(torso, 0.02, 0.02, 0.01, k.mat("#8a8470"), [0, 0.5 - i * 0.2, -0.17]);
  }

  // ───────── kit every miner wears ─────────
  const mHiVis = k.mat("#c8cdb8", { emissive: 0.3 }), mStrap = k.mat("#2a2219", { map: weave }), mBrass = k.mat("#8a7440", { emissive: 0.1 });
  const front = ow === 6 ? -0.172 : ow === 7 ? -0.165 : ow === 2 || ow === 3 ? -0.147 : -0.138;
  if (ow === 0 || ow === 5) { // coverall / bomber: reflective band, flapped chest pockets, zip
    k.geo(torso, shell(tw * 1.015, 0.17, 0.205, 0.272, 1, 1), mHiVis);
    for (const x of [-tw * 0.24, tw * 0.24]) {
      if (!(ow === 0 && !c.pa && x < 0)) k.box(torso, 0.105, 0.085, 0.016, mCoat, [x, 0.39, front + 0.004]);
      k.box(torso, 0.115, 0.028, 0.022, k.mat(shade(coat, 0.7)), [x, 0.445, front + 0.002]);
      k.box(torso, 0.016, 0.016, 0.01, mBrass, [x, 0.438, front - 0.01]);
    }
    k.box(torso, 0.012, 0.5, 0.008, mDark, [0, 0.34, front + 0.002]);
  }
  if (ow !== 6) for (const x of [-tw * 0.33, tw * 0.33]) { // lamp-battery harness: straps over both shoulders
    k.box(torso, 0.038, 0.55, 0.014, mStrap, [x, 0.32, front + 0.002]);
    k.box(torso, 0.038, 0.55, 0.014, mStrap, [x, 0.32, -front - 0.002]);
    k.box(torso, 0.038, 0.016, -front * 2, mStrap, [x, 0.598, 0]);
    k.box(torso, 0.05, 0.035, 0.012, mBrass, [x, 0.46, front - 0.008]);
  }
  k.box(torso, 0.15, 0.14, 0.07, mStrap, [tw * 0.18, 0.02, 0.165]); // battery pack on the belt
  k.cyl(torso, 0.011, 0.011, 0.6, 5, mDark, [tw * 0.1, 0.36, 0.152], [0, 0, 0.14]); // its cable, up to the helmet
  k.box(torso, 0.09, 0.11, 0.06, mStrap, [-tw * 0.44, -0.02, -0.11], [0, 0.45, 0]); // hip pouch
  if (pStyle !== 3) for (const leg of [legL, legR]) {
    k.geo(leg, boot(0.115 * b, 0.13, 0.05), mStrap, [0, -0.43, -0.085 * b]); // knee pad
    if (coverall) k.geo(leg, shell(0.142 * b, -0.715, -0.68, 0.152 * b, 1, 1), mHiVis);
  }
  k.geo(torso, shell(0.175, 0.62, 0.7, 0.175, 1.14, 0.92), hasJacket ? bodyMat : mShirt); // collar standing round the neck

  // ───────── arms (sleeves, cuffs, gloves) ─────────
  const sl = sleeveInfo(c);
  const mSleeve = sl.sleeve ? k.mat(sl.sleeve, { map: weave }) : mSkin, mCuff = k.mat(sl.cuff, { map: weave });
  const puff = ow === 6, tank = !hasJacket && tpS === 2;
  const gc = gloveColor(c), mGlove = k.mat(gc);
  const gs = c.gloveStyle;
  let handR: THREE.Group | null = null;
  for (const [arm, side] of [[armL, -1], [armR, 1]] as const) {
    arm.position.set(side * (tw / 2 + 0.05 + (puff ? 0.04 : 0)), 0.55, 0);
    const aw = puff ? 0.18 : 0.138;
    k.sph(arm, aw * 0.56, sl.sleeve ? mSleeve : tank ? mSkin : mCuff, [side * -0.012, -0.004, 0], 7, 5); // shoulder
    if (sl.sleeve) { k.geo(arm, limb(0.07, -0.26, aw * 0.6, aw * 0.47, 1.1), mSleeve); k.geo(arm, limb(-0.22, -0.55, aw * 0.5, aw * 0.4, 1.1), mSleeve); k.geo(arm, shell(0.13, -0.565, -0.475, 0.15, 1.04), mCuff); if (puff) for (const y of [-0.1, -0.3]) k.box(arm, aw + 0.02, 0.025, 0.2, k.mat(shade(coat, 0.7)), [0, y, 0]); }
    else if (tank) { k.geo(arm, limb(0.06, -0.28, 0.066, 0.046), mSkin); k.geo(arm, limb(-0.25, -0.56, 0.052, 0.036, 1.1, 1.12), mSkin); k.box(arm, 0.045, 0.1, 0.17, mShirt, [side * -0.02, 0.0, 0]); }
    else { k.geo(arm, limb(0.07, -0.24, 0.077, 0.064, 1.14, 1), mCuff); k.geo(arm, limb(-0.21, -0.57, 0.056, 0.038, 1.14, 1.14), mSkin); if (tpS === 6) k.box(arm, 0.14, 0.03, 0.16, k.mat(accent), [0, -0.2, 0]); }
    if (ow === 4 && sl.sleeve) k.box(arm, 0.145, 0.07, 0.165, k.mat(shade(coat, 0.7)), [0, -0.54, 0]);
    // hand
    const hand = new THREE.Group(); hand.position.set(0, -0.62, 0); arm.add(hand);
    if (side === 1) handR = hand;
    const palm = (m: THREE.Material) => k.geo(hand, loft([[-0.075, 0.028, 0.036], [-0.05, 0.045, 0.056], [0.02, 0.052, 0.062], [0.075, 0.044, 0.05]], 2.8, 12), m);
    const band = (y: number, h: number, g: number, m: THREE.Material) => k.geo(hand, loft([[y, 0.05 + g, 0.06 + g], [y + h, 0.05 + g, 0.06 + g]], 2.8, 12), m);
    if (gs === 3) { palm(mSkin); band(0.005, 0.072, 0.006, mGlove); }
    else if (gs === 4) { palm(mSkin); band(0.022, 0.026, 0.005, mGlove); band(-0.036, 0.026, 0.005, mGlove); }
    else palm(mGlove);
    k.geo(hand, limb(0.035, -0.04, 0.022, 0.018, 1, 1), gs === 3 || gs === 4 ? mSkin : mGlove, [side * -0.035, -0.005, -0.06], [-0.35, 0, 0]); // thumb
    if (gs === 1) k.box(hand, 0.12, 0.03, 0.14, k.mat(shade(gc, 1.5)), [0, 0.07, 0]); // rubber cuff flare
  }

  // ───────── head ─────────
  const hs = c.headStyle, hfz = HEAD_FZ[hs] ?? 0.12;
  const mHeadSkin = mSkin;
  // oval, angular, narrow-chinned, broad: [half width, half depth, jaw, crown]
  const [hw, hd, jaw, crown] = ([[0.112, 0.12, 0.82, 0.86], [0.118, 0.112, 0.66, 0.72], [0.098, 0.11, 0.66, 0.9], [0.127, 0.125, 0.9, 0.84]] as const)[hs] ?? [0.112, 0.12, 0.82, 0.86];
  k.geo(head, skull(hw, hd, jaw, crown), mHeadSkin);
  if (c.helmet !== 3 && c.helmet !== 11) for (const x of [-hw, hw]) k.sph(head, 0.028, mHeadSkin, [x, 0.14, 0.012], 5, 4); // ears
  k.geo(head, loft([[0.09, 0.03, 0.032, -hfz - 0.006], [0.112, 0.033, 0.042, -hfz - 0.008], [0.165, 0.017, 0.022, -hfz + 0.004]], 2.4, 10), mSkin); // nose
  k.cyl(head, 0.052, 0.056, 0.16, 8, mSkin, [0, -0.04, 0.006]); // upper neck (rotates with head)
  k.cyl(torso, 0.06, 0.072, 0.16, 8, mSkin, [0, 0.65, 0.004]); // lower neck bridge (eliminates floating-head gap from torso top 0.58 to head 0.78)
  const dz = -hfz - 0.006;
  const ink = k.mat("#16202a"), scarC = k.mat(shade(skin, 0.62).lerp(new THREE.Color("#7a2a22"), 0.4));
  // eyes (individual meshes: they animate) are made after flush with batch off
  const ey = c.ey ?? 0;
  if (ey === 1) for (const x of [-0.055, 0.055]) k.box(head, 0.06, 0.018, 0.01, k.mat(shade(skin, 0.6)), [x, 0.155, dz]);
  if (ey === 2) for (const x of [-0.055, 0.055]) k.box(head, 0.07, 0.014, 0.012, mDark, [x, 0.215, dz], [0, 0, x < 0 ? -0.25 : 0.25]);
  if (ey === 3) for (const x of [-0.055, 0.055]) k.box(head, 0.06, 0.055, 0.008, k.mat("#e8e8e0", { basic: true }), [x, 0.19, dz + 0.004]);
  if (ey === 4) for (const x of [-0.055, 0.055]) k.box(head, 0.07, 0.075, 0.008, k.mat("#0a0a0a", { basic: true }), [x, 0.185, dz + 0.004]);
  if (ey === 5) { k.box(head, 0.075, 0.065, 0.012, mDark, [0.055, 0.19, dz - 0.012]); k.box(head, 0.25, 0.012, 0.25, mDark, [0, 0.215, 0], [0, 0, -0.18]); }
  const lip = k.mat(shade(skin, 0.62).lerp(new THREE.Color("#7a3a34"), 0.3)), brow = k.mat(shade(col(hairColorOf(c), "#2a1c14"), 0.8));
  for (const x of [-0.052, 0.052]) {
    if (ey !== 3 && ey !== 4) k.box(head, 0.046, 0.026, 0.008, k.mat("#cfc8ba"), [x, 0.19, dz + 0.006]); // white of the eye
    k.box(head, 0.054, 0.012, 0.016, k.mat(shade(skin, 0.82)), [x, 0.212, dz + 0.004]); // lid
    if (ey !== 2) k.box(head, 0.058, 0.014, 0.018, brow, [x, 0.229, dz + 0.003], [0, 0, x < 0 ? 0.08 : -0.08]);
  }
  k.box(head, 0.062, 0.012, 0.01, lip, [0, 0.062, dz + 0.012]); // mouth
  k.box(head, 0.044, 0.008, 0.01, k.mat(shade(skin, 0.86)), [0, 0.046, dz + 0.014]);

  // scars / tattoos
  const sc = c.sc ?? 0;
  if (sc === 1) k.box(head, 0.012, 0.1, 0.006, scarC, [0.07, 0.12, dz], [0, 0, 0.5]);
  if (sc === 2) { k.box(head, 0.012, 0.09, 0.006, scarC, [-0.05, 0.22, dz], [0, 0, 0.25]); }
  if (sc === 3) { k.box(head, 0.012, 0.08, 0.006, scarC, [0.04, 0.07, dz], [0, 0, 0.1]); k.box(head, 0.07, 0.012, 0.006, scarC, [0.035, 0.09, dz]); }
  if (sc === 4) { k.box(head, 0.09, 0.12, 0.006, k.mat(shade(skin, 0.7).lerp(new THREE.Color("#a04a30"), 0.35)), [-0.06, 0.1, dz]); k.box(head, 0.04, 0.05, 0.008, scarC, [-0.075, 0.07, dz - 0.002]); }
  if (sc === 5) { k.box(head, 0.012, 0.13, 0.006, scarC, [0, 0.14, dz - 0.012], [0, 0, 0.0]); k.box(head, 0.1, 0.012, 0.006, scarC, [0, 0.18, dz - 0.012]); }
  const tt = c.tt ?? 0;
  if (tt === 1) k.box(head, 0.014, 0.03, 0.006, ink, [-0.06, 0.145, dz]);
  if (tt === 2) for (let i = 0; i < 3; i++) k.box(head, 0.085, 0.01, 0.006, ink, [0, -0.04 + i * 0.025 - 0.01, -0.0 - 0.045]);
  if (tt === 3) { k.box(head, 0.05, 0.012, 0.006, ink, [0, 0.255, dz]); k.box(head, 0.012, 0.04, 0.006, ink, [0, 0.245, dz]); }
  if (tt === 4) for (let i = 0; i < 3; i++) k.box(head, 0.05, 0.01, 0.006, ink, [0.075, 0.13 - i * 0.025, dz]);
  if (tt === 5) for (let i = 0; i < 6; i++) k.box(head, i % 2 ? 0.006 : 0.012, 0.07, 0.006, ink, [-0.08 + i * 0.012, 0.11, dz]);

  // ───────── hair ─────────
  // Everything on the head is lofted around this skull's own width/depth, so it fits all four head shapes.
  const hair = c.hairStyle, helm = c.helmet;
  const hairHidden = helm === 3 || helm === 6 || helm === 11;
  const covered = !(helm === 4 || helm === 10); // a hat covers the crown: only the back and sides of the hair show
  const hairC = col(hairColorOf(c), "#2a1c14"), mHair = k.mat(hairC);
  /** shell over the crown, ending at the hairline above the brows */
  const cap = (g: number, m: THREE.Material = mHair) => k.geo(head, loft([[0.238, hw + g, hd + g], [0.268, hw * 0.99 + g, hd * 0.99 + g], [0.292, hw * crown + g, hd * crown + g], [0.294 + g * 1.4, hw * crown * 0.55, hd * crown * 0.6]], 3.2, 18), m);
  /** back and sides from `y0` up to the cap; stays behind the face */
  const back = (y0: number, g: number, flare = 1) => k.geo(head, loft([[y0, (hw + g) * 0.78 * flare, hd * 0.34, hd * 0.66 + g], [y0 + 0.05, (hw + g) * flare, hd * 0.52, hd * 0.52 + g], [0.2, hw + g, hd * 0.6, hd * 0.42 + g], [0.262, hw + g * 0.9, hd * 0.62, hd * 0.38 + g]], 3, 16), mHair);
  /** a tapered lock hanging from a point on the skull */
  const lock = (x: number, y: number, z: number, len: number, r: number, rz: number) => k.geo(head, limb(0, -len, r, r * 0.6, 1, 1), mHair, [x, y, z], [-0.1, 0, rz]);
  let hairG = 0; // how far the hair stands off the skull, for the headband to go round
  if (!hairHidden) {
    if (hair === 1) { hairG = 0.005; if (!covered) cap(0.005); back(0.11, 0.003); }
    else if (hair === 2) { hairG = 0.02; if (!covered) cap(0.022); back(0.07, 0.022, 1.06); for (const s of [-1, 1]) lock(s * (hw + 0.008), 0.24, 0.0, 0.14, 0.024, s * 0.08); }
    else if (hair === 3) { hairG = 0.01; if (!covered) cap(0.01); back(0.12, 0.008); k.sph(head, 0.042, mHair, [0, 0.2, hd + 0.035], 6, 4); k.geo(head, limb(0, -0.23, 0.038, 0.012, 1, 1.35), mHair, [0, 0.19, hd + 0.05], [-0.22, 0, 0]); }
    else if (hair === 4) { hairG = 0.016; const bn = k.mat("#3b3a4a"); if (!covered) k.geo(head, loft([[0.236, hw + 0.016, hd + 0.016], [0.275, hw + 0.017, hd + 0.017], [0.315, hw * 0.86, hd * 0.86, 0.008], [0.345, hw * 0.5, hd * 0.52, 0.02]], 2.8, 18), bn); back(0.12, 0.006); }
    else if (hair === 5) { back(0.19, 0.001); if (!covered) { k.geo(head, loft([[0.27, 0.03, hd * 0.98], [0.33, 0.028, hd * 0.94, 0.008], [0.385, 0.019, hd * 0.7, 0.02], [0.41, 0.008, hd * 0.4, 0.02]], 2.4, 12), mHair); } else k.geo(head, limb(0, -0.14, 0.028, 0.012, 1, 1), mHair, [0, 0.23, hd + 0.012]); }
    else if (hair === 6) {
      // a full round crown set back from the face: its front meets the forehead at the hairline
      if (!covered) k.geo(head, loft([[0.13, 0.07, 0.05, 0.11], [0.17, 0.155, 0.11, 0.07], [0.235, 0.182, 0.15, 0.045], [0.3, 0.185, 0.168, 0.038], [0.37, 0.16, 0.14, 0.04], [0.415, 0.11, 0.096, 0.04], [0.438, 0.04, 0.036, 0.04]], 2.1, 20), mHair);
      else k.geo(head, loft([[0.06, 0.07, 0.04, 0.11], [0.12, 0.165, 0.09, 0.085], [0.19, 0.18, 0.11, 0.075], [0.245, 0.14, 0.09, 0.07]], 2.1, 18), mHair);
      hairG = 0.02;
    }
    else if (hair === 7) { hairG = 0.009; if (!covered) { cap(0.009); k.geo(head, loft([[0.29, hw * 0.62, hd * 0.6, -hd * 0.28], [0.325, hw * 0.5, hd * 0.46, -hd * 0.22]], 2.6, 14), mHair); } back(0.1, 0.014, 0.94); }
    else if (hair === 8) { hairG = 0.016; if (!covered) cap(0.017); back(-0.07, 0.02, 1.12); for (const s of [-1, 1]) k.geo(head, loft([[0.0, 0.016, 0.034, 0.03], [0.07, 0.022, 0.052, 0.022], [0.25, 0.022, 0.07, 0.012]], 2.6, 10), mHair, [s * (hw + 0.012), 0, 0]); }
    else if (hair === 9) {
      hairG = 0.012; if (!covered) cap(0.013); back(0.15, 0.012);
      for (let i = 0; i < 11; i++) { const t = -1.75 + i * 0.35, x = Math.sin(t) * (hw + 0.014), z = Math.cos(t) * (hd + 0.014); lock(x, 0.24, z, 0.24 + (i % 3) * 0.035, 0.019, Math.sin(t) * 0.14); }
    }
  }

  // ───────── beard ─────────
  const bd = c.bd ?? 0;
  /** hugs the jaw from the chin up to `y1` */
  const jawShell = (y0: number, y1: number, g: number, m: THREE.Material) => k.geo(head, loft([[y0, hw * jaw * 0.55 + g, hd * 0.42, -hd * 0.55 - g], [0.03, hw * jaw * 0.92 + g, hd * 0.55, -hd * 0.45 - g * 0.6], [y1, hw * 0.93 + g, hd * 0.6, -hd * 0.41 - g * 0.4]], 3, 16), m);
  const stache = (m: THREE.Material, w: number) => k.geo(head, loft([[0.072, w, 0.012], [0.088, w * 0.9, 0.016], [0.098, w * 0.4, 0.01]], 2.4, 10), m, [0, 0, -hd - 0.006]);
  if (bd === 1) jawShell(0.0, 0.058, 0.003, k.mat(shade(skin, 0.72)));
  if (bd === 2) { stache(mHair, 0.048); k.geo(head, loft([[-0.035, 0.012, 0.012], [0.0, 0.034, 0.024], [0.05, 0.036, 0.018]], 2.4, 12), mHair, [0, 0, -hd * 0.95]); }
  if (bd === 3) { jawShell(-0.05, 0.075, 0.016, mHair); stache(mHair, 0.055); for (const s of [-1, 1]) k.geo(head, loft([[0.04, 0.012, 0.04], [0.17, 0.008, 0.026]], 2.6, 10), mHair, [s * (hw - 0.002), 0, -0.012]); }
  if (bd === 4) { for (const s of [-1, 1]) k.geo(head, loft([[0.035, 0.012, 0.03, -0.03], [0.09, 0.016, 0.05, -0.02], [0.18, 0.01, 0.024, 0.0]], 2.6, 12), mHair, [s * (hw - 0.004), 0, 0]); stache(mHair, 0.06); }
  if (bd === 5) { stache(mHair, 0.058); for (const s of [-1, 1]) k.box(head, 0.016, 0.03, 0.016, mHair, [s * 0.052, 0.068, -hd - 0.006], [0, 0, s * 0.3]); }

  // ───────── masks ─────────
  const mk = c.mk ?? 0;
  const mMetal = k.mat("#6c7078"), mCloth = k.mat("#3b4038");
  const nose = -hd - 0.055; // the front of anything worn over the nose
  /** a domed face plate that clears the nose */
  const plateMask = (m: THREE.Material) => k.geo(head, loft([[0.0, hw * 0.42, 0.018, -hd - 0.016], [0.045, hw * 0.78, 0.03, -hd - 0.018], [0.13, hw * 0.98, 0.038, -hd - 0.018], [0.23, hw * 0.98, 0.034, -hd - 0.014], [0.272, hw * 0.6, 0.014, -hd - 0.006]], 3.4, 18), m);
  /** a band round the head at height y */
  const headBand = (y: number, h: number, g: number, m: THREE.Material) => k.geo(head, loft([[y, hw + g, hd + g], [y + h, hw + g, hd + g]], 3.2, 18), m);
  if (mk === 1) { const rag = k.mat(accent); k.geo(head, loft([[-0.02, 0.012, 0.012, -hd * 0.9], [0.03, hw * 0.8, hd * 0.95, -0.02], [0.07, hw + 0.01, hd + 0.026, -0.026], [0.128, hw + 0.008, hd + 0.025, -0.029]], 2.8, 18), rag); k.geo(head, limb(0, -0.09, 0.028, 0.01, 1, 1), rag, [0.035, 0.08, hd + 0.004], [-0.5, 0, 0.3]); }
  if (mk === 2) { k.geo(head, loft([[0.025, 0.045, 0.028], [0.07, 0.078, 0.042], [0.125, 0.06, 0.04], [0.16, 0.02, 0.024]], 2.6, 14), k.mat("#585e5a"), [0, 0, -hd - 0.012]); for (const x of [-0.072, 0.072]) k.cyl(head, 0.032, 0.036, 0.04, 8, mMetal, [x, 0.065, -hd - 0.035], [Math.PI / 2, 0, x < 0 ? -0.6 : 0.6]); headBand(0.13, 0.014, 0.006, mDark); }
  if (mk === 3) { plateMask(k.mat("#d8d4c4")); for (const x of [-0.05, 0.05]) k.box(head, 0.052, 0.056, 0.012, mDark, [x, 0.188, nose + 0.003]); k.box(head, 0.026, 0.036, 0.012, mDark, [0, 0.12, nose]); for (let i = -2; i <= 2; i++) k.box(head, 0.008, 0.038, 0.012, mDark, [i * 0.022, 0.05, nose + 0.004]); headBand(0.17, 0.02, 0.004, mDark); }
  if (mk === 4) { headBand(0.176, 0.03, 0.008, mDark); for (const x of [-0.055, 0.055]) { k.cyl(head, 0.04, 0.04, 0.04, 10, k.mat("#2a3a3a", { emissive: 0.5 }), [x, 0.19, -hd - 0.02], [Math.PI / 2, 0, 0]); k.cyl(head, 0.047, 0.047, 0.02, 10, mMetal, [x, 0.19, -hd - 0.012], [Math.PI / 2, 0, 0]); } }
  if (mk === 5) { plateMask(k.mat("#e0ddd0")); const red = k.mat("#a02820"); for (const x of [-0.052, 0.052]) k.box(head, 0.042, 0.022, 0.012, mDark, [x, 0.19, nose + 0.004]); for (let i = 0; i < 6; i++) k.box(head, 0.012, 0.012, 0.012, mDark, [-0.03 + (i % 3) * 0.03, 0.082 - Math.floor(i / 3) * 0.028, nose + 0.002]); for (const x of [-0.07, -0.048]) k.box(head, 0.012, 0.046, 0.012, red, [x, 0.125, nose], [0, 0, 0.3]); headBand(0.17, 0.02, 0.004, mDark); }

  // ───────── hats ─────────
  const mTin = k.mat("#8a7f66"), mYellow = k.mat("#d4a017"), mHood = k.mat("#232a22");
  const hatC = c.ac ? accent : null;
  const bareLamp = -hd - 0.026;
  let lampPos: Vec3 = [0, 0.3, -0.14];
  /** fabric hood: sides and back reach down to `y0`, the crown closes over the top, the face stays open */
  const hood = (m: THREE.Material, y0: number, g: number) => {
    k.geo(head, loft([[y0, hw * 0.8, hd * 0.35, hd * 0.75], [0.08, hw + g, hd * 0.62, hd * 0.5 + g], [0.27, hw + g, hd * 0.68, hd * 0.42 + g]], 3, 18), m);
    k.geo(head, loft([[0.245, hw + g, hd + g], [0.3, hw + g * 0.6, hd + g * 0.6, 0.006], [0.34, hw * 0.6, hd * 0.65, 0.018]], 2.8, 18), m);
    for (const s of [-1, 1]) k.geo(head, loft([[0.04, 0.012, hd * 0.5, 0.02], [0.25, 0.016, hd * 0.85, -0.005]], 3, 10), m, [s * (hw + g * 0.6), 0, 0]);
  };
  if (helm === 0) { k.cyl(head, 0.1, 0.17, 0.16, 8, mTin, [0, 0.32, 0]); k.cyl(head, 0.21, 0.21, 0.02, 8, mTin, [0, 0.25, 0]); lampPos = [0, 0.33, -0.16]; }
  else if (helm === 1) { k.sph(head, 0.17, mYellow, [0, 0.25, 0], 8, 4, [0, Math.PI / 2]); k.box(head, 0.34, 0.02, 0.3, mYellow, [0, 0.25, -0.03]); k.geo(head, new THREE.TorusGeometry(0.168, 0.018, 4, 10, Math.PI), k.mat("#b58612"), [0, 0.25, 0], [0, Math.PI / 2, 0]); lampPos = [0, 0.32, -0.17]; }
  else if (helm === 2) { k.geo(head, loft([[0.245, hw + 0.014, hd + 0.014], [0.3, hw + 0.016, hd + 0.016, -0.008], [0.328, hw * 0.75, hd * 0.8, -0.015]], 3, 18), mCloth); k.box(head, 0.19, 0.018, 0.09, mCloth, [0, 0.252, -hd - 0.04], [-0.12, 0, 0]); lampPos = [0, 0.295, -hd - 0.035]; }
  else if (helm === 3) {
    k.geo(head, loft([[-0.04, hw * 0.8, hd * 0.9], [0.04, hw + 0.012, hd + 0.04, -0.016], [0.16, hw + 0.026, hd + 0.048, -0.012], [0.27, hw + 0.024, hd + 0.03], [0.33, hw * 0.7, hd * 0.75]], 3, 20), mHood);
    k.geo(head, loft([[-0.11, 0.1, 0.1], [-0.02, 0.085, 0.09]], 2.6, 16), mHood);
    k.cyl(head, 0.05, 0.065, 0.09, 8, mMetal, [0, 0.065, -hd - 0.075], [Math.PI / 2, 0, 0]);
    const lens = k.mat("#10161a", { emissive: 0.6 });
    for (const x of [-0.058, 0.058]) { k.cyl(head, 0.044, 0.044, 0.02, 10, mMetal, [x, 0.175, -hd - 0.054], [Math.PI / 2, 0, 0]); k.cyl(head, 0.035, 0.035, 0.02, 10, lens, [x, 0.175, -hd - 0.064], [Math.PI / 2, 0, 0]); }
    strap(k, head, [0.03, 0.05, -hd - 0.09], [0.09, -0.09, -0.11], 0.026, 0.026, mMetal);
    lampPos = [0, 0.3, -hd - 0.04];
  }
  else if (helm === 4) { headBand(0.252, 0.026, hairG + 0.007, mBelt); lampPos = [0, 0.27, bareLamp]; }
  else if (helm === 5) { const base = hatC ?? new THREE.Color("#4a4a52"), bc = k.mat(base); k.geo(head, loft([[0.245, hw + 0.018, hd + 0.018], [0.3, hw + 0.014, hd + 0.014], [0.345, hw * 0.8, hd * 0.82], [0.372, hw * 0.4, hd * 0.42]], 2.6, 18), bc); headBand(0.238, 0.042, 0.022, k.mat(shade(base, 0.8))); k.sph(head, 0.028, bc, [0, 0.385, 0], 5, 4); lampPos = [0, 0.275, -hd - 0.035]; }
  else if (helm === 6) { const hc = k.mat(shade(coat, 0.9)); hood(hc, -0.045, 0.028); lampPos = [0, 0.31, -hd - 0.025]; }
  else if (helm === 7) { const bc = k.mat(hatC ?? new THREE.Color("#6a6a52")); k.cyl(head, 0.118, 0.158, 0.11, 10, bc, [0, 0.31, 0]); k.cyl(head, 0.22, 0.22, 0.015, 12, bc, [0, 0.262, 0]); lampPos = [0, 0.335, -0.15]; }
  else if (helm === 8) { const bc = k.mat(hatC ?? new THREE.Color("#3a2e22")); k.cyl(head, 0.25, 0.25, 0.012, 12, bc, [0, 0.262, 0]); k.cyl(head, 0.11, 0.146, 0.15, 10, bc, [0, 0.335, 0.008], [-0.12, 0, 0]); k.cyl(head, 0.15, 0.15, 0.03, 10, mBelt, [0, 0.282, 0]); lampPos = [0, 0.33, -0.16]; }
  else if (helm === 9) { const bc = k.mat(hatC ?? new THREE.Color("#2a3a50")); k.sph(head, 0.155, bc, [0, 0.245, 0.005], 7, 4, [0, Math.PI / 2]); k.box(head, 0.2, 0.014, 0.14, bc, [0, 0.248, -0.2]); k.box(head, 0.1, 0.03, 0.02, k.mat("#d8d8d0"), [0, 0.28, -0.152]); lampPos = [0, 0.29, -0.168]; }
  else if (helm === 10) { const rm = k.mat(hatC ?? new THREE.Color("#8a3a2a")); headBand(0.234, 0.042, hairG + 0.006, rm); k.box(head, 0.035, 0.09, 0.022, rm, [0.055, 0.2, hd + hairG + 0.02], [0.2, 0, 0.4]); lampPos = [0, 0.255, -hd - hairG - 0.025]; }
  else {
    const sh = k.mat("#3a3f46");
    k.geo(head, loft([[0.0, hw * 0.75, hd * 0.8, -0.03], [0.05, hw + 0.026, hd + 0.04, -0.022], [0.27, hw + 0.03, hd + 0.045, -0.018], [0.33, hw * 0.75, hd * 0.8, -0.01]], 3.6, 20), sh);
    k.box(head, 0.17, 0.085, 0.02, k.mat("#2a8a5a", { emissive: 0.7 }), [0, 0.185, -2 * hd - 0.064 + hd]);
    for (const s of [-1, 1]) k.cyl(head, 0.025, 0.025, 0.02, 8, mBelt, [s * (hw + 0.035), 0.19, -0.01], [0, 0, Math.PI / 2]);
    lampPos = [0, 0.35, -hd - 0.01];
  }

  // ───────── neck / back / shoulder / patch ─────────
  const nk = c.nk ?? 0;
  const mAcc = k.mat(accent), mMet = k.mat("#aab0b4", { emissive: 0.12 }), mChain = k.mat("#8a8470");
  const nz = -fz - 0.014; // just proud of whatever is on the chest
  /** cloth wrapped round the neck, above any collar */
  const wrap = (m: THREE.Material) => k.geo(torso, loft([[0.648, 0.112, 0.114], [0.685, 0.122, 0.124], [0.728, 0.088, 0.094]], 2.6, 18), m);
  /** a cord from the neck, over the collar, meeting on the chest at y */
  const cords = (m: THREE.Material, w: number, y: number) => { for (const s of [-1, 1]) { strap(k, torso, [s * 0.062, 0.71, -0.075], [s * 0.066, 0.655, nz + 0.004], w, w, m); strap(k, torso, [s * 0.066, 0.655, nz + 0.004], [0, y, nz + 0.004], w, w, m); } };
  if (nk === 1) {
    wrap(mAcc);
    k.geo(torso, loft([[0.34, 0.036, 0.01, nz], [0.6, 0.036, 0.011, nz], [0.66, 0.04, 0.013, nz + 0.012], [0.7, 0.044, 0.016, -0.11]], 3, 10), mAcc, [0.062, 0, 0]);
    k.box(torso, 0.076, 0.03, 0.024, k.mat(shade(accent, 0.6)), [0.062, 0.355, nz]);
  }
  if (nk === 2) { wrap(mAcc); k.geo(torso, loft([[0.545, 0.006, 0.007, nz], [0.63, 0.062, 0.01, nz], [0.665, 0.082, 0.013, nz + 0.012], [0.7, 0.096, 0.016, -0.108]], 3, 10), mAcc); }
  if (nk === 3) { cords(mChain, 0.011, 0.5); k.box(torso, 0.046, 0.07, 0.008, mMet, [-0.016, 0.47, nz], [0, 0, -0.12]); k.box(torso, 0.046, 0.07, 0.008, mMet, [0.018, 0.455, nz - 0.007], [0, 0, 0.14]); }
  if (nk === 4) { cords(mAcc, 0.016, 0.505); k.box(torso, 0.085, 0.115, 0.01, k.mat("#e8e0c8"), [0, 0.455, nz]); k.box(torso, 0.06, 0.04, 0.012, mAcc, [0, 0.485, nz - 0.002]); k.box(torso, 0.03, 0.03, 0.012, mDark, [-0.015, 0.43, nz - 0.002]); }
  if (nk === 5) { const gold = k.mat("#c9a227", { emissive: 0.3 }); cords(gold, 0.018, 0.49); k.cyl(torso, 0.036, 0.036, 0.012, 10, gold, [0, 0.47, nz - 0.002], [Math.PI / 2, 0, 0]); }
  if (nk === 6) {
    // a coil slung over one shoulder to the opposite hip, two turns thick
    const top = tw * 0.36, low = -tw * 0.46, yt = ow === 6 ? 0.675 : 0.645;
    for (const [dx, m] of [[0, k.mat("#a89868")], [0.034, k.mat("#8a7a52")]] as const) {
      for (const z of [nz - 0.008, bz + 0.022]) strap(k, torso, [top + dx, yt, z], [low + dx, 0.08, z], 0.03, 0.03, m);
      strap(k, torso, [top + dx, yt, nz - 0.008], [top + dx, yt, bz + 0.022], 0.03, 0.03, m);
      strap(k, torso, [low + dx, 0.08, nz - 0.008], [low + dx, 0.08, bz + 0.022], 0.03, 0.03, m);
    }
  }
  if (nk === 7) {
    cords(mBelt, 0.014, 0.65);
    k.geo(torso, loft([[0.575, 0.03, 0.02], [0.61, 0.056, 0.034], [0.655, 0.042, 0.03], [0.68, 0.016, 0.018]], 2.6, 14), k.mat("#585e5a"), [0, 0, nz - 0.012]);
    for (const x of [-0.05, 0.05]) k.cyl(torso, 0.025, 0.028, 0.032, 8, mMetal, [x, 0.605, nz - 0.03], [Math.PI / 2, 0, x < 0 ? -0.6 : 0.6]);
  }

  const bk = c.bk ?? 0;
  if (bk) {
    if (bk === 1) { k.box(torso, 0.34, 0.42, 0.16, k.mat("#4a4a30"), [0, 0.32, bz + 0.08]); k.box(torso, 0.34, 0.16, 0.18, k.mat("#3a3a26"), [0, 0.5, bz + 0.08]); k.box(torso, 0.1, 0.1, 0.03, k.mat("#2a2a1c"), [0, 0.3, bz + 0.17]); const mS = k.mat("#2a2a1c"), top = ow === 6 ? 0.67 : 0.62; for (const x of [-0.13, 0.13]) { strap(k, torso, [x, 0.14, -fz - 0.006], [x, top, -fz - 0.006], 0.04, 0.012, mS); strap(k, torso, [x, top, -fz - 0.006], [x, top, bz + 0.02], 0.04, 0.012, mS); } }
    if (bk === 2) { k.box(torso, 0.05, 0.75, 0.012, k.mat("#3a2a1a"), [0, 0.3, -fz - 0.004], [0, 0, -0.82]); k.box(torso, 0.05, 0.75, 0.012, k.mat("#3a2a1a"), [0, 0.3, bz + 0.004], [0, 0, -0.82]); k.box(torso, 0.07, 0.23, 0.26, k.mat("#5a4528"), [-tw / 2 - 0.1, 0.0, 0.0]); k.box(torso, 0.08, 0.06, 0.27, k.mat("#3a2a1a"), [-tw / 2 - 0.1, 0.1, 0.0]); }
    if (bk === 3) { const mT = k.mat("#7a8086"); for (const x of [-0.08, 0.08]) { k.cyl(torso, 0.07, 0.07, 0.5, 8, mT, [x, 0.3, bz + 0.075]); k.cyl(torso, 0.04, 0.05, 0.06, 6, mMetal, [x, 0.58, bz + 0.075]); } k.box(torso, 0.3, 0.025, 0.02, mDark, [0, 0.4, bz + 0.075]); k.cyl(torso, 0.012, 0.012, 0.3, 4, mBelt, [0.1, 0.62, bz + 0.0], [0.5, 0, -0.4]); }
    if (bk === 4) { k.cyl(torso, 0.075, 0.075, 0.44, 8, k.mat("#6a5a3c"), [0, 0.62, bz + 0.08], [0, 0, Math.PI / 2]); for (const x of [-0.12, 0.12]) k.cyl(torso, 0.08, 0.08, 0.03, 8, mBelt, [x, 0.62, bz + 0.08], [0, 0, Math.PI / 2]); }
    if (bk === 5) { k.box(torso, 0.26, 0.32, 0.12, k.mat("#4a5a3a"), [0, 0.32, bz + 0.065]); k.box(torso, 0.2, 0.1, 0.02, k.mat("#1a2218"), [0, 0.38, bz + 0.135]); k.cyl(torso, 0.018, 0.018, 0.03, 6, k.mat("#c0392b", { emissive: 0.4 }), [0.08, 0.24, bz + 0.135], [Math.PI / 2, 0, 0]); const g = new THREE.Group(); g.position.set(0.1, 0.48, bz + 0.08); torso.add(g); k.cyl(g, 0.006, 0.006, 0.55, 4, mMetal, [0, 0.27, 0]); sway.push({ o: g, amp: 0.06, ph: 0, axis: "z", speed: 1.3 }); }
    if (bk === 6) { const g = new THREE.Group(); g.position.set(0, 0.3, bz + 0.07); g.rotation.z = 0.6; torso.add(g); k.cyl(g, 0.016, 0.02, 0.85, 6, k.mat("#6b4a2a"), [0, 0, 0]); k.box(g, 0.28, 0.05, 0.05, k.mat("#4d5056"), [0, 0.4, 0]); k.box(g, 0.05, 0.06, 0.06, k.mat("#4d5056"), [0, 0.4, 0]); k.box(torso, 0.05, 0.74, 0.012, k.mat("#3a2a1a"), [0, 0.3, -fz - 0.004], [0, 0, 0.82]); }
    if (bk === 7) { const g = new THREE.Group(); g.position.set(-tw / 2 - 0.08, 0.0, 0.05); torso.add(g); k.cyl(g, 0.006, 0.006, 0.12, 4, mChain, [0, 0.08, 0]); const gl = k.mat("#ffb060", { basic: true }); k.cyl(g, 0.05, 0.05, 0.12, 6, gl, [0, -0.04, 0]); k.cyl(g, 0.055, 0.055, 0.015, 6, mMetal, [0, 0.03, 0]); k.cyl(g, 0.055, 0.055, 0.015, 6, mMetal, [0, -0.11, 0]); for (const a of [0, 1, 2, 3]) k.box(g, 0.012, 0.12, 0.012, mDark, [Math.cos(a * 1.57) * 0.052, -0.04, Math.sin(a * 1.57) * 0.052]); sway.push({ o: g, amp: 0.18, ph: 2, axis: "z", speed: 1.7 }); }
  }

  const sh = c.sh ?? 0;
  if (sh) {
    const sx = tw / 2 + 0.05 + (puff ? 0.04 : 0), sy = puff ? 0.657 : 0.632;
    if (sh === 1) for (const s of [-1, 1]) { k.box(torso, 0.15, 0.025, 0.17, mAcc, [s * sx, sy, 0]); k.box(torso, 0.15, 0.03, 0.04, mDark, [s * sx, sy + 0.006, -0.04]); }
    if (sh === 2) { k.sph(torso, 0.11, k.mat("#4a3220"), [sx + 0.005, sy - 0.04, 0], 6, 4, [0, Math.PI / 2]); k.box(torso, 0.15, 0.022, 0.2, mBelt, [sx + 0.005, sy - 0.038, 0]); }
    if (sh === 3) { k.box(torso, 0.05, 0.7, 0.012, k.mat("#4a3a22"), [0, 0.3, -fz - 0.006], [0, 0, 0.82]); for (let i = 0; i < 6; i++) { const t = (i - 2.5) * 0.11; k.cyl(torso, 0.014, 0.014, 0.06, 5, k.mat("#c9a227", { emissive: 0.3 }), [-t * 0.62 * 1.0, 0.3 + t * 0.78 * 0.9, -fz - 0.025]); } }
    if (sh === 4) { const g = new THREE.Group(); g.position.set(sx, sy + 0.025, -0.02); torso.add(g); const cb = k.mat("#0e0e12"); k.sph(g, 0.065, cb, [0, 0.03, 0.02], 6, 4); k.sph(g, 0.04, cb, [0, 0.1, -0.04], 5, 3); k.cone(g, 0.015, 0.06, 4, k.mat("#c9a227"), [0, 0.095, -0.1], [-Math.PI / 2, 0, 0]); k.box(g, 0.05, 0.02, 0.1, cb, [0, 0.0, 0.1], [-0.3, 0, 0]); k.box(g, 0.01, 0.01, 0.01, k.mat("#c0392b", { basic: true }), [0.03, 0.11, -0.065]); sway.push({ o: g, amp: 0.1, ph: 0.8, axis: "z", speed: 0.9 }); }
    if (sh === 5) { k.box(torso, 0.05, 0.7, 0.012, mBelt, [0, 0.3, -fz - 0.006], [0, 0, -0.82]); k.box(torso, 0.1, 0.12, 0.07, k.mat("#c8431f"), [-0.14, 0.18, -fz - 0.03]); for (const x of [-0.17, -0.12]) k.cyl(torso, 0.016, 0.016, 0.1, 5, k.mat("#e8e0c8"), [x, 0.26, -fz - 0.03]); }
  }

  const pa = c.pa ?? 0;
  if (pa) {
    const pz = -fz - 0.006, px = -0.1, py = 0.44;
    const plate = (w: number, hh: number, m: THREE.Material, x = 0, y = 0, rz = 0, d = 0.012) => k.box(torso, w, hh, d, m, [px + x, py + y, pz - d / 2 + 0.006], [0, 0, rz]);
    const white = k.mat("#e8e0c8");
    if (pa === 1) { k.cyl(torso, 0.05, 0.05, 0.012, 8, mAcc, [px, py, pz], [Math.PI / 2, 0, 0]); k.cyl(torso, 0.03, 0.03, 0.014, 8, mDark, [px, py, pz - 0.002], [Math.PI / 2, 0, 0]); }
    if (pa === 2) { plate(0.11, 0.1, k.mat("#d4a017")); for (let i = -1; i <= 1; i++) plate(0.025, 0.14, mDark, i * 0.04, 0, 0.7, 0.014); }
    if (pa === 3) { plate(0.1, 0.1, mDark); plate(0.07, 0.06, white, 0, 0.012, 0, 0.014); plate(0.02, 0.02, mDark, -0.018, 0.012, 0, 0.016); plate(0.02, 0.02, mDark, 0.018, 0.012, 0, 0.016); plate(0.05, 0.015, mDark, 0, -0.03, 0, 0.016); }
    if (pa === 4) { plate(0.08, 0.08, mAcc, 0, 0, 0.785); plate(0.08, 0.08, mAcc); }
    if (pa === 5) { plate(0.11, 0.11, mDark); plate(0.012, 0.07, white, -0.022, 0, 0, 0.014); plate(0.03, 0.012, white, 0.012, 0.03, 0, 0.014); plate(0.03, 0.012, white, 0.012, 0.0, 0, 0.014); plate(0.03, 0.012, white, 0.012, -0.03, 0, 0.014); plate(0.012, 0.07, white, 0.03, 0, 0, 0.014); }
    if (pa === 6) { plate(0.11, 0.09, k.mat("#d8d4c0")); for (let i = -2; i <= 1; i++) plate(0.01, 0.07, mDark, i * 0.024 + 0.012, 0, 0, 0.014); plate(0.11, 0.01, mDark, 0, 0, 0.5, 0.016); }
    if (pa === 7) { plate(0.1, 0.1, white); plate(0.03, 0.09, k.mat("#a02820"), 0, 0, 0, 0.014); plate(0.09, 0.03, k.mat("#a02820"), 0, 0, 0, 0.014); }
  }

  // ───────── charm (hip) ─────────
  const ch = new THREE.Group(); ch.position.set(0.19, 0.0, -fz - 0.005); torso.add(ch);
  const gold = k.mat("#d6b24a", { emissive: 0.2 }), bone = k.mat("#c8bfae");
  k.box(ch, 0.006, 0.05, 0.006, mChain, [0, -0.025, 0]);
  const cc = c.charm;
  if (cc === 0) k.cyl(ch, 0.03, 0.03, 0.008, 8, gold, [0, -0.07, 0], [Math.PI / 2, 0, 0]);
  else if (cc === 1) { k.box(ch, 0.035, 0.05, 0.035, bone, [0, -0.075, 0]); k.sph(ch, 0.022, bone, [0, -0.11, 0]); }
  else if (cc === 2) { k.box(ch, 0.012, 0.06, 0.01, gold, [0, -0.085, 0]); k.box(ch, 0.04, 0.012, 0.01, gold, [0, -0.07, 0]); }
  else if (cc === 3) { k.cyl(ch, 0.015, 0.015, 0.008, 6, gold, [0, -0.06, 0], [Math.PI / 2, 0, 0]); k.box(ch, 0.01, 0.06, 0.008, gold, [0, -0.1, 0]); k.box(ch, 0.03, 0.012, 0.008, gold, [0.012, -0.12, 0]); }
  else if (cc === 4) { k.sph(ch, 0.03, k.mat("#d8d4c4"), [0, -0.08, 0], 6, 4); k.box(ch, 0.035, 0.012, 0.01, mDark, [0, -0.09, -0.026]); }
  else if (cc === 5) { k.box(ch, 0.012, 0.1, 0.004, k.mat("#e8e0c8"), [0, -0.1, 0], [0, 0, 0.1]); k.box(ch, 0.03, 0.06, 0.004, k.mat("#c8d0d8"), [0.006, -0.1, 0], [0, 0, 0.1]); }
  else if (cc === 6) k.cone(ch, 0.035, 0.06, 6, k.mat("#d8b8a0"), [0, -0.09, 0], [Math.PI, 0, 0]);
  else k.cyl(ch, 0.025, 0.025, 0.03, 6, mMet, [0, -0.08, 0]);
  sway.push({ o: ch, amp: 0.2, ph: 0.3, axis: "x", speed: 2.3 });

  k.flush();
  k.batch = false;

  // ───────── eyes + lamp (animated, individual meshes) ─────────
  const eyes: THREE.Mesh[] = [];
  const eyeW = k.mat("#e8e8e0", { basic: true }), eyeB = k.mat("#050505", { basic: true });
  for (const x of [-0.055, 0.055]) {
    const e = k.box(head, 0.026, ey === 2 ? 0.018 : 0.024, 0.016, eyeB, [x * 0.95, ey === 2 ? 0.186 : 0.19, -hfz - 0.008]);
    e.userData.pupil = true; eyes.push(e);
    const w = k.box(head, 0.04, 0.03, 0.01, eyeW, [x, 0.19, -0.14]); w.visible = false; w.userData.wide = true; eyes.push(w);
  }
  const lampBase = new THREE.Color(c.lampTint);
  const lampMat = new THREE.MeshBasicMaterial({ color: lampBase.clone() });
  const lp = c.lp ?? 0;
  let blink: THREE.MeshBasicMaterial | undefined;
  // a dark housing, so a lamp reads as a lamp and not as a pale block stuck to the forehead
  const lw = lp === 2 ? 0.158 : lp === 1 ? 0.104 : 0.092;
  k.box(head, lw, 0.082, 0.03, k.mat("#1c1a17"), [lampPos[0], lampPos[1], lampPos[2] + 0.018]);
  const lampMesh = lp === 1 ? k.cyl(head, 0.04, 0.045, 0.05, 8, lampMat, lampPos, [Math.PI / 2, 0, 0]) : k.box(head, lp === 2 ? 0.045 : 0.07, 0.06, 0.05, lampMat, lp === 2 ? [lampPos[0] - 0.045, lampPos[1], lampPos[2]] : lampPos);
  lampMesh.material = lampMat;
  if (lp === 2) { const m2 = k.box(head, 0.045, 0.06, 0.05, lampMat, [lampPos[0] + 0.045, lampPos[1], lampPos[2]]); m2.material = lampMat; }
  if (lp === 3) { blink = new THREE.MeshBasicMaterial({ color: "#ff3020" }); const bm = k.box(head, 0.03, 0.03, 0.03, blink, [lampPos[0] + 0.05, lampPos[1] + 0.04, lampPos[2] + 0.04]); bm.material = blink; }
  return { lampPos, lampMat, lampBase, eyes, sway, hand: handR ?? armR, blink };
}
