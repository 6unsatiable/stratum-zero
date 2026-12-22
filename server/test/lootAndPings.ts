import assert from "node:assert/strict";
import { LOOT_VERBS, ITEMS, carriesVerb, lootVerbText, encodePingHint, parsePingHint } from "@stratum/shared";
import { crackFragile } from "../systems/loot";

for (const id of Object.keys(LOOT_VERBS)) assert.equal(ITEMS[id]?.category, "loot", `${id} is loot`);
for (const id of ["obsidian_eye", "shrine_idol"]) assert.ok((ITEMS[id]!.lucidityDrain ?? 0) > 0, "cursed loot drains");
assert.ok(carriesVerb([{ itemId: "ore_chunk", count: 1 }], "heavy"));
assert.ok(!carriesVerb([{ itemId: "ore_chunk", count: 0 }], "heavy"));
assert.match(lootVerbText("scrap_copper"), /lure/);

const pack = [{ itemId: "gem_geode", count: 2, value: 500 }, { itemId: "ore_chunk", count: 1, value: 85 }, { itemId: "quartz_cluster", count: 1, value: 1 }];
assert.deepEqual(crackFragile(pack), ["gem_geode"]);
assert.equal(pack[0]!.value, 440);
assert.equal(pack[1]!.value, 85, "sturdy loot is untouched");
assert.equal(pack[2]!.value, 1, "never cracks to nothing");

assert.deepEqual(parsePingHint(encodePingHint("danger", 6.25)), { kind: "danger", dist: 6.3 });
assert.deepEqual(parsePingHint(undefined), { kind: "here", dist: Infinity });
assert.deepEqual(parsePingHint("<script>@-4"), { kind: "here", dist: Infinity });
console.log("lootAndPings ok");
