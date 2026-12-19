import assert from "node:assert/strict";
import { bankDeltaCeremony } from "../src/ui/bankCeremony";

assert.equal(bankDeltaCeremony(null, 120), 0, "initial open should not trigger ceremony");
assert.equal(bankDeltaCeremony(120, 120), 0, "unchanged banked amount should return 0");
assert.equal(bankDeltaCeremony(120, 90), 0, "lower banked amount should return 0");
assert.equal(bankDeltaCeremony(120, 265), 145, "deposit delta should return positive amount");

console.log("bankCeremony tests ok");
