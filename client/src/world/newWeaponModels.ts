import * as THREE from "three";
import type { Kit } from "./characterMesh";

export interface WeaponParts { muzzle?: THREE.Object3D; tick?: (dt: number, t: number) => void }

const PI = Math.PI;
const ALONG_Z: [number, number, number] = [PI / 2, 0, 0];
const ACROSS: [number, number, number] = [0, 0, PI / 2];

/** Held models for the plan's new weapons. Same kit, palette and axes as buildItemModel (-Z forward, grip near origin). */
export function addNewWeaponParts(itemId: string, kit: Kit, g: THREE.Group): WeaponParts | null {
  const wood = kit.mat("#6b4a2a"), iron = kit.mat("#4d5056"), rust = kit.mat("#7a4a2e"), steel = kit.mat("#7d8087");
  const dark = kit.mat("#26272a");
  switch (itemId) {
    case "nail_gun": {
      const paint = kit.mat("#3f6b6a");
      kit.box(g, 0.085, 0.1, 0.24, paint, [0, 0.025, -0.08]);
      kit.box(g, 0.095, 0.03, 0.09, dark, [0, -0.005, -0.04]);
      kit.cyl(g, 0.045, 0.045, 0.06, 8, iron, [0, 0.025, 0.07], ALONG_Z); // air motor cap
      kit.cyl(g, 0.072, 0.072, 0.055, 9, rust, [0, -0.07, -0.13], ACROSS); // coil drum
      kit.cyl(g, 0.026, 0.026, 0.062, 8, steel, [0, -0.07, -0.13], ACROSS);
      kit.box(g, 0.02, 0.03, 0.08, steel, [0, -0.02, -0.19], [-0.6, 0, 0]); // nail strip feed
      kit.box(g, 0.05, 0.055, 0.07, iron, [0, 0.015, -0.23]);
      kit.cyl(g, 0.012, 0.012, 0.09, 5, steel, [0, 0.015, -0.305], ALONG_Z);
      kit.box(g, 0.04, 0.012, 0.02, steel, [0, -0.015, -0.34]); // contact foot
      kit.box(g, 0.045, 0.13, 0.06, dark, [0, -0.085, 0.02], [0.22, 0, 0]);
      kit.box(g, 0.012, 0.045, 0.012, steel, [0, -0.05, -0.035], [0.3, 0, 0]);
      kit.cyl(g, 0.012, 0.012, 0.16, 5, dark, [0, -0.16, 0.055], [-0.45, 0, 0]); // air hose stub
      const f = new THREE.Group();
      const m = kit.mat("#ffd890", { basic: true, additive: true, opacity: 0.9 });
      kit.box(f, 0.04, 0.04, 0.08, m); kit.box(f, 0.1, 0.014, 0.014, m); kit.box(f, 0.014, 0.1, 0.014, m);
      f.visible = false; f.position.set(0, 0.015, -0.39); g.add(f);
      return { muzzle: f };
    }
    case "rebar_crossbow": {
      const bar = kit.mat("#8a5636"), cord = kit.mat("#b9ad8a");
      kit.box(g, 0.05, 0.06, 0.5, wood, [0, 0, -0.12]);
      kit.box(g, 0.055, 0.1, 0.16, wood, [0, -0.035, 0.18], [0.18, 0, 0]); // shoulder stock
      kit.box(g, 0.04, 0.11, 0.05, wood, [0, -0.075, 0.03], [0.3, 0, 0]);
      kit.box(g, 0.012, 0.045, 0.012, iron, [0, -0.05, -0.04], [0.3, 0, 0]);
      kit.box(g, 0.022, 0.012, 0.4, iron, [0, 0.036, -0.16]); // rail
      kit.box(g, 0.075, 0.075, 0.05, iron, [0, 0.005, -0.34]); // bow clamp
      for (const s of [-1, 1]) {
        kit.cyl(g, 0.014, 0.016, 0.17, 5, bar, [s * 0.085, 0.015, -0.335], [0, s * 0.22, PI / 2]);
        kit.cyl(g, 0.011, 0.014, 0.13, 5, bar, [s * 0.215, 0.015, -0.28], [PI / 2, 0, s * 1.0]);
        for (let i = 0; i < 3; i++) kit.cyl(g, 0.019, 0.019, 0.008, 5, rust, [s * (0.05 + i * 0.045), 0.015, -0.343 + i * 0.01], ACROSS); // rebar ribs
        // string: limb tip back to the latch
        const ax = s * 0.27, az = -0.245, bz = -0.03, len = Math.hypot(ax, az - bz);
        kit.box(g, 0.006, 0.006, len, cord, [ax / 2, 0.038, (az + bz) / 2], [0, Math.atan2(ax, az - bz), 0]);
      }
      kit.cyl(g, 0.01, 0.01, 0.4, 5, rust, [0, 0.055, -0.23], ALONG_Z); // bolt
      kit.cone(g, 0.022, 0.07, 4, steel, [0, 0.055, -0.465], [-PI / 2, 0, 0]);
      kit.box(g, 0.05, 0.004, 0.05, cord, [0, 0.055, -0.055]);
      kit.torus(g, 0.035, 0.008, iron, [0, -0.01, -0.41], [0, 0, 0], 8); // foot stirrup
      return {};
    }
    case "dynamite": {
      const red = kit.mat("#b3201a"), paper = kit.mat("#d8c9a0"), twine = kit.mat("#8c7646");
      const sticks: [number, number][] = [[-0.033, -0.01], [0.033, -0.01], [0, 0.047]];
      for (const [x, y] of sticks) {
        kit.cyl(g, 0.032, 0.032, 0.3, 8, red, [x, y, -0.08], ALONG_Z);
        kit.cyl(g, 0.027, 0.027, 0.012, 8, paper, [x, y, -0.236], ALONG_Z);
        kit.cyl(g, 0.027, 0.027, 0.012, 8, paper, [x, y, 0.076], ALONG_Z);
      }
      for (const z of [-0.17, 0.01]) {
        kit.box(g, 0.142, 0.014, 0.022, twine, [0, -0.046, z]);
        kit.box(g, 0.014, 0.11, 0.022, twine, [-0.051, 0.022, z], [0, 0, -0.56]);
        kit.box(g, 0.014, 0.11, 0.022, twine, [0.051, 0.022, z], [0, 0, 0.56]);
      }
      kit.cyl(g, 0.006, 0.006, 0.08, 4, dark, [0, 0.055, -0.265], ALONG_Z);
      kit.cyl(g, 0.006, 0.006, 0.07, 4, dark, [0, 0.082, -0.315], [0.9, 0, 0]);
      const ember = kit.sph(g, 0.016, kit.mat("#ffa040", { basic: true }), [0, 0.108, -0.338], 6, 4);
      const glow = kit.sph(g, 0.038, kit.mat("#ff6a1a", { basic: true, additive: true, opacity: 0.22 }), [0, 0.108, -0.338], 6, 4);
      return { tick: (_dt, t) => { const f = 0.8 + 0.2 * Math.sin(t * 37) * Math.sin(t * 13); ember?.scale.setScalar(f); glow?.scale.setScalar(0.7 + f * 0.6); } };
    }
    case "pipe_wrench": {
      const paint = kit.mat("#b58a12");
      kit.cyl(g, 0.024, 0.02, 0.46, 6, paint, [0, 0, -0.14], ALONG_Z); // painted I-beam handle
      kit.box(g, 0.012, 0.05, 0.36, rust, [0, 0, -0.14]);
      kit.cyl(g, 0.028, 0.028, 0.14, 6, dark, [0, 0, 0.05], ALONG_Z); // taped grip
      kit.torus(g, 0.024, 0.009, iron, [0, 0, 0.15], [0, PI / 2, 0], 8);
      const head = new THREE.Group(); head.rotation.z = 1.15; g.add(head); // jaws turned so they read from the player's eye
      kit.box(head, 0.05, 0.075, 0.13, iron, [0, 0.01, -0.42]); // head body
      kit.box(head, 0.042, 0.17, 0.045, iron, [0, 0.07, -0.53]); // hook jaw shank
      kit.box(head, 0.046, 0.05, 0.13, iron, [0, 0.165, -0.49]); // upper jaw
      kit.box(head, 0.048, 0.045, 0.12, steel, [0, 0.072, -0.47]); // sliding jaw
      for (let i = 0; i < 4; i++) {
        kit.box(head, 0.047, 0.014, 0.012, steel, [0, 0.137, -0.445 - i * 0.028]);
        kit.box(head, 0.047, 0.014, 0.012, dark, [0, 0.099, -0.431 - i * 0.028]);
      }
      kit.cyl(head, 0.034, 0.034, 0.04, 9, rust, [0, 0.04, -0.375], ALONG_Z); // adjusting nut
      return {};
    }
    case "arc_prod": {
      const box = kit.mat("#8a7a2c"), white = kit.mat("#cfcbbd"), copper = kit.mat("#b8693a", { emissive: 0.14 });
      kit.cyl(g, 0.026, 0.026, 0.15, 7, dark, [0, 0, 0.02], ALONG_Z); // grip
      kit.box(g, 0.09, 0.085, 0.13, box, [0, -0.01, -0.12]); // battery box
      kit.box(g, 0.094, 0.018, 0.134, dark, [0, -0.04, -0.12]);
      kit.box(g, 0.012, 0.012, 0.012, kit.mat("#7fe0ff", { basic: true }), [0.02, 0.037, -0.09]); // charge lamp
      kit.cyl(g, 0.017, 0.017, 0.34, 6, iron, [0, 0, -0.35], ALONG_Z);
      for (const z of [-0.25, -0.34, -0.43]) kit.cyl(g, 0.03, 0.03, 0.022, 8, white, [0, 0, z], ALONG_Z); // ceramic insulators
      kit.cyl(g, 0.006, 0.006, 0.36, 4, rust, [0.028, 0.02, -0.35], ALONG_Z); // lead wire
      kit.box(g, 0.11, 0.035, 0.045, dark, [0, 0, -0.535]); // fork block
      for (const s of [-1, 1]) {
        kit.cyl(g, 0.009, 0.009, 0.13, 5, copper, [s * 0.043, 0, -0.615], ALONG_Z);
        kit.cone(g, 0.012, 0.04, 4, steel, [s * 0.043, 0, -0.7], [-PI / 2, 0, 0]);
      }
      const arc = kit.mat("#bfeaff", { basic: true, additive: true, opacity: 0.9 });
      const halo = kit.mat("#4aa8ff", { basic: true, additive: true, opacity: 0.18 });
      const bolt = new THREE.Group(); g.add(bolt); bolt.position.set(0, 0, -0.69);
      kit.box(bolt, 0.038, 0.008, 0.008, arc, [-0.026, 0.008, 0], [0, 0, 0.5]);
      kit.box(bolt, 0.038, 0.008, 0.008, arc, [0.002, 0.008, 0], [0, 0, -0.55]);
      kit.box(bolt, 0.038, 0.008, 0.008, arc, [0.03, -0.001, 0], [0, 0, 0.3]);
      const sparks = [-1, 1].map((s) => kit.sph(g, 0.03, halo, [s * 0.043, 0, -0.69], 6, 4));
      return { tick: (_dt, t) => {
        const f = Math.abs(Math.sin(t * 53) * Math.sin(t * 17));
        bolt.scale.y = Math.sin(t * 41) > 0 ? 1 : -1.4;
        sparks.forEach((m) => m?.scale.setScalar(0.7 + f * 0.7));
      } };
    }
    default:
      return null;
  }
}
