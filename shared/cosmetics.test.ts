/**
 * Cosmetics catalog & palette invariant tests.
 */
import assert from "node:assert/strict";
import {
  ACCENT_COLORS,
  CATALOG,
  COAT_COLORS,
  DEFAULT_CHARACTER,
  HAIR_COLORS,
  LAMP_TINTS,
  PANTS_COLORS,
  SKIN_TONES,
} from "./cosmetics";

const HEX = /^#[0-9a-fA-F]{6}$/;

for (const [name, pal] of [
  ["SKIN_TONES", SKIN_TONES],
  ["COAT_COLORS", COAT_COLORS],
  ["HAIR_COLORS", HAIR_COLORS],
  ["PANTS_COLORS", PANTS_COLORS],
  ["ACCENT_COLORS", ACCENT_COLORS],
  ["LAMP_TINTS", LAMP_TINTS],
] as const) {
  assert.ok(pal.length >= 4, `${name}: expected at least 4 swatches`);
  for (const hex of pal) {
    assert.match(hex, HEX, `${name}: invalid hex color ${hex}`);
  }
}

assert.ok(HEX.test(DEFAULT_CHARACTER.lampTint), "DEFAULT_CHARACTER.lampTint must be valid hex");

let catalogTotal = 0;
for (const [field, items] of Object.entries(CATALOG)) {
  assert.ok(items.length > 0, `CATALOG.${field} must not be empty`);
  const ids = new Set<number>();
  for (const it of items) {
    assert.ok(Number.isInteger(it.v) && it.v >= 0, `CATALOG.${field}: invalid v ${it.v}`);
    assert.ok(!ids.has(it.v), `CATALOG.${field}: duplicate v ${it.v}`);
    ids.add(it.v);
    assert.ok(it.name.trim().length > 0, `CATALOG.${field}[${it.v}]: empty name`);
    catalogTotal++;
  }
}

console.log(`cosmetics tests ok (${catalogTotal} items)`);
