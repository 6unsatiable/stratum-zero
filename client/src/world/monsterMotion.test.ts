import assert from "node:assert";
import { widenSwing, isUpperLegTrack, gaitFor, newMotion, stepMotion, TURN_RATE, RATE_MAX } from "./monsterMotion";

const all = () => true;
const m = newMotion(0, 0, 0);
stepMotion(m, 0, 0, Math.PI / 2, 0.05, "walk");
assert.ok(Math.abs(m.yaw - TURN_RATE * 0.05) < 1e-9, "turns at a limited rate");
for (let i = 0; i < 40; i++) stepMotion(m, 0, 0, Math.PI / 2, 0.05, "walk");
assert.ok(Math.abs(m.yaw - Math.PI / 2) < 1e-6, "and arrives");
const w = newMotion(0, 0, 3.0);
stepMotion(w, 0, 0, -3.0, 0.05, "walk");
assert.ok(w.yaw > 3.0, "takes the short way round");
for (let i = 1; i <= 40; i++) stepMotion(m, i * 0.15, 0, 0, 0.05, "walk");
assert.ok(Math.abs(m.speed - 3) < 0.05, "measures ground speed");
stepMotion(m, 100, 0, 1, 0.05, "walk");
assert.ok(m.speed === 0 && m.yaw === 1, "teleports snap");

assert.equal(gaitFor("walk", "spiral_hound", all, 5)!.clip, "run", "a fast hound runs");
assert.equal(gaitFor("walk", "spiral_hound", all, 1)!.clip, "walk");
assert.equal(gaitFor("walk", "static_husk", (c) => c !== "run" && c !== "rush", 0)!.clip, "idle", "standing still does not walk on the spot");
assert.equal(gaitFor("walk", "scrivener", (c) => c !== "run" && c !== "rush", 9)!.rate, RATE_MAX);
assert.equal(gaitFor("tell", "static_husk", all, 3), null);
const half = (a: number) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const q = [...half(0.2), ...half(0.6)];
widenSwing(q, 2);
assert.ok(Math.abs(2 * Math.asin(q[0]!) - 0) < 1e-6 && Math.abs(2 * Math.asin(q[4]!) - 0.8) < 1e-6, "swing doubles about the average pose");
assert.ok(isUpperLegTrack("thigh_L.quaternion") && isUpperLegTrack("leg_1_upper_R.quaternion") && !isUpperLegTrack("shin_L.quaternion"));
console.log("monsterMotion: ok");
