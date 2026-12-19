# AGENTS.md — STRATUM ZERO

1. Server Authority & Split Reality Leak Prevention:
   - Never send `private` hallucination entities, fake crate flags, or hallucination audio cues to any socket other than `ownerId`.
   - All Lucidity changes, damage, loot pickups, and elevator banking happen strictly server-side.
2. Shared Determinism:
   - Floor layout generation lives ONLY in `shared/levelGen.ts` using `shared/rng.ts`. Never call `Math.random()` inside map generation.
3. Mobile Performance Guardrails:
   - Do not enable multi-pass heavy post-processing (SSAO, bloom, SSR). One low-res RT + one fullscreen Bayer/dither blit pass only.
   - Always dispose geometries, materials, and textures on floor swap.
   - Test UI overlays at 390x844 (portrait) and 844x390 (landscape); keep canvas `touch-action: none`.
4. Verification Before Finishing Any Ticket:
   - Run `npm run typecheck` and `npm run build` across `shared`, `server`, and `client`.
   - Never modify `shared/protocol.ts` without updating both `server/` handlers and `client/src/net/wsClient.ts`.
## Stable test seeds / flake checks
- Every server test (`server/test/*.ts`) and e2e (`e2e/lib.mjs` `startStack`) runs the server with `STRATUM_TEST=1 STRATUM_SEED=424242` (override with `STRATUM_SEED=n`). On a non-zero exit each prints `[seed] ... run seed N` and a rerun command.
- `scripts/flake-check.sh N <suite> [args]` runs a suite N times sequentially and reports the pass rate (suites: leak world drop progression social accounts bot ai, e2e [scenarios], features, juice, e2e-drop, cmd:<shell>). Logs go to `e2e/out/flake/`.
