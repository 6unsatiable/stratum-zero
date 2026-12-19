import { h } from "./dom";
import { prefs } from "../game/prefs";

/**
 * Directional damage edge arcs (B10).
 * World convention (shared/movement.ts): yaw 0 looks toward -Z, forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw).
 * Returns angle in radians where 0 = top (ahead), +PI/2 = right, -PI/2 = left, ±PI = bottom (behind).
 */
export function relativeDamageAngle(px: number, pz: number, yaw: number, sx: number, sz: number): number | null {
  const dx = sx - px, dz = sz - pz;
  if (dx * dx + dz * dz < 1e-4) return null;
  const fwd = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
  const rgt = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
  return Math.atan2(rgt, fwd);
}

interface ArcSlot { el: HTMLElement; age: number; life: number; angleDeg: number }
const MAX_ARCS = 4;

/** Pooled directional damage arc layer mounted inside the HUD element (zero per-frame allocations). */
export class DamageArcLayer {
  readonly el = h("div", { class: "dmg-arcs", "aria-hidden": "true" });
  private slots: ArcSlot[] = [];

  /** Spawn a directional arc toward `(sx, sz)` from player `(px, pz, yaw)`. No-op if source position is absent/coincident. */
  show(px: number, pz: number, yaw: number, sx: number, sz: number, opts: { phantom?: boolean; strength?: number } = {}): number | null {
    if (opts.phantom && prefs.data.scare !== 0) return null; // hallucinated damage arcs are a scare: Soft/Off never show them
    const rad = relativeDamageAngle(px, pz, yaw, sx, sz);
    if (rad === null) return null;
    const deg = (rad * 180) / Math.PI;
    let slot = this.slots.find((s) => s.age >= s.life);
    if (!slot) {
      if (this.slots.length < MAX_ARCS) {
        const el = h("div", { class: "dmg-arc" });
        this.el.append(el);
        slot = { el, age: 0, life: 0.7, angleDeg: deg };
        this.slots.push(slot);
      } else {
        slot = this.slots.reduce((a, b) => (a.age > b.age ? a : b));
      }
    }
    const life = prefs.data.reducedFlicker ? 0.45 : 0.7;
    const op = Math.min(0.85, (opts.strength ?? 0.75) * (prefs.data.reducedFlicker ? 0.65 : 1) * (prefs.data.scare === 0 ? 1 : 0.7)); // real hits keep a toned-down arc under Soft/Off (it is directional info, not a jump scare)
    slot.age = 0; slot.life = life; slot.angleDeg = deg;
    slot.el.className = `dmg-arc${opts.phantom ? " phantom" : ""}`;
    slot.el.style.transform = `translate(-50%, -50%) rotate(${deg.toFixed(1)}deg)`;
    slot.el.style.opacity = String(op);
    slot.el.style.display = "block";
    return deg;
  }

  tick(dt: number) {
    for (const s of this.slots) {
      if (s.age >= s.life) continue;
      s.age += dt;
      if (s.age >= s.life) { s.el.style.display = "none"; s.el.style.opacity = "0"; continue; }
      const k = 1 - s.age / s.life;
      s.el.style.opacity = String((k * k * (prefs.data.reducedFlicker ? 0.6 : 0.85)).toFixed(3));
    }
  }

  clear() {
    for (const s of this.slots) { s.age = s.life; s.el.style.display = "none"; s.el.style.opacity = "0"; }
  }

  /** Test/inspection helper: currently active arc angles in degrees. */
  activeAngles(): number[] { return this.slots.filter((s) => s.age < s.life).map((s) => s.angleDeg); }
}
