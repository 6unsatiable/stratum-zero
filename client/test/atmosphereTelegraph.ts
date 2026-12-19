import assert from "node:assert/strict";

const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
(globalThis as any).location = { search: "" };
(globalThis as any).window = { matchMedia: () => ({ matches: false }), addEventListener() {}, removeEventListener() {} };
(globalThis as any).matchMedia = (globalThis as any).window.matchMedia;
Object.defineProperty(globalThis, "navigator", { value: { maxTouchPoints: 0, userAgent: "node" }, configurable: true });

const { installAtmosphere, resetAtmosphere } = await import("../src/fx/atmosphere");
const { dispatchFx, runFrameHooks } = await import("../src/fx/registry");
const { EnemyAudio } = await import("../src/audio/enemies");

installAtmosphere();
resetAtmosphere();

const musicStates: any[] = [];
const playedAt: Array<{ pos: any; kind: string }> = [];
const dissolved: number[] = [];
let lampBlackouts = 0, lampFlickers = 0, silences = 0, traumas = 0;
let foremanDist = Infinity;

const env: any = {
  renderer: {
    lamp: { blackout: () => { lampBlackouts++; }, flicker: () => { lampFlickers++; }, battery: 1 },
    setFloor() {}, setTheme() {}, lampRed: 0, darkness: 1, rollScale: 1,
  },
  audio: {
    setMuffle() {}, setPanDrift() {}, gasp() {},
    silence: () => { silences++; },
    setMusicState: (s: any) => { musicStates.push(s); },
    playAt: (pos: any, kind: string) => { playedAt.push({ pos, kind }); },
    get foremanDistance() { return foremanDist; },
  },
  entities: { dissolve: (_p: any, _m: string, n: number) => { dissolved.push(n); }, chalkNote() {} },
  trauma: () => { traumas++; },
  atmo: () => ({ floor: 1, collapse01: 0, lucidity: 100 }),
  playerPose: () => ({ x: 10, z: 10, yaw: 0 }),
};

// 1) B14: Real blackout sets powerless:true, triggers unseen spatialized prop shift, then restores powerless:false
dispatchFx({ t: "fx", kind: "blackout", value: 1200, pos: [10, 0, 10] }, env, 0);
assert.equal(lampBlackouts, 1);
assert.equal(musicStates.some((s) => s.powerless === true), true, "blackout sets powerless:true");
runFrameHooks(env, 0.55);
assert.equal(playedAt.some((p) => p.kind === "creak"), true, "blackout plays unseen prop creak");
runFrameHooks(env, 0.8);
assert.equal(musicStates.some((s) => s.powerless === false), true, "blackout clears powerless:false on end");

// 2) B15: Foreman telegraph scales dust, lamp flicker, and trauma by distance; EnemyAudio triggers 3s silence
foremanDist = 12;
runFrameHooks(env, 0.5);
assert.ok(dissolved.length > 0 && lampFlickers > 0 && traumas > 0, "foreman proximity triggers dust, flicker, and trauma");

const ea = new EnemyAudio();
let eaSilences = 0;
const fakeAudio: any = {
  silence: () => { eaSilences++; },
  enemy() {}, playAt() {}, playHallucination() {}, setThreat() {},
};
ea.update(0.05, [{ id: "f1", archetype: "foreman", scope: "shared", pos: [30, 0, 0], alert: 0.2 }], 0, 0, fakeAudio);
assert.equal(eaSilences, 1, "first Foreman approach triggers 3s pre-burst silence");
ea.update(0.05, [{ id: "f1", archetype: "foreman", scope: "shared", pos: [28, 0, 0], alert: 0.5 }], 0, 0, fakeAudio);
assert.equal(eaSilences, 1, "silence does not spam every frame");

console.log("atmosphereTelegraph tests ok (B14 blackout + prop shift, B15 foreman telegraph + 3s silence)");
