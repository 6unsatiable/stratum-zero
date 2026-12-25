/** Private scares: owner-only, Scares Off/Soft respected, hands can be escaped, the changed passage is per viewer. */
import assert from "node:assert/strict";
import { DEFAULT_CHARACTER, SCARES, emptyScareMemory, scareDeck, TICK_MS, generateLevel, pickChangedCell, isWalkable } from "@stratum/shared";
import { createPlayer } from "../rooms/state";
import { GameRoom } from "../rooms/GameRoom";
import { Scares } from "../systems/scares";
import { accounts } from "../accounts/service";

const level = generateLevel(4242, 4);
const mk = (name: string) => createPlayer({ name, character: DEFAULT_CHARACTER, token: name, ws: null as never, upgrades: {} });
const a = mk("Alice"), b = mk("Bob");
a.x = b.x = (level.spawn.x + 0.5) * 4; a.z = b.z = (level.spawn.y + 0.5) * 4;
const sent: Array<{ to: string; what: string }> = [];
const room: any = {
  level, tick: 1, floor: 4, runSeed: 4242, players: new Map([[a.id, a], [b.id, b]]),
  lucidity: { isPinned: () => false }, lineClear: () => true, enemies: { privateOf: () => [] },
  fx(p: any, kind: string, _pos: unknown, _v: number, text: string) { sent.push({ to: p.id, what: `${kind}:${text}` }); },
  split: { audio(p: any, id: string) { sent.push({ to: p.id, what: id }); } },
};
const scares = new Scares(room);
const tellTicks = Math.round(SCARES.hands.tellMs / TICK_MS);

a.lucidity = 40;
scares.forceHands(a);
assert.ok(sent.length > 0 && sent.every((s) => s.to === a.id), "only the victim hears and sees the tell");
room.tick += tellTicks; (scares as any).hands(a, (scares as any).state(a));
assert.ok(a.slowUntilTick > room.tick, "standing still gets you grabbed");

a.slowUntilTick = 0; scares.forceHands(a); a.x += 3; room.tick += tellTicks; (scares as any).hands(a, (scares as any).state(a));
assert.equal(a.slowUntilTick, 0, "walking away escapes");

a.scarePref = 1; scares.forceHands(a); room.tick += tellTicks; (scares as any).hands(a, (scares as any).state(a));
assert.equal(a.slowUntilTick, 0, "Soft never slows");

a.scarePref = 2; b.scarePref = 2; sent.length = 0;
for (let i = 0; i < 6000; i++) { room.tick++; scares.update(); }
assert.equal(sent.length, 0, "Scares Off gets nothing");

// the changed passage: behind the viewer, a corridor, deterministic, and only in the viewer's ghost list
a.scarePref = 0;
let found: [number, number] | null = null, at: [number, number] = [0, 0];
for (let y = 0; y < level.h && !found; y++) for (let x = 0; x < level.w && !found; x++) if (isWalkable(level, x, y)) { found = pickChangedCell(level, x, y, [1, 0], 7); at = [x, y]; }
assert.ok(found, "a cell behind exists");
assert.deepEqual(pickChangedCell(level, at[0], at[1], [1, 0], 7), found, "same seed, same cell");
assert.ok(found![0] < at[0], "behind a viewer facing +x");
a.x = (at[0] + 0.5) * 4; a.z = (at[1] + 0.5) * 4; a.yaw = -Math.PI / 2;
assert.ok(scares.forceRoom(a));
assert.equal(scares.ghostFor(a).length, 1); assert.equal(scares.ghostFor(b).length, 0, "never the teammate's");
scares.onCheck(a); assert.equal(scares.ghostFor(a).length, 0, "Reality Check ends it");
// footsteps follow a miner who has strayed from the squad, and stop as soon as company is close
const stray = (scares as any).state(a);
b.x = a.x + 30; b.z = a.z; stray.nextStalk = room.tick; (scares as any).stalk(a, stray);
assert.ok(stray.stalk, "alone in a squad: followed");
b.x = a.x + 3; (scares as any).stalk(a, stray);
assert.equal(stray.stalk, null, "company breaks it off");
stray.nextStalk = room.tick; (scares as any).stalk(a, stray);
assert.equal(stray.stalk, null, "never starts beside a squadmate");
// the mine remembers: a met scare is written down and rests; once-ever moments are the owner's alone and happen once
a.scarePref = 0; a.accountId = ""; b.x = a.x + 3; room.enemies.enemies = [];
const s2 = (scares as any).state(a);
a.meta.scares = emptyScareMemory();
sent.length = 0; s2.nextSmall = room.tick; (scares as any).smallScare(a, s2, scareDeck(emptyScareMemory(), 1));
assert.ok(sent.length > 0 && sent.every((s) => s.to === a.id), "owner only");
assert.equal(Object.keys(a.meta.scares!.seen).length, 1, "remembered");
a.accountId = "acct"; a.meta.profile.runs = 2; a.meta.scares = emptyScareMemory(); sent.length = 0;
const save = accounts().store.touch; accounts().store.touch = () => {};
s2.nextOnce = room.tick; (scares as any).once(a, s2);
assert.deepEqual(sent.map((s) => [s.to, s.what]), [[a.id, "once:double"]]);
s2.nextOnce = room.tick; a.meta.profile.runs = 40; (scares as any).once(a, s2);
assert.equal(sent.length, 1, "one a run");
accounts().store.touch = save;
// Scares Off (scarePref === 2): whisper storm end and Idol Altar "offer your nerve" must not spawn private hallucinations
{
  const r = new GameRoom("TSCARES") as any;
  r.send = () => {}; r.broadcast = () => {};
  const p1 = createPlayer({ name: "Off", character: DEFAULT_CHARACTER, token: "s1", ws: null as never, upgrades: {} });
  const p2 = createPlayer({ name: "Full", character: DEFAULT_CHARACTER, token: "s2", ws: null as never, upgrades: {} });
  p1.connected = true; p2.connected = true;
  r.players.set(p1.id, p1); r.players.set(p2.id, p2); r.hostId = p1.id;
  r.handleMessage(p1, { t: "start" });
  const origSpawn = r.split.spawnPrivate.bind(r.split);
  const spawned: Array<{ id: string; arch: string }> = [];
  r.split.spawnPrivate = (owner: any, arch: any, at?: any) => { spawned.push({ id: owner.id, arch }); return origSpawn(owner, arch, at); };
  p1.scarePref = 2; p1.lucidity = 50; p1.inWard = false;
  p2.scarePref = 0; p2.lucidity = 50; p2.inWard = false;
  r.enemies.alive = [p1, p2];
  (r.director as any).stormLive = true;
  (r.director as any).stormUntil = r.tick;
  r.director.update(0.05);
  assert.ok(!spawned.some((x) => x.id === p1.id), "whisper storm end skips private whisperer for Scares Off player");
  assert.ok(spawned.some((x) => x.id === p2.id && x.arch === "whisperer"), "whisper storm end still spawns for Full Scares player");

  spawned.length = 0;
  p1.scarePref = 2; p1.lucidity = 90;
  (r.midrun as any).altarSpent = false;
  const altarRes = (r.midrun as any).altarOp(p1, { kind: "altar", x: p1.x, z: p1.z, cx: 0, cy: 0, id: "mr_altar" }, { t: "trade", op: "buy", id: "offer_mind" });
  assert.ok(typeof altarRes === "string" && !altarRes.includes("Something tall"), "altar mind offer omits shadow warning under Scares Off");
  assert.equal(spawned.length, 0, "altar mind offer does not spawn private shadow_tall under Scares Off");

  // Scares Off: clonePrivate (proximity contagion & Reality Check spread) must not clone a hallucination onto p1
  const srcHall = origSpawn(p2, "shadow_tall", { x: p1.x + 2, z: p1.z });
  assert.ok(srcHall, "setup private hallucination on Full Scares player");
  spawned.length = 0;
  p1.scarePref = 2; p1.lucidity = 20;
  const cloned = (r.split as any).clonePrivate(srcHall, p1);
  assert.equal(cloned, null, "clonePrivate returns null for Scares Off player");
  assert.equal(spawned.length, 0, "clonePrivate does not spawn private entity for Scares Off player");

  // Scares Off: lucidity bandEffects and distortionFor must not schedule hallucinations/audio/crates/distortion
  const audioHits: Array<{ id: string; kind: string }> = [];
  const origAudio = r.split.audio.bind(r.split);
  r.split.audio = (owner: any, kind: any, pos: any, vol?: any, ms?: any) => { audioHits.push({ id: owner.id, kind }); return origAudio(owner, kind, pos, vol, ms); };
  const fxHits: Array<{ id: string; kind: string }> = [];
  const origFx = r.fx.bind(r);
  r.fx = (owner: any, kind: any, pos?: any, val?: any, text?: any) => { fxHits.push({ id: owner.id, kind }); return origFx(owner, kind, pos, val, text); };
  p1.scarePref = 2; p1.lucidity = 10; p1.inWard = false;
  const lst = (r.lucidity as any).state(p1);
  lst.nextEntity = 0; lst.nextFoot = 0; lst.nextCrate = 0; lst.nextWhisper = 0; lst.nextLie = 0; lst.nextDistort = 0;
  lst.forming.push({ at: r.tick, arch: "shadow_tall" });
  (r.lucidity as any).bandEffects(p1, lst);
  assert.equal(lst.forming.length, 0, "bandEffects clears pending forming hallucinations under Scares Off");
  assert.equal(audioHits.filter((x) => x.id === p1.id).length, 0, "bandEffects emits no private audio under Scares Off");
  assert.equal(r.lucidity.distortionFor(p1, p2), undefined, "distortionFor returns undefined under Scares Off");

  // Scares Off: pacing microTick and tutorialTick must not emit phantom footsteps/knocks/flickers
  p1.lucidity = 90;
  (r.director.pacing as any).state = "build";
  const pst = (r.director.pacing as any).p(p1);
  pst.nextMicro = 0; pst.lastMicro = -1e9; pst.lastDmgTick = -1e9; pst.foot = { until: r.tick + 100 };
  (r.director.pacing as any).microTick([p1], r.tick);
  assert.equal(pst.foot, null, "microTick clears active phantom footsteps under Scares Off");
  assert.equal(audioHits.filter((x) => x.id === p1.id).length, 0, "microTick emits no audio under Scares Off");
  assert.equal(fxHits.filter((x) => x.id === p1.id && x.kind === "shock_tick").length, 0, "microTick emits no shock_tick under Scares Off");

  (r.director.pacing as any).newbie = true;
  (r.director.pacing as any).tutorialAt = r.tick;
  r.floor = 1;
  (r.director.pacing as any).tutorialTick([p1], r.tick);
  assert.equal(audioHits.filter((x) => x.id === p1.id).length, 0, "tutorialTick emits no phantom footsteps under Scares Off");
  assert.equal(fxHits.filter((x) => x.id === p1.id && x.kind === "shock_tick").length, 0, "tutorialTick emits no flicker under Scares Off");

  r.dispose();
}
console.log("PASS (private scares)");
