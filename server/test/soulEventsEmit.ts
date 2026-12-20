import assert from "node:assert/strict";
import { SoulHook } from "../systems/soulHook";
import type { FxKind, Vec3 } from "@stratum/shared";

type Rec = { to: string; kind: FxKind; pos?: Vec3 };
const sent: Rec[] = [];
const fakeRoom = {
  tick: 100,
  fxAll: (kind: FxKind, pos?: Vec3) => { sent.push({ to: "*", kind, pos }); },
  fx: (p: { id: string }, kind: FxKind, pos?: Vec3) => { sent.push({ to: p.id, kind, pos }); },
};

const hook = new SoulHook(fakeRoom as never);
const alice = { id: "alice" } as never;
const bob = { id: "bob" } as never;

// S12: settling broadcasts once per floor and re-arms on reset()
assert.equal(hook.settling(), true);
assert.equal(hook.settling(), false, "settling should not repeat on same floor");
assert.equal(sent.filter((s) => s.kind === "settling" && s.to === "*").length, 1);

// S16: near_miss is strictly private to owner and respects 15 s cooldown
assert.equal(hook.nearMiss(alice), true);
assert.equal(hook.nearMiss(alice), false, "near_miss cooldown should suppress immediate repeat");
const nm = sent.filter((s) => s.kind === "near_miss");
assert.equal(nm.length, 1);
assert.equal(nm[0]!.to, "alice", "near_miss must reach only alice");
assert.equal(nm[0]!.pos, undefined, "near_miss carries no pos");
assert.ok(!sent.some((s) => s.to === "bob"), "bob must never receive alice's near_miss");

// reset() re-arms both
hook.reset();
assert.equal(hook.settling(), true);
assert.equal(hook.nearMiss(alice), true);

console.log("soulEventsEmit tests ok (settling broadcast + private near_miss)");
