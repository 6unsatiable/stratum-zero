# Floor-8 balance diagnosis

Status: read-only diagnosis. No game code changed in this pass.

## Findings

- **The depth test pins `collapseMin` as monotonically non-increasing with floor.** `TABLE` in
  `shared/constants.ts` walks 9.00 (f1-2) → 8.75 (f3) → 8.50 (f4) → 8.25 (f5) → 8.00 (f6) →
  7.75 (f7) → 7.50 (f8) → 7.25 (f9) → 7.00 (f10) → 6.75 (f11) → 6.50 (f12). Any "longer timer on
  floor 8" that pushes row 8 above 7.75 inverts the f7/f8 pair and fails the depth assertion, even
  though the absolute value is still generous. The timer is a *relative* curve, not a per-floor knob.
- **`collapseMsForFloor` reads the same table**, so the failure is not a runtime/UI mismatch: the
  test and the game agree, the test is simply guarding the shape of the curve
  (`collapseMsForFloor(f) = tuningFor(f).collapseMin * 60_000`).
- **Floor 8 is a spike on the other axes, not on the timer.** Row 8 is
  `[4, 3, 2, 2, 2, 1.32, 1.22, 1.45, 7.50, 4, 2, 3, 3, 6, 0.65, 0.55]`: it is the first floor with
  4 husks, 4 cave-ins and 3 floods, and `blackout` jumps 0.62 → 0.65. This is the same shape of
  problem already fixed on floor 7 ("blackout 0.70 -> 0.62 per BALANCE_REPORT duo spike"), which
  suggests the intended lever is the event probability, not the collapse timer.
- **The Foreman start is asserted because `ENEMY_STATS.foreman.hp` is `Infinity`.** That sentinel
  JSON-serialises to `null`, which is exactly the hazard called out on `occupant`
  ("Never `Infinity` (JSON turns it into null)"). The test pins the Foreman's start state
  (`hp: Infinity, dmg: 45, speed: 3.1`) so a refactor cannot silently turn the finale boss into a
  null-HP entity or make it killable before the scripted phase. Treat it as a serialisation
  regression guard, not a balance assertion.
- **`INVULN_HP = 1e8` is the sanctioned alternative** to `Infinity` for unkillable entities. If the
  Foreman's `Infinity` is ever migrated to `INVULN_HP`, the start-state assertion must be updated in
  the same commit, or the test will fail on the sentinel change rather than on a real regression.
- **Not verified in this pass:** the exact assertion text in `shared/enemyBalance` tests and any
  `docs/BALANCE_REPORT` figures — those files were not in the chat and I could not run
  `git fetch origin` / `test:quick` to confirm. The two claims above (monotonic `collapseMin`,
  Foreman start-state pin) should be re-checked against the test source before acting.

## Proposed change (one small fix, not applied)

Do **not** raise floor 8's `collapseMin`. Instead soften the floor-8 event spike, mirroring the
floor-7 fix:

- File: `shared/constants.ts`
- `TABLE` row 8 (`// 8`), column 15 (`blackout`): `0.65` → `0.58`
- Leave `collapseMin` at `7.50` so the f7 → f8 → f9 monotonicity (7.75 → 7.50 → 7.25) holds.

If a genuinely longer floor-8 timer is still wanted, it cannot be a one-line change: it requires
lifting the whole tail of the curve (f7 7.75 → 8.00, f6 8.00 → 8.25, …) so the depth test keeps
passing. That is a separate, larger balance pass and should be its own commit with a fresh
`BALANCE_REPORT` run.
