import assert from "node:assert/strict";
import { vmFovFor, vmXK, vmScaleFor, fovKickAmount, VM_FOV } from "./vmMath";

assert.equal(vmFovFor(16 / 9), VM_FOV);
assert.equal(vmFovFor(0.46), VM_FOV); // portrait keeps vertical fov 62
assert.ok(Math.abs(vmFovFor(2.16) - 62 * 0.95) < 1e-9);
assert.equal(vmXK(1.78), 1);
assert.equal(vmXK(0.46), 0.5);
assert.ok(Math.abs(vmXK(0.8) - 0.8 / 1.1) < 1e-9);
assert.equal(vmScaleFor(1.5), 1);
assert.ok(Math.abs(vmScaleFor(0.46) - 1.1) < 1e-9);
assert.ok(vmScaleFor(0.2) <= 1.1 + 1e-9);
assert.equal(fovKickAmount(8, 0, 180), 0);
assert.equal(fovKickAmount(8, 180, 180), 8);
assert.ok(fovKickAmount(8, 90, 180) < 8 && fovKickAmount(8, 90, 180) > 0);
assert.equal(fovKickAmount(8, 500, 180), 8); // clamped
console.log("vmMath ok");
