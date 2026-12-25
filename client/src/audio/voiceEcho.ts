/**
 * "The mine borrows your voice": a few seconds of what someone said earlier comes back from the wrong place.
 *
 * Only voices whose owner turned it on are recorded (see ProximityVoice.sharers; your own when you are alone). Clips live in
 * this page's memory only: never uploaded, never saved, dropped when the owner turns it off, leaves, or voice stops.
 * Playback is local to one listener, so it is a private scare like any other.
 */

export const ECHO_MAX_CLIPS = 4;
export const ECHO_MIN_CLIP_S = 0.8;
export const ECHO_MAX_CLIP_S = 3.5;
/** a clip has to be this old before it comes back, so it is remembered rather than heard as lag */
export const ECHO_MIN_AGE_MS = 45_000;
const GAP_MS = 90_000, JITTER_MS = 90_000;
const SPEAK_RMS = 0.035, SILENCE_MS = 600;

export interface Clip { from: string; buf: AudioBuffer; at: number }

/** ms until the next borrowed voice, or null when it must never happen (Scares off). Soft comes half as often. */
export function echoDelay(scare: 0 | 1 | 2, roll: number): number | null {
  if (scare === 2) return null;
  return (GAP_MS + roll * JITTER_MS) * (scare === 1 ? 2 : 1);
}

/** Where it comes from: 9-15 m out, on the far side of the listener from where the speaker really is (behind you if unknown). */
export function echoSpot(me: { x: number; z: number; yaw: number }, speaker: { x: number; z: number } | undefined, roll: number): { x: number; z: number } {
  let dx = speaker ? me.x - speaker.x : Math.sin(me.yaw), dz = speaker ? me.z - speaker.z : Math.cos(me.yaw);
  const l = Math.hypot(dx, dz);
  if (l < 0.5) { dx = Math.sin(me.yaw); dz = Math.cos(me.yaw); } else { dx /= l; dz /= l; }
  const d = 9 + roll * 6;
  return { x: me.x + dx * d, z: me.z + dz * d };
}

export function pickClip(clips: readonly Clip[], now: number, roll: number): Clip | undefined {
  const old = clips.filter((c) => now - c.at >= ECHO_MIN_AGE_MS);
  return old[Math.floor(roll * old.length)];
}

/** What the listener needs for a borrowed voice to come back; null while nothing may play (lobby, dead, paused, floor 1). */
export interface EchoListener { me: { x: number; z: number; yaw: number }; scare: 0 | 1 | 2; where: (id: string) => { x: number; z: number } | undefined }

interface Tap { stream: MediaStream; src: MediaStreamAudioSourceNode; an: AnalyserNode; data: Float32Array<ArrayBuffer>; rec: MediaRecorder | null; startedAt: number; quietAt: number }

export class VoiceEcho {
  private taps = new Map<string, Tap>();
  private clips: Clip[] = [];
  private nextAt = 0;
  private playing: { from: string; src: AudioBufferSourceNode; out: GainNode } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private refresh: () => void = () => {};

  /** `dest`: the game's sfx bus, so the player's volume, mute and the death cut apply to borrowed voices too. */
  constructor(private ctx: () => AudioContext | null, private dest: () => AudioNode | null = () => null) {}

  /**
   * Run beside the voice mesh until `stop`. A timer, not the frame loop, so consent withdrawn in the lobby is honoured there too;
   * the returned function applies a change at once.
   */
  start(sources: () => ReadonlyArray<{ id: string; stream: MediaStream }>, listener: () => EchoListener | null, borrowed: (from: string) => void): () => void {
    this.refresh = () => this.sync(sources());
    this.timer ??= setInterval(() => {
      const now = performance.now();
      this.refresh(); this.listen(now);
      const l = listener(), from = l && this.haunt(now, l.scare, l.me, l.where);
      if (from) borrowed(from);
    }, 100);
    return this.refresh;
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.clear();
  }

  private silence(): void {
    const p = this.playing; this.playing = null;
    if (!p) return;
    p.out.disconnect(); // cuts the slap-back tail too
    try { p.src.stop(); } catch { /* finished */ }
  }

  /** Keep a recorder on exactly these voices; anything no longer allowed is forgotten, clips included. */
  sync(sources: ReadonlyArray<{ id: string; stream: MediaStream }>): void {
    const ctx = this.ctx(); if (!ctx || typeof MediaRecorder === "undefined") return;
    const want = new Map(sources.map((s) => [s.id, s.stream]));
    if (this.playing && !want.has(this.playing.from)) this.silence();
    for (const [id, t] of this.taps) if (want.get(id) !== t.stream) this.forget(id);
    if (this.clips.some((c) => !want.has(c.from))) this.clips = this.clips.filter((c) => want.has(c.from));
    for (const [id, stream] of want) {
      if (this.taps.has(id)) continue;
      const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
      an.fftSize = 512; src.connect(an);
      this.taps.set(id, { stream, src, an, data: new Float32Array(an.fftSize), rec: null, startedAt: 0, quietAt: 0 });
    }
  }

  private forget(id: string): void {
    const t = this.taps.get(id); if (!t) return;
    this.taps.delete(id);
    if (t.rec) { t.rec.onstop = null; try { t.rec.stop(); } catch { /* already stopped */ } }
    t.src.disconnect();
    this.clips = this.clips.filter((c) => c.from !== id);
  }

  clear(): void {
    for (const id of [...this.taps.keys()]) this.forget(id);
    this.clips = []; this.nextAt = 0;
    this.silence();
  }

  /** Per frame: cut what people say into short clips. */
  listen(now: number): void {
    for (const [id, t] of this.taps) {
      t.an.getFloatTimeDomainData(t.data);
      let s = 0; for (const v of t.data) s += v * v;
      const loud = Math.sqrt(s / t.data.length) >= SPEAK_RMS;
      if (loud) t.quietAt = now;
      if (!t.rec) { if (loud) this.record(id, t, now); }
      else if (t.rec.state === "recording" && (now - t.quietAt > SILENCE_MS || now - t.startedAt > ECHO_MAX_CLIP_S * 1000)) t.rec.stop();
    }
  }

  private record(id: string, t: Tap, now: number): void {
    let rec: MediaRecorder;
    try { rec = new MediaRecorder(t.stream); rec.start(); } catch { return; }
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.onstop = () => {
      t.rec = null;
      void new Blob(parts, { type: rec.mimeType }).arrayBuffer().then((b) => this.ctx()?.decodeAudioData(b)).then((buf) => {
        if (!buf || buf.duration < ECHO_MIN_CLIP_S || this.taps.get(id) !== t) return;
        this.clips.push({ from: id, buf, at: now });
        const mine = this.clips.filter((c) => c.from === id);
        if (mine.length > ECHO_MAX_CLIPS) this.clips.splice(this.clips.indexOf(mine[0]!), 1);
      }).catch(() => { /* an unreadable clip is simply lost */ });
    };
    t.rec = rec; t.startedAt = now; t.quietAt = now;
  }

  /**
   * Per frame while the listener is alive in a run: when the timer is up and there is something old enough, play it.
   * Returns the speaker's id when a voice was just borrowed.
   */
  haunt(now: number, scare: 0 | 1 | 2, me: { x: number; z: number; yaw: number }, where: (id: string) => { x: number; z: number } | undefined): string | null {
    const wait = echoDelay(scare, Math.random());
    if (wait === null) { this.nextAt = 0; return null; }
    if (!this.nextAt) { this.nextAt = now + wait; return null; }
    if (now < this.nextAt) return null;
    const clip = pickClip(this.clips, now, Math.random());
    const ctx = this.ctx();
    if (!clip || !ctx) { this.nextAt = now + 10_000; return null; }
    this.nextAt = now + wait;
    this.play(ctx, clip, echoSpot(me, where(clip.from), Math.random()));
    return clip.from;
  }

  /** Slightly slow, muffled, with a rock-wall slap-back: close enough to know the voice, wrong enough to doubt it. */
  play(ctx: AudioContext, clip: Clip, at: { x: number; z: number }): void {
    const src = ctx.createBufferSource(); src.buffer = clip.buf; src.playbackRate.value = 0.93;
    const low = ctx.createBiquadFilter(); low.type = "lowpass"; low.frequency.value = 2600;
    const pan = ctx.createPanner(); pan.panningModel = "equalpower"; pan.refDistance = 5; pan.rolloffFactor = 1;
    pan.positionX.value = at.x; pan.positionY.value = 1.6; pan.positionZ.value = at.z;
    const delay = ctx.createDelay(0.5); delay.delayTime.value = 0.23;
    const fb = ctx.createGain(); fb.gain.value = 0.35;
    const out = ctx.createGain(); out.gain.value = 0.6;
    src.connect(low); low.connect(pan); low.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(pan); pan.connect(out); out.connect(this.dest() ?? ctx.destination);
    src.onended = () => { setTimeout(() => { try { delay.disconnect(); fb.disconnect(); pan.disconnect(); out.disconnect(); } catch { /* already cut */ } }, 1500); };
    this.playing = { from: clip.from, src, out };
    src.start();
  }
}
