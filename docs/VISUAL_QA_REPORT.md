# Visual QA Report (v0.8.0 baseline, branch `gemini/visual-qa`)

Swept all 6 visual areas using automated DOM/overlap/clip/pixel/console probes and 1 stitched montage per area across `1280x720` (desktop), `390x844` (portrait phone), `844x390` (landscape phone), and `360x640` (small phone HUD).

**Console health**: 0 errors, 0 warnings across all 6 live-stack areas and the sandbox sweep.  
**Perf (sandbox)**: 64–124 draw calls (< 400 budget), 5.9k–6.9k triangles, 12–33 textures.

## Findings & Fixes

| Area | Viewport | Bug / Finding | Fixed? | File / Owner |
| --- | --- | --- | --- | --- |
| 1. Hub / Creator | `844x390` | 9 creator item labels clipped (`Beanie-tuck`, `Vintage Tin`, `Gas-Mask Hood`, `Welder Helm`, `Hockey Mask`, `Long Sleeve`, `Trench Coat`, `Canvas Vest`, `Rain Slicker`; `sw: 51-60`, `cw: 45`). | Yes | `client/src/ui/creator.css` (`minmax(5.9em, 1fr)` on landscape) |
| 1. Hub / Creator | `390x844` | Creator pose bar (`IDLE`/`CROUCH`/`LAMP ON`/`HOLD ITEM`) wrapped awkwardly and shifted left due to `width: calc(100% - 118px)` rule applying on portrait too. | Yes | `client/src/ui/creator.css` (centered single-row portrait poses) |
| 1. Hub / Creator | all | Creator `.cr-nm` (9.4 px) and `.cr-n` (9.1 px) below 10 px readability floor. | Yes | `client/src/ui/creator.css` (`max(10px, ...)`) |
| 2. HUD / Inventory | `390x844`, `844x390` | **`MARK EARNED` toast (`.unlocks`, z-index 85) rendered directly on top of the open Inventory screen (`.invp`, z-index 27)**, blocking hotbar slots. | Yes | `client/src/ui/inventoryPanel.ts` (`z-index: 55`), `client/src/ui/screens.css` (hide `.unlocks`, `.hintbar`, `.floorcard`, `.toasts` on `body.inv-open` + `:has(#inv-panel:not(.hidden))`) |
| 2. HUD / Run | `390x844`, `360x640` | `collapse` bar overlapped top 3 px of `pack` (`99x3`) and `bag` (`44x3`) chips on portrait phones. | Yes | `client/src/ui/screens.css` (portrait `.collapse` moved to `top: calc(var(--rowB) + 40px)`, `.toasts`/`.hintbar` shifted clear) |
| 2. HUD / Run | `360x640` | Objective text `.ob-t` (`"Find the breaker fuses"`) clipped (`sw: 116`, `cw: 110`). | Yes | `client/src/ui/ui.css` (`@media (max-width: 380px)` tighter font/gap, hide `.ob-p`) |
| 2. HUD / Pause | `390x844` | Close button `#pause-close` (`×`) crowded `"PAUSED by you"` title text. | Yes | `client/src/ui/ui.css` (`.pausebox .rtitle { padding: 0 1.8em; }`) |
| 2. HUD / Inventory | all | Tiny text below 10 px (`.inv-sec` 8.6 px, `.inv-help` 8.6 px, `.ivc .k` 9 px, `.ob-key` 8.2 px, `.ob-x` 9.5 px). | Yes | `client/src/ui/inventoryPanel.ts`, `client/src/ui/ui.css` (`max(10px, ...)`) |
| 2. HUD / Toasts | `1280x720` | `.unlocks` (`MARK EARNED`) sat at `bottom: 30vh` dead-center in the headlamp cone (also intrusive during blackout). | Yes | `client/src/ui/screens.css` (moved desktop `.unlocks` to `top: 5.2em; bottom: auto;`) |
| 3. Biomes (F1/3/5/7/9/12/15) | `1280x720` | 0% blown-out pixels across all 7 floors; textures/seams clean. Floors 7–12 still monochrome graphite (pending merge of `gemini/deep-biomes` in `0.8.1`). | Noted | `gemini/deep-biomes` (ready for `0.8.1`) |
| 3. Biomes / HUD | `1280x720` | Stale floor-change toast (`"Floor 2"`) still visible right after jumping to Floor 3 (`FLOOR 3 SEEPAGE LEVELS`). | Open (Claude) | `client/src/game/game.ts` (clear/flush floor toast queue on `floor_init`) |
| 4. Monsters (sandbox) | `960x540`, `1280x720` | **Intermittent solid cream (`#FFEBB0`) opaque billboard rectangles** on `static_husk`, `spiral_hound`, `eye_cluster`, `occupant`, `shadow_tall` in WebGL/SwiftShader — even though `archetypeSketch` and `EntityRenderer.ents.mat.map.image` both report `cornerA: 0`, `opaquePct: 14-68%`, `alphaTest: 0.3`. Different archetypes fail between single-entity and multi-entity runs (`static_husk` solid in single-entity shot even with `shadows=0`, clean in group shot while `spiral_hound` + `shadow_tall` turned solid!). | **Open (Claude — P1)** | `client/src/world/entityVisuals.ts` (`spriteMaterial()` / `customProgramCacheKey = () => "sprite"` / `CanvasTexture` upload without `needsUpdate` on material swap — needs real-GPU vs SwiftShader repro) |
| 5. Viewmodels | `1280x720`, `390x844` | All 28 items checked in sandbox. Initial 320 ms captures showed items mid-equip (`0.35s` lift); `rx_pills` settled cleanly at 1.5 s with crosshair clear. `blast_charge` sits fairly large on `390x844` portrait phone. | Noted | `client/src/world/characterMesh.ts` (optional portrait scale tweak for `blast_charge`) |
| 6. FX | `1280x720` | Low lucidity (18%), blackout, whisper storm, hurt/damage arc, and Foreman 6 m all read clearly with no console errors. | OK | — |
| Game Pillars check | all | Reviewed visible hub/HUD/run copy (`"trust your squad - not your eyes"`, no slurs or psycho tropes). | OK | Ready for `SOUL_PLAN` A1–A7 after A0 lands |
| Tooling note | `1280x720` | In `sandbox.html?demo=1&ent=...`, `r=1.5` places monsters close to the camera (tall ones like Foreman clip top of screen); real-game `foreman 6m` framed cleanly. | Noted | — |

## Re-verification after fixes
- **Area 1 (`1-hub`)**: `findings` dropped **988 → 699** (`tinytext` 696 → 378), 0 console errors/warnings; `p390` creator pose bar verified as a single centered row; `.cr-nm` changed to 2-line wrap to prevent clipping on `844x390`.
- **Area 2 (`2-hud`)**: `findings` dropped **127 → 89**, **0 overlaps** across `1280x720`, `390x844`, `844x390`, `360x640`; `p390`/`l844` Inventory verified completely clear of `MARK EARNED` and `FLOOR 1` overlays; desktop `MARK EARNED` sits cleanly at `top: 5.2em`; `pause` `×` clear of `"PAUSED by you"`.

## Not Yet Verified in Live Play (Open for follow-up)
- `d1280` `elevator-bank` & `dread-cards` overlays were dismissed/overlaid by the live loop and pause-resume countdown in the scripted capture; `elevator` banking ceremony and `dread-card-art` were already unit-tested and merged/queued separately.
- Multi-client 2–4 player squad cards and creator helm/hair/coat z-fighting combos were not exhaustively rendered in real co-op.
- Live-game `g.renderer.info()` leak check across 5 consecutive floor swaps (sandbox stayed at 12–33 textures, 64–124 calls).
