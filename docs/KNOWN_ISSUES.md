# Known Issues

Running tracker fed by test runs, PR #1 reviews, and play sessions (NEXT_WORK H.5).
Burn down P1/P2 before release; root-cause flakes instead of retrying.

## Open

| ID | Sev | Area | Repro / Detail | Status |
|---|---|---|---|---|
| KI-001 | P2 | `client` / sprites | Cream-rectangle sprite artifact. Sprite shader fail-safe (discard without USE_MAP, explicit alpha<0.3 discard) + e2e sprite-rect check. Worst case is an invisible sprite, never an opaque quad. | Fixed (`3cfe23c`); reopen only with a repro |
| KI-002 | P2 | `e2e` / HUD | Verify `SCAR I` / `SCAR II` HUD badge + toast + `QUOTA` chip layout at `390x844` mobile portrait & landscape (`e2e/squad-a2.mjs` ready; fixed `.roster` vs `.packh` overlap in `screens.css`). | Open (needs quiet-box Playwright) |
| KI-003 | P2 | `e2e` / controller | Stubbed-gamepad `e2e/controller.mjs` pending quiet-box Playwright run (`0.11.0` gate). | Open (needs quiet-box Playwright) |
| KI-006 | P3 | `client` / H.4 audit | Creator mobile tap targets (`cr-tab`, `cr-sb`, `cr-acts .btn`, `cr-hint .btn`) audited under 44 px and lacking `:focus-visible`. Fixed via `body.mobile` 44 px floor + amber focus outline in `creator.css`. | Fixed (`gemini/screen-audit-h4`) |
| KI-007 | P3 | `client` / H.4 audit | Remaining screens (`title`, `hub`, `lobby/invite`, `run setup`, `settings`, `journal`, `recap`, `pause`) use `>= 44px` buttons in `hubPanels.css`; full visual overflow sweep at `1280x720`, `390x844`, `844x390` awaits quiet-box Playwright. | Open (needs quiet-box Playwright) |

## Fixed / Resolved

| ID | Sev | Area | Fix | Version / Branch |
|---|---|---|---|---|
| KI-101 | P1 | `server` / Second Wind | `secondWindUsedFloor` was in-memory only and cleared on abandon→resume. Persisted in `RunSave` + `checkpoint`/`restore` with `sanitizeSecondWindFloor` (1..999 int). | `0.10.2` (`fb6a388`) |
| KI-102 | P1 | `shared` / economy | `LOOT_MULT_CAP = 4.5` only applied inside `applyCards`, leaving endless base + mutators uncapped. Clamped at end of `tuningFor()`. | `0.10.2` (`fb6a388`) |
| KI-103 | P2 | `shared` / enemies | `spiral_hound` windup `260 ms` was tight for mobile/latency; widened to `320 ms` and added explicit `shadow_tall: 550 ms` + `enemyBalance.test.ts`. | `gemini/enemy-audit` (`d0380d0`) |
| KI-104 | P2 | `server` / Last Stand | Solo Second Wind felt like a freebie. Redesigned as **Last Stand** with 50%/75% crate spill (exact value conservation), `25 m` noise pulse, `25%` lamp cap + flicker, stacking Scar (`-15%` max HP, max 2), pause guard, 1.2 s beat, HUD badge, recap line, help text. | `gemini/last-stand` (`01eb0f7`) |
| KI-105 | P2 | `server` / `splitReality` | Two Rooms & Voices that lie used `Date.now()` instead of pause-safe `gameNowMs()`. Fixed clock and wired periodic triggers live with leak/pause tests. | `0.10.1` + `gemini/wire-voices-tworooms` (`fcec6e7`) |
| KI-106 | P3 | `server` / tests | `secondWindGameRoom.ts` emitted benign `ENOENT` from `AccountStore.flushSync` on process exit after deleting temp dir. Fixed by calling `store.close()` before `rmSync()`. | `gemini/polish-h1-known-issues` (`d36d605`) |
| KI-107 | P3 | `server` / `client` | `floorQuota` target now fixed at floor start in `GameRoom.startFloor()` and sent via `floor_init.quotaTarget` so mid-floor disconnects cannot lower it. | `gemini/polish-h2-quota-dispose` |
| KI-108 | P3 | `server` / tests | Replaced `process.exit(0)` with `room.dispose()` in `wireEventRooms.ts`, `wireFloorRules.ts`, and `secondWindGameRoom.ts`. | `gemini/polish-h2-quota-dispose` |

<<<<<<< HEAD
_Flake audit 2026-12-20: `test:leak` 3/3 and `server/test/world.ts` 4/4 passed back-to-back at seed 424242 on a quiet box; no flake reproduced._
=======
## Per-Verb Feel Pass (`gemini/feel-pass`)

| Verb | Verdict |
|---|---|
| movement | Good — footstep audio & head-bob present; zero dead frames. |
| sprint/crouch | Good — stamina bar, noise scaling, and crouch FOV/speed shift read clearly. |
| swing | Improved — added haptic + `0.1` trauma on own barricade strikes; enemy hits already have hitstop, kick, floatText, haptic. |
| fire | Improved — added spark puff, `0.24` own-shot trauma (scaled by `juice.intensity()`), `0.08` nearby trauma, and shot haptic. |
| lamp | Good — toggle click, battery bar, biomed ramp, and flicker/overcharge cues already wired. |
| flare | Improved — added distance-scaled trauma + close haptic to `flare_burst` alongside spark dissolve and warm flash. |
| med kit / pills | Improved — added haptic + `"Steadied"` confirmation notice on `pills` alongside flash and heal audio. |
| drop/pickup | Improved — added `pickup` haptic on own drops (`d < 1.8`) alongside toss arc, dust pop, and clatter audio. |
| loot | Good — pickup combo text, cash count-up tween, haptic, and sound already crisp. |
| revive | Improved — added `pickup` haptic on standard revive (`d < 1.5`); Last Stand already has 1.2 s beat, lamp flicker, and Scar badge. |
| clasp | Improved — added dedicated `clasp` fx handler (warm `#ffd98a` flash, chime, haptic, `"Hands clasped — steady nerve"` notice) instead of generic flash fallback. |
| Reality Check | Good — ray audio, dissolved/spread/real feedback, Truth Dividend Grounded flash, and subtitle coverage present. |
| elevator | Improved — added `"Elevator powered"` notice + haptic on `elevator_power` and `pickup` haptic on `banked`; softened `mimic_unmask` flash to `#dce8ff`. |
>>>>>>> origin/gemini/feel-pass
