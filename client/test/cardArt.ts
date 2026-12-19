import assert from "node:assert/strict";
import { CARDS } from "@stratum/shared";
import { CARD_ART_IDS, getCardArtMeta } from "../src/ui/cardArt";

for (const c of CARDS) {
  assert.ok(CARD_ART_IDS.includes(c.id), `missing Dread Card art for ${c.id}`);
  const meta = getCardArtMeta(c.id, c.boon);
  assert.equal(meta.rows.length, 12, `card ${c.id} art must be 12 rows`);
  for (const row of meta.rows) {
    assert.equal(row.length, 12, `card ${c.id} art row must be 12 cols`);
  }
}

const fallbackBoon = getCardArtMeta("future_boon", true);
const fallbackCurse = getCardArtMeta("future_curse", false);
assert.notEqual(fallbackBoon.seal, fallbackCurse.seal, "fallback boon/curse art should differ");

console.log(`cardArt tests ok (${CARDS.length} Dread Cards covered)`);
