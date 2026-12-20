/**
 * Section I.3: EnemyAudio leak safety, boss phase hysteresis, Foreman silence, and windup/tell cue tests.
 */
import assert from "node:assert/strict";
import { BOSS_R, EnemyAudio, FOREMAN_R, type AEnt } from "../src/audio/enemies";

function makeAudioStub() {
  const calls: string[] = [];
  const audio = {
    enemy(arch: string, kind: string) { calls.push(`enemy:${arch}:${kind}`); },
    silence(depth: number, dur: number) { calls.push(`silence:${depth}:${dur}`); },
    playAt(_p: readonly number[], id: string) { calls.push(`playAt:${id}`); },
    playHallucination(id: string) { calls.push(`hallu:${id}`); },
    setThreat() {},
  };
  return { calls, audio: audio as never };
}

// 1. Private hallucination entities must NEVER raise threat/boss/foreman or emit shared enemy audio
{
  const ea = new EnemyAudio();
  const { calls, audio } = makeAudioStub();
  const priv: AEnt[] = [
    { id: "p1", archetype: "shadow_tall", scope: "private", pos: [2, 0, 2], alert: 1, anim: "attack" },
    { id: "p2", archetype: "foreman", scope: "private", pos: [1, 0, 1], alert: 1, boss: true, hp: 10, maxHp: 100 },
  ];
  const pr = ea.update(0.05, priv, 0, 0, audio);
  assert.equal(pr.threat, 0);
  assert.equal(pr.chase, false);
  assert.equal(pr.boss, false);
  assert.equal(pr.boss2, false);
  assert.equal(pr.foreman, false);
  assert.equal(calls.length, 0, "Private entities must emit zero shared enemy audio");
}

// 2. Windup/tell animation triggers an alert cue without spamming
{
  const ea = new EnemyAudio();
  const { calls, audio } = makeAudioStub();
  const idleEnt: AEnt[] = [{ id: "h1", archetype: "static_husk", scope: "shared", pos: [5, 0, 0], alert: 0.2, anim: "idle" }];
  ea.update(0.05, idleEnt, 0, 0, audio);
  calls.length = 0;
  const ent: AEnt[] = [{ id: "h1", archetype: "static_husk", scope: "shared", pos: [5, 0, 0], alert: 0.2, anim: "windup" }];
  ea.update(0.05, ent, 0, 0, audio);
  assert.ok(calls.includes("enemy:static_husk:alert"), "Windup/tell must trigger alert cue");
  calls.length = 0;
  ea.update(0.05, ent, 0, 0, audio);
  assert.equal(calls.filter((c) => c === "enemy:static_husk:alert").length, 0, "Sustained windup must not spam alert cue");
}

// 3. Boss phase 2 (<50% HP) and Foreman pre-burst silence hysteresis
{
  const ea = new EnemyAudio();
  const { calls, audio } = makeAudioStub();
  const pr1 = ea.update(0.05, [
    { id: "b1", archetype: "static_husk", scope: "shared", pos: [BOSS_R - 5, 0, 0], boss: true, hp: 40, maxHp: 100 },
    { id: "f1", archetype: "foreman", scope: "shared", pos: [FOREMAN_R - 4, 0, 0], alert: 0 },
  ], 0, 0, audio);
  assert.equal(pr1.boss, true);
  assert.equal(pr1.boss2, true);
  assert.equal(pr1.foreman, true);
  assert.ok(calls.some((c) => c.startsWith("silence:")), "Foreman entry triggers 3s pre-burst silence");
  calls.length = 0;
  ea.update(0.05, [{ id: "f1", archetype: "foreman", scope: "shared", pos: [FOREMAN_R - 4, 0, 0], alert: 0 }], 0, 0, audio);
  assert.equal(calls.filter((c) => c.startsWith("silence:")).length, 0, "Foreman silence must not re-fire while in earshot");
}

console.log("enemyAudio tests ok");
