import assert from "node:assert";
import { clearRunM, scareHeading } from "./lampScare";

// a tunnel 2 m wide running toward -z (yaw 0), dead-ending at z = -12
const open = (x: number, z: number) => Math.abs(x) <= 1 && z <= 1 && z >= -12;
assert.equal(scareHeading(open, 0, 0, 0).yaw, 0, "keeps the view when there is room ahead");
assert.ok(clearRunM(open, 0, 0, Math.PI / 2) < 2, "a side wall has no room");
const turned = scareHeading(open, 0, 0, Math.PI / 2);
assert.ok(turned.run >= 5 && Math.abs(turned.yaw) < 0.5, "turns from a wall to look down the tunnel");
console.log("lampScare: ok");
