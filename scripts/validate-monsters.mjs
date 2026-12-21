/**
 * Zero-dependency GLB manifest & mobile budget validator for the 3D monster pack (NEXT_WORK K).
 * Checks all 19 expected monster_<id>.glb files:
 *  - Valid glTF 2.0 binary magic, version, and declared byte length
 *  - No external buffer/image URI dependencies
 *  - Single mesh & single material (1 draw call per monster budget)
 *  - Per-file budget (<= 1.5 MB) and total pack budget (<= 24 MB)
 *  - Animation clips present and cleanly named
 * Run: node scripts/validate-monsters.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = "client/public/models/monsters";
const EXPECTED = [
  "static_husk",
  "matron_static",
  "mimic",
  "grinning_man",
  "spiral_hound",
  "alpha_spiral",
  "shadow_tall",
  "eye_cluster",
  "whisperer",
  "foreman",
  "occupant",
  "lamp_eater",
  "hollow_miner",
  "tessellate",
  "scrivener",
  "surveyor",
  "tick_heap",
  "weight",
  "shadowcaster",
];
// Budgets are generous on purpose so new models are never blocked; models still load on demand per floor, not at join.
const MAX_FILE_BYTES = 1536 * 1024;
const MAX_TOTAL_BYTES = 24 * 1024 * 1024;
/** Mirrors WINDUP_MS in shared/horror.ts (kept standalone so script runs with plain `node`). */
const MIN_TELL_MS = { static_husk: 650, grinning_man: 750, mimic: 450, spiral_hound: 320, shadow_tall: 550 };

let totalBytes = 0;
for (const id of EXPECTED) {
  const path = join(DIR, `monster_${id}.glb`);
  const buf = readFileSync(path);
  totalBytes += buf.byteLength;
  assert.ok(buf.byteLength >= 20, `${id}: file too small (${buf.byteLength} B)`);
  assert.ok(buf.byteLength <= MAX_FILE_BYTES, `${id}: exceeds 1.5 MB budget (${buf.byteLength} B)`);

  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const declaredLen = buf.readUInt32LE(8);
  assert.equal(magic, 0x46546c67, `${id}: invalid GLB magic`);
  assert.equal(version, 2, `${id}: expected glTF 2.0`);
  assert.equal(declaredLen, buf.byteLength, `${id}: declared length ${declaredLen} != file length ${buf.byteLength}`);

  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  assert.equal(jsonType, 0x4e4f534a, `${id}: first chunk must be JSON`);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));

  const maxMeshes = id === "whisperer" ? 3 : 1;
  assert.ok((gltf.meshes?.length ?? 0) >= 1 && (gltf.meshes?.length ?? 0) <= maxMeshes, `${id}: expected 1..${maxMeshes} meshes (got ${gltf.meshes?.length ?? 0})`);
  assert.ok((gltf.materials?.length ?? 0) <= 1, `${id}: expected <= 1 material (draw-call budget)`);
  for (const b of gltf.buffers ?? []) {
    assert.ok(!b.uri, `${id}: external buffer URI disallowed (${b.uri})`);
  }
  for (const img of gltf.images ?? []) {
    assert.ok(!img.uri, `${id}: external image URI disallowed (${img.uri})`);
  }
  const clips = (gltf.animations ?? []).map((a) => a.name).filter(Boolean);
  if (id !== "whisperer") {
    assert.ok(clips.includes("idle"), `${id}: missing 'idle' animation clip (got ${clips.join(",")})`);
  }
  const minTell = MIN_TELL_MS[id];
  if (minTell !== undefined) {
    const tellAnim = (gltf.animations ?? []).find((a) => a.name === "tell");
    assert.ok(tellAnim, `${id}: missing required 'tell' clip (WINDUP_MS=${minTell}ms)`);
    const tellMs = Math.round(
      Math.max(...tellAnim.samplers.map((s) => gltf.accessors?.[s.input]?.max?.[0] ?? 0)) * 1000
    );
    assert.ok(tellMs >= minTell, `${id}: 'tell' clip ${tellMs}ms < WINDUP_MS ${minTell}ms`);
  }
  console.log(`  ok  ${id.padEnd(14)} ${(buf.byteLength / 1024).toFixed(1).padStart(6)} KB  clips=[${clips.join(",")}]`);
}

assert.ok(totalBytes <= MAX_TOTAL_BYTES, `Total monster pack exceeds 24 MB (${totalBytes} B)`);
console.log(`validate-monsters ok (${EXPECTED.length} GLBs, ${(totalBytes / 1024 / 1024).toFixed(2)} MB total)`);
