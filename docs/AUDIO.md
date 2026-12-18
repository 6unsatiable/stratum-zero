# Audio

All audio is procedural Web Audio (no files). Code: `client/src/audio/` (`music.ts` score, `sfx.ts` one-shots, `enemies.ts` per-entity voices + threat, `dsp.ts` helpers) and `client/src/engine/audio.ts` (mixer + public API).

- **Mix**: sfx / ambience / music buses → muffle → compressor → limiter → soft clip → master. Music ducks under loud SFX (`audio.duck`). Settings: Master / Music / SFX sliders + mute toggle in the **Audio tab of the settings screen** (`client/src/ui/settingsUi.ts`) and the `M` key anywhere, persisted in `meta.data.settings` (`volume`, `musicVolume`, `sfxVolume`, `muted`).
- **Music**: `audio.setMusicState({ biome | "hub", lucidity, collapse (intensity 0..1), threat, inElevator, down, chase })`. Seeded composition (seed 1337). Voice cap 26 (18 on mobile).
- **Mobile**: context created on first gesture, suspended when the tab is hidden, no per-frame allocations.
- **Verify**: `npm run test:audio` (needs `playwright`; set `NODE_PATH` to its parent dir). Renders every state/SFX offline, asserts no NaN/clipping/silence, dark + bass-heavy music, no console errors; writes WAVs + metrics to `.audio-test/`.
