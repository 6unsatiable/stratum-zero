import { stepPlayer, type BlockFn, type Level, type Vec3 } from "@stratum/shared";

/**
 * Client-side prediction using shared stepPlayer (identical to server authority).
 *
 *   const pred = new Prediction(level, spawnX, spawnZ);
 *   const pkt = pred.apply({ move, yaw, pitch, headlamp, crouch, sprint }, dt);  // returns the ClientMsg "input" to send
 *   ws.send(pkt);
 *   // on each snapshot:
 *   pred.reconcile(snap.ackSeq, snap.self.pos);
 *   camera.position.set(pred.x, eye, pred.z)  // use pred.renderPos() for smoothed visuals
 */
export interface InputFrame { move: [number, number]; yaw: number; pitch: number; headlamp: boolean; crouch: boolean; sprint: boolean; lampLow?: boolean }
export interface PendingInput extends InputFrame { seq: number; dt: number }
export type InputPacket = PendingInput & { t: "input" };

export class Prediction {
  x: number; z: number;
  seq = 0;
  speedMult = 1;
  blocked?: BlockFn;
  /** corrections smaller than this (metres) are ignored to avoid jitter */
  epsilon = 0.04;
  private pending: PendingInput[] = [];
  private errX = 0; private errZ = 0;

  constructor(public level: Level, x: number, z: number) { this.x = x; this.z = z; }

  setLevel(level: Level, x: number, z: number) { this.level = level; this.reset(x, z); }
  reset(x: number, z: number) { this.x = x; this.z = z; this.pending.length = 0; this.errX = this.errZ = 0; }
  setSpeedMult(m: number) { this.speedMult = m; }
  setBlocker(b?: BlockFn) { this.blocked = b; }

  /** Apply local input immediately; returns the packet to send. dt is clamped to 100ms like the server should. */
  apply(i: InputFrame, dt: number): InputPacket {
    dt = Math.min(dt, 0.1);
    const p: PendingInput = { seq: ++this.seq, dt, move: [i.move[0], i.move[1]], yaw: i.yaw, pitch: i.pitch, headlamp: i.headlamp, crouch: i.crouch, sprint: i.sprint, lampLow: i.lampLow };
    const [nx, nz] = stepPlayer(this.level, this.x, this.z, p, dt, this.speedMult, this.blocked);
    this.x = nx; this.z = nz;
    this.pending.push(p);
    if (this.pending.length > 120) this.pending.shift();
    return { t: "input", ...p };
  }

  /** Where `dt` seconds of this input would put you, without committing it: drawn between steps so movement follows the thumb at once. */
  preview(i: Pick<InputFrame, "move" | "yaw" | "sprint" | "crouch">, dt: number): [number, number] {
    return stepPlayer(this.level, this.x, this.z, i, dt, this.speedMult, this.blocked);
  }

  /** Drop acked inputs, snap to the authoritative position and replay the rest. */
  reconcile(ackSeq: number, serverPos: Vec3 | [number, number]) {
    while (this.pending.length && this.pending[0]!.seq <= ackSeq) this.pending.shift();
    const sx = serverPos[0], sz = serverPos.length === 3 ? serverPos[2]! : serverPos[1]!;
    let x = sx, z = sz;
    for (const p of this.pending) [x, z] = stepPlayer(this.level, x, z, p, p.dt, this.speedMult, this.blocked);
    const ex = x - this.x, ez = z - this.z;
    const err = Math.hypot(ex, ez);
    if (err < this.epsilon) return;
    if (err > 3) { this.x = x; this.z = z; this.errX = this.errZ = 0; return; } // teleport (elevator, respawn)
    this.errX -= ex; this.errZ -= ez; // visual offset that decays; sim position snaps
    this.x = x; this.z = z;
  }

  /** Position for rendering: sim position plus decaying correction offset. Call every frame with dt. */
  renderPos(dt = 0): [number, number] {
    const k = Math.exp(-dt * 12);
    this.errX *= k; this.errZ *= k;
    if (Math.abs(this.errX) < 1e-3) this.errX = 0;
    if (Math.abs(this.errZ) < 1e-3) this.errZ = 0;
    return [this.x + this.errX, this.z + this.errZ];
  }

  get pendingCount() { return this.pending.length; }

  /** False once the sprinting the server has not yet answered for has used up the stamina it last reported (22/s, as GameRoom drains it). */
  canSprint(stamina: number): boolean {
    let t = 0;
    for (const p of this.pending) if (p.sprint && Math.hypot(p.move[0], p.move[1]) > 0.1) t += p.dt;
    return stamina - 22 * t > 0;
  }
}
