import assert from "node:assert/strict";
import { QUICK_CHAT } from "../../shared/chatPresets";
import {
  EDGE_EARLY_DETECT_S,
  EDGE_PANEL_COPY,
  EDGE_QUICK_CHAT_INDICES,
  edgeStatusForLucidity,
  formatSayWhatYouSee,
} from "../../shared/edge";
import { renderEdgePanelModel } from "../src/ui/edgePanel";

const BANNED = /\b(crazy|mad|psycho|insane|lunatic|nuts|schizo|deranged|in your head|not real)\b/i;

// Append-only quick-chat presets check (original 11 untouched)
assert.equal(QUICK_CHAT[0], "Do you see that?");
assert.equal(QUICK_CHAT[10], "Nice one");
assert.equal(QUICK_CHAT[EDGE_QUICK_CHAT_INDICES.iSeeOne], "I see one");
assert.equal(QUICK_CHAT[EDGE_QUICK_CHAT_INDICES.areYouSeeingThis], "Are you seeing this?");
assert.equal(QUICK_CHAT[EDGE_QUICK_CHAT_INDICES.steadyAskMe], "I am steady, ask me");

// Band thresholds
assert.equal(edgeStatusForLucidity(100), "steady");
assert.equal(edgeStatusForLucidity(40), "steady");
assert.equal(edgeStatusForLucidity(39.9), "edge");
assert.equal(edgeStatusForLucidity(0), "edge");
assert.ok(EDGE_EARLY_DETECT_S >= 2 && EDGE_EARLY_DETECT_S <= 3);

// Sightings summary capped at last 3
assert.equal(formatSayWhatYouSee([]), EDGE_PANEL_COPY.emptySightings);
const summary = formatSayWhatYouSee([
  { label: "Crate", direction: "N", atMs: 1 },
  { label: "Crawler", direction: "E", atMs: 2 },
  { label: "Door", atMs: 3 },
  { label: "Lantern", direction: "W", atMs: 4 },
]);
assert.equal(summary, "Saw: Crawler (E), Door, Lantern (W)");

// UI model
const steady = renderEdgePanelModel("steady");
assert.equal(steady.active, false);
assert.equal(steady.headline, "You see: steady");
assert.equal(steady.sightingsLine, null);

const edged = renderEdgePanelModel("edge", [{ label: "Steps", direction: "N", atMs: 10 }]);
assert.equal(edged.active, true);
assert.equal(edged.headline, "You see: edge");
assert.equal(edged.sightingsLine, "Saw: Steps (N)");

// Tone Bible check
for (const text of Object.values(EDGE_PANEL_COPY)) {
  assert.ok(!BANNED.test(text), `Banned word in EDGE_PANEL_COPY: ${text}`);
}

console.log("soulB4Edge tests ok");
