/**
 * Proximity voice PROTOTYPE (plan P1c item 11). Audio-only WebRTC mesh between the players of one room (max 4 => 3 peers each), signalled through the
 * game websocket (`voice_signal`). Each remote voice is spatialised with a PannerNode at that player's position, muffled by the LISTENER's lucidity.
 *
 * Off until the player turns on "Proximity voice chat" in Settings > Audio. The server relay is on unless STRATUM_VOICE=0.
 * Network: Google's public STUN only. Strict NATs need a TURN relay, which is a running cost and is NOT set up (needs the owner's sign-off).
 * Not done yet: voice volume feeding the noise/director system, per-player mute UI, echo/AGC tuning on phones.
 */
import type { ClientMsg, VoiceSignal } from "@stratum/shared";

interface Peer { stream?: MediaStream;
  id: string; pc: RTCPeerConnection; polite: boolean; initiator: boolean; gen: number; remoteGen: number; makingOffer: boolean; offerAt: number; openedAt: number; playRetryAt?: number; pending: Array<{ init: RTCIceCandidateInit; gen?: number }>; remoteSet: boolean;
  el?: HTMLAudioElement; src?: MediaStreamAudioSourceNode; filter?: BiquadFilterNode; panner?: PannerNode; gain?: GainNode;
}

const ICE: RTCConfiguration = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
/** Full volume inside this range (metres), then inverse-distance rolloff to silence at MAX. Walls are not modelled in the prototype. */
const REF_DIST = 2.5, MAX_DIST = 24;

/** Lucidity (0..100) -> lowpass cutoff Hz: clear above 70, muddy and distant near 0. */
export function lucidityCutoff(lucidity: number): number {
  const k = Math.max(0, Math.min(1, lucidity / 70));
  return 900 + k * k * 11000;
}

export class ProximityVoice {
  private peers = new Map<string, Peer>();
  private local: MediaStream | null = null;
  private selfId = "";
  private started = false;
  muted = false;
  /** "the mine may borrow my voice": mine, and the peers who said yes (voiceEcho records nobody else) */
  private shareEcho = false;
  private sharers = new Set<string>();
  /** called whenever who may be borrowed changes, so recordings are dropped at once */
  onEchoChange: () => void = () => {};
  /** Per-player mute (local only: you stop hearing them; they are unaffected). */
  private mutedPeers = new Set<string>();
  private meterSrc: MediaStreamAudioSourceNode | null = null;
  private meter: AnalyserNode | null = null;
  private meterBuf: Uint8Array<ArrayBuffer> | null = null;
  private lastLevelSent = 0;
  private startGen = 0;
  private peerGen = 0;
  private lastRemoteGen = new Map<string, number>();
  private sigChains = new Map<string, Promise<void>>();
  /** Latest local mic loudness 0..1 (0 while muted). */
  level = 0;
  constructor(private send: (m: ClientMsg) => void, private ctx: () => AudioContext | null) {}

  get active() { return this.started; }

  /** Ask for the microphone and open connections to the given players. Must run from a user gesture the first time. */
  async start(selfId: string, peerIds: string[]): Promise<boolean> {
    const gen = ++this.startGen;
    this.selfId = selfId;
    if (!this.local) {
      let stream: MediaStream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }); } catch { return false; }
      if (gen !== this.startGen) { stream.getTracks().forEach((t) => t.stop()); return false; }
      this.local = stream;
    }
    this.started = true;
    this.ensureMeter();
    this.setMuted(this.muted);
    this.syncPeers(peerIds);
    return true;
  }

  /** Mic loudness analyser (never connected to the speakers). An invite-link joiner has no AudioContext until their first tap, so update() retries. */
  private ensureMeter() {
    const ctx = this.ctx();
    if (!ctx || this.meter || !this.local) return;
    this.meter = ctx.createAnalyser(); this.meter.fftSize = 512;
    this.meterSrc = ctx.createMediaStreamSource(this.local);
    this.meterSrc.connect(this.meter);
    this.meterBuf = new Uint8Array(this.meter.fftSize);
  }

  stop() {
    this.startGen++;
    // tell the others to drop their side, so that turning voice back on negotiates a fresh connection
    for (const [id, p] of this.peers) this.send({ t: "voice_signal", to: id, data: { kind: "bye", gen: p.gen } });
    this.started = false;
    try { this.meterSrc?.disconnect(); this.meter?.disconnect(); } catch { /* ignore */ }
    this.meterSrc = null; this.meter = null; this.meterBuf = null; this.level = 0;
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.lastRemoteGen.clear();
    this.local?.getTracks().forEach((t) => t.stop());
    this.local = null;
  }

  setShareEcho(on: boolean) {
    if (on === this.shareEcho) return;
    this.shareEcho = on;
    for (const id of this.peers.keys()) this.tellEcho(id);
    this.onEchoChange();
  }
  private tellEcho(id: string) { this.send({ t: "voice_signal", to: id, data: { kind: "echo", on: this.shareEcho } }); }
  /** Voices that may be borrowed: consenting teammates; your own only when you are down here alone and said yes. */
  echoSources(): Array<{ id: string; stream: MediaStream }> {
    if (!this.started) return [];
    if (!this.peers.size) return this.shareEcho && this.local && !this.muted ? [{ id: this.selfId, stream: this.local }] : [];
    return [...this.peers.values()].filter((p) => p.stream && this.sharers.has(p.id) && !this.mutedPeers.has(p.id)).map((p) => ({ id: p.id, stream: p.stream! }));
  }

  setMuted(m: boolean) { this.muted = m; this.local?.getAudioTracks().forEach((t) => { t.enabled = !m; }); this.onEchoChange(); }

  setPeerMuted(id: string, m: boolean) {
    if (m) this.mutedPeers.add(id); else this.mutedPeers.delete(id);
    this.onEchoChange();
    const g = this.peers.get(id)?.gain; if (g) g.gain.value = m ? 0 : 1;
  }
  isPeerMuted(id: string) { return this.mutedPeers.has(id); }
  private isPeerConnected(p: Peer): boolean {
    return !!p.panner && (p.pc.connectionState === "connected" || p.pc.iceConnectionState === "connected" || p.pc.iceConnectionState === "completed");
  }

  /** Peers whose WebRTC link is connected and whose audio is flowing into the mixer (tests, HUD). */
  connectedPeers(): string[] {
    return [...this.peers.values()].filter((p) => this.isPeerConnected(p)).map((p) => p.id);
  }

  /** Per frame: measure the mic (RMS -> 0..1) and, at most 4x/s while speaking, tell the server so shouting is noise. */
  pollLevel(nowMs: number, report: (level: number) => void) {
    if (!this.meter || !this.meterBuf) return;
    if (this.muted) { this.level = 0; return; }
    this.meter.getByteTimeDomainData(this.meterBuf);
    let s = 0; for (const v of this.meterBuf) { const d = (v - 128) / 128; s += d * d; }
    this.level = Math.min(1, Math.sqrt(s / this.meterBuf.length) * 4);
    if (this.level >= 0.12 && nowMs - this.lastLevelSent >= 250) { this.lastLevelSent = nowMs; report(this.level); }
  }

  /** Keep one connection per other player in the room. */
  syncPeers(ids: string[]) {
    if (!this.started) return;
    const want = new Set(ids.filter((i) => i !== this.selfId));
    for (const id of [...this.peers.keys()]) if (!want.has(id)) { this.drop(id); this.lastRemoteGen.delete(id); }
    for (const id of want) if (!this.peers.has(id)) this.open(id);
  }

  private open(id: string, initiator = true): Peer {
    const pc = new RTCPeerConnection(ICE);
    const gen = ++this.peerGen;
    const p: Peer = { id, pc, polite: this.selfId > id, initiator, gen, remoteGen: 0, makingOffer: false, offerAt: 0, openedAt: performance.now(), pending: [], remoteSet: false };
    this.peers.set(id, p);
    this.local?.getTracks().forEach((t) => pc.addTrack(t, this.local!));
    pc.onicecandidate = (e) => {
      if (this.peers.get(id) !== p) return;
      if (e.candidate) this.send({ t: "voice_signal", to: id, data: { kind: "ice", candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex, gen: p.gen } });
    };
    pc.onnegotiationneeded = async () => {
      if (this.peers.get(id) !== p || (!p.initiator && !p.remoteSet)) return;
      try {
        p.makingOffer = true; await pc.setLocalDescription();
        if (this.peers.get(id) === p && pc.localDescription) { p.offerAt = performance.now(); this.send({ t: "voice_signal", to: id, data: { kind: "offer", sdp: pc.localDescription.sdp, gen: p.gen } }); }
      } catch { /* retried on rebuild */ } finally { p.makingOffer = false; }
    };
    pc.ontrack = (e) => { if (this.peers.get(id) === p) this.attach(p, e.streams[0] ?? new MediaStream([e.track])); };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== p) return;
      if (pc.connectionState === "connected") {
        this.tellEcho(id);
        if (p.el?.paused) void p.el.play().catch(() => {});
      }
      if (pc.connectionState === "failed") { if (!p.polite) this.rebuild(id); else this.drop(id); }
      if (pc.connectionState === "closed") this.drop(id);
    };
    return p;
  }

  /** Tear down a stalled/failed peer cleanly (notifying the other side with bye) and open a fresh RTCPeerConnection with a new generation id. */
  private rebuild(id: string) {
    const cur = this.peers.get(id);
    if (cur) this.send({ t: "voice_signal", to: id, data: { kind: "bye", gen: cur.gen } });
    this.drop(id);
    if (this.started) this.open(id, true);
  }

  /** Serialised per-peer signalling handler with generation ids so stale offers, answers, and ICE candidates are discarded. */
  onSignal(from: string, data: VoiceSignal): Promise<void> {
    // consent is remembered even before my own voice is up
    if (data.kind === "echo") { if (data.on) this.sharers.add(from); else this.sharers.delete(from); this.onEchoChange(); return Promise.resolve(); }
    const prev = this.sigChains.get(from) ?? Promise.resolve();
    const next = prev.then(() => this.handleSignal(from, data)).catch(() => {});
    this.sigChains.set(from, next);
    return next;
  }

  private async handleSignal(from: string, data: Exclude<VoiceSignal, { kind: "echo" }>) {
    if (!this.started) return;
    const seenGen = this.lastRemoteGen.get(from) ?? 0;
    if (data.kind === "bye") {
      if (data.gen !== undefined && data.gen < seenGen) return;
      if (data.gen !== undefined) this.lastRemoteGen.set(from, data.gen);
      // Do NOT open a replacement PC here: the remote peer just stopped voice; when they start again their offer opens a clean passive PC.
      this.drop(from);
      return;
    }
    if (data.kind === "answer") {
      const p = this.peers.get(from);
      if (!p) return;
      if (data.gen !== undefined && data.gen !== p.gen) return;
      if (p.pc.signalingState !== "have-local-offer") return;
      try {
        await p.pc.setRemoteDescription({ type: "answer", sdp: data.sdp });
        if (this.peers.get(from) !== p) return;
        p.remoteSet = true;
        for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c.init).catch(() => {});
      } catch { /* stale or bad answer */ }
      return;
    }
    if (data.kind === "ice") {
      const p = this.peers.get(from);
      if (!p) return;
      if (data.gen !== undefined && (data.gen < seenGen || (p.remoteSet && p.remoteGen > 0 && data.gen !== p.remoteGen))) return;
      const init: RTCIceCandidateInit = { candidate: data.candidate, sdpMid: data.sdpMid ?? null, sdpMLineIndex: data.sdpMLineIndex ?? null };
      if (p.remoteSet) await p.pc.addIceCandidate(init).catch(() => {});
      else p.pending.push({ init, gen: data.gen });
      return;
    }
    // data.kind === "offer"
    if (data.gen !== undefined) {
      if (data.gen < seenGen) return;
      this.lastRemoteGen.set(from, data.gen);
    }
    let p = this.peers.get(from);
    if (p && data.gen !== undefined && p.remoteGen > 0 && data.gen > p.remoteGen) {
      // Remote peer rebuilt with a higher generation: replace our local peer cleanly.
      this.drop(from); p = undefined;
    }
    if (!p) p = this.open(from, false);
    const collision = p.makingOffer || p.pc.signalingState !== "stable";
    if (collision) {
      if (!p.polite) { p.pending.length = 0; return; }
      // Polite peer yields cleanly by replacing the colliding PC with a fresh passive PC (avoids rollback track/ICE edge cases).
      this.drop(from);
      p = this.open(from, false);
    }
    p.remoteGen = data.gen ?? 0;
    try {
      await p.pc.setRemoteDescription({ type: "offer", sdp: data.sdp });
      if (this.peers.get(from) !== p) return;
      p.remoteSet = true;
      for (const c of p.pending.splice(0)) {
        if (c.gen !== undefined && p.remoteGen > 0 && c.gen !== p.remoteGen) continue;
        await p.pc.addIceCandidate(c.init).catch(() => {});
      }
      await p.pc.setLocalDescription();
      if (this.peers.get(from) === p && p.pc.localDescription) {
        this.send({ t: "voice_signal", to: from, data: { kind: "answer", sdp: p.pc.localDescription.sdp, gen: p.remoteGen || undefined } });
      }
    } catch { /* rebuilt on next timeout window if needed */ }
  }

  private attach(p: Peer, stream: MediaStream) {
    // an invite-link joiner has no AudioContext until their first tap: keep the stream and let update() wire it then
    const changed = p.stream !== stream;
    p.stream = stream;
    const ctx = this.ctx(); if (!ctx) return;
    if (p.panner) {
      if (!changed) return;
      // Renegotiation / rollback delivered a fresh stream: re-bind source and pump element so audio never goes silent.
      try { p.src?.disconnect(); } catch { /* ignore */ }
      const src = ctx.createMediaStreamSource(stream);
      src.connect(p.filter!);
      p.src = src;
      if (p.el) { p.el.srcObject = stream; void p.el.play().catch(() => {}); }
      return;
    }
    // Chromium only pumps a remote stream while it is attached to a media element; the element stays muted, the Web Audio graph does the playing.
    const el = new Audio(); el.srcObject = stream; el.muted = true; void el.play().catch(() => {});
    const src = ctx.createMediaStreamSource(stream), filter = ctx.createBiquadFilter(), panner = ctx.createPanner(), gain = ctx.createGain();
    filter.type = "lowpass"; filter.frequency.value = 12000; filter.Q.value = 0.7;
    panner.panningModel = "equalpower"; panner.distanceModel = "inverse"; panner.refDistance = REF_DIST; panner.maxDistance = MAX_DIST; panner.rolloffFactor = 1.4;
    gain.gain.value = this.mutedPeers.has(p.id) ? 0 : 1;
    src.connect(filter); filter.connect(panner); panner.connect(gain); gain.connect(ctx.destination);
    Object.assign(p, { el, src, filter, panner, gain });
  }

  /** Per frame: listener pose and each speaker's position. `peers` are the other players' world positions; unknown players keep their last place. */
  update(listener: { x: number; z: number; yaw: number; lucidity: number }, peers: Array<{ id: string; x: number; z: number }>) {
    const ctx = this.ctx(); if (!ctx || !this.started) return;
    this.ensureMeter();
    const now = performance.now();
    for (const p of this.peers.values()) {
      if (!p.panner && p.stream) this.attach(p, p.stream);
      if (p.el && p.el.paused && (p.playRetryAt === undefined || now - p.playRetryAt > 500)) { p.playRetryAt = now; void p.el.play().catch(() => {}); }
    }
    const L = ctx.listener, t = ctx.currentTime;
    const fx = -Math.sin(listener.yaw), fz = -Math.cos(listener.yaw); // yaw 0 faces -Z (matches the rest of the renderer)
    if (L.positionX) { L.positionX.value = listener.x; L.positionY.value = 1.6; L.positionZ.value = listener.z; L.forwardX.value = fx; L.forwardY.value = 0; L.forwardZ.value = fz; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0; }
    // Recover peers that stalled in new/have-local-offer/stable: resend offer after 2.5 s, or do a full peer rebuild after 6 s (impolite) / 10 s (polite).
    for (const p of [...this.peers.values()]) {
      if (this.isPeerConnected(p)) continue;
      const age = now - p.openedAt;
      if ((!p.polite && age > 6000) || (p.polite && age > 10000)) {
        this.rebuild(p.id);
      } else if (p.pc.signalingState === "have-local-offer" && p.pc.localDescription && now - p.offerAt > 2500) {
        p.offerAt = now;
        this.send({ t: "voice_signal", to: p.id, data: { kind: "offer", sdp: p.pc.localDescription.sdp, gen: p.gen } });
      }
    }
    const cutoff = lucidityCutoff(listener.lucidity);
    for (const q of peers) {
      const p = this.peers.get(q.id); if (!p?.panner) continue;
      p.panner.positionX.value = q.x; p.panner.positionY.value = 1.6; p.panner.positionZ.value = q.z;
      p.filter!.frequency.setTargetAtTime(cutoff, t, 0.15);
    }
  }

  private drop(id: string) {
    const p = this.peers.get(id); if (!p) return;
    this.peers.delete(id);
    this.sharers.delete(id);
    this.onEchoChange();
    try { p.src?.disconnect(); p.filter?.disconnect(); p.panner?.disconnect(); p.gain?.disconnect(); } catch { /* ignore */ }
    if (p.el) { p.el.srcObject = null; }
    p.pc.close();
  }
}
