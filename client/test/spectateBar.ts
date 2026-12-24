import assert from "node:assert/strict";
import { HAUNT_COOLDOWN_MS, HauntCooldown } from "../src/ui/spectateBar";

const cd = new HauntCooldown();

// Alive and downed players cannot haunt
assert.equal(cd.canHaunt("alive", 1000), false);
assert.equal(cd.canHaunt("down", 1000), false);
assert.equal(cd.trigger("down", 1000), false);

// Dead miner can trigger once, then enters 20 s cooldown
assert.equal(cd.canHaunt("dead", 1000), true);
assert.equal(cd.label("flicker", 1000, false), "Flicker [1]");
assert.equal(cd.label("knock", 1000, true), "Knock");

assert.equal(cd.trigger("dead", 1000), true);
assert.equal(cd.canHaunt("dead", 1000), false);
assert.equal(cd.remainingSec(1000), 20);
assert.equal(cd.label("flicker", 1000, false), "Flicker (20s)");
assert.equal(cd.trigger("dead", 5500), false);
assert.equal(cd.remainingSec(5500), 16);

// Ready again once full cooldown elapses
assert.equal(cd.canHaunt("dead", 1000 + HAUNT_COOLDOWN_MS), true);
assert.equal(cd.remainingSec(1000 + HAUNT_COOLDOWN_MS), 0);
assert.equal(cd.label("knock", 1000 + HAUNT_COOLDOWN_MS, false), "Knock [2]");

// Reset clears active cooldown
assert.equal(cd.trigger("dead", 30_000), true);
assert.equal(cd.canHaunt("dead", 31_000), false);
cd.reset();
assert.equal(cd.canHaunt("dead", 31_000), true);

console.log("spectateBar tests ok");
