import assert from "node:assert/strict";
import { computeCampWings, countCampNotes } from "../src/ui/campWings";
import { ProximityVoice } from "../src/audio/voice";

const lv1 = computeCampWings({ runs: 0, extracts: 0, deepest: 0, totalEarned: 0 }, 1);
assert.deepEqual(lv1.map((w) => w.level), [1, 1, 1], "fresh profile starts at Lv 1 across all 3 wings");

const lv2 = computeCampWings({ runs: 3, extracts: 1, deepest: 4, totalEarned: 500 }, 8);
assert.deepEqual(lv2.map((w) => w.level), [2, 2, 2], "mid profile upgrades all 3 wings to Lv 2");

const lv3 = computeCampWings({ runs: 12, extracts: 5, deepest: 9, totalEarned: 2500 }, 25);
assert.deepEqual(lv3.map((w) => w.level), [3, 3, 3], "veteran profile upgrades all 3 wings to Lv 3");

assert.equal(countCampNotes({}), 0, "fresh journal has 0 camp notes");
assert.equal(countCampNotes({ c_hub_lamp: 1, c_hub_desk: 1 }), 2, "persisted camp note achievements hydrate count");
assert.equal(countCampNotes({ c_hub_lamp: 1, c_hub_radio: 1, c_hub_desk: 1 }), 3, "all 3 persisted camp note achievements hydrate count");

// ProximityVoice: stop() during pending getUserMedia releases the resolved stream and stays inactive;
// stop() after start() disconnects meter AudioNodes.
{
  let resolveMic!: (s: MediaStream) => void;
  let stopped = 0;
  let disconnected = 0;
  const fakeStream = {
    getTracks: () => [{ stop: () => { stopped++; } }],
    getAudioTracks: () => [{ enabled: true, stop: () => { stopped++; } }],
  } as unknown as MediaStream;
  const fakeNode = () => ({ connect: () => {}, disconnect: () => { disconnected++; }, fftSize: 512 });
  const fakeCtx = { createAnalyser: fakeNode, createMediaStreamSource: fakeNode } as unknown as AudioContext;
  const prevNav = globalThis.navigator;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { mediaDevices: { getUserMedia: () => new Promise<MediaStream>((r) => { resolveMic = r; }) } },
  });
  try {
    const pv = new ProximityVoice(() => {}, () => fakeCtx);
    const p = pv.start("p1", []);
    pv.stop();
    resolveMic(fakeStream);
    const ok = await p;
    assert.equal(ok, false, "start() cancelled by stop() returns false");
    assert.equal(pv.active, false, "voice stays inactive after cancelled start()");
    assert.equal(stopped, 1, "cancelled getUserMedia stream tracks are stopped immediately");

    const p2 = pv.start("p1", []);
    resolveMic(fakeStream);
    assert.equal(await p2, true, "subsequent start() succeeds");
    assert.equal(pv.active, true);
    pv.stop();
    assert.equal(disconnected, 2, "stop() disconnects meter source and analyser nodes");
  } finally {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: prevNav });
  }
}

// ProximityVoice: connectedPeers waits for ICE/peer connection, attach re-binds replaced streams, update retries paused pump Audio element
{
  let srcCount = 0, srcDisconnected = 0, playCalls = 0;
  const fakeParam = () => ({ value: 0, setTargetAtTime() {} });
  const fakeCtx = {
    currentTime: 0,
    destination: {},
    listener: { positionX: fakeParam(), positionY: fakeParam(), positionZ: fakeParam(), forwardX: fakeParam(), forwardY: fakeParam(), forwardZ: fakeParam(), upX: fakeParam(), upY: fakeParam(), upZ: fakeParam() },
    createAnalyser: () => ({ fftSize: 512, connect() {}, disconnect() {} }),
    createMediaStreamSource: () => { srcCount++; return { connect() {}, disconnect() { srcDisconnected++; } }; },
    createBiquadFilter: () => ({ type: "", frequency: fakeParam(), Q: fakeParam(), connect() {}, disconnect() {} }),
    createPanner: () => ({ panningModel: "", distanceModel: "", refDistance: 0, maxDistance: 0, rolloffFactor: 0, positionX: fakeParam(), positionY: fakeParam(), positionZ: fakeParam(), connect() {}, disconnect() {} }),
    createGain: () => ({ gain: fakeParam(), connect() {}, disconnect() {} }),
  } as unknown as AudioContext;
  const prevAudio = (globalThis as any).Audio;
  (globalThis as any).Audio = class {
    srcObject: unknown = null;
    muted = false;
    paused = true;
    play() { playCalls++; return Promise.resolve(); }
  };
  try {
    const pv = new ProximityVoice(() => {}, () => fakeCtx);
    const peer: any = {
      id: "p2",
      pc: { connectionState: "connecting", iceConnectionState: "checking", signalingState: "stable", close() {} },
      polite: false, makingOffer: false, offerAt: 0, pending: [], remoteSet: true,
    };
    (pv as any).started = true;
    (pv as any).peers.set("p2", peer);
    const s1 = { id: "s1" } as unknown as MediaStream;
    const s2 = { id: "s2" } as unknown as MediaStream;
    (pv as any).attach(peer, s1);
    assert.deepEqual(pv.connectedPeers(), [], "connectedPeers stays empty while ICE/connectionState is still connecting");
    peer.pc.connectionState = "connected";
    assert.deepEqual(pv.connectedPeers(), ["p2"], "connectedPeers reports peer once connectionState is connected");
    (pv as any).attach(peer, s2);
    assert.equal(srcCount, 2, "attach creates a new MediaStreamAudioSourceNode when remote stream changes");
    assert.equal(srcDisconnected, 1, "attach disconnects the superseded MediaStreamAudioSourceNode");
    assert.equal(peer.el.srcObject, s2, "attach updates pump Audio element to the new stream");
    const playsBefore = playCalls;
    peer.playRetryAt = undefined;
    pv.update({ x: 0, z: 0, yaw: 0, lucidity: 100 }, [{ id: "p2", x: 1, z: 0 }]);
    assert.equal(playCalls, playsBefore + 1, "update() retries play() on a paused remote pump Audio element");

    // Stalled ICE recovery: impolite peer stuck in stable+connecting >5s triggers createOffer({ iceRestart: true }) and sends a fresh offer
    const sentSignals: any[] = [];
    const pv2 = new ProximityVoice((m) => sentSignals.push(m), () => fakeCtx);
    let restartOpts: any = null;
    const stalledPc: any = {
      connectionState: "connecting", iceConnectionState: "checking", signalingState: "stable",
      localDescription: null,
      createOffer: async (opts: any) => { restartOpts = opts; return { type: "offer", sdp: "v=0-ice-restart" }; },
      setLocalDescription: async (d: any) => { stalledPc.localDescription = d; },
      close() {},
    };
    const stalledPeer: any = {
      id: "p3", pc: stalledPc, polite: false, makingOffer: false, offerAt: 0,
      openedAt: performance.now() - 6000, iceRestartAt: 0, pending: [], remoteSet: true,
    };
    (pv2 as any).started = true;
    (pv2 as any).peers.set("p3", stalledPeer);
    pv2.update({ x: 0, z: 0, yaw: 0, lucidity: 100 }, []);
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(restartOpts, { iceRestart: true }, "stalled impolite peer requests ICE restart offer after 5s");
    assert.equal(sentSignals.length, 1, "ICE restart sends one fresh offer signal");
    assert.equal(sentSignals[0]?.data?.sdp, "v=0-ice-restart", "ICE restart signal carries the new offer SDP");
    // Second update right away must not spam another restart
    pv2.update({ x: 0, z: 0, yaw: 0, lucidity: 100 }, []);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(sentSignals.length, 1, "ICE restart is throttled for 5s");
  } finally {
    (globalThis as any).Audio = prevAudio;
  }
}

console.log("campWings + voice lifecycle tests ok");
