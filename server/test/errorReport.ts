import assert from "node:assert/strict";
import { _resetForTest, _setDsnForTest, admit, fingerprint, parseDsn, reportError, scrubUrl } from "../ops/errorReport";
import { counters } from "../ops/metrics";

const d = parseDsn("https://abc123@glitch.example.com/7");
assert.equal(d?.endpoint, "https://glitch.example.com/api/7/store/");
assert.ok(d?.auth.includes("sentry_key=abc123"));
assert.equal(parseDsn("nonsense"), null);
assert.equal(parseDsn(undefined), null);

// same bug in different rooms/ticks groups together; different bugs do not
const a = fingerprint({ source: "server", type: "TypeError", message: "[room ABCD] tick error at 1234", stack: "Error\n    at step (GameRoom.ts:10:5)" });
const b = fingerprint({ source: "server", type: "TypeError", message: "[room WXYZ] tick error at 99", stack: "Error\n    at step (GameRoom.ts:12:9)" });
const c = fingerprint({ source: "server", type: "TypeError", message: "different", stack: "Error\n    at step (GameRoom.ts:10:5)" });
assert.equal(a, b); assert.notEqual(a, c);

// dedupe window + global rate cap
_resetForTest();
assert.equal(admit("x", 1000).verdict, "send");
assert.equal(admit("x", 2000).verdict, "drop");
assert.equal(admit("x", 2000 + 11 * 60_000).repeats, 1);
_resetForTest();
let sends = 0; for (let i = 0; i < 100; i++) if (admit("k" + i, 5000).verdict === "send") sends++;
assert.equal(sends, 30);

assert.equal(scrubUrl("/play?code=SECRET#x"), "/play");

// never throws, counts client errors, works with no DSN
_resetForTest(); _setDsnForTest("server", undefined); _setDsnForTest("client", undefined);
const before = counters.clientErrors;
reportError({ source: "client", type: "error", message: "boom" });
assert.equal(counters.clientErrors, before + 1);
console.log("errorReport ok");
