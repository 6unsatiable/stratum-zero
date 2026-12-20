# STRATUM ZERO monsters: 3D deliverables

> **In this repo:** the `.glb` files are in `client/public/models/monsters/`, and the turntable sheets are in `docs/monsters/turntables/` (the GIFs were left out because of their size). The build scripts are in `docs/monsters/tools/`; they read and write an `out/` folder next to `tools/`.

Built from `MONSTER_BRIEF.md` (section 4) by a procedural Blender 5.3 pipeline in `tools/`. Everything rebuilds from source:

```
blender -b --factory-startup -P tools/build.py -- out/models            # all 11 .glb
python tools/check_glb.py out/models                                    # section-4 checks
powershell tools/render_all.ps1                                          # turntables
```

## Files

- `models/monster_<id>.glb`: static_husk, matron_static, mimic, grinning_man, spiral_hound, alpha_spiral, shadow_tall, eye_cluster, whisperer, foreman, occupant.
- `turntables/turntable_<id>.gif`: 640×360. It shows 12 yaw steps (30° each), then holds the tell and strike poses for 1 s each.
- `turntables/turntable_<id>.png`: a sheet of 8 views (0, 30, 60, 90, 180, 270, 300 and 330°), plus the tell and strike poses.

### How the turntables are rendered

- Each `.glb` is re-imported before rendering, so a render also proves the file loads.
- Camera: 3 m away at eye height 1.6 m, level, 74° vertical FOV.
- Light: one warm spot at the camera.
- Image: 5 luminance bands, 4×4 Bayer dither, then the timber_shafts ramp.

## Conventions (all files)

- **Units and origin:** 1 unit = 1 m, origin at the centre of the feet, +Y up, front faces **−Z**.
- **Transforms:** all applied. Root motion is off; clips stay in place.
- **Mesh:** one skinned mesh and one material (`monster_<id>_mat`), flat-shaded and triangulated, rigid skinning (1 influence per vertex).
- **Material:** `emissiveFactor` defaults to 0, ready for the hit flash. No textures, no extensions, no Draco or meshopt.

### Vertex channels

| Attribute | Meaning |
|---|---|
| `COLOR_0` | Value in 5–6 flat steps, from the brief's INK, CHAR, GREY, LGREY and CHALK. Hue is irrelevant because the ramp recolours it. |
| `_EYE` | 1 on eye geometry. Use it as the elite/apex red-eye mask and for the hallucination pupil shift. |
| `_EMBER` | 1 on the Matron's ember seams. Use it as the slag mask. |
| `_GLOW` | 1 on self-lit parts: the Foreman's face, rays and helmet cracks, and the Matron's seams. Don't let the lamp shade these. |

### Bones

- Every rig has bones named `root`, `hips` and `head` in snake_case with `_L`/`_R` suffixes, at most 21 bones.
- Eye bones are `eye_L`/`eye_R`, or `eyes` for the Mimic, Eye Cluster and Foreman. The Hound has only `eye_R` (one eye, per the brief).

### Clip lengths

Clips are baked at 30 fps. Durations that fall between frames use the nearest frame: 650 ms → 667, 750 → 767, 350 → 367, 320 → 333, 450 → 467, 550 → 567.

Tell lengths follow the live `WINDUP_MS` in `shared/horror.ts`, not the brief: the Spiral Hound and Alpha Spiral use 320 ms (the brief said 260), and the Shadow uses 550 ms.

## Clips per monster

| id | tris | bones | clips |
|---|---|---|---|
| static_husk | 1640 | 21 | idle, walk, tell 650, strike 200, stagger 450, death 900, emerge 900, howl 1200 |
| matron_static | 2010 | 21 | Husk set, but death is 2000 ms |
| mimic | 868 | 21 | idle, spider_idle, walk, tell 450, strike, stagger, death, ceiling, drop 350, retreat, break 300 |
| grinning_man | 848 | 17 | idle, walk, run, tell 750, strike, stagger, death, freeze (1 frame), peek 1800, retreat |
| spiral_hound | 1030 | 18 | idle, walk, run, tell 320, strike, stagger, death, emerge, howl |
| alpha_spiral | 1762 | 18 | Hound set, but death is 2000 ms |
| shadow_tall | 752 | 18 | idle, walk, tell 550, strike, stagger, death, emerge, peek 1800, retreat 1400 |
| eye_cluster | 746 | 6 | idle, stare (same as idle), emerge 900, death 900 |
| whisperer | 32 | none | No clips. Three mesh nodes: `mark_tally`, `mark_x`, `mark_scatter`. |
| foreman | 1178 | 19 | idle, walk, run, tell 700, strike, stagger, roar 1200, chain 1500 |
| occupant | 900 | 20 | idle, folded 1000, jolt 350, retreat 1400, stagger 400, emerge 900 |

## Choices and deviations to review

1. **Some sizes differ from the sprites by more than ±10%.** I matched the gameplay rules rather than the padded sprite boxes:
   - **Husk (−12%) and Matron (−12%):** gaunt bodies with arms hanging at the sides.
   - **Occupant (−17%):** stands in an A-pose; it fills the screen during the jolt.
   - **Mimic (+13%):** leg spread.
   - **Hound (0.94 m tall):** the brief also says it must stay under 1 m. Its length is 1.83 m against the 1.8 m sprite.
   - **Alpha Spiral (1.44 m tall):** length 2.56 m.
   - **Matron:** 3.6 m with the crown; the brief says 3.4 m.
2. **Some triangle counts fall outside the spec ranges.** The Shadow has 752 (spec 800+); it is meant to be thin and featureless, so more geometry adds nothing. The Whisperer has 32, which matches the brief's "~12 tris each" mark.
3. **Wall and decal origins.**
   - **Eye Cluster:** the origin is the bottom centre of its back plane. The mass sits 0.08–1.9 m up and 0–0.43 m out from the wall.
   - **Whisperer:** the three marks share one origin, are 0.5 m tall and face −Z. Show one node at a time.
4. **Mimic ceiling and drop.** `ceiling` hangs upside-down below its origin (the ceiling attach point). `drop` flips back upright in place over 350 ms, so the entity has to be moved down during the clip. `break` (300 ms) unfolds the legs from a tight bundle for the disguise break-out. The disguised form stays on your player rig.
5. **Occupant holds instead of returning to neutral.**
   - `jolt` runs fold → snap (0–80 ms) → hit-stop (80–200) → reach (200–350), then holds the reach pose.
   - `retreat` steps through lunge, folded B and folded A every 300 ms while sinking 0.5 m, then holds.
   - The `folded` bundle is about 1.4 m tall, not 1.6 m. Its breathing is a stepped two-frame toggle at 2 Hz.
6. **No scale animation.** Silhouette changes are done with pose only:
   - The Husk's rear-up is a crouch, a lean back and claws raised.
   - The Shadow's stretch moves the hips, neck and hands.
   - The Grinner's coat splits into `coat_L`/`coat_R` halves.
7. **Value choices.** Bodies use INK or CHAR; ribs, wire, teeth and chain are LGREY or CHALK. Under the headlamp, an INK body reads as a near-black silhouette, so the Shadow is mostly eyes, which is what the brief wants.
8. **Not delivered.** LOD1 meshes, the Whisperer's optional lock-on wisp and the Foreman's beam quad (it is additive, which belongs in code).
9. **Validation.** The Khronos glTF-Validator (npm `gltf-validator` 2.0.0-dev.3.10) reports **0 errors, 0 warnings, 0 infos and 0 hints on all 11 files**.
   - The skinned mesh node sits at the scene root, beside the skeleton, not under it.
   - `tools/check_glb.py` covers the brief's own rules: single material, extensions, clip names and lengths, bone count, bounds and attributes.
   - Blender's glTF importer re-reads every file during the turntable render.
   - **three.js check:** all 11 files load in three.js r187 `GLTFLoader` with no console errors. I used a local test page rather than the online editor, so no files left this machine. Results:
     - One material per file (`MeshStandardMaterial`), with `vertexColors` on and a settable `emissive`.
     - One draw call per model; the Whisperer uses three, one per mark.
     - Every clip runs through `AnimationMixer` frame by frame without errors.
     - Feet at y≈0, and the eye nodes sit at −Z.
     - In three.js the custom channels arrive as geometry attributes `_ember`, `_eye` and `_glow`.

## In the client (0.12.0)

- **Code:** `client/src/world/monsterModels.ts` (lazy GLTFLoader, rig pool, mixer, material with the `_eye` / `_ember` / `_glow` masks), `monsterModelPlan.ts` (pure: who gets a mesh, which file, which clip; unit-tested), hooks in `EntityRenderer` (`pickModels`, `updateModel`, death ghosts, Whisperer mark, `resetFloor`).
- **Who gets a mesh:** nearest 6 inside 25 m (28 m to leave), boss first. Sprites for the rest, low-end phones, Scares Off, Occupant on Soft / Reduce flicker, `3D monsters` off (Settings > Graphics), load failure. `?models=0|1` overrides for testing; sandbox: `sandbox.html?demo=1&ent=<id>&anim=<anim>&q=high`.
- **Review decisions:** all deviations above accepted. Mimic `drop`: the entity keeps the sprite's ceiling-anchor fall (`pose.fall`) while the clip flips upright. Occupant `jolt` / `retreat` are scrubbed from the server phase and clamp on the last frame, then crossfade to the next anim. Whisperer: one of the three marks shows at a time, billboarded to the camera. Eye Cluster: placed at the server position with the server's wall-facing `yaw`, so its back plane sits on the wall.
- **Checks:** `npm run check:monsters` (GLB structure and clip lengths), `client/src/world/monsterModelPlan.test.ts`, and `npx gltf-validator <file>` for the Khronos pass.
