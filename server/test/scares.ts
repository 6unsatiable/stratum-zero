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

  // Scares Off: pacing tutorialTick and microTick omit lamp-flicker shock_tick while keeping footsteps and knocks
  const fxLog: Array<{ id: string; kind: string; text?: string }> = [];
  const audioLog: Array<{ id: string; sound: string }> = [];
  const origFx = r.fx.bind(r);
  const origAudio = r.split.audio.bind(r.split);
  r.fx = (pl: any, kind: string, pos?: any, v?: number, text?: string) => { fxLog.push({ id: pl.id, kind, text }); return origFx(pl, kind, pos, v, text); };
  r.split.audio = (pl: any, sound: string, pos: any, vol: number, ms: number) => { audioLog.push({ id: pl.id, sound }); return origAudio(pl, sound, pos, vol, ms); };

  p1.scarePref = 2; p1.lucidity = 90; p1.inWard = false;
  p2.scarePref = 0; p2.lucidity = 90; p2.inWard = false;
  const pacing: any = r.director.pacing;
  r.tick = Math.max(1, r.tick);
  pacing.newbie = true;
  pacing.tutorialAt = r.tick;
  pacing.tutorialTick([p1, p2], r.tick);
  assert.ok(!fxLog.some((f) => f.id === p1.id && f.kind === "shock_tick"), "tutorialTick skips shock_tick for Scares Off");
  assert.ok(audioLog.some((a) => a.id === p1.id && a.sound === "footsteps"), "tutorialTick keeps footsteps audio for Scares Off");
  assert.ok(fxLog.some((f) => f.id === p2.id && f.kind === "shock_tick"), "tutorialTick still sends shock_tick for Full Scares");

  fxLog.length = 0; audioLog.length = 0;
  pacing.state = "build";
  const pp1 = pacing.p(p1);
  pp1.nextMicro = 0; pp1.lastMicro = -99999; pp1.lastDmgTick = -99999; pp1.micro = 1;
  pacing.microTick([p1], r.tick);
  pp1.nextMicro = 0; pp1.lastMicro = -99999;
  pacing.microTick([p1], r.tick + 1);
  assert.ok(!fxLog.some((f) => f.id === p1.id && f.kind === "shock_tick"), "microTick skips shock_tick for Scares Off");
  assert.equal(audioLog.filter((a) => a.id === p1.id && a.sound === "knock").length, 2, "microTick keeps ambient knocks for Scares Off");

  // Scares Off: shaken non-owner Reality Check on another player's hallucination does not report "spread" or leak hitPos
  const results: Array<{ id: string; outcome: string; pos: [number, number, number] }> = [];
  r.send = (pl: any, msg: any) => { if (msg?.t === "reality_result") results.push({ id: pl.id, outcome: msg.outcome, pos: msg.targetPos }); };
  const h = origSpawn(p2, "shadow_tall", { x: p2.x + 2, z: p2.z });
  assert.ok(h, "spawn private hallucination for p2");
  p1.x = p2.x; p1.z = p2.z; p1.scarePref = 2; p1.lucidity = 20; p1.nextActionTick = 0;
  p2.lucidity = 20; p2.nextActionTick = 0;
  r.split.realityCheck(p2, [1, 0, 0]);
  results.length = 0;
  r.split.realityCheck(p1, [1, 0, 0]);
  const res = results.find((x) => x.id === p1.id);
  assert.ok(res, "p1 receives reality_result");
  assert.equal(res!.outcome, "real", "Scares Off shaken verifier does not receive false 'spread' outcome");
  const [hx, hz] = h!.markPos();
  assert.ok(Math.hypot(res!.pos[0] - hx, res!.pos[2] - hz) > 0.5, "Scares Off non-owner does not receive private hallucination position");
  // the other order: the Off player checks first, then the owner. The owner's answer is unchanged; the Off player hears nothing.
  const h2 = origSpawn(p2, "shadow_tall", { x: p2.x + 2, z: p2.z });
  assert.ok(h2, "second private hallucination for p2");
  h!.removed = true;
  const notices: string[] = [];
  r.notice = (pl: any) => { notices.push(pl.id); };
  r.tick += 200; p1.nextActionTick = 0; p2.nextActionTick = 0;
  results.length = 0;
  r.split.realityCheck(p1, [1, 0, 0]);
  r.split.realityCheck(p2, [1, 0, 0]);
  assert.equal(results.find((x) => x.id === p2.id)?.outcome, "spread", "owner still gets the same answer");
  assert.ok(results.filter((x) => x.id === p1.id).every((x) => x.outcome === "real"), "Off player only ever gets the empty-air answer");
  assert.ok(!notices.includes(p1.id), "Off player gets no notice that would give the hallucination away");
  r.dispose();
}
console.log("PASS (private scares)");
