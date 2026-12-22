/**
 * The muster room, the end of the descent (the hall level gen opens around the bottom lift): the board with the tags you hold,
 * one lamp on the wall for each of the last shift (lit if you found their tag), timber arches and a chalk ring round the lift.
 * Everything hangs on walls, overhead or flat on the floor, so nothing needs a collider.
 */
import * as THREE from "three";
import { CELL_SIZE, Cell, LAMP_TAGS, type Level } from "@stratum/shared";

export interface WallSpot { x: number; z: number; yaw: number }

/** Every wall face around the hall, in order round it: where to hang something and which way it looks. */
export function hallWalls(level: Level): WallSpot[] {
  const hall = level.hall;
  if (!hall) return [];
  const rock = (x: number, y: number) => x < 0 || y < 0 || x >= level.w || y >= level.h || level.cells[y * level.w + x] === Cell.Wall;
  const out: WallSpot[] = [];
  const face = (cx: number, cy: number, dx: number, dy: number) => {
    if (!rock(cx, cy) && rock(cx + dx, cy + dy)) out.push({ x: (cx + 0.5 + dx * 0.495) * CELL_SIZE, z: (cy + 0.5 + dy * 0.495) * CELL_SIZE, yaw: Math.atan2(-dx, -dy) });
  };
  for (let i = 0; i < hall.w; i++) face(hall.x + i, hall.y, 0, -1);
  for (let i = 0; i < hall.h; i++) face(hall.x + hall.w - 1, hall.y + i, 1, 0);
  for (let i = hall.w - 1; i >= 0; i--) face(hall.x + i, hall.y + hall.h - 1, 0, 1);
  for (let i = hall.h - 1; i >= 0; i--) face(hall.x, hall.y + i, -1, 0);
  return out;
}

function boardMesh(held: readonly number[]): THREE.Mesh | null {
  const c = document.createElement("canvas"); c.width = 512; c.height = 320;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#3a2c1e"; g.fillRect(0, 0, 512, 320);
  g.textAlign = "center"; g.fillStyle = "#e8dcc0"; g.font = "bold 40px serif"; g.fillText("MUSTER  -  LAST SHIFT", 256, 46);
  LAMP_TAGS.forEach((t, i) => {
    const px = 70 + (i % 4) * 124, py = 110 + Math.floor(i / 4) * 80;
    g.fillStyle = "#777"; g.beginPath(); g.arc(px, py - 26, 5, 0, Math.PI * 2); g.fill();
    if (!held.includes(t.floor)) return;
    g.fillStyle = "#c9a24b"; g.beginPath(); g.arc(px, py, 26, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#e8dcc0"; g.font = "bold 26px serif"; g.fillText(t.name, px, py + 46);
  });
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(3, 1.85), new THREE.MeshBasicMaterial({ map, color: 0xb8ad98, fog: false }));
}

function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  r.addColorStop(0, "rgba(255,200,110,0.9)"); r.addColorStop(0.35, "rgba(255,150,60,0.35)"); r.addColorStop(1, "rgba(255,120,40,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Null on any floor without the hall. No real lights (they would recompile every shader); the lamps glow by themselves. */
export function buildMusterRoom(level: Level, held: readonly number[]): THREE.Group | null {
  const walls = hallWalls(level), hall = level.hall;
  if (!hall || walls.length === 0) return null;
  const group = new THREE.Group(); group.name = "muster-room";
  const put = (o: THREE.Object3D, s: WallSpot, y: number, off = 0) => {
    o.position.set(s.x + Math.sin(s.yaw) * off, y, s.z + Math.cos(s.yaw) * off); o.rotation.y = s.yaw; group.add(o);
  };

  // the board takes the middle of the longest straight run of wall
  let at = 0, len = 0;
  for (let i = 0, j = 0; i < walls.length; i = j) {
    for (j = i + 1; j < walls.length && walls[j]!.yaw === walls[i]!.yaw; j++);
    if (j - i > len) { len = j - i; at = i + Math.floor((j - i - 1) / 2); }
  }
  const board = boardMesh(held);
  if (board) {
    board.name = "muster-board"; put(board, walls[at]!, 1.55, 0.02);
    // the planks it is nailed to, set into the rock so no gap shows behind it
    put(new THREE.Mesh(new THREE.BoxGeometry(3.14, 1.99, 0.14), new THREE.MeshLambertMaterial({ color: 0x3a2a1c })), walls[at]!, 1.55, -0.06);
  }

  // twelve lamps round the room
  const spots = walls.filter((_, i) => i !== at);
  const glow = glowTexture();
  const lit = new THREE.MeshBasicMaterial({ color: 0xffe2a8, fog: false }), ember = new THREE.MeshBasicMaterial({ color: 0x5a2a18, fog: false }), dead = new THREE.MeshLambertMaterial({ color: 0x23201c });
  const halo = new THREE.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const bulb = new THREE.BoxGeometry(0.22, 0.32, 0.16), haloGeo = new THREE.PlaneGeometry(2, 2), poolGeo = new THREE.PlaneGeometry(2.6, 2.6), tagGeo = new THREE.BoxGeometry(0.2, 0.09, 0.03);
  const count = Math.min(LAMP_TAGS.length, spots.length);
  for (let i = 0; i < count; i++) {
    const s = spots[Math.floor((i * spots.length) / count)]!, on = held.includes(LAMP_TAGS[i]!.floor);
    put(new THREE.Mesh(bulb, on ? lit : ember), s, 2.05, 0.07);
    put(new THREE.Mesh(tagGeo, dead), s, 1.82, 0.012);
    if (on) {
      put(new THREE.Mesh(haloGeo, halo), s, 2.05, 0.22);
      const pool = new THREE.Mesh(poolGeo, halo); put(pool, s, 0.04, 0.9); pool.rotation.set(-Math.PI / 2, 0, 0);
    }
  }

  // timber arches across the hall, above head height
  const wood = new THREE.MeshLambertMaterial({ color: 0x4a3522 });
  const span = hall.w * CELL_SIZE, beam = new THREE.BoxGeometry(span, 0.22, 0.24);
  for (let k = 1; k < hall.h; k += 2) {
    const m = new THREE.Mesh(beam, wood); m.position.set(hall.x * CELL_SIZE + span / 2, 2.75, (hall.y + k + 0.5) * CELL_SIZE); group.add(m);
    for (let i = 1; i < hall.w; i += 2) { // hung from the roof: the hall may open onto a tunnel where a beam ends
      const rod = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.2, 0.06), wood); rod.position.set((hall.x + i) * CELL_SIZE, 3.45, m.position.z); group.add(rod);
    }
  }

  // the way up: pale light falling down the lift shaft, the one thing in the mine that is not lamplight
  const c = document.createElement("canvas"); c.width = 4; c.height = 64;
  const g = c.getContext("2d")!;
  const fade = g.createLinearGradient(0, 0, 0, 64);
  fade.addColorStop(0, "rgba(220,232,255,0.2)"); fade.addColorStop(1, "rgba(220,232,255,0.02)");
  g.fillStyle = fade; g.fillRect(0, 0, 4, 64);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 2.4, 3.6, 20, 1, true),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
  shaft.position.set((level.exit.x + 0.5) * CELL_SIZE, 1.8, (level.exit.y + 0.5) * CELL_SIZE); group.add(shaft);

  // chalk ring where the shift used to form up, round the lift
  const ring = new THREE.Mesh(new THREE.RingGeometry(CELL_SIZE * 1.85, CELL_SIZE * 1.93, 48), new THREE.MeshBasicMaterial({ color: 0x9a927e, transparent: true, opacity: 0.55, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.set((level.exit.x + 0.5) * CELL_SIZE, 0.03, (level.exit.y + 0.5) * CELL_SIZE); group.add(ring);
  return group;
}

export function disposeRoom(room: THREE.Group): void {
  room.removeFromParent();
  room.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    const mat = o.material as THREE.MeshBasicMaterial; mat.map?.dispose(); mat.dispose();
  });
}
