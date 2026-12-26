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

console.log("campWings + voice lifecycle tests ok");
