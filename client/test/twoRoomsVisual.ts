import assert from "node:assert/strict";
import { TwoRoomsVisual } from "../src/world/twoRoomsVisual";
import { classifyPrivateVoice, isPrivateVoiceText, privateVoiceReaction } from "../src/ui/twoRoomsNote";

// 1. Basic Two Rooms lifecycle (Full scares) + bump + cooldown + resolve
const ev: string[] = [];
const v = new TwoRoomsVisual((e, f) => ev.push(e + ":" + (f ?? "")));
const gf = [{ id: "tr_a_3_4", pos: [30, 0, 40] as [number, number, number], facade: "collapsed_tunnel" as const }];
v.sync(gf, 0); v.sync(gf, 0);
assert.deepEqual(ev, ["appear:collapsed_tunnel"], "appear fires once");
for (let i = 0; i < 20; i++) v.update(0.1);
assert.ok(v.active && v.group.children.length === 1, "mound built");
assert.ok(v.opacity > 0.95, "Full scares reaches full opacity");

// Walking into the facade cell triggers a non-harmful bump once per cooldown
assert.equal(v.checkBump(0, 0, 1000, 0), false, "far away does not bump");
assert.equal(v.checkBump(32.5, 42.5, 1000, 0), true, "entering facade cell triggers bump");
assert.equal(v.checkBump(32.5, 42.5, 2000, 0), false, "bump respects cooldown");
assert.equal(v.checkBump(32.5, 42.5, 6500, 0), true, "bump fires again after cooldown");
assert.equal(ev[1], "bump:collapsed_tunnel");
assert.equal(ev[2], "bump:collapsed_tunnel");

// Reality Check / Clasp resolves facade
v.sync(undefined, 0);
assert.equal(ev[3], "resolve:collapsed_tunnel");
for (let i = 0; i < 30; i++) v.update(0.1);
assert.equal(v.group.children.length, 0, "mound removed after fade");

// open_hall facade fires appear + bump
v.sync([{ id: "tr_b_3_4", pos: [30, 0, 40], facade: "open_hall" }], 0);
assert.equal(ev[4], "appear:open_hall");
assert.equal(v.checkBump(32.5, 42.5, 10000, 0), true, "open_hall false door triggers bump");
assert.equal(ev[5], "bump:open_hall");
v.dispose();

// 2. Scares Soft (1): translucent facade (max opacity ~0.62)
const vSoft = new TwoRoomsVisual();
vSoft.sync(gf, 1);
for (let i = 0; i < 20; i++) vSoft.update(0.1);
assert.ok(vSoft.active && vSoft.opacity <= 0.65 && vSoft.opacity > 0.55, `Soft scares caps opacity (~0.62), got ${vSoft.opacity}`);
vSoft.dispose();

// 3. Scares Off (2): never renders, never emits appear/bump
const evOff: string[] = [];
const vOff = new TwoRoomsVisual((e) => evOff.push(e));
vOff.sync(gf, 2);
for (let i = 0; i < 20; i++) vOff.update(0.1);
assert.equal(vOff.active, false, "Scares Off keeps facade inactive");
assert.equal(vOff.group.children.length, 0, "Scares Off builds no mesh");
assert.equal(vOff.checkBump(32.5, 42.5, 1000, 2), false, "Scares Off never bumps");
assert.deepEqual(evOff, [], "Scares Off emits no events");
vOff.dispose();

// 4. Two-viewer isolation: viewer B receives no ghostFeatures and never sees viewer A's mound
const vA = new TwoRoomsVisual(), vB = new TwoRoomsVisual();
vA.sync(gf, 0); vB.sync(undefined, 0);
for (let i = 0; i < 10; i++) { vA.update(0.1); vB.update(0.1); }
assert.equal(vA.active, true);
assert.equal(vB.active, false);
assert.equal(vB.group.children.length, 0);
vA.dispose(); vB.dispose();
console.log("twoRoomsVisual ok");

// 5. PrivateVoice classification + Scares Full / Soft / Off reactions
const lieLine = "Dana? Over here. Near the north timber.";
const sootheLine = "Hold a second. Count your lamp ticks. You are fine.";
assert.ok(isPrivateVoiceText("Saw a steady lamp just past the west turn."));
assert.ok(isPrivateVoiceText(lieLine));
assert.ok(!isPrivateVoiceText("Caught it.") && !isPrivateVoiceText("Door is locked."));
assert.equal(classifyPrivateVoice(lieLine), "lie");
assert.equal(classifyPrivateVoice(sootheLine), "soothe");
assert.equal(classifyPrivateVoice("Caught it."), "caught");
assert.equal(classifyPrivateVoice("Door is locked."), null);

const rLieFull = privateVoiceReaction(lieLine, 0)!;
assert.equal(rLieFull.show, true);
assert.equal(rLieFull.playTell, true, "Full scares plays S07 tell fingerprint for lies");
assert.ok(rLieFull.caption, "Full scares captions lying voice");

const rLieSoft = privateVoiceReaction(lieLine, 1)!;
assert.equal(rLieSoft.show, false, "Soft scares suppresses lying voices");
assert.equal(rLieSoft.playTell, false);

const rSootheSoft = privateVoiceReaction(sootheLine, 1)!;
assert.equal(rSootheSoft.show, true, "Soft scares keeps soothing voices");
assert.equal(rSootheSoft.playTell, false, "soothe does not play eerie tell");

const rSootheOff = privateVoiceReaction(sootheLine, 2)!;
assert.equal(rSootheOff.show, false, "Off scares suppresses soothing voices");

const rCaughtOff = privateVoiceReaction("Caught it.", 2)!;
assert.equal(rCaughtOff.show, true, "Caught it. always shows");
assert.equal(rCaughtOff.playChime, true, "Caught it. plays S07 tuning fork chime");
assert.equal(rCaughtOff.tone, "good");
console.log("privateVoice tell ok");
