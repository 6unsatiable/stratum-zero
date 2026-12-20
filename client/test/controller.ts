import assert from "node:assert/strict";
import {
  DEFAULT_PAD_MAP,
  PAD_BUTTONS,
  PAD_PRESETS,
  applyDeadzone,
  applyResponseCurve,
  detectPadKind,
  glyphFor,
  glyphForAction,
  remapPadButton,
  resolveSticks,
  sanitizePadMap,
} from "../src/game/padProfile";

// 1. Pad-type detection
assert.equal(detectPadKind("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)"), "xbox");
assert.equal(detectPadKind("Sony Interactive Entertainment DualSense Wireless Controller (054c:0ce6)"), "playstation");
assert.equal(detectPadKind("Nintendo Switch Pro Controller (Vendor: 057e Product: 2009)"), "switch");
assert.equal(detectPadKind("USB Generic Gamepad"), "generic");
assert.equal(detectPadKind(null), "generic");

// 2. Glyphs per pad family
assert.equal(glyphFor("xbox", PAD_BUTTONS.A), "A");
assert.equal(glyphFor("playstation", PAD_BUTTONS.A), "✕");
assert.equal(glyphFor("switch", PAD_BUTTONS.A), "B");
assert.equal(glyphFor("playstation", PAD_BUTTONS.RT), "R2");
assert.equal(glyphForAction("xbox", "interact"), "A");
assert.equal(glyphForAction("playstation", "lamp"), "□");

// 3. Deadzone & curve math
assert.equal(applyDeadzone(0.1, 0.18), 0);
assert.equal(applyDeadzone(-0.17, 0.18), 0);
assert.ok(Math.abs(applyDeadzone(1, 0.18) - 1) < 1e-6);
assert.ok(Math.abs(applyDeadzone(-1, 0.18) + 1) < 1e-6);
assert.ok(applyResponseCurve(0.5) === 0.25);
assert.ok(applyResponseCurve(-0.5) === -0.25);

// 4. Button remapping with conflict swap
const swapped = remapPadButton(DEFAULT_PAD_MAP, "lamp", PAD_BUTTONS.A);
assert.equal(swapped.map.lamp, PAD_BUTTONS.A);
assert.equal(swapped.swappedWith, "interact");
assert.equal(swapped.map.interact, DEFAULT_PAD_MAP.lamp);

// 5. Corrupt/old save sanitization
const san = sanitizePadMap({ interact: 2, lamp: "bad", crouch: 99 });
assert.equal(san.interact, 2);
assert.equal(san.lamp, DEFAULT_PAD_MAP.lamp);
assert.equal(san.crouch, DEFAULT_PAD_MAP.crouch);
assert.deepEqual(sanitizePadMap(null), DEFAULT_PAD_MAP);

// 6. Presets (Default / Southpaw / Legacy)
assert.equal(PAD_PRESETS.length, 3);
assert.deepEqual(resolveSticks(0.1, 0.2, 0.8, 0.9, "default"), { moveX: 0.1, moveY: 0.2, lookX: 0.8, lookY: 0.9 });
assert.deepEqual(resolveSticks(0.1, 0.2, 0.8, 0.9, "southpaw"), { moveX: 0.8, moveY: 0.9, lookX: 0.1, lookY: 0.2 });
assert.deepEqual(resolveSticks(0.1, 0.2, 0.8, 0.9, "legacy"), { moveX: 0.8, moveY: 0.2, lookX: 0.1, lookY: 0.9 });

console.log("controller unit tests ok");
