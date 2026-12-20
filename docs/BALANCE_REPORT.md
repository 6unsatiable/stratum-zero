# Balance Report (`0.11.2` @ `1d860b2`)

Generated from `npm run test:balance` (`BAL_TOUR=6 tsx server/test/balance.ts --seeds 12`, floors 6–8, squads 1–4, 12 seeds each; revolver 6+6 rounds, 2 med kits for the squad).
No edits made to `shared/constants.ts` — proposals below are for owner/Claude review.

## 1. Raw Data (`balance ok`)

| Floor | Squad | Enemies | Wipe% | Downs/run | HP lost% | Kills | Foreman% | Reached% |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 6 | 1 | 9 | 0 | 0.00 | 21 | 3.8 | 58 | 42 |
| 6 | 2 | 13 | 8 | 0.00 | 22 | 5.8 | 67 | 25 |
| 6 | 3 | 12 | 0 | 0.00 | 18 | 6.1 | 50 | 50 |
| 6 | 4 | 17 | 0 | 0.17 | 22 | 6.3 | 75 | 25 |
| 7 | 1 | 10 | 8 | 0.00 | 34 | 6.0 | 50 | 42 |
| 7 | 2 | 10 | 17 | 0.17 | 34 | 8.7 | 33 | 50 |
| 7 | 3 | 13 | 8 | 0.25 | 30 | 7.2 | 58 | 33 |
| 7 | 4 | 13 | 8 | 0.50 | 35 | 7.9 | 50 | 42 |
| 8 | 1 | 11 | 8 | 0.00 | 37 | 5.3 | 58 | 33 |
| 8 | 2 | 13 | 0 | 0.00 | 21 | 4.8 | 75 | 25 |
| 8 | 3 | 18 | 0 | 0.00 | 29 | 5.8 | 92 | 8 |
| 8 | 4 | 14 | 0 | 0.00 | 30 | 5.5 | 100 | 0 |

Gate bands: 2–4 squads -> `wipe <= 35%`, `mean hp lost >= 15%`; 4-squad HP lost `>= 0.5x` the 2-squad's.

## 2. Spikes & Dead Zones

1. **Floor 7 combat spike (Dead Level):** HP lost jumps from `18–22%` (F6) to `30–35%` (F7), kills jump `3.8–6.3` → `6.0–8.7`, and duo wipe% doubles (`8%` → `17%`). Downs/run climbs to `0.50` for 4-squads.
2. **Floor 8 collapse-timer / Foreman bottleneck (Three Breakers):** Foreman appearance explodes to `75%` (2p), `92%` (3p), **`100%` (4p)** and `reached%` collapses to **`0%` for 4-squads** (`8%` for 3-squads). Meanwhile squad wipe% drops to `0%` and HP lost drops (`21–30%`) compared to F7 — meaning squads run out of time trying to handle three breakers under early Foreman pressure rather than dying in combat.
3. **Solo consistency (Last Stand impact):** Solo F6–F8 stays inside healthy bounds (`wipe 0–8%`, HP lost `21% → 34% → 37%`, `reached 33–42%`).

## 3. Economy Notes

- `LOOT_MULT_CAP = 4.5` is enforced across `tuningFor()` and `applyBeatTuning()` (`0.11.2`), preventing endless + card + mutator + finale compounding past `4.5x`.
- Floor-start-fixed `quotaTarget` prevents mid-floor disconnects from lowering extraction targets.
- Last Stand loot spill (`50%` first stand, `75%` second) conserves total value inside recoverable crates; Event Room rewards are capped at `$120` banked once per room.

## 4. Proposed Adjustments (not applied)

1. **Floor 8 (`Three Breakers`) collapse / Foreman threshold:**
   - Currently `foremanStartRemaining: 0.55` in `shared/pacingCurve.ts` and `collapseMin: 7.50` in `shared/constants.ts`.
   - Proposal: bump Floor 8 `collapseMin` from `7.50` → `8.25` (or lower `foremanStartRemaining` from `0.55` → `0.40`) so 3–4 player squads have realistic completion headroom (`target reached%: 25–40%`, `foreman%: 60–80%`).
2. **Floor 7 (`Dead Level`) duo spike:**
   - Proposal: trim Floor 7 `blackout` slightly (`0.70` → `0.62`) or drop one `spiral_hound` on duos so duo wipe% settles closer to `8–12%` and HP lost tracks `~26–30%`.
3. **Floor 6 baseline:** Keep untouched — `wipe 0–8%`, `hp lost 18–22%`, `reached 25–50%` hits the target tension/relief band cleanly.
