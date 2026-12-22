/**
 * The first-shift scare: the lamp dies, someone is standing down the tunnel, the lamp dies again and they are in your face,
 * and then there is nothing there. Harmless, owner-only, loaded on demand. The server says when (fx "first_scare").
 * Soft (or reduced flicker) gets one short, distant sighting with no rush and no sting.
 */
import type { EntityView } from "../world/entityVisuals";
import type { AudioEngine } from "../engine/audio";

export interface LampScareEnv {
  pose(): { x: number; z: number };
  yaw(): number;
  turn(yaw: number): void;
  open(x: number, z: number): boolean;
  lamp: { blackout(seconds?: number, dimmerTo?: number): void; flicker(seconds?: number): void };
  audio: AudioEngine;
  shake(k: number): void;
  say(text: string): void;
}

const FAR_M = 8, NEAR_M = 1.7, GLIMPSE_M = 6; // a passing sighting has to read at once

/** How far the tunnel runs open from (x, z) along `yaw` (yaw 0 faces -z), capped at FAR_M. */
export function clearRunM(open: (x: number, z: number) => boolean, x: number, z: number, yaw: number): number {
  let d = 0;
  while (d < FAR_M && open(x - Math.sin(yaw) * (d + 0.5), z - Math.cos(yaw) * (d + 0.5))) d += 0.5;
  return d;
}

/** The heading nearest to `yaw` with room to stand someone well away, else the longest one. */
export function scareHeading(open: (x: number, z: number) => boolean, x: number, z: number, yaw: number): { yaw: number; run: number } {
  let best = { yaw, run: clearRunM(open, x, z, yaw) };
  for (let i = 1; i <= 8 && best.run < 5; i++) for (const s of [1, -1]) {
    const y = yaw + s * i * (Math.PI / 8), run = clearRunM(open, x, z, y);
    if (run > best.run + 0.4) best = { yaw: y, run };
  }
  return best;
}

export class LampScare {
  private t = 0;
  private step = 0;
  private figure: { x: number; z: number } | null = null;
  done = false;
  private readonly steps: Array<[number, () => void]>;

  /** `glimpse`: the short, distant sighting only, straight ahead, without turning the player. */
  constructor(private readonly env: LampScareEnv, soft: boolean, private readonly glimpse = false) {
    const { lamp, audio } = env;
    const p = env.pose();
    if (glimpse && clearRunM(env.open, p.x, p.z, env.yaw()) < 4) { // facing rock: the lamp only stutters
      this.steps = [[0, () => lamp.flicker(0.5)], [0.6, () => { this.done = true; }]];
      return;
    }
    this.steps = soft || glimpse ? [
      [0, () => lamp.blackout(0.7, 1)],
      [0.7, () => this.stand(glimpse ? GLIMPSE_M : FAR_M)],
      [1.9, () => { lamp.flicker(0.4); this.figure = null; }],
      [2.6, () => this.end()],
    ] : [
      [0, () => { lamp.blackout(1.4, 1); audio.silence(0.95, 5); }],
      [1.4, () => { this.stand(FAR_M); audio.heartbeat(0.7); }],
      [2.6, () => { lamp.blackout(0.9, 1); this.figure = null; audio.playHallucination("footsteps", [0, 0, -3], 1.5, 900); }],
      [3.5, () => { this.stand(NEAR_M); audio.jolt(2); env.shake(0.9); }],
      [4.4, () => { lamp.blackout(0.9, 1); this.figure = null; }],
      [5.3, () => lamp.flicker(0.5)],
      [6.5, () => this.end()],
    ];
  }

  private stand(wantM: number) {
    const { x, z } = this.env.pose();
    const yaw = this.env.yaw();
    const h = this.glimpse ? { yaw, run: clearRunM(this.env.open, x, z, yaw) } : scareHeading(this.env.open, x, z, yaw);
    if (!this.glimpse) this.env.turn(h.yaw); // the turn happens in the dark
    const d = Math.min(wantM, Math.max(1.2, h.run));
    this.figure = { x: x - Math.sin(h.yaw) * d, z: z - Math.cos(h.yaw) * d };
  }
  private end() { this.done = true; this.figure = null; this.env.say("Nobody there. Was there?"); }

  update(dt: number) {
    this.t += dt;
    while (this.step < this.steps.length && this.t >= this.steps[this.step]![0]) this.steps[this.step++]![1]();
  }

  /** The frame's entities, plus the figure while it is standing there. */
  entities(list: EntityView[]): EntityView[] {
    const f = this.figure; if (!f) return list;
    const p = this.env.pose();
    return [...list, { id: "lamp_scare", archetype: "occupant", scope: "private", pos: [f.x, 0, f.z], yaw: Math.atan2(f.x - p.x, f.z - p.z), anim: "idle" }];
  }
}
