import assert from "node:assert/strict";
import { ProximityVoice } from "./voice";

/** An invite-link joiner starts voice before any tap, so there is no AudioContext yet: the mic meter must appear once there is one. */
const stream = { getTracks: () => [], getAudioTracks: () => [] };
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { mediaDevices: { getUserMedia: async () => stream } } });
let ctx: unknown = null;
const loud = { fftSize: 0, getByteTimeDomainData: (b: Uint8Array) => b.fill(255) };
const fakeCtx = { createAnalyser: () => loud, createMediaStreamSource: () => ({ connect() {} }), listener: {}, currentTime: 0 };
const v = new ProximityVoice(() => {}, () => ctx as AudioContext | null);
assert.equal(await v.start("me", []), true);
ctx = fakeCtx;
v.update({ x: 0, z: 0, yaw: 0, lucidity: 100 }, []);
let heard = 0;
v.pollLevel(1000, (l) => { heard = l; });
assert.ok(heard > 0.12, "shouting is reported as noise after the AudioContext arrives");
console.log("voice tests ok");
