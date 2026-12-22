/**
 * The thing an Event Room is about (tipped ore cart, company vault, radio desk), with a lantern so it can be found by its light.
 * Visual only: the server owns where it is and what pressing E does. No real light source (that would recompile every material).
 */
import * as THREE from "three";
import { chamferBox } from "./propKit";
import { TextureSet, type TexKind } from "./textures";

export interface EventSite { kind: string; x: number; z: number; done: boolean }

const WARM = 0xffb457;

export class EventRoomVisual {
  readonly group = new THREE.Group();
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private tex = new TextureSet(7);
  private lit: THREE.Object3D[] = [];
  private halo!: THREE.MeshBasicMaterial;
  private t = 0;

  constructor(readonly site: EventSite) {
    const wood = this.lam(0xd8bc98, "timber"), iron = this.lam(0x8a8e96, "rust"), rust = this.lam(0xb08a78, "rust"), brass = this.lam(0xffe6a8, "copper"), ore = this.lam(0xc0b090, "coal");
    const g = this.group;
    g.position.set(site.x, 0, site.z);
    g.rotation.y = ((site.x * 7 + site.z * 13) % 8) * (Math.PI / 4);
    const box = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rz = 0, ry = 0) => {
      const b = new THREE.Mesh(chamferBox(w, h, d), m); b.position.set(x, y, z); b.rotation.set(0, ry, rz); g.add(b); return b;
    };
    const own = <T extends THREE.BufferGeometry>(geo: T) => { this.geos.push(geo); return geo; };
    const mesh = (m: THREE.Material, geo: THREE.BufferGeometry, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
    if (site.kind === "collapsed_cart") {
      box(rust, 1.1, 0.62, 0.72, 0, 0.42, 0, 0.62);
      const wheel = own(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 10)).rotateX(Math.PI / 2);
      mesh(iron, wheel, 0.5, 0.82, 0.38); mesh(iron, wheel, 0.5, 0.82, -0.38); mesh(iron, wheel, 0.05, 0.2, 0.42);
      box(wood, 1.9, 0.16, 0.18, -0.15, 0.5, -0.5, -0.38);
      const rock = own(new THREE.DodecahedronGeometry(0.15));
      for (const [x, z, s] of [[-0.65, 0.15, 1], [-0.85, -0.2, 0.8], [-0.55, 0.42, 0.65], [-0.98, 0.25, 0.55]] as const) mesh(ore, rock, x, 0.11 * s, z).scale.setScalar(s);
    } else if (site.kind === "sealed_vault") {
      box(iron, 0.95, 1.25, 0.7, 0, 0.63, 0);
      box(rust, 0.8, 1.08, 0.04, 0, 0.63, 0.37);
      mesh(brass, own(new THREE.TorusGeometry(0.19, 0.035, 6, 14)), 0, 0.72, 0.42);
      box(brass, 0.36, 0.04, 0.04, 0, 0.72, 0.42, 0.78); box(brass, 0.36, 0.04, 0.04, 0, 0.72, 0.42, -0.78);
      for (const y of [0.18, 1.08]) box(brass, 0.99, 0.07, 0.74, 0, y, 0); // straps round the whole safe: it reads from any side
    } else {
      box(wood, 1.2, 0.08, 0.6, 0, 0.74, 0);
      for (const x of [-0.52, 0.52]) for (const z of [-0.22, 0.22]) box(wood, 0.08, 0.72, 0.08, x, 0.36, z);
      box(iron, 0.62, 0.36, 0.3, -0.18, 0.97, 0);
      this.lit.push(box(this.glow(0x7dffb0), 0.22, 0.09, 0.02, -0.26, 1.02, 0.16));
      mesh(iron, own(new THREE.CylinderGeometry(0.008, 0.008, 0.7, 4)), -0.42, 1.45, -0.08);
      box(rust, 0.34, 0.45, 0.34, 0.2, 0.23, 0.55, 0, 0.5);
    }
    // the lantern: what you see from down the drift
    const lx = 0.62, ly = site.kind === "radio_room" ? 0.93 : 0.2, lz = site.kind === "radio_room" ? 0.05 : 0.5;
    box(iron, 0.17, 0.05, 0.17, lx, ly - 0.15, lz); box(iron, 0.17, 0.05, 0.17, lx, ly + 0.13, lz);
    this.lit.push(box(this.glow(WARM), 0.11, 0.22, 0.11, lx, ly - 0.01, lz));
    this.halo = this.glow(WARM, { transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true });
    this.lit.push(mesh(this.halo, own(fadedDisc(1.5)), 0.2, 0.03, 0.1));
    this.apply(site.done);
  }

  private lam(color: number, kind: TexKind) { const map = this.tex.get(kind), m = new THREE.MeshLambertMaterial({ color, map, flatShading: true, emissive: color, emissiveMap: map, emissiveIntensity: 0.1 }); this.mats.push(m); return m; }
  private glow(color: number, o: THREE.MeshBasicMaterialParameters = {}) { const m = new THREE.MeshBasicMaterial({ color, ...o }); this.mats.push(m); return m; }

  /** Once the choice is made the lantern is out, so a searched room reads as searched. */
  apply(done: boolean) { this.site.done = done; for (const o of this.lit) o.visible = !done; }

  update(dt: number) { this.t += dt; if (!this.site.done) this.halo.opacity = 0.2 + Math.sin(this.t * 7.3) * 0.02 + Math.sin(this.t * 2.1) * 0.03; }

  dispose() { this.group.removeFromParent(); for (const m of this.mats) m.dispose(); for (const g of this.geos) g.dispose(); this.tex.dispose(); }
}

/** A flat pool of light: bright in the middle, gone at the rim. */
function fadedDisc(r: number) {
  const g = new THREE.CircleGeometry(r, 20).rotateX(-Math.PI / 2);
  const p = g.attributes.position!, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const k = Math.hypot(p.getX(i), p.getZ(i)) < 0.01 ? 1 : 0; col.set([k, k, k], i * 3); }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}
