import assert from "node:assert/strict";
import { pickAimed, assistYaw, ASSIST_CONE, ASSIST_RANGE, ASSIST_FRICTION } from "../src/game/aim";

// yaw 0 looks toward -Z
const near = { x: 0.3, z: -5 }, wide = { x: 4, z: -5 }, far = { x: 0, z: -30 };
assert.equal(pickAimed(0, 0, 0, [wide, far, near], ASSIST_CONE, ASSIST_RANGE)?.target, near);
assert.equal(pickAimed(0, 0, 0, [wide, far], ASSIST_CONE, ASSIST_RANGE), null, "outside the cone or range");
assert.equal(pickAimed(0, 0, 0, [near], ASSIST_CONE, ASSIST_RANGE, () => false), null, "not visible");

const off = pickAimed(0, 0, 0, [near], ASSIST_CONE, ASSIST_RANGE)!.off;
assert.ok(off < 0, "target to the right means yaw goes down");
assert.equal(assistYaw(off, 0, false, false, 0.016), 0, "never turns on its own");
assert.equal(assistYaw(off, 0.1, false, false, 0.016), 0.1 * ASSIST_FRICTION, "friction only while looking");
assert.ok(Math.abs(assistYaw(off, 0, true, true, 0.016) - off) < 1e-9, "a press closes a small gap without overshooting");
assert.ok(Math.abs(assistYaw(-0.17, 0, true, true, 0.016)) <= 0.0701, "snap is capped");
console.log("aimAssist ok");
