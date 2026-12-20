import assert from "node:assert/strict";
import {
  EXTRA_MINER_ISOLATION_M,
  ROLL_CALL_LINES,
  ROLL_CALL_SUPERLATIVES,
  buildRollCall,
  formatRollCallCount,
  isPlayerIsolated,
  pickRollCallLine,
  resolvePhantomPip,
} from "../../shared/rollCall";
import { renderRollCallMarkup } from "../src/ui/rollCall";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

const crew = [
  { id: "p1", name: "Wren", alive: true },
  { id: "p2", name: "Dana", alive: true },
  { id: "p3", name: "Sam", alive: true },
  { id: "p4", name: "Downed", alive: false },
];

// Clean roll call without phantom pip
const clean = buildRollCall(crew, false, 42, 1000);
assert.equal(clean.expectedCount, 3);
assert.equal(clean.countedCount, 3);
assert.equal(clean.phantomPipId, null);
assert.equal(clean.resolved, true);
assert.equal(clean.graceEndsAtMs, null);
assert.equal(formatRollCallCount(3, 3), "Count: three. Everyone is here.");

// Mismatch roll call with phantom pip (deterministic)
const withPhantomA = buildRollCall(crew, true, 99, 2000);
const withPhantomB = buildRollCall(crew, true, 99, 2000);
assert.deepEqual(withPhantomA, withPhantomB);
assert.equal(withPhantomA.expectedCount, 3);
assert.equal(withPhantomA.countedCount, 4);
assert.equal(withPhantomA.resolved, false);
assert.ok(withPhantomA.phantomPipId);
assert.equal(withPhantomA.graceEndsAtMs, 7000);
assert.equal(formatRollCallCount(3, 4), "Count: four. You came down with three.");

// Markup model before resolving
const preModel = renderRollCallMarkup(withPhantomA);
assert.equal(preModel.mismatch, true);
assert.equal(preModel.pipStates.length, 4);

// Wrong check does not resolve
const miss = resolvePhantomPip(withPhantomA, "p1", "p2");
assert.equal(miss.foundPhantom, false);
assert.equal(miss.state.resolved, false);

// Right check resolves phantom pip
const hit = resolvePhantomPip(withPhantomA, withPhantomA.phantomPipId!, "p1");
assert.equal(hit.foundPhantom, true);
assert.equal(hit.state.resolved, true);
assert.equal(hit.state.countedCount, 3);
assert.equal(hit.state.graceEndsAtMs, null);

const postModel = renderRollCallMarkup(hit.state);
assert.equal(postModel.mismatch, false);
assert.ok(postModel.pipStates.some((p) => p.cls.includes("sz-rc-revealed")));

// Extra Miner isolation safety contract (10 m boundary)
assert.equal(EXTRA_MINER_ISOLATION_M, 10);
assert.equal(isPlayerIsolated({ x: 0, z: 0 }, [{ x: 9.9, z: 0 }]), false);
assert.equal(isPlayerIsolated({ x: 0, z: 0 }, [{ x: 10, z: 0 }]), false);
assert.equal(isPlayerIsolated({ x: 0, z: 0 }, [{ x: 10.01, z: 0 }]), true);
assert.equal(isPlayerIsolated({ x: 0, z: 0 }, []), true);

// Tone Bible checks
for (const line of ROLL_CALL_LINES) {
  assert.ok(!BANNED.test(line.text), `Banned word in ${line.id}: ${line.text}`);
}
assert.equal(ROLL_CALL_SUPERLATIVES.sawItFirst, "Saw It First");
assert.equal(ROLL_CALL_SUPERLATIVES.trustedWrongOne, "Trusted The Wrong One");
assert.equal(pickRollCallLine("warm", 1).kind, "warm");

console.log("soulB3RollCall tests ok");
