/**
 * Proximity voice PROTOTYPE (plan P1c item 11). Audio-only WebRTC mesh between the players of one room (max 4 => 3 peers each), signalled through the
 * game websocket (`voice_signal`). Each remote voice is spatialised with a PannerNode at that player's position, muffled by the LISTENER's lucidity.
 *
 * FLAGGED OFF: enable with `?voice=1` in the URL or localStorage `sz_voice = "1"` (and the server needs STRATUM_VOICE=1). Nothing here runs otherwise.
 * Network: Google's public STUN only. Strict NATs need a TURN relay, which is a running cost and is NOT set up (needs the owner's sign-off).
 * Not done yet: voice volume feeding the noise/director system, per-player mute UI, echo/AGC tuning on phones.
 */
import type { ClientMsg, VoiceSignal } from "@stratum/shared";

export function voiceFlagOn(): boolean {
  try { return new URLSearchParams(location.search).get("voice") === "1" || localStorage.getItem("sz_voice") === "1"; } catch { return false; }
}

interface Peer {
  id: string; pc: RTCPeerConnection; polite: boolean; makingOffer: boolean; pending: RTCIceCandidateInit[]; remoteSet: boolean;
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
  constructor(private send: (m: ClientMsg) => void, private ctx: () => AudioContext | null) {}

  get active() { return this.started; }

  /** Ask for the microphone and open connections to the given players. Must run from a user gesture the first time. */
  async start(selfId: string, peerIds: string[]): Promise<boolean> {
    this.selfId = selfId;
    if (!this.local) {
      try { this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }); } catch { return false; }
    }
    this.started = true;
    this.setMuted(this.muted);
    this.syncPeers(peerIds);
    return true;
  }

  stop() {
    this.started = false;
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.local?.getTracks().forEach((t) => t.stop());
    this.local = null;
  }

  setMuted(m: boolean) { this.muted = m; this.local?.getAudioTracks().forEach((t) => { t.enabled = !m; }); }

  /** Keep one connection per other player in the room. */
  syncPeers(ids: string[]) {
    if (!this.started) return;
    const want = new Set(ids.filter((i) => i !== this.selfId));
    for (const id of [...this.peers.keys()]) if (!want.has(id)) this.drop(id);
    for (const id of want) if (!this.peers.has(id)) this.open(id);
  }

  private open(id: string): Peer {
    const pc = new RTCPeerConnection(ICE);
    const p: Peer = { id, pc, polite: this.selfId > id, makingOffer: false, pending: [], remoteSet: false };
    this.peers.set(id, p);
    this.local?.getTracks().forEach((t) => pc.addTrack(t, this.local!));
    pc.onicecandidate = (e) => { if (e.candidate) this.send({ t: "voice_signal", to: id, data: { kind: "ice", candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex } }); };
    pc.onnegotiationneeded = async () => {
      try {
        p.makingOffer = true; await pc.setLocalDescription();
        if (pc.localDescription) this.send({ t: "voice_signal", to: id, data: { kind: "offer", sdp: pc.localDescription.sdp } });
      } catch { /* retried on the next negotiationneeded */ } finally { p.makingOffer = false; }
    };
    pc.ontrack = (e) => this.attach(p, e.streams[0] ?? new MediaStream([e.track]));
    pc.onconnectionstatechange = () => { if (pc.connectionState === "failed" || pc.connectionState === "closed") this.drop(id); };
    return p;
  }

  /** Perfect-negotiation signalling handler (the higher id is the polite peer and yields on an offer collision). */
  async onSignal(from: string, data: VoiceSignal) {
    if (!this.started) return;
    const p = this.peers.get(from) ?? this.open(from);
    const pc = p.pc;
    try {
      if (data.kind === "ice") {
        const init: RTCIceCandidateInit = { candidate: data.candidate, sdpMid: data.sdpMid ?? null, sdpMLineIndex: data.sdpMLineIndex ?? null };
        if (p.remoteSet) await pc.addIceCandidate(init); else p.pending.push(init);
        return;
      }
      const collision = data.kind === "offer" && (p.makingOffer || pc.signalingState !== "stable");
      if (collision && !p.polite) return;
      await pc.setRemoteDescription({ type: data.kind, sdp: data.sdp });
      p.remoteSet = true;
      for (const c of p.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      if (data.kind === "offer") {
        await pc.setLocalDescription();
        if (pc.localDescription) this.send({ t: "voice_signal", to: from, data: { kind: "answer", sdp: pc.localDescription.sdp } });
      }
    } catch { /* a bad or stale signal only costs this peer a retry */ }
  }

  private attach(p: Peer, stream: MediaStream) {
    const ctx = this.ctx(); if (!ctx || p.panner) return;
    // Chromium only pumps a remote stream while it is attached to a media element; the element stays muted, the Web Audio graph does the playing.
    const el = new Audio(); el.srcObject = stream; el.muted = true; void el.play().catch(() => {});
    const src = ctx.createMediaStreamSource(stream), filter = ctx.createBiquadFilter(), panner = ctx.createPanner(), gain = ctx.createGain();
    filter.type = "lowpass"; filter.frequency.value = 12000; filter.Q.value = 0.7;
    panner.panningModel = "equalpower"; panner.distanceModel = "inverse"; panner.refDistance = REF_DIST; panner.maxDistance = MAX_DIST; panner.rolloffFactor = 1.4;
    gain.gain.value = 1;
    src.connect(filter); filter.connect(panner); panner.connect(gain); gain.connect(ctx.destination);
    Object.assign(p, { el, src, filter, panner, gain });
  }

  /** Per frame: listener pose and each speaker's position. `peers` are the other players' world positions; unknown players keep their last place. */
  update(listener: { x: number; z: number; yaw: number; lucidity: number }, peers: Array<{ id: string; x: number; z: number }>) {
    const ctx = this.ctx(); if (!ctx || !this.started) return;
    const L = ctx.listener, t = ctx.currentTime;
    const fx = -Math.sin(listener.yaw), fz = -Math.cos(listener.yaw); // yaw 0 faces -Z (matches the rest of the renderer)
    if (L.positionX) { L.positionX.value = listener.x; L.positionY.value = 1.6; L.positionZ.value = listener.z; L.forwardX.value = fx; L.forwardY.value = 0; L.forwardZ.value = fz; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0; }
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
    try { p.src?.disconnect(); p.filter?.disconnect(); p.panner?.disconnect(); p.gain?.disconnect(); } catch { /* ignore */ }
    if (p.el) { p.el.srcObject = null; }
    p.pc.close();
  }
}
