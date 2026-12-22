import type { AudioEngine } from "../engine/audio";
import { clamp } from "./dsp";

/** Minimal entity shape (EntityView / snapshot entity). */
export interface AEnt { id: string; archetype: string; scope?: string; pos: readonly [number, number, number]; anim?: string; alert?: number; hp?: number; maxHp?: number; boss?: boolean }
/**
 * Music pressure derived from SHARED enemies. `boss`: a (mini-)boss is awake within BOSS_R; `boss2`: that boss is below half hp (bossHp01 = its hp 0..1, 1 when none);
 * `foreman`: the Foreman is within earshot (FOREMAN_R) whether or not he hunts; `chase`: he is hunting. Wire these straight into audio.setMusicState (they are
 * plain booleans; the music engine does its own on/off hysteresis).
 */
export interface Pressure { threat: number; chase: boolean; boss: boolean; boss2: boolean; foreman: boolean; bossHp01: number }
export const BOSS_R = 42, FOREMAN_R = 48;
/** Hear before you see: signature sounds carry past the visible range (fx/enemyVisibility FAR_M = 18 m), and repeat faster once the enemy is beyond sight. */
export const HEARD_R = 40, UNSEEN_M = 14;

const IDLE: Record<string, [number, number]> = {
  shadow_tall: [7, 14], eye_cluster: [5, 11], static_husk: [4, 9], mimic: [9, 18], whisperer: [5, 10], grinning_man: [8, 15], spiral_hound: [3, 6], foreman: [2.4, 2.8], occupant: [6, 12],
  lamp_eater: [6, 11], hollow_miner: [99, 99], tessellate: [7, 13], scrivener: [3, 6], surveyor: [4, 8], tick_heap: [2, 4], weight: [8, 14], shadowcaster: [4, 7],
};
interface S { idle: number; alert: number; anim: string; x: number; z: number; step: number; chain: number; voice: number; seen: number; told: boolean }

/**
 * Drives per-entity vocalisations (positional, HRTF) and derives music pressure from SHARED enemies only
 * (private hallucination entities never raise music tension; they have their own audio cues from the server).
 * Allocation-free per frame once entries exist; a global cooldown caps vocal bursts.
 */
export class EnemyAudio {
  private st = new Map<string, S>(); private frame = 0; private cd = 0; private introCd = 0; private foremanSaw = false;
  /** Fired with the position the first time an enemy is heard (captions carry the same cue). */
  onFirstHeard: ((pos: readonly [number, number, number]) => void) | null = null;
  private out: Pressure = { threat: 0, chase: false, boss: false, boss2: false, foreman: false, bossHp01: 1 };
  private pos: [number, number, number] = [0, 0, 0];
  private rel: [number, number, number] = [0, 0, 0];

  update(dt: number, ents: readonly AEnt[], px: number, pz: number, audio: AudioEngine): Pressure {
    this.frame++; this.cd -= dt; this.introCd -= dt;
    let calm = 1, chase = false, fdist = Infinity, near = 0, bossD = Infinity, bossHp = 1;
    for (const e of ents) {
      if (e.scope === "private") continue;
      const dx = e.pos[0] - px, dz = e.pos[2] - pz, d = Math.hypot(dx, dz), al = e.alert ?? 0, fore = e.archetype === "foreman";
      const w = Math.pow(clamp(1 - d / 24), 1.5) * (0.55 + 0.45 * al) * (fore ? 1.35 : 1);
      calm *= 1 - clamp(w);
      if (fore) fdist = Math.min(fdist, d);
      if (e.boss && !fore && d < bossD) { bossD = d; bossHp = e.hp !== undefined && e.maxHp ? clamp(e.hp / e.maxHp) : 1; }
      if (!fore) near = Math.max(near, w);
      if (fore && (d < 22 || (al > 0.3 && d < 42))) chase = true;
      let s = this.st.get(e.id);
      if (!s) { s = { idle: 1 + Math.random() * 4, alert: al, anim: e.anim ?? "", x: e.pos[0], z: e.pos[2], step: 0, chain: 0, voice: 4, seen: this.frame, told: false }; this.st.set(e.id, s); }
      s.seen = this.frame;
      const spd = Math.hypot(e.pos[0] - s.x, e.pos[2] - s.z) / Math.max(dt, 1e-3); s.x = e.pos[0]; s.z = e.pos[2];
      if (d >= HEARD_R + 8) s.told = false;
      if (d < HEARD_R && this.cd <= 0) {
        this.pos[0] = e.pos[0]; this.pos[1] = 1.2; this.pos[2] = e.pos[2];
        const anim = e.anim ?? "";
        const atk = anim.includes("attack") && !s.anim.includes("attack");
        const tell = (anim.includes("tell") || anim.includes("windup")) && !(s.anim.includes("tell") || s.anim.includes("windup"));
        if (atk) { s.told = true; audio.enemy(e.archetype, "attack", this.pos); this.cd = 0.3; }
        else if (tell) { audio.dropout(0.8); audio.enemy(e.archetype, "alert", this.pos); this.cd = 0.25; }
        else if (al >= 0.5 && s.alert < 0.5) { if (!fore) audio.silence(0.9, 4); audio.enemy(e.archetype, "alert", this.pos); this.cd = 0.3; s.idle = 2; }
        else if (!s.told && this.introCd <= 0 && e.archetype !== "hollow_miner") { // its signature sound arrives first, well beyond sight
          s.told = true; audio.enemy(e.archetype, "idle", this.pos); this.onFirstHeard?.(this.pos); this.introCd = 0.2; // its own clock: an introduction never swallows a tell
          const r = IDLE[e.archetype] ?? [6, 12]; s.idle = r[0] + Math.random() * (r[1] - r[0]);
        } else {
          s.idle -= dt * (1 + al) * (d > UNSEEN_M ? 1.7 : 1); // beyond sight: the sound is the only warning, so it comes sooner
          if (s.idle <= 0) { const r = IDLE[e.archetype] ?? [6, 12]; s.idle = r[0] + Math.random() * (r[1] - r[0]); audio.enemy(e.archetype, "idle", this.pos); this.cd = 0.25; }
        }
        if (fore && spd > 1 && d < 40) {
          s.step -= dt;
          if (s.step <= 0) { s.step = 0.3 + clamp(d / 40) * 0.5; this.pos[1] = 0.1; audio.playAt(this.pos, "thud"); }
          s.chain -= dt; // chain volume scales ~1/dist: closer = louder, more frequent
          if (s.chain <= 0) { s.chain = 1.2 + clamp(d / 30) * 3; this.rel[0] = e.pos[0] - px; this.rel[1] = 0.6; this.rel[2] = e.pos[2] - pz; audio.playHallucination("chain", this.rel, 0.9, 500 + 300 * (1 - clamp(d / 30))); }
        }
        if (e.archetype === "mimic" && d < 12 && !anim.includes("attack")) { s.voice -= dt; if (s.voice <= 0) { s.voice = 7 + Math.random() * 8; this.rel[0] = e.pos[0] - px; this.rel[1] = 1.5; this.rel[2] = e.pos[2] - pz; audio.playHallucination("reverse_voice", this.rel, 1, 1100); } }
      }
      s.alert = al; s.anim = e.anim ?? "";
    }
    if (this.frame % 120 === 0) for (const [id, s] of this.st) if (this.frame - s.seen > 120) this.st.delete(id);
    this.out.threat = 1 - calm; this.out.chase = chase; this.out.foreman = fdist < FOREMAN_R;
    if (this.out.foreman && !this.foremanSaw) { this.foremanSaw = true; audio.silence(0.95, 3.0); } // B15: 3s pre-burst silence
    else if (fdist >= FOREMAN_R + 8) this.foremanSaw = false;
    this.out.boss = bossD < BOSS_R; this.out.bossHp01 = this.out.boss ? bossHp : 1; this.out.boss2 = this.out.boss && bossHp < 0.5;
    audio.setThreat(this.out.threat, fdist);
    void near;
    return this.out;
  }
  reset() { this.st.clear(); this.foremanSaw = false; }
}
