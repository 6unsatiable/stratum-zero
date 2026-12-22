/** The muster board on the bottom floor: twelve hooks on the wall nearest the lift, hung with the tags you hold. Walk-through decor. */
import * as THREE from "three";
import { CELL_SIZE, Cell, LAMP_TAGS, type Level } from "@stratum/shared";

/** The nearest wall face in a straight line from (x, z): where to hang it and which way it looks. */
export function boardSpot(level: Level, x: number, z: number): { x: number; z: number; yaw: number } | null {
  const cx = Math.floor(x / CELL_SIZE), cy = Math.floor(z / CELL_SIZE);
  let best: { d: number; x: number; z: number; yaw: number } | null = null;
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
    for (let d = 1; d <= 6; d++) {
      const nx = cx + dx * d, ny = cy + dy * d;
      if (nx >= 0 && ny >= 0 && nx < level.w && ny < level.h && level.cells[ny * level.w + nx] !== Cell.Wall) continue;
      if (!best || d < best.d) best = {
        d, yaw: Math.atan2(-dx, -dy),
        x: (cx + 0.5 + dx * (d - 0.5)) * CELL_SIZE - dx * 0.08, z: (cy + 0.5 + dy * (d - 0.5)) * CELL_SIZE - dy * 0.08,
      };
      break;
    }
  }
  return best && { x: best.x, z: best.z, yaw: best.yaw };
}

export function buildMusterBoard(level: Level, x: number, z: number, held: readonly number[]): THREE.Mesh | null {
  const spot = boardSpot(level, x, z);
  const c = document.createElement("canvas"); c.width = 512; c.height = 320;
  const g = c.getContext("2d");
  if (!spot || !g) return null;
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
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5), new THREE.MeshLambertMaterial({ map, color: 0x6e6a62 }));
  mesh.position.set(spot.x, 1.5, spot.z); mesh.rotation.y = spot.yaw; mesh.name = "muster-board";
  return mesh;
}
export function disposeBoard(m: THREE.Mesh): void {
  m.removeFromParent(); m.geometry.dispose();
  const mat = m.material as THREE.MeshLambertMaterial; mat.map?.dispose(); mat.dispose();
}
