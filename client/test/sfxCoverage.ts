import assert from "node:assert/strict";
import { ITEMS } from "@stratum/shared";
import {
  ITEM_SFX_PROFILES,
  ACTION_SFX_IDS,
  depthMetersForFloor,
  depthPressureGain,
  roomReverbProfile,
  wallOcclusionCutoff,
  distantMineSchedule,
} from "../src/audio/sfxCoverage";

// Part 1: every single item in shared/items.ts has a distinct layered 3-variant profile
const itemIds = Object.keys(ITEMS);
const identities = new Set<string>();
for (const id of itemIds) {
  const prof = ITEM_SFX_PROFILES[id];
  assert.ok(prof, `missing SFX profile for item "${id}"`);
  assert.equal(prof.variants, 3, `item "${id}" must have 3 variants`);
  assert.equal(prof.layers, 3, `item "${id}" must be 3-layered`);
  assert.ok(prof.identity.length >= 6, `item "${id}" must describe a distinct sonic identity`);
  identities.add(prof.identity);
}
assert.equal(identities.size, itemIds.length, "every item should have a unique sonic identity");

// Every required player action is listed
const required = [
  "equip", "holster", "use", "primary", "miss",
  "hit_flesh", "hit_stone", "hit_wood", "hit_metal", "hit_dust",
  "empty_click", "reload", "pickup_ore", "pickup_metal", "pickup_cloth", "pickup_glass", "pickup_paper",
  "drop_metal", "drop_stone", "drop_wood", "drop_cloth",
  "throw", "place", "craft", "refill", "buy", "sell", "altar_offer",
  "lamp_on", "lamp_off", "lamp_flicker", "battery_swap", "flare_strike", "flare_burn",
  "med_channel", "pills", "gas_mask_on", "gas_mask_tick",
  "inv_move", "inv_stack", "inv_split", "inv_sort", "inv_drop",
  "door_open", "door_lock", "key_turn", "fuse_insert", "panel_power",
  "elevator_bank", "elevator_push", "elevator_extract", "ui_open", "ui_close",
];
for (const act of required) {
  assert.ok((ACTION_SFX_IDS as readonly string[]).includes(act), `missing action SFX "${act}"`);
}

// Part 2: depth acoustics & determinism
assert.equal(depthMetersForFloor(1), 60);
assert.equal(depthMetersForFloor(7), 420);
assert.equal(depthMetersForFloor(12), 720);
assert.ok(depthPressureGain(12) > depthPressureGain(1), "pressure bed should deepen with floor");
assert.ok(roomReverbProfile("cavern").send > roomReverbProfile("tunnel").send);
assert.ok(wallOcclusionCutoff(2) < wallOcclusionCutoff(1) && wallOcclusionCutoff(1) < wallOcclusionCutoff(0));

const s1 = distantMineSchedule(9001, 7, 6);
const s2 = distantMineSchedule(9001, 7, 6);
const s3 = distantMineSchedule(9002, 7, 6);
assert.deepEqual(s1, s2, "distant mine schedule must be deterministic per floor seed");
assert.notDeepEqual(s1, s3, "different floor seeds must vary distant mine sounds");

console.log(`sfxCoverage tests ok (${itemIds.length} items, ${ACTION_SFX_IDS.length} actions, depth acoustics)`);
