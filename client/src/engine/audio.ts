import type { Biome, FxKind, Vec3 } from "@stratum/shared";
import { MusicEngine, type MusicState } from "../audio/music";
import { softClipCurve } from "../audio/dsp";
import * as sfx from "../audio/sfx";
import * as joltFx from "../audio/jolt";
import { worldSound, LoopBank, nearestEmitters, type Emitter, type WorldSoundId } from "../audio/worldSfx";
import { surfaceAt, roomReverbMix, distantMineSchedule, type DistantMineKind } from "../audio/sfxCoverage";
import { makeImpulse } from "../audio/dsp";

/**
 * Fully procedural Web Audio engine (no files). HRTF positional sound, biome drones, footsteps, drips,
 * weapons, heartbeat at low lucidity, hallucination audio and a master low-pass for the pill muffle.
 *
 *   const audio = new AudioEngine(); audio.attachUnlock();         // unlocks on first pointerdown/keydown/touchend
 *   audio.setBiome("seepage");
 *   // per frame:
 *   audio.setListener(camera.position, yaw); audio.update(dt); audio.moveUpdate(dt, speed, crouch, sprint);
 *   audio.playHallucination(msg.soundId, msg.offset, msg.pitch, msg.durationMs);
 *   audio.playFx(msg.kind, msg.pos);  audio.weapon("rusty_revolver", "fire");
 */
export type XYZ = readonly [number, number, number] | { x: number; y: number; z: number };
const xyz = (p: XYZ): Vec3 => (Array.isArray(p) ? [p[0]!, p[1]!, p[2]!] : [(p as { x: number }).x, (p as { y: number }).y, (p as { z: number }).z]);
/** sfx bus makeup so one-shots sit clearly above the (quiet) score */
const SFX_TRIM = 1.5;
const rr = (a: number, b: number) => a + Math.random() * (b - a); // audio-only randomness (never used for generation)
/** Silence first: the constant drone sits this far down, so a footstep or a far voice stands clear of it. */
export const BED_TRIM = 0.25;
/** Exploring (nothing near, no boss or chase): the score steps back too. */
const MUSIC_EXPLORE = 0.55;
/** A fight or a chase: still intense, but leaving room for the monsters, your hits and your steps. */
const MUSIC_BUSY = 0.65;
/** Enemy voices fall off gentler than other positional sounds, so they are heard well before they are seen. */
const ENEMY_ROLLOFF = 0.35;
/** Measured makeup (dB) so every signature sound clears the bed at 20 m. Attacks get half. Hollow Miner is silent by design. */
const ENEMY_TRIM_DB: Record<string, number> = { spiral_hound: 6, eye_cluster: 2, lamp_eater: 3, weight: 2, shadowcaster: 2, scrivener: 15, tick_heap: 16, occupant: 17 };

export type WeaponSound = "swing" | "charge" | "fire" | "hit" | "use" | "equip" | "empty" | "cycle" | "jam";

export class AudioEngine {
  ctx: AudioContext | null = null;
  bus!: GainNode; /** sfx bus */ private ambBus!: GainNode; private sfxG!: GainNode; private ambG!: GainNode; private musicG!: GainNode; private duckG!: GainNode; private mixIn!: GainNode; private master!: GainNode; private muffle!: BiquadFilterNode; private comp!: DynamicsCompressorNode;
  private reverbIn!: GainNode; private reverbGain!: GainNode; private revShort!: GainNode; private revLong!: GainNode;
  private loops = new LoopBank(this);
  private flooded = false; private mine: Array<{ tSec: number; kind: DistantMineKind; distM: number }> = []; private mineT = 0; private mineI = 0;
  get whiteNoise(): AudioBuffer { return this.white; }
  private white!: AudioBuffer; private brown!: AudioBuffer;
  private drone: { nodes: AudioNode[]; oscs: OscillatorNode[]; gains: Record<string, GainNode>; lfo?: OscillatorNode; filters: Record<string, BiquadFilterNode> } | null = null;
  private biome: Biome = "timber_shafts";
  private lucidity = 100;
  private lpos: Vec3 = [0, 0, 0];
  private lyaw = 0;
  private stepAcc = 0;
  private hbT = 0;
  private ringGain?: GainNode;
  private timers = { creak: 5, drip: 2, thud: 18, zap: 9, whisper: 14, voice: 7 };
  private voices = 0;
  private tremor = 0;
  private carry = false; private calmS = 0; private breathT = 6; private musicBed!: GainNode;
  // dread layer (B3)
  private threat = 0; private threatS = 0; private foreDist = Infinity; private hush = 0; private hushS = 0; private tinn = 0; private fracPan = 0;
  private thr: { sub: GainNode; subLfo: OscillatorNode; dis: GainNode; amb: BiquadFilterNode } | null = null;
  /** Hookup: (x,z) -> true when a wall blocks the line to the listener (shared hasLineOfSight). Positional sfx get lowpassed. */
  /** Walls between the listener and (x,z); 0 = open air. Set by game.ts (cached grid raycast). */
  occluder: ((x: number, z: number) => number) | null = null;
  private muffleAmt = 0;
  private volume = 0.8; private musicVol = 0.7; private sfxVol = 1; private muted = false; private forceReady = false;
  /** adaptive score (created on unlock). */
  music: MusicEngine | null = null; /** fixed composition seed (tests); default = fresh per session */ musicSeed?: number;
  private musicState: Partial<MusicState> = { biome: "menu", theme: "", floor: 1, boss: false, boss2: false, foreman: false, safe: false, flooded: false, powerless: false, nextBiome: "menu", nextTheme: "" };
  /** accessibility prefs that shape the jolt sting (set from settings; scare 2 = never play). */
  private joltPrefs: { reducedFlicker: boolean; reducedShake: boolean; scare: 0 | 1 | 2 } = { reducedFlicker: false, reducedShake: false, scare: 0 };
  private pendingBiome: Biome | null = null;
  private unlocked = false;
  private cleanup: Array<() => void> = [];

  /** Install first-gesture listeners (pointerdown/keydown/touchend). Safe to call multiple times. */
  attachUnlock(target: EventTarget = window) {
    const h = () => { void this.unlock(); };
    for (const ev of ["pointerdown", "keydown", "touchend", "click"]) { target.addEventListener(ev, h, { capture: true }); this.cleanup.push(() => target.removeEventListener(ev, h, { capture: true } as never)); }
    const vis = () => { if (!this.ctx || this.ctx.state === "closed") return; if (document.hidden) void this.ctx.suspend(); else if (this.unlocked) void this.ctx.resume(); };
    const ui = (e: Event) => { const el = (e.target as HTMLElement | null)?.closest?.("button, .btn, .toggle, [role=button]"); if (el && !el.closest("[data-nosound], .sz-touch, canvas")) this.ui("click"); };
    target.addEventListener("pointerdown", ui, { capture: true }); this.cleanup.push(() => target.removeEventListener("pointerdown", ui, { capture: true } as never));
    document.addEventListener("visibilitychange", vis);
    this.cleanup.push(() => document.removeEventListener("visibilitychange", vis));
  }

  get isUnlocked() { return this.unlocked && !!this.ctx && this.ctx.state === "running"; }

  /** Create/resume the AudioContext. Must be called from (or after) a user gesture. */
  async unlock(): Promise<void> {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC({ latencyHint: "interactive" });
      this.build();
    }
    if (this.ctx.state !== "running") { try { await this.ctx.resume(); } catch { /* ignored */ } }
    if (!this.unlocked) {
      // iOS: play a silent buffer inside the gesture
      const b = this.ctx.createBuffer(1, 1, 22050); const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start(0);
      this.unlocked = true;
      if (this.pendingBiome) this.setBiome(this.pendingBiome);
    }
  }

  private build() {
    const c = this.ctx!;
    this.white = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    this.brown = c.createBuffer(1, c.sampleRate * 4, c.sampleRate);
    const w = this.white.getChannelData(0), b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1;
    for (let i = 0; i < b.length; i++) { const n = Math.random() * 2 - 1; last = (last + 0.02 * n) / 1.02; b[i] = last * 3.5; }
    this.bus = c.createGain(); this.ambBus = c.createGain(); this.mixIn = c.createGain(); this.master = c.createGain();
    this.sfxG = c.createGain(); this.ambG = c.createGain(); this.musicG = c.createGain(); this.duckG = c.createGain();
    this.sfxG.gain.value = this.sfxVol * SFX_TRIM; this.ambG.gain.value = this.sfxVol; this.musicG.gain.value = this.musicVol;
    this.bus.connect(this.sfxG); this.sfxG.connect(this.mixIn); const ambLP = c.createBiquadFilter(); ambLP.type = "lowpass"; ambLP.frequency.value = 20000; this.ambBus.connect(ambLP); ambLP.connect(this.ambG); this.threatNodes(ambLP); this.ambG.connect(this.mixIn); this.musicBed = c.createGain(); this.duckG.connect(this.musicBed); this.musicBed.connect(this.musicG); this.musicG.connect(this.mixIn);
    this.muffle = c.createBiquadFilter(); this.muffle.type = "lowpass"; this.muffle.frequency.value = 22000; this.muffle.Q.value = 0.4;
    this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -16; this.comp.ratio.value = 5; this.comp.attack.value = 0.005; this.comp.release.value = 0.2;
    // master: mix → muffle → compressor → brickwall limiter → soft clip → master gain
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -4; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.09;
    const clip = c.createWaveShaper(); clip.curve = softClipCurve(0.85);
    this.mixIn.connect(this.muffle); this.muffle.connect(this.comp); this.comp.connect(lim); lim.connect(clip); clip.connect(this.master); this.master.connect(c.destination); this.applyMaster();
    // reverb send: a tight drift and a long hall, crossfaded by the space the listener stands in
    this.reverbIn = c.createGain(); this.reverbGain = c.createGain(); this.reverbGain.gain.value = 0.5;
    const rl = c.createBiquadFilter(); rl.type = "lowpass"; rl.frequency.value = 3200; this.reverbIn.connect(rl);
    const room = (sec: number, decay: number, seed: number, mix: number) => {
      const conv = c.createConvolver(); conv.buffer = makeImpulse(c, sec, decay, seed, 0.65);
      const g = c.createGain(); g.gain.value = mix; rl.connect(conv); conv.connect(g); g.connect(this.reverbGain); return g;
    };
    const mix = roomReverbMix("room");
    this.revShort = room(0.7, 3.2, 11, mix.short); this.revLong = room(2.6, 2.6, 23, mix.long);
    this.reverbGain.connect(this.bus);
    // high ringing tone (very low lucidity)
    const ring = c.createOscillator(); ring.type = "sine"; ring.frequency.value = 6100;
    this.ringGain = c.createGain(); this.ringGain.gain.value = 0; ring.connect(this.ringGain); this.ringGain.connect(this.ambBus); ring.start();
    this.startDrone();
    this.applyBiome();
    this.music = new MusicEngine(c, this.duckG, { seed: this.musicSeed ?? (((Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0) || 1337), maxVoices: this.isMobile() ? 18 : 26 });
    this.music.setState(this.musicState); this.music.snap();
  }
  private isMobile() { return typeof navigator !== "undefined" && /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent); }
  /** Headless/offline rendering (tests): use an OfflineAudioContext instead of a user-gesture AudioContext. */
  initOffline(ctx: BaseAudioContext) { this.ctx = ctx as AudioContext; this.forceReady = true; this.unlocked = true; this.build(); }

  // ───────── primitives ─────────
  noiseSrc(buf: AudioBuffer, loop = false): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource(); s.buffer = buf; s.loop = loop;
    if (loop) s.loopStart = Math.random() * (buf.duration - 0.1);
    return s;
  }
  /** returns an output gain connected to bus (+reverb send) or to a panner at `pos`. */
  out(opts: { pos?: XYZ; rev?: number; gain?: number } = {}): GainNode {
    const c = this.ctx!;
    const g = c.createGain(); g.gain.value = (opts.gain ?? 1) * this.makeup;
    let tail: AudioNode = g;
    if (opts.pos) {
      const pp = xyz(opts.pos);
      const p = this.makePanner(pp);
      const walls = this.occluder ? this.occluder(pp[0], pp[2]) : 0;
      if (walls > 0) { const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = sfx.wallOcclusionCutoff(walls); lp.Q.value = 0.5; g.gain.value *= walls >= 2 ? 0.6 : 0.8; g.connect(lp); lp.connect(p); }
      else g.connect(p);
      tail = p;
    }
    tail.connect(this.bus);
    if (opts.rev) { const s = c.createGain(); s.gain.value = opts.rev; g.connect(s); s.connect(this.reverbIn); }
    return g;
  }
  makePanner(p: Vec3): PannerNode {
    const c = this.ctx!;
    if (this.fracPan > 0) { // fractured: distant sounds drift up to +/-15 degrees around the listener
      const dx = p[0] - this.lpos[0], dz = p[2] - this.lpos[2], d = Math.hypot(dx, dz);
      if (d > 8) { const a = (Math.random() * 2 - 1) * 0.26 * this.fracPan, ca = Math.cos(a), sa = Math.sin(a); p = [this.lpos[0] + dx * ca - dz * sa, p[1], this.lpos[2] + dx * sa + dz * ca]; }
    }
    const n = c.createPanner();
    n.panningModel = "HRTF"; n.distanceModel = "inverse"; n.refDistance = 1.5; n.maxDistance = 60; n.rolloffFactor = this.carry ? ENEMY_ROLLOFF : 1.3;
    if (n.positionX) { n.positionX.value = p[0]; n.positionY.value = p[1]; n.positionZ.value = p[2]; } else (n as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(p[0], p[1], p[2]);
    return n;
  }
  private track(src: AudioScheduledSourceNode, dur: number) {
    this.voices++;
    const done = () => { this.voices--; };
    src.addEventListener("ended", done, { once: true });
    void dur;
  }
  tone(freq: number, type: OscillatorType, t: number, dur: number, gain: number, dest: AudioNode, freqEnd?: number, attack = 0.005) {
    const c = this.ctx!;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05); this.track(o, dur);
    return o;
  }
  burst(t: number, dur: number, dest: AudioNode, o: { type?: BiquadFilterType; f0: number; f1?: number; q?: number; gain: number; attack?: number; brown?: boolean }) {
    const c = this.ctx!;
    const s = this.noiseSrc(o.brown ? this.brown : this.white, false);
    const f = c.createBiquadFilter(); f.type = o.type ?? "bandpass"; f.frequency.setValueAtTime(o.f0, t); f.Q.value = o.q ?? 1;
    if (o.f1) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(o.gain, t + (o.attack ?? 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random() * 1.5, dur + 0.05); this.track(s, dur);
  }
  ready(): boolean { return !!this.ctx && (this.forceReady || this.ctx.state === "running") && this.voices < (this.isMobile() ? 28 : 40); }

  // ───────── listener / state ─────────
  setListener(pos: XYZ, yaw: number) {
    this.lpos = xyz(pos); this.lyaw = yaw;
    const l = this.ctx?.listener; if (!l) return;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (l.positionX) {
      const t = this.ctx!.currentTime;
      l.positionX.setValueAtTime(this.lpos[0], t); l.positionY.setValueAtTime(this.lpos[1], t); l.positionZ.setValueAtTime(this.lpos[2], t);
      l.forwardX.setValueAtTime(fx, t); l.forwardY.setValueAtTime(0, t); l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(0, t); l.upY.setValueAtTime(1, t); l.upZ.setValueAtTime(0, t);
    } else {
      const ll = l as unknown as { setPosition(x: number, y: number, z: number): void; setOrientation(a: number, b: number, c: number, d: number, e: number, f: number): void };
      ll.setPosition(this.lpos[0], this.lpos[1], this.lpos[2]); ll.setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }
  setMasterVolume(v: number) { this.volume = v; this.applyMaster(); }
  /** Mixer: master/music/sfx 0..1 and mute (persisted by the settings store). */
  setMix(o: { master?: number; music?: number; sfx?: number; muted?: boolean }) {
    if (o.master !== undefined) this.volume = o.master; if (o.music !== undefined) this.musicVol = o.music; if (o.sfx !== undefined) this.sfxVol = o.sfx; if (o.muted !== undefined) this.muted = o.muted;
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.musicG.gain.setTargetAtTime(this.musicVol, t, 0.05); this.sfxG.gain.setTargetAtTime(this.sfxVol * SFX_TRIM, t, 0.05); this.ambG.gain.setTargetAtTime(this.sfxVol, t, 0.05); this.applyMaster();
  }
  get isMuted() { return this.muted; }
  private isCut = false;
  /** Death beat: every sound stops dead. `cut(false)` brings the mix back. */
  cut(on: boolean) {
    if (on === this.isCut) return;
    this.isCut = on;
    if (!on) { this.applyMaster(); return; }
    if (this.master && this.ctx) { this.master.gain.cancelScheduledValues(this.ctx.currentTime); this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015); }
  }
  private applyMaster() { if (!this.master || !this.ctx || this.isCut) return; this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume * (1 - this.muffleAmt * 0.25), this.ctx.currentTime, 0.06); }
  /** Duck the music under a loud sfx: depth 0..1 (how much to cut), release seconds. */
  duck(depth = 0.5, release = 0.6) {
    if (!this.ctx) return; const g = this.duckG.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(1 - depth, t, 0.015); g.setTargetAtTime(1, t + 0.12, release / 3);
  }
  /**
   * Adaptive music state. Core: biome/lucidity/collapse/threat/inElevator/down/chase. Area: theme (floor_init.theme), floor, boss, boss2 (<50 % hp),
   * foreman (in earshot), safe (spawn room / lobby / trader open), flooded, powerless (blackout / breaker off), nextBiome/nextTheme (elevator foreshadow).
   * Every field is optional and merged; undefined values are ignored. Safe before unlock (replayed when the music engine is created).
   */
  setMusicState(p: Partial<MusicState>) { for (const k in p) { const v = (p as Record<string, unknown>)[k]; if (v !== undefined) (this.musicState as Record<string, unknown>)[k] = v; } this.music?.setState(p); }
  /** Clear the per-floor area flags (floor swap / back to hub or title) so a boss/safe/dark state never leaks into the next scene. */
  resetMusicArea() { this.setMusicState({ boss: false, boss2: false, foreman: false, safe: false, flooded: false, powerless: false, chase: false, inElevator: false, down: false, theme: "", nextTheme: "" }); }
  get musicStateSnapshot(): Readonly<Partial<MusicState>> { return this.musicState; }
  /** Settings hook: reduced flicker / reduced shake / scare level soften the jolt sting (scare 2 silences it). */
  setJoltPrefs(p: Partial<{ reducedFlicker: boolean; reducedShake: boolean; scare: 0 | 1 | 2 }>) { Object.assign(this.joltPrefs, p); }
  /** Occupant sting: variant 0 locker, 1 vent, 2 doorway, 3 dead end; value = fx `jolt` intensity (0.5 = soft). Gain-capped, honors the jolt prefs. */
  jolt(variant = 0, value = 1) { const jp = this.joltPrefs; if (jp.scare === 2) return; joltFx.playSting(this, variant, { value, soft: jp.scare === 1, reducedFlicker: jp.reducedFlicker, reducedShake: jp.reducedShake }); }
  /** Occupant den tell (scratch + breath) at pos; `urgency` 0..1 tightens the ticks as the tell runs out. */
  joltTell(pos?: XYZ, urgency = 0) { if (this.joltPrefs.scare === 2) return; joltFx.playTell(this, pos, urgency); }
  /** The held breath at the end of a tell: music/ambience drop for ~0.6 s. */
  joltHush() { if (this.joltPrefs.scare !== 2) joltFx.playHush(this); }
  /** Temporary lowpass on the whole mix (jolt aftermath); returns to the rx_pills muffle level after `seconds`. */
  joltMuffle(hz: number, seconds: number) {
    if (!this.ctx) return; const f = this.muffle.frequency, t = this.ctx.currentTime, rest = 22000 * Math.pow(500 / 22000, this.muffleAmt);
    f.cancelScheduledValues(t); f.setTargetAtTime(Math.min(hz, rest), t, 0.04); f.setTargetAtTime(rest, t + seconds, 0.6);
  }
  /** Run-end stinger (somber wipe / hopeful extract). */
  musicSting(kind: "wipe" | "extract") { this.music?.sting(kind); }
  ui(kind: "click" | "hover" | "back" | "error" = "click") { sfx.ui(this, kind); }
  breath(intensity = 0.5) { if (this.ready()) sfx.breath(this, intensity); }
  /** S18: hummed 4-note Wren motif detuned by lucidity band. */
  humMotif(lucidity = 100, gain = 0.08) { if (this.ready()) sfx.humMotif(this, lucidity, gain); }
  /** S07: Reality Check tuning-fork tone (owner local). */
  radioSquelch(click: boolean) { if (this.ready()) sfx.radioSquelch(this, click); }
  tuningFork() { if (this.ready()) sfx.tuningFork(this); }
  /** S12: 6 s shared floor Settling groan. */
  settlingGroan() { if (this.ready()) sfx.settlingGroan(this); }
  /** S18: subtle per-biome gear tick. */
  gearTick(biome: string) { if (this.ready()) sfx.gearTick(this, biome); }
  /** Sound+Depth: play a named action SFX (lamp, door, bench, trader, inventory, elevator, UI). */
  playAction(action: sfx.ActionSfxId, pos?: XYZ) { if (this.ready()) sfx.playActionSfx(this, action, pos); }
  /** Sound+Depth: material-classed pickup clink/rustle. */
  playPickup(itemId: string, pos?: XYZ) { if (this.ready()) sfx.pickupByClass(this, itemId, pos); }
  /** Sound+Depth: material-classed drop sound. */
  playDrop(itemId: string, pos?: XYZ) { if (this.ready()) sfx.dropByMaterial(this, itemId, pos); }
  /** Sound+Depth: lift/elevator descent design (cables, rumble, ear pop, biome chime). */
  playLiftDescent(floor = 1) { if (this.ready()) sfx.liftDescent(this, floor); }
  /** Sound+Depth: far reverberant mine sound. */
  playDistantMine(kind: sfx.DistantMineKind, pos?: XYZ) { if (this.ready()) sfx.distantMineSound(this, kind, pos); }
  /** Sound+Depth: scale reverb send by room size (tunnel tight, room medium, cavern long). */
  setRoomSpace(kind: sfx.RoomSpaceKind) {
    if (!this.ready()) return;
    const m = roomReverbMix(kind), t = this.ctx!.currentTime;
    this.revShort.gain.setTargetAtTime(m.short, t, 0.35); this.revLong.gain.setTargetAtTime(m.long, t, 0.35);
  }
  /** Sound+Depth: low-pass muffle when sounds pass through walls of rock. */
  setWallOcclusion(walls: number) {
    if (!this.ready()) return;
    this.muffle.frequency.setTargetAtTime(sfx.wallOcclusionCutoff(walls), this.ctx!.currentTime, 0.08);
  }
  /** Sound+Depth: adjust subtle low-end pressure bed with floor depth. */
  setDepth(floor: number) {
    if (!this.ready()) return;
    const g = sfx.depthPressureGain(floor);
    const t = this.ctx!.currentTime;
    this.ambG.gain.setTargetAtTime(Math.min(1, this.sfxVol * (0.9 + g * 1.5)), t, 0.8);
  }
  /** Per-archetype positional vocalisation (HRTF). */
  enemy(archetype: string, kind: sfx.EnemyVoiceKind, pos?: XYZ) {
    const db = (ENEMY_TRIM_DB[archetype] ?? 0) * (kind === "attack" ? 0.5 : 1);
    if (kind !== "idle") this.duck(0.45, 0.7); // a tell or a strike owns the moment
    this.carry = true; this.makeup = Math.pow(10, db / 20);
    try { sfx.enemyVoice(this, archetype, kind, pos); } finally { this.carry = false; this.makeup = 1; }
  }
  private makeup = 1;
  /** Total drop of drone and score (the breath before a strike or a scripted hit). Scares Off: none; Soft: partial. */
  dropout(seconds = 0.8) {
    const scare = this.joltPrefs.scare;
    if (scare === 2 || !this.ctx) return;
    const depth = scare === 1 ? 0.6 : 0.97, t = this.ctx.currentTime;
    this.duck(depth, seconds);
    this.ambG.gain.cancelScheduledValues(t); this.ambG.gain.setTargetAtTime(this.sfxVol * (1 - depth), t, 0.05); this.ambG.gain.setTargetAtTime(this.sfxVol, t + seconds, 0.25);
  }
  /** 0..100 */
  setLucidity(l: number) { this.lucidity = l; }
  /** 0..1 muffle (rx_pills). */
  setMuffle(a: number) {
    this.muffleAmt = a;
    if (!this.ctx) return;
    const f = 22000 * Math.pow(500 / 22000, a);
    this.muffle.frequency.cancelScheduledValues(this.ctx.currentTime); this.muffle.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.25); this.applyMaster();
  }
  // ───────── dread layer (B3) ─────────
  private threatNodes(ambLP: BiquadFilterNode) {
    const c = this.ctx!;
    const sub = c.createGain(); sub.gain.value = 0; const so = c.createOscillator(); so.type = "sine"; so.frequency.value = 38;
    const pulse = c.createGain(); pulse.gain.value = 0.5; so.connect(pulse); pulse.connect(sub); sub.connect(this.ambBus);
    const lfo = c.createOscillator(); lfo.frequency.value = 1.1; const lg = c.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(pulse.gain);
    const dis = c.createGain(); dis.gain.value = 0; const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 420; lp.Q.value = 3; lp.connect(dis); dis.connect(this.ambBus);
    for (const f of [92, 130.8, 138.6]) { const o = c.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.connect(lp); o.start(); } // tritone-ish cluster
    so.start(); lfo.start();
    this.thr = { sub, subLfo: lfo, dis, amb: ambLP };
  }
  /** Per-frame threat 0..1 (nearest shared enemy distance x alert) and optional Foreman distance (m). Drives sub-bass pulse, dissonant drone, ambience lowpass. */
  setThreat(threat: number, foremanDist = Infinity) { this.threat = Math.max(0, Math.min(1, threat)); this.foreDist = foremanDist; }
  get foremanDistance() { return this.foreDist; }
  /** Silence before a spike: duck music/ambience for `seconds` (default 4s). Also called on the `lull` event. */
  silence(depth = 0.9, seconds = 4) {
    this.duck(depth, seconds);
    if (!this.ctx || !this.thr) return; const t = this.ctx.currentTime;
    this.ambG.gain.cancelScheduledValues(t); this.ambG.gain.setTargetAtTime(this.sfxVol * (1 - depth * 0.6), t, 0.05); this.ambG.gain.setTargetAtTime(this.sfxVol, t + seconds * 0.5, seconds / 4);
  }
  /** Gunshot / explosion ear damage: tinnitus ring + lowpass for ~1.5s. */
  tinnitus(seconds = 1.5) { this.tinn = Math.max(this.tinn, seconds); }
  /** Fractured band: distant sounds pan-drift by +/-15 degrees (0..1 scales it). */
  setPanDrift(v: number) { this.fracPan = v; }
  private updateDread(dt: number) {
    const c = this.ctx!, t = c.currentTime;
    this.threatS += (this.threat - this.threatS) * Math.min(1, dt * (this.threat > this.threatS ? 2.5 : 0.7));
    const th = this.threatS, fd = this.foreDist, near = fd < 8 ? 1 - fd / 8 : 0;
    this.hush += ((near > 0 ? 1 : 0) - this.hush) * Math.min(1, dt * 1.5);
    if (this.thr) {
      this.thr.sub.gain.setTargetAtTime(th * th * 0.3 + near * 0.2, t, 0.2);
      this.thr.subLfo.frequency.setTargetAtTime(0.9 + th * 1.6 + near * 1.2, t, 0.3);
      this.thr.dis.gain.setTargetAtTime(th * th * 0.02, t, 0.4);
      this.thr.amb.frequency.setTargetAtTime(Math.min(20000, 20000 * Math.pow(0.1, th * 0.8)) * (this.tinn > 0 ? 0.04 : 1), t, this.tinn > 0 ? 0.01 : 0.3);
    }
    if (Math.abs(this.hush - this.hushS) > 0.01) { this.hushS = this.hush; this.musicG.gain.setTargetAtTime(this.muted ? 0 : this.musicVol * (1 - this.hush * 0.88), t, 0.3); }
    if (this.tinn > 0) this.tinn -= dt;
    this.calmS = th < 0.1 && near === 0 ? this.calmS + dt : 0;
    const st = this.musicState, loud = th >= 0.2 || near > 0 || !!st.chase || !!st.boss || !!st.foreman || (st.collapse ?? 0) > 0;
    this.musicBed.gain.setTargetAtTime(loud ? MUSIC_BUSY : MUSIC_EXPLORE, t, loud ? 0.4 : 2.5);
    if (this.quietness >= 1) { this.breathT -= dt; if (this.breathT <= 0) { this.breathT = rr(5, 8); this.breath(0.25); } }
    // heartbeat rises only when the threat is real and the player is idle; close Foreman = fast heartbeat + breath
    if (th > 0.25 || near > 0) {
      this.thbT -= dt;
      if (this.thbT <= 0) { const k = Math.max(th, near); this.thbT = 1.1 - k * 0.6; this.heartbeat(0.1 + k * 0.5); if (near > 0.3 && Math.random() < 0.4) this.breath(0.4 + near * 0.4); }
    }
  }
  private thbT = 0;
  /** 0..1: how long it has been quiet (nothing near). Footsteps and breathing come forward as it rises. */
  get quietness() { return Math.min(1, this.calmS / 8); }
  /** 0..1 floor-collapse tremor rumble. */
  setTremor(a: number) { this.tremor = a; if (this.drone) this.drone.gains.rumble!.gain.setTargetAtTime(0.05 * BED_TRIM + a * 0.5, this.ctx!.currentTime, 0.4); }
  setBiome(b: Biome) {
    this.biome = b;
    if (!this.ctx) { this.pendingBiome = b; return; }
    this.applyBiome();
  }

  // ───────── drone ─────────
  private startDrone() {
    const c = this.ctx!;
    const gains: Record<string, GainNode> = {}, filters: Record<string, BiquadFilterNode> = {};
    const oscs: OscillatorNode[] = [], nodes: AudioNode[] = [];
    const mk = (name: string, type: OscillatorType, f: number, lp: number) => {
      const o = c.createOscillator(); o.type = type; o.frequency.value = f;
      const fl = c.createBiquadFilter(); fl.type = "lowpass"; fl.frequency.value = lp; fl.Q.value = 2;
      const g = c.createGain(); g.gain.value = 0;
      o.connect(fl); fl.connect(g); g.connect(this.ambBus); o.start();
      oscs.push(o); gains[name] = g; filters[name] = fl; nodes.push(o, fl, g);
      return o;
    };
    mk("a", "sawtooth", 41, 150); mk("b", "sawtooth", 41.4, 130); mk("c", "sine", 55, 200); mk("hum", "square", 100, 600);
    // rumble noise
    const n = this.noiseSrc(this.brown, true); const nf = c.createBiquadFilter(); nf.type = "lowpass"; nf.frequency.value = 180;
    const ng = c.createGain(); ng.gain.value = 0.05 * BED_TRIM; n.connect(nf); nf.connect(ng); ng.connect(this.ambBus); n.start();
    gains.rumble = ng; filters.rumble = nf; nodes.push(n, nf, ng);
    // air / wind noise
    const w = this.noiseSrc(this.white, true); const wf = c.createBiquadFilter(); wf.type = "bandpass"; wf.frequency.value = 600; wf.Q.value = 0.6;
    const wg = c.createGain(); wg.gain.value = 0; w.connect(wf); wf.connect(wg); wg.connect(this.ambBus); w.start();
    gains.air = wg; filters.air = wf; nodes.push(w, wf, wg);
    // slow LFO modulating filters
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07; const lg = c.createGain(); lg.gain.value = 60;
    lfo.connect(lg); lg.connect(filters.a!.frequency); lg.connect(filters.b!.frequency); lfo.start();
    const lfo2 = c.createOscillator(); lfo2.frequency.value = 0.11; const lg2 = c.createGain(); lg2.gain.value = 250; lfo2.connect(lg2); lg2.connect(wf.frequency); lfo2.start();
    nodes.push(lfo, lg, lfo2, lg2);
    this.drone = { nodes, oscs, gains, filters, lfo };
  }
  private applyBiome() {
    if (!this.drone || !this.ctx) return;
    const t = this.ctx.currentTime, g = this.drone.gains, f = this.drone.filters, o = this.drone.oscs;
    const set = (n: string, v: number) => g[n]!.gain.setTargetAtTime(v * BED_TRIM, t, 1.5);
    switch (this.biome) {
      case "timber_shafts": o[0]!.frequency.setTargetAtTime(41, t, 1); o[1]!.frequency.setTargetAtTime(41.4, t, 1); set("a", 0.07); set("b", 0.05); set("c", 0.04); set("hum", 0); set("air", 0.02); this.reverbGain.gain.setTargetAtTime(0.45, t, 1); break;
      case "seepage": o[0]!.frequency.setTargetAtTime(36, t, 1); o[1]!.frequency.setTargetAtTime(36.5, t, 1); set("a", 0.05); set("b", 0.05); set("c", 0.06); set("hum", 0); set("air", 0.05); f.air!.frequency.setTargetAtTime(380, t, 1); this.reverbGain.gain.setTargetAtTime(0.8, t, 1); break;
      case "sub_basalt": o[0]!.frequency.setTargetAtTime(48, t, 1); o[1]!.frequency.setTargetAtTime(48.3, t, 1); set("a", 0.05); set("b", 0.03); set("c", 0.03); set("hum", 0.012); o[3]!.frequency.setTargetAtTime(100, t, 0.5); set("air", 0.02); this.reverbGain.gain.setTargetAtTime(0.65, t, 1); break;
      case "scribble_core": o[0]!.frequency.setTargetAtTime(40.7, t, 1); o[1]!.frequency.setTargetAtTime(57.6, t, 1); o[2]!.frequency.setTargetAtTime(86, t, 1); set("a", 0.06); set("b", 0.05); set("c", 0.04); set("hum", 0.006); o[3]!.frequency.setTargetAtTime(143, t, 0.5); set("air", 0.04); f.air!.frequency.setTargetAtTime(1600, t, 1); this.reverbGain.gain.setTargetAtTime(0.9, t, 1); break;
    }
    void f;
  }

  // ───────── per-frame ─────────
  update(dt: number) {
    if (this.ctx && this.ctx.state === "running") this.music?.update(dt);
    if (!this.ready()) return;
    const c = this.ctx!;
    this.updateDread(dt);
    // ambient random events
    const T = this.timers;
    const ev = (k: keyof typeof T, lo: number, hi: number, fn: () => void) => { T[k] -= dt; if (T[k] <= 0) { T[k] = rr(lo, hi); fn(); } };
    const around = (r0: number, r1: number): Vec3 => { const a = rr(0, 6.28), r = rr(r0, r1); return [this.lpos[0] + Math.cos(a) * r, this.lpos[1] + rr(-0.5, 1.5), this.lpos[2] + Math.sin(a) * r]; };
    const b = this.biome;
    ev("drip", b === "seepage" ? 0.9 : 6, b === "seepage" ? 3 : 18, () => this.drip(around(2, 14)));
    if (b === "timber_shafts") ev("creak", 5, 14, () => this.creak(around(3, 12)));
    ev("thud", 16, 40, () => this.distantThud(around(15, 30)));
    ev("voice", 9, 24, () => this.biomeDetail(around(3, 11))); // each biome's own small noises
    this.mineT += dt;
    const next = this.mine[this.mineI];
    if (next && this.mineT >= next.tSec) { this.mineI++; const a = rr(0, 6.28); this.playDistantMine(next.kind, [this.lpos[0] + Math.cos(a) * next.distM, this.lpos[1], this.lpos[2] + Math.sin(a) * next.distM]); }
    if (b === "sub_basalt") ev("zap", 7, 22, () => this.zap(around(4, 12)));
    if (b === "scribble_core" || this.lucidity < 45) ev("whisper", 12, 30, () => { if (this.lucidity < 60) this.playHallucination("whisper", [rr(-6, 6), 0.5, rr(-6, 6)], rr(0.8, 1.2), 1600); });
    // heartbeat
    const stress = Math.max(0, (50 - this.lucidity) / 50);
    if (stress > 0) {
      this.hbT -= dt;
      if (this.hbT <= 0) {
        this.hbT = 1.05 - stress * 0.62;
        this.heartbeat(0.12 + stress * 0.55);
      }
    }
    this.ringGain?.gain.setTargetAtTime(Math.max(this.lucidity < 25 ? ((25 - this.lucidity) / 25) * 0.012 : 0, this.tinn > 0 ? 0.03 : 0), c.currentTime, 0.2);
  }

  /** Call each frame with horizontal speed (m/s); triggers footsteps by distance travelled. */
  moveUpdate(dt: number, speed: number, crouch: boolean, sprint: boolean, quietFactor = 1) {
    if (speed < 0.3) { this.stepAcc = 0.6; return; }
    this.stepAcc += speed * dt;
    const stride = crouch ? 1.15 : sprint ? 2.3 : 1.75;
    if (this.stepAcc >= stride) { this.stepAcc -= stride; this.footstep(crouch, sprint, quietFactor); }
  }

  // ───────── sfx ─────────
  footstep(crouch = false, sprint = false, quiet = 1, surface?: sfx.Surface) {
    if (!this.ready()) return;
    sfx.footstep(this, surface ?? this.surfaceUnder(this.lpos[0], this.lpos[2]), crouch, sprint, quiet * (1 + 0.8 * this.quietness));
  }
  headlampClick(on: boolean) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime; const o = this.out({ gain: 1.3 });
    this.burst(t, 0.012, o, { type: "highpass", f0: 2500, gain: 0.7, attack: 0.001 });
    this.tone(on ? 1800 : 1300, "square", t, 0.03, 0.1, o, on ? 1000 : 700);
    this.tone(on ? 220 : 160, "sine", t + 0.004, 0.05, 0.25, o, 100);
    if (on) this.burst(t + 0.02, 0.18, o, { f0: 120, q: 8, gain: 0.04 });
  }
  weapon(itemId: string, kind: WeaponSound, pos?: XYZ) {
    if (!this.ready()) return;
    const c = this.ctx!, t = c.currentTime;
    const o = this.out({ pos, rev: 0.35 });
    const loud = itemId === "rusty_revolver";
    if (kind === "equip") { sfx.equip(this, itemId); return; } // metal, cloth and weight, per item
    if (kind === "empty") { this.tone(1500, "square", t, 0.03, 0.6, o, 900); this.burst(t, 0.02, o, { type: "highpass", f0: 2400, gain: 1.8 }); this.tone(190, "sine", t, 0.07, 0.8, o, 90); return; }
    if (sfx.weapon(this, itemId, kind, pos)) return;
    switch (itemId) {
      case "pickaxe": case "shovel":
        if (kind === "swing" || kind === "charge") { this.burst(t, kind === "charge" ? 0.32 : 0.2, o, { f0: 300, f1: 1700, q: 0.9, gain: kind === "charge" ? 0.35 : 0.25, attack: 0.05 }); }
        else if (kind === "hit") { this.tone(130, "sine", t, 0.14, 0.6, o, 50); this.burst(t, 0.07, o, { f0: 2400, q: 2, gain: 0.35 }); if (itemId === "pickaxe") this.tone(1900, "triangle", t, 0.25, 0.12, o, 1700); else this.tone(420, "square", t, 0.08, 0.12, o, 300); }
        break;
      case "rusty_revolver":
        if (kind === "fire") {
          this.burst(t, 0.45, o, { type: "lowpass", f0: 5000, f1: 250, q: 0.5, gain: 1.0, attack: 0.001 });
          this.tone(110, "sine", t, 0.4, 0.9, o, 32); this.tone(2200, "sine", t, 0.5, 0.06, o, 2100);
          this.burst(t + 0.02, 0.9, this.out({ rev: 1.4, gain: 0.4 }), { f0: 800, q: 0.4, gain: 0.5 });
        }
        break;
      case "rivet_gun":
        if (kind === "fire") { this.burst(t, 0.05, o, { type: "highpass", f0: 2000, gain: 0.7, attack: 0.001 }); this.tone(170, "square", t, 0.1, 0.4, o, 70); this.tone(2600, "sine", t + 0.02, 0.16, 0.12, o, 2300); this.burst(t + 0.09, 0.08, o, { f0: 900, q: 4, gain: 0.2 }); }
        break;
      case "flare_gun":
        if (kind === "fire") { this.burst(t, 0.14, o, { type: "lowpass", f0: 3200, f1: 400, gain: 0.7, attack: 0.002 }); this.tone(220, "sine", t, 0.2, 0.5, o, 60); this.burst(t + 0.1, 0.7, o, { type: "highpass", f0: 4500, gain: 0.15, attack: 0.05 }); }
        break;
      case "road_flare":
        if (kind === "use" || kind === "fire") { for (let i = 0; i < 4; i++) this.burst(t + i * 0.045, 0.05, o, { type: "highpass", f0: 3500, gain: 0.3 }); this.burst(t + 0.2, 1.1, o, { type: "highpass", f0: 5000, gain: 0.22, attack: 0.1 }); this.tone(300, "sawtooth", t + 0.2, 0.4, 0.05, o, 800); }
        break;
      case "rx_pills":
        if (kind === "use") { for (let i = 0; i < 6; i++) this.burst(t + i * 0.05 + rr(0, 0.02), 0.025, o, { f0: rr(3000, 5000), q: 6, gain: 0.25 }); this.burst(t + 0.5, 0.25, o, { f0: 600, f1: 300, gain: 0.15 }); this.tone(130, "sine", t + 0.55, 0.15, 0.2, o, 90); }
        break;
      case "med_kit":
        if (kind === "use") { this.burst(t, 0.5, o, { f0: 1800, f1: 3200, q: 0.7, gain: 0.25, attack: 0.1 }); this.tone(300, "square", t + 0.6, 0.05, 0.1, o); }
        break;
      case "pocket_watch":
        if (kind === "use") { for (let i = 0; i < 4; i++) { this.tone(i % 2 ? 1700 : 2100, "sine", t + i * 0.37, 0.04, 0.2, o); this.burst(t + i * 0.37, 0.015, o, { type: "highpass", f0: 5000, gain: 0.2 }); } this.tone(3100, "sine", t + 1.5, 0.5, 0.04, this.out({ rev: 1 })); }
        break;
      default:
        if (kind === "swing") this.burst(t, 0.18, o, { f0: 400, f1: 1200, gain: 0.2, attack: 0.04 });
    }
    void loud;
  }
  // ───────── sfx matrix for C (B3) ─────────
  equip(itemId = "") { if (this.ready()) sfx.equip(this, itemId); }
  drop() { if (this.ready()) sfx.drop(this); }
  gasp() { if (this.ready()) sfx.gasp(this); }
  land(hard = 0.5) { if (this.ready()) sfx.land(this, hard); }
  unlockSting() { if (this.ready()) sfx.unlockChime(this); }
  toastTick() { if (this.ready()) sfx.toastTick(this); }
  /** value-scaled pickup chime (higher/longer for pricier loot). */
  pickupChime(value = 30) { if (this.ready()) sfx.pickupChime(this, value); }
  clasp() { if (this.ready()) sfx.clasp(this); }
  lastRound() { if (this.ready()) sfx.lastRound(this); }
  hurt(amount = 20) { if (!this.ready()) return; this.duck(0.4, 0.5); sfx.hurt(this, amount); }
  heartbeat(vol = 0.3) {
    if (!this.ready()) return;
    const c = this.ctx!, t = c.currentTime;
    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 140; lp.connect(this.bus);
    const o = c.createGain(); o.gain.value = vol; o.connect(lp);
    this.tone(60, "sine", t, 0.14, 1, o, 42, 0.01);
    this.tone(50, "sine", t + 0.17, 0.16, 0.75, o, 36, 0.01);
  }
  drip(pos: XYZ) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime; const o = this.out({ pos, rev: 0.9, gain: 0.5 });
    const f = rr(900, 2200);
    this.tone(f, "sine", t, 0.07, 0.45, o, f * 0.45); this.tone(f * 2.3, "sine", t, 0.04, 0.08, o, f);
  }
  private creak(pos: XYZ) {
    const t = this.ctx!.currentTime; const o = this.out({ pos, rev: 0.7, gain: 0.35 });
    const f = rr(90, 180), d = rr(0.6, 1.6);
    const filt = this.ctx!.createBiquadFilter(); filt.type = "bandpass"; filt.Q.value = 9; filt.frequency.value = rr(500, 1100); filt.connect(o);
    this.tone(f, "sawtooth", t, d, 0.5, filt, f * rr(0.7, 1.4), 0.15);
  }
  private distantThud(pos: XYZ) {
    const t = this.ctx!.currentTime; const o = this.out({ pos, rev: 1.2, gain: 0.55 });
    this.tone(60, "sine", t, 0.6, 0.9, o, 28); this.burst(t, 0.5, o, { type: "lowpass", f0: 600, f1: 90, gain: 0.7, brown: true });
    if (Math.random() < 0.6) for (let i = 0; i < 6; i++) this.burst(t + 0.2 + i * rr(0.05, 0.14), 0.05, o, { f0: rr(400, 1500), q: 2, gain: 0.12 }); // gravel trickle
  }
  /** One small, irregular noise that belongs to this biome only. */
  private biomeDetail(pos: XYZ) {
    const t = this.ctx!.currentTime, o = this.out({ pos, rev: 0.8, gain: 0.45 }), pick = Math.random();
    if (this.biome === "timber_shafts") {
      if (pick < 0.5) for (let i = 0; i < 14; i++) this.burst(t + rr(0, 0.9), 0.03, o, { type: "highpass", f0: rr(2500, 5500), gain: rr(0.05, 0.16) }); // dust sifting off a beam
      else for (let i = 0; i < 2; i++) { const at = t + i * rr(0.18, 0.35); this.tone(rr(190, 260), "square", at, 0.05, 0.12, o, 110); this.burst(at, 0.05, o, { f0: 900, q: 6, gain: 0.35 }); } // timber knocks
    } else if (this.biome === "seepage") {
      if (pick < 0.55) for (let i = 0; i < 18; i++) { const f = rr(380, 1100); this.tone(f, "sine", t + i * rr(0.05, 0.09), 0.05, 0.06, o, f * 1.7); } // a trickle finds a way
      else { this.tone(rr(120, 160), "sine", t, 1.6, 0.35, o, rr(60, 80), 0.3); this.burst(t, 1.2, o, { f0: 420, f1: 180, q: 7, gain: 0.3, attack: 0.3 }); } // water knocking in a pipe
    } else if (this.biome === "sub_basalt") {
      if (pick < 0.5) this.burst(t, rr(0.9, 1.6), o, { type: "highpass", f0: 2800, f1: 1400, gain: 0.22, attack: 0.08 }); // steam vent
      else for (let i = 0; i < 4; i++) { const at = t + i * rr(0.09, 0.4); this.tone(rr(2200, 3400), "sine", at, 0.06, 0.1, o); this.burst(at, 0.012, o, { type: "highpass", f0: 3500, gain: 0.3 }); } // cooling rock ticks
    } else {
      if (pick < 0.6) for (let i = 0; i < 9; i++) this.burst(t + i * rr(0.07, 0.12), rr(0.04, 0.1), o, { f0: rr(2600, 5200), f1: rr(1500, 3000), q: 5, gain: rr(0.1, 0.28), attack: 0.012 }); // pencil on paper
      else this.burst(t, 0.6, o, { f0: 1800, f1: 4200, q: 1.2, gain: 0.24, attack: 0.3 }); // a page turning
    }
  }
  /** Seed this floor's far-off sounds (creaks, rockfalls, machinery); the same for the whole party. */
  startFloorAmbience(seed: number, floor: number) { this.mine = distantMineSchedule(seed, floor, 9, 420); this.mineT = 0; this.mineI = 0; this.flooded = false; this.loops.clear(); }
  stopFloorAmbience() { this.mine = []; this.mineI = 0; this.flooded = false; this.loops.clear(); }
  setFlooded(v: boolean) { this.flooded = v; }
  /** Machines and leaks around the listener; call every frame or snapshot. */
  setEmitters(list: readonly Emitter[]) { this.loops.set(nearestEmitters(list, this.lpos[0], this.lpos[2])); }
  get activeLoops() { return this.loops.kinds; }
  world(id: WorldSoundId, pos?: XYZ) { worldSound(this, id, pos); }
  surfaceUnder(x: number, z: number) { return surfaceAt(this.biome, x, z, this.flooded); }
  private zap(pos: XYZ) {
    const t = this.ctx!.currentTime; const o = this.out({ pos, rev: 0.5, gain: 0.35 });
    for (let i = 0; i < 5; i++) this.burst(t + i * 0.02, 0.02, o, { type: "highpass", f0: rr(2000, 5000), gain: 0.5 });
    this.tone(100, "square", t, 0.4, 0.08, o, 100);
  }

  /** Generic positional sfx for server `fx` messages. */
  /** The Foreman hits the floor: iron, weight, and a groan. */
  knockdown(pos: XYZ): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, o = this.out({ pos, rev: 0.7 });
    this.duck(0.5, 0.8);
    this.tone(62, "sine", t, 0.7, 0.9, o, 26); this.burst(t, 0.45, o, { type: "lowpass", f0: 900, f1: 90, gain: 0.7 });
    for (let i = 0; i < 6; i++) this.burst(t + 0.08 + i * rr(0.04, 0.09), 0.06, o, { f0: rr(1600, 4000), q: 6, gain: 0.25 }); // chain
    this.tone(120, "sawtooth", t + 0.2, 1.1, 0.18, o, 55);
  }
  /** The Occupant torn away: a rising suck of air that cuts off. */
  banish(pos: XYZ): void {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime, o = this.out({ pos, rev: 0.8 });
    this.burst(t, 0.5, o, { f0: 300, f1: 5000, q: 2.5, gain: 0.6, attack: 0.35 });
    this.tone(220, "sawtooth", t, 0.5, 0.25, o, 1400); this.tone(70, "sine", t + 0.48, 0.3, 0.6, o, 30);
  }
  playFx(kind: FxKind, pos?: XYZ, mat?: sfx.ImpactMaterial, weaponId?: string) {
    if (!this.ready()) return;
    const c = this.ctx!, t = c.currentTime;
    const o = this.out({ pos, rev: 0.5 });
    switch (kind) {
      case "hit": this.duck(0.35, 0.25); sfx.impact(this, mat ?? "flesh", pos, weaponId); break;
      case "hurt": this.hurt(20); break;
      case "shatter": case "dust_pop":
        this.burst(t, 0.12, o, { f0: 2800, f1: 900, q: 0.6, gain: 0.6, attack: 0.001 });
        for (let i = 0; i < 10; i++) this.burst(t + 0.03 + i * rr(0.01, 0.04), 0.03, o, { f0: rr(2500, 7000), q: 4, gain: 0.15 });
        this.tone(1250, "triangle", t, 0.45, 0.07, o, 400); break;
      case "static_shriek": this.duck(0.6, 0.8); sfx.shriek(this, o); break;
      case "flash": this.burst(t, 0.2, o, { type: "highpass", f0: 3000, gain: 0.3 }); break;
      case "pickup": sfx.pickup(this, o); break;
      case "drop": this.tone(150, "sine", t + 0.28, 0.12, 0.35, o, 70); this.burst(t + 0.28, 0.06, o, { f0: 900, f1: 300, q: 1, gain: 0.25 }); break; // soft thud as it lands (reuses the existing synth helpers)
      case "banked": [523, 659, 784, 1047].forEach((f, i) => this.tone(f, "triangle", t + i * 0.08, 0.5, 0.2, o)); this.burst(t, 0.3, o, { f0: 5000, q: 6, gain: 0.08 }); break;
      case "down": this.tone(55, "sine", t, 1.2, 0.8, o, 25); this.burst(t, 0.6, o, { type: "lowpass", f0: 800, f1: 80, gain: 0.5 }); break;
      case "revive": [262, 330, 392].forEach((f, i) => this.tone(f, "sine", t + i * 0.12, 0.8, 0.18, o)); break;
      case "gunshot": this.weapon("rusty_revolver", "fire", pos); if (!pos || Math.hypot(xyz(pos)[0] - this.lpos[0], xyz(pos)[2] - this.lpos[2]) < 3) this.tinnitus(1.5); break;
      case "swing": this.weapon("pickaxe", "swing", pos); break;
      case "flare_burst": this.weapon("road_flare", "use", pos); break;
      case "break_barricade":
        for (let i = 0; i < 4; i++) { this.burst(t + i * 0.06, 0.08, o, { f0: rr(300, 900), q: 3, gain: 0.5 }); this.tone(rr(110, 200), "square", t + i * 0.06, 0.1, 0.25, o, 60); }
        this.burst(t + 0.25, 0.6, o, { type: "lowpass", f0: 2000, f1: 200, gain: 0.3 }); break;
      case "foreman_roar": sfx.roar(this, o); break;
    }
  }
  /** Positional world sfx: (x,y,z) in world space. */
  playAt(pos: XYZ, kind: "drip" | "thud" | "creak" | "zap" | "footstep") {
    if (!this.ready()) return;
    if (kind === "drip") this.drip(pos); else if (kind === "thud") this.distantThud(pos); else if (kind === "creak") this.creak(pos); else if (kind === "zap") this.zap(pos);
    else {
      const p = xyz(pos), s = this.surfaceUnder(p[0], p[2]), v = rr(0.85, 1.15);
      const t = this.ctx!.currentTime; const o = this.out({ pos, rev: 0.4, gain: 0.7 });
      const f0 = s === "water" ? 1800 : s === "metal" ? 2100 : s === "concrete" ? 1400 : s === "timber" ? 500 : 800;
      this.burst(t, s === "water" ? 0.18 : 0.1, o, { f0: f0 * v, f1: f0 * 0.4, gain: 0.5 }); this.tone(75 * v, "sine", t, 0.1, 0.4, o, 45);
      if (s === "metal") this.tone(310 * v, "sine", t, 0.25, 0.08, o);
    }
  }

  /**
   * Hallucination audio from the server: soundId e.g. "whisper", "footsteps", "breath", "scratch", "reverse_voice", "knock", "chain", "static".
   * offset is relative to the listener in world axes; pitch scales formants/tone; durationMs total length.
   */
  playHallucination(soundId: string, offset: XYZ, pitch = 1, durationMs = 1500) {
    if (!this.ready()) return;
    const c = this.ctx!, t0 = c.currentTime, t = t0 + 0.04, dur = Math.max(0.2, durationMs / 1000);
    const off = xyz(offset);
    const start: Vec3 = [this.lpos[0] + off[0], this.lpos[1] + off[1], this.lpos[2] + off[2]];
    const kinds = ["whisper", "footsteps", "breath", "scratch", "reverse_voice", "knock", "chain", "static"];
    let id = soundId;
    if (!kinds.includes(id)) {
      if (id.startsWith("whisper")) id = "whisper"; else if (id.includes("foot") || id.includes("step")) id = "footsteps"; else if (id.includes("voice") || id.includes("mimic")) id = "reverse_voice";
      else { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0; id = kinds[h % kinds.length]!; }
    }
    // the hands' scratch is a warning you have to hear; the dragged chain was nearly gone
    const g = c.createGain(); g.gain.value = id === "scratch" ? 3 : id === "chain" ? 1.8 : 1;
    const p = this.makePanner(start); g.connect(p); p.connect(this.bus);
    // S07 fingerprint: dry (low reverb send), 40 ms pre-echo breath/tick, pan locked at source angle (no spatial drift).
    const send = c.createGain(); send.gain.value = 0.08; g.connect(send); send.connect(this.reverbIn);
    this.burst(t0, 0.03, g, { type: "bandpass", f0: 1900 * pitch, q: 2.5, gain: 0.11, attack: 0.008 });
    switch (id) {
      case "whisper": {
        const syl = Math.max(3, Math.floor(dur * 5));
        for (let i = 0; i < syl; i++) {
          const st = t + (i / syl) * dur, sd = (dur / syl) * rr(0.5, 0.95);
          const f1 = rr(500, 1100) * pitch, f2 = rr(1700, 2800) * pitch;
          this.burst(st, sd, g, { type: "bandpass", f0: f1, f1: f1 * rr(0.8, 1.2), q: 5, gain: rr(0.5, 0.9), attack: sd * 0.3 });
          this.burst(st, sd, g, { type: "bandpass", f0: f2, f1: f2 * rr(0.8, 1.2), q: 7, gain: rr(0.2, 0.5), attack: sd * 0.3 });
          this.burst(st, sd, g, { type: "highpass", f0: 5500, gain: 0.25, attack: sd * 0.2 });
        }
        break; }
      case "footsteps": {
        const n = Math.max(3, Math.floor(dur / 0.52));
        for (let i = 0; i < n; i++) {
          const st = t + i * (dur / n);
          const k = 1 - i / n; // approach the listener
          if (p.positionX) { p.positionX.linearRampToValueAtTime(this.lpos[0] + off[0] * k, st); p.positionZ.linearRampToValueAtTime(this.lpos[2] + off[2] * k, st); }
          this.burst(st, 0.1, g, { f0: 800 * pitch, f1: 300, q: 0.8, gain: 0.6 }); this.tone(75 * pitch, "sine", st, 0.1, 0.5, g, 45);
        }
        break; }
      case "breath": {
        const cycles = Math.max(1, Math.floor(dur / 1.6));
        for (let i = 0; i < cycles; i++) { const st = t + i * (dur / cycles); this.burst(st, 0.7, g, { type: "bandpass", f0: 900 * pitch, f1: 500 * pitch, q: 0.8, gain: 0.55, attack: 0.3 }); this.burst(st + 0.8, 0.7, g, { type: "bandpass", f0: 600 * pitch, f1: 1000 * pitch, q: 0.8, gain: 0.45, attack: 0.3 }); }
        break; }
      case "scratch": {
        const n = Math.floor(dur * 14);
        for (let i = 0; i < n; i++) this.burst(t + (i / n) * dur + rr(0, 0.03), rr(0.02, 0.07), g, { f0: rr(3000, 6500) * pitch, q: 4, gain: rr(0.2, 0.6) });
        break; }
      case "reverse_voice": {
        const filt1 = c.createBiquadFilter(); filt1.type = "bandpass"; filt1.frequency.value = 700 * pitch; filt1.Q.value = 6;
        const filt2 = c.createBiquadFilter(); filt2.type = "bandpass"; filt2.frequency.value = 1900 * pitch; filt2.Q.value = 8;
        filt1.connect(g); filt2.connect(g);
        const o = c.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(110 * pitch, t); o.frequency.linearRampToValueAtTime(150 * pitch, t + dur * 0.8); o.frequency.linearRampToValueAtTime(90 * pitch, t + dur);
        const env = c.createGain(); env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.8, t + dur * 0.85); env.gain.linearRampToValueAtTime(0, t + dur); // swell then cut = reversed
        o.connect(env); env.connect(filt1); env.connect(filt2);
        const fm = c.createOscillator(); fm.frequency.value = 4; const fg = c.createGain(); fg.gain.value = 500; fm.connect(fg); fg.connect(filt1.frequency); fm.start(t); fm.stop(t + dur + 0.1);
        o.start(t); o.stop(t + dur + 0.1); this.track(o, dur);
        break; }
      case "knock": {
        const n = 3;
        for (let i = 0; i < n; i++) { const st = t + i * 0.28 * (dur > 1 ? 1 : 0.6); this.tone(95 * pitch, "sine", st, 0.18, 0.9, g, 55); this.burst(st, 0.05, g, { f0: 1500, q: 2, gain: 0.4 }); }
        break; }
      case "chain": {
        const n = Math.floor(dur * 9);
        for (let i = 0; i < n; i++) { const st = t + (i / n) * dur + rr(0, 0.05); this.tone(rr(1800, 3400) * pitch, "triangle", st, 0.12, 0.2, g, rr(1200, 2600)); this.burst(st, 0.03, g, { f0: rr(2500, 6000), q: 5, gain: 0.25 }); }
        break; }
      default: { // static
        this.burst(t, dur, g, { type: "bandpass", f0: 2200 * pitch, f1: 1500 * pitch, q: 0.4, gain: 0.5, attack: 0.1 });
        this.tone(60 * pitch, "square", t, dur, 0.12, g, 60);
      }
    }
  }

  dispose() {
    this.cleanup.forEach((f) => f()); this.cleanup = [];
    this.drone?.oscs.forEach((o) => { try { o.stop(); } catch { /* */ } });
    void this.ctx?.close(); this.ctx = null;
  }
}
