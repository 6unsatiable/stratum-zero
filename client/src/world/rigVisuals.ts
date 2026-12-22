/** Boss-arena traps (shared/arenaRigs.ts): a chalk ring, a load hung over it, and the winch with its plate and lamp. */
import * as THREE from "three";
import { CEILING_HEIGHT, RIG, arenaRigs, type Level } from "@stratum/shared";
import { TextureSet } from "./textures";

const HANG_Y = CEILING_HEIGHT - 0.55, REST_Y = 0.35, FALL_S = 0.16;

interface One { load: THREE.Group; chain: THREE.Mesh; ring: THREE.MeshBasicMaterial; lamp: THREE.MeshBasicMaterial; state: "ready" | "arming" | "down"; t: number }

export class RigVisuals {
  readonly group = new THREE.Group();
  private rigs: One[] = [];
  private geos: Array<{ dispose(): void }> = [];
  private mats: THREE.Material[] = [];
  private raf = 0;
  private last = 0;

  /** `molten`: the deep floor pours from a furnace ladle instead of dropping roof rock. */
  constructor(level: Level, private molten: boolean) {
    this.group.userData.fogCull = true; // cull by each part's own position: the group sits at the world origin
    const geo = <T extends THREE.BufferGeometry>(g: T) => (this.geos.push(g), g);
    const mat = <T extends THREE.Material>(m: T) => (this.mats.push(m), m);
    const iron = mat(new THREE.MeshLambertMaterial({ color: 0x3a342e }));
    const tex = new TextureSet(level.seed);
    this.geos.push(tex); // freed with the geometry
    const stone = mat(new THREE.MeshLambertMaterial({ color: 0x8a8078, map: tex.get("coal"), flatShading: true })); // textured rock, not a pale cut-out
    const melt = mat(new THREE.MeshBasicMaterial({ color: 0xff7a26 }));
    const rock = geo(new THREE.DodecahedronGeometry(0.55)), pot = geo(new THREE.CylinderGeometry(0.85, 0.55, 0.8, 9, 1, true)), pool = geo(new THREE.CircleGeometry(0.8, 9));
    const link = geo(new THREE.CylinderGeometry(0.04, 0.04, 1, 5)), ringG = geo(new THREE.RingGeometry(RIG.radius - 0.16, RIG.radius, 40));
    const plate = geo(new THREE.BoxGeometry(1.2, 0.06, 1.2)), post = geo(new THREE.BoxGeometry(0.16, 1.1, 0.16)), wheel = geo(new THREE.TorusGeometry(0.28, 0.05, 5, 12)), bulb = geo(new THREE.BoxGeometry(0.14, 0.14, 0.14));
    const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); parent.add(o); return o; };
    for (const r of arenaRigs(level)) {
      const load = new THREE.Group(); load.position.set(r.x, HANG_Y, r.z); this.group.add(load);
      if (molten) {
        add(load, pot, iron, 0, 0, 0); add(load, pool, melt, 0, 0.3, 0).rotation.x = -Math.PI / 2;
      } else for (const [x, y, z, s] of [[0, 0, 0, 1.25], [0.6, 0.1, 0.3, 0.8], [-0.55, -0.05, 0.25, 0.9], [0.1, 0.15, -0.6, 0.75]] as const) add(load, rock, stone, x, y, z).scale.setScalar(s);
      const chain = add(this.group, link, iron, r.x, (CEILING_HEIGHT + 0.4 + HANG_Y) / 2, r.z); chain.scale.y = CEILING_HEIGHT + 0.4 - HANG_Y; // up into the raised rock
      const ring = mat(new THREE.MeshBasicMaterial({ color: 0xd8c9a0, transparent: true, opacity: 0.35, depthWrite: false }));
      add(this.group, ringG, ring, r.x, 0.03, r.z).rotation.x = -Math.PI / 2;
      add(this.group, plate, iron, r.wx, 0.03, r.wz);
      add(this.group, post, iron, r.wx, 0.55, r.wz);
      add(this.group, wheel, iron, r.wx, 0.95, r.wz).rotation.y = Math.PI / 2;
      const lamp = mat(new THREE.MeshBasicMaterial({ color: 0xffb84a }));
      add(this.group, bulb, lamp, r.wx, 1.22, r.wz);
      this.rigs.push({ load, chain, ring, lamp, state: "ready", t: 0 });
    }
  }

  onFx(kind: string, i: number): void {
    const r = this.rigs[i]; if (!r) return;
    r.t = 0;
    r.state = kind === "rig_arm" ? "arming" : kind === "rig_drop" ? "down" : "ready";
    r.lamp.color.setHex(r.state === "ready" ? 0xffb84a : r.state === "arming" ? 0xff3b2a : 0x2a1c12);
    if (r.state === "ready") { r.load.position.y = HANG_Y; r.ring.color.setHex(0xd8c9a0); r.ring.opacity = 0.35; r.chain.visible = true; }
    this.wake();
  }

  /** Animate only while something is moving. */
  private wake(): void {
    if (this.raf) return;
    this.last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
      let busy = false;
      for (const r of this.rigs) {
        r.t += dt;
        if (r.state === "arming") { // the ring burns red, faster and faster, and the load jerks on its chain
          busy = true;
          r.ring.color.setHex(0xff3b2a); r.ring.opacity = 0.45 + 0.45 * Math.abs(Math.sin(r.t * r.t * 14));
          r.load.position.y = HANG_Y + Math.sin(r.t * 55) * 0.035;
        } else if (r.state === "down" && r.t < FALL_S + dt) {
          busy = true; r.chain.visible = false;
          const k = Math.min(1, r.t / FALL_S);
          r.load.position.y = HANG_Y + (REST_Y - HANG_Y) * k * k;
          r.ring.opacity = 0.15; r.ring.color.setHex(this.molten ? 0xff7a26 : 0x8a7a62);
        }
      }
      this.raf = busy ? requestAnimationFrame(step) : 0;
    };
    this.raf = requestAnimationFrame(step);
  }

  dispose(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.group.removeFromParent();
    this.geos.forEach((g) => g.dispose()); this.mats.forEach((m) => m.dispose());
  }
}
