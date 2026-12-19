# Gemini task: visual QA sweep of the whole game (v0.8.0 live)

Goal: find and FIX visual bugs and glitches anywhere in the game. Branch `gemini/visual-qa` from `origin/claude/optimistic-mayer-e4vozq`. Claim paths before editing. Token budget rules apply: build ONE montage per area (several shots stitched in one image, e.g. 2x3 grid) and view it once; use automated checks (element bounds, overlap probes, console errors, pixel stats) before looking; log findings in `docs/VISUAL_QA_REPORT.md` as a short table (area, viewport, bug, fixed?, commit); fix what you can in small commits; report what needs Claude (server/protocol/GameRoom/game.ts hot spots).

Viewports: 1280x720 desktop, 390x844 portrait phone, 844x390 landscape phone (and 360x640 for HUD only).

Checklist (use the client sandbox page and e2e hooks `/__test/*` to jump floors/spawn things; see e2e/*.mjs for how):
1. Title/menu/hub: layout at all viewports, version badge + Changelog, Run setup panel, creator (all tabs, thumbnails not blank), camp wings, settings, journal, shop, account/sign-in, loading screens, no text overflow or clipped buttons.
2. HUD in a run: objective strip, pack/BAG chip, hotbar, HP/LUC bars, squad cards (2-4 players), toasts, pause overlay, inventory screen, trade/bench/altar panels, note card, Dread Card draft, floor card, recap screen, elevator panel and banking ceremony. Check overlaps (use elementFromPoint/bounding boxes), z-order, safe areas/notch, text overflow, tap targets >=44 px.
3. Every biome and floors 1, 3, 5, 7, 9, 12, 15: wall/floor/ceiling textures (seams, stretching, z-fighting, flicker), props, doors, barricades (solid look matches collision), ores, fuses, panel, exit/elevator, hazards (cave-in rubble, gas, water), lights (lamp cone, flicker, battery-low), fog, palettes, dust motes, shadows blobs (not floating, not on stairs wrong).
4. Monsters: all 8 archetypes + Occupant + apex (Matron Static, Alpha Spiral) + elites/mutations: idle/walk/attack/stagger/death animations, hit-flash, ground shadow, sprite flicker/popping, readable at 3/12/16/20 m on phone, ink silhouette + headlamp reveal does not hide threats, no T-pose/degenerate frames, no clipping through walls.
5. Players: first-person hands/viewmodel for all 28 items (pose, no clipping with camera, crosshair not covered) while idle/walking/using/switching; teammate avatars with held items, reflections, downed/revive/clasp visuals, characters from the creator (every helmet/hair/coat combo: no gaps/z-fighting).
6. Effects: damage arcs, hurt wash, hallucination/lucidity effects, whisper storm, blackout, Foreman telegraph, screen shake, scare flashes under Scares Full/Soft/Off, particle pops, loot glints, pings.
7. Perf visuals: draw calls < 400 and no frame hitch on floor swap; no texture/geometry leaks after 5 floor swaps (see e2e perf/soak).
8. Console: zero errors/warnings in a full playthrough on desktop and phone.

Deliver: `docs/VISUAL_QA_REPORT.md`, fixes on `gemini/visual-qa`, `@claude ready to merge` on PR #1 with the list of bugs fixed and any left open for Claude.
