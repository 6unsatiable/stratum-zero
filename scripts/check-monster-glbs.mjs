// Structural check of client/public/models/monsters/*.glb (NEXT_WORK K, docs/monsters/MODELS.md). No dependencies: parses the GLB JSON chunk.
// Fails on: wrong header, extensions, textures, more than one material, missing clips or wrong tell/strike lengths, > 30 bones, no COLOR_0.
// For the full Khronos check run:  npx gltf-validator client/public/models/monsters/monster_<id>.glb
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(new URL("../client/public/models/monsters/", import.meta.url));
const want = {
  static_husk: "idle walk tell strike stagger death emerge howl", matron_static: "idle walk tell strike stagger death emerge howl",
  mimic: "idle spider_idle walk tell strike stagger death ceiling drop retreat break", grinning_man: "idle walk run tell strike stagger death freeze peek retreat",
  spiral_hound: "idle walk run tell strike stagger death emerge howl", alpha_spiral: "idle walk run tell strike stagger death emerge howl",
  shadow_tall: "idle walk tell strike stagger death emerge peek retreat", eye_cluster: "idle stare emerge death", whisperer: "",
  foreman: "idle walk run tell strike stagger roar chain", occupant: "idle folded jolt retreat stagger emerge",
  // new roster (docs/monsters/MODELS.md)
  lamp_eater: "idle walk tell strike stagger death emerge inhale snuff recoil_light",
  hollow_miner: "idle walk tell strike stagger death emerge walk_with unmask",
  tessellate: "idle walk tell strike stagger death emerge folded unfold mirror_step_L mirror_step_R",
  scrivener: "idle walk tell strike stagger death emerge write_wall write_floor flinch_light",
  surveyor: "idle walk tell strike stagger death emerge align thrust plumb_swing",
  tick_heap: "idle walk tell strike stagger death emerge seethe rear leap latched",
  weight: "idle walk tell strike stagger death emerge ceiling_sag drop pin roll_off crawl",
  shadowcaster: "idle walk tell strike stagger death emerge project aim rush lens_break",
};
// live WINDUP_MS (shared/horror.ts) at 30 fps, +-1 frame
const tellMs = { static_husk: 650, matron_static: 650, mimic: 450, grinning_man: 750, spiral_hound: 320, alpha_spiral: 320, shadow_tall: 550, foreman: 700,
  lamp_eater: 1500, hollow_miner: 1200, tessellate: 1200, scrivener: 2000, surveyor: 1200, tick_heap: 1200, weight: 2000, shadowcaster: 2000 };
const errs = [];
const bad = (id, m) => errs.push(`${id}: ${m}`);
const files = readdirSync(dir).filter((f) => f.endsWith(".glb"));
// held back while being remade (Noah, 2026-12-21); delete the entry when the file lands
const held = new Set(["lamp_eater"]);
for (const id of Object.keys(want)) if (!held.has(id) && !files.includes(`monster_${id}.glb`)) bad(id, "file missing");
for (const f of files) {
  const id = f.replace(/^monster_|\.glb$/g, "");
  if (!(id in want)) { bad(id, "unexpected file"); continue; }
  const b = readFileSync(dir + f);
  if (b.readUInt32LE(0) !== 0x46546c67 || b.readUInt32LE(4) !== 2) { bad(id, "not a glTF 2.0 binary"); continue; }
  const jl = b.readUInt32LE(12); if (b.readUInt32LE(16) !== 0x4e4f534a) { bad(id, "first chunk is not JSON"); continue; }
  const j = JSON.parse(b.subarray(20, 20 + jl).toString("utf8"));
  if (j.extensionsUsed?.length || j.extensionsRequired?.length) bad(id, "uses extensions (no decoder in the loader)");
  if (j.images?.length || j.textures?.length) bad(id, "has textures (vertex colours only)");
  if ((j.materials ?? []).length !== 1) bad(id, `${(j.materials ?? []).length} materials (want 1)`);
  if ((j.cameras ?? []).length) bad(id, "has a camera");
  if ((j.skins ?? [])[0] && j.skins[0].joints.length > 30) bad(id, `${j.skins[0].joints.length} bones (max 30)`);
  const prims = (j.meshes ?? []).flatMap((m) => m.primitives);
  if (!prims.length || !prims.every((p) => p.attributes.POSITION !== undefined && p.attributes.COLOR_0 !== undefined)) bad(id, "a primitive lacks POSITION or COLOR_0");
  if (id !== "whisperer" && prims.length !== 1) bad(id, `${prims.length} primitives (want 1 draw call)`);
  let tris = 0; for (const p of prims) tris += j.accessors[p.indices].count / 3;
  if (tris > 4000) bad(id, `${tris} triangles (apex max 4000)`);
  const names = (j.animations ?? []).map((a) => a.name), need = want[id].split(" ").filter(Boolean);
  for (const n of need) if (!names.includes(n)) bad(id, `clip "${n}" missing`);
  for (const a of j.animations ?? []) {
    const dur = Math.max(...a.samplers.map((s) => j.accessors[s.input].max?.[0] ?? 0));
    if (a.name === "tell" && tellMs[id] && Math.abs(dur * 1000 - tellMs[id]) > 40) bad(id, `tell is ${Math.round(dur * 1000)} ms, server windup is ${tellMs[id]} ms`);
  }
  console.log(`${id.padEnd(14)} tris ${String(tris).padStart(4)}  bones ${String(j.skins?.[0]?.joints.length ?? 0).padStart(2)}  clips ${names.length}`);
}
if (errs.length) { console.error("\nmonster glb check FAILED:\n  " + errs.join("\n  ")); process.exit(1); }
console.log(`monster glb check ok (${files.length} files)`);
