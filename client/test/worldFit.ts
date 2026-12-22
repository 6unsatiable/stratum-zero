// Static floor geometry must rest on something: no prop, decal or fitting may hang in the air.
import * as THREE from "three";
import { arenaRigs, planFloorStory, biomeForFloor, generateLevel, isWalkable, CELL_SIZE, CEILING_HEIGHT as H } from "@stratum/shared";

const ctx: any = new Proxy({}, { get: (_t, k) => k === "createImageData" || k === "getImageData"
  ? (a: number, b: number, c?: number, d?: number) => ({ width: c ?? a, height: d ?? b, data: new Uint8ClampedArray((c ?? a) * (d ?? b) * 4) })
  : k === "measureText" ? () => ({ width: 10 }) : k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern" ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
(globalThis as any).ImageData = class { data: Uint8ClampedArray; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } };
(globalThis as any).document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx }) };
const { ceilingLift } = await import("../src/world/shellGeometry");
const { FeatureVisuals } = await import("../src/world/featureVisuals");
const { FloorStory } = await import("../src/world/floorStoryVisuals");
const { RigVisuals } = await import("../src/world/rigVisuals");
const { EventRoomVisual } = await import("../src/world/eventRoomVisual");
const { buildMusterRoom } = await import("../src/world/musterBoard");
const { buildFloorMesh } = await import("../src/world/meshBuilder");

interface Part { min: number[]; max: number[]; name: string; tris: number }
/** connected pieces of every mesh under `root` (welded by position), in world space */
function parts(root: THREE.Object3D): Part[] {
  root.updateMatrixWorld(true);
  const out: Part[] = [], v = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.scale.y < 0 || (o.parent && o.parent.scale.y < 0)) return;
    if ((m.material as THREE.Material).blending === THREE.AdditiveBlending && m.name !== "composition-glow") return; // a halo of light is not an object
    const pos = m.geometry.getAttribute("position"), idx = m.geometry.index;
    if (m.geometry.getAttribute("color") && /shell/.test(m.name)) return;
    const n = idx ? idx.count : pos.count, key = new Map<string, number>(), ids: number[] = [], par: number[] = [], pts: number[][] = [];
    const find = (a: number): number => { while (par[a] !== a) a = par[a] = par[par[a]!]!; return a; };
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
      const k = `${Math.round(v.x * 200)},${Math.round(v.y * 200)},${Math.round(v.z * 200)}`;
      let id = key.get(k);
      if (id === undefined) { id = par.length; key.set(k, id); par.push(id); pts.push([v.x, v.y, v.z]); }
      ids.push(id);
    }
    for (let i = 0; i < n; i += 3) for (const j of [1, 2]) par[find(ids[i + j]!)] = find(ids[i]!);
    const byRoot = new Map<number, Part>();
    for (let i = 0; i < pts.length; i++) {
      const r = find(i), p = pts[i]!;
      let q = byRoot.get(r);
      if (!q) byRoot.set(r, q = { min: [...p], max: [...p], name: m.name || srcName(o), tris: 0 });
      for (let a = 0; a < 3; a++) { q.min[a] = Math.min(q.min[a]!, p[a]!); q.max[a] = Math.max(q.max[a]!, p[a]!); }
    }
    for (let i = 0; i < n; i += 3) byRoot.get(find(ids[i]!))!.tris++;
    out.push(...byRoot.values());
  });
  return out;
}

const TOL = 0.035;
function srcName(o: THREE.Object3D): string { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name) return p.name; return "?"; }
export function floating(level: ReturnType<typeof generateLevel>, root: THREE.Object3D): Part[] {
  const all = parts(root);
  const open = (x: number, y: number) => isWalkable(level, x, y);
  const grid2 = { cellSize: CELL_SIZE, height: H, walkable: open };
  const onShell = (p: Part) => {
    const roof = H + ceilingLift(grid2, biomeForFloor(level.floor), (p.min[0]! + p.max[0]!) / 2, (p.min[2]! + p.max[2]!) / 2);
    if (p.min[1]! <= 0.07 || p.max[1]! >= roof - 0.07) return true;
    // a wall plane: the box reaches a cell edge that has rock behind it
    const W = 0.08;
    for (let cx = Math.floor((p.min[0]! - W) / CELL_SIZE); cx <= Math.floor((p.max[0]! + W) / CELL_SIZE); cx++)
      for (let cz = Math.floor((p.min[2]! - W) / CELL_SIZE); cz <= Math.floor((p.max[2]! + W) / CELL_SIZE); cz++)
        if (!open(cx, cz)) return true;
    return false;
  };
  const grid = new Map<string, number[]>();
  all.forEach((p, i) => {
    for (let x = Math.floor(p.min[0]! / 2); x <= Math.floor(p.max[0]! / 2); x++) for (let z = Math.floor(p.min[2]! / 2); z <= Math.floor(p.max[2]! / 2); z++) {
      const k = `${x},${z}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
    }
  });
  const held = all.map(onShell), queue = all.map((_, i) => i).filter((i) => held[i]);
  while (queue.length) {
    const a = all[queue.pop()!]!;
    for (let x = Math.floor(a.min[0]! / 2); x <= Math.floor(a.max[0]! / 2); x++) for (let z = Math.floor(a.min[2]! / 2); z <= Math.floor(a.max[2]! / 2); z++)
      for (const j of grid.get(`${x},${z}`) ?? []) {
        if (held[j]) continue;
        const b = all[j]!;
        if ([0, 1, 2].every((k) => a.min[k]! - TOL <= b.max[k]! && b.min[k]! - TOL <= a.max[k]!)) { held[j] = true; queue.push(j); }
      }
  }
  return all.filter((_, i) => !held[i]);
}

const seeds = Number(process.env.SEEDS ?? 3);
const seen = new Map<string, { n: number; ex: string }>();
let total = 0;
for (let floor = 1; floor <= 12; floor++) for (let seed = 1; seed <= seeds; seed++) {
  const level = generateLevel(seed, floor);
  const fm = buildFloorMesh(level, biomeForFloor(floor));
  const biome = biomeForFloor(floor);
  const extra = (name: string, g: THREE.Object3D) => { g.name = name; fm.group.add(g); };
  extra("feature", new FeatureVisuals(level, biome).group);
  extra("story", new FloorStory(planFloorStory(level, biome)).group);
  const muster = buildMusterRoom(level, [1, 2]);
  if (muster) extra("muster", muster);
  if (arenaRigs(level).length) { extra("rig-a", new RigVisuals(level, false).group); extra("rig-b", new RigVisuals(level, true).group); }
  for (const p of floating(level, fm.group)) {
    total++;
    const size = [0, 1, 2].map((a) => (p.max[a]! - p.min[a]!).toFixed(2));
    const k = `${p.name} ${size.join("x")}`;
    const e = seen.get(k) ?? { n: 0, ex: `floor ${floor} seed ${seed} at ${p.min.map((n) => n.toFixed(2))} to ${p.max.map((n) => n.toFixed(2))} roof ${(H + ceilingLift({ cellSize: CELL_SIZE, height: H, walkable: (x, y) => isWalkable(level, x, y) }, biomeForFloor(floor), (p.min[0]! + p.max[0]!) / 2, (p.min[2]! + p.max[2]!) / 2)).toFixed(2)}` };
    e.n++; seen.set(k, e);
  }
  fm.dispose();
}
// event room set pieces, each stood on its own in the middle of an open floor cell
for (const kind of ["sealed_vault", "collapsed_cart", "radio_room"] as const) {
  const level = generateLevel(1, 3), room = level.rooms.find((r) => r.kind === "spawn")!;
  const site = new EventRoomVisual({ kind, x: (room.x + room.w / 2) * CELL_SIZE, z: (room.y + room.h / 2) * CELL_SIZE, done: false } as never);
  for (const p of floating(level, site.group)) { total++; seen.set(`event ${kind} ${p.min.map((n) => n.toFixed(2))} ${p.max.map((n) => n.toFixed(2))}`, { n: 1, ex: "" }); }
}
for (const [k, e] of [...seen].sort((a, b) => b[1].n - a[1].n).slice(0, 60)) console.log(e.n, k, "|", e.ex);
console.log(`worldFit: ${total} floating pieces, ${seen.size} kinds`);
if (total) process.exit(1);
