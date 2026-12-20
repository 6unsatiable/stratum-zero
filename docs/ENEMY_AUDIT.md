# Enemy Audit (`docs/ENEMY_AUDIT.md`)

Measured from `shared/constants.ts`, `shared/horror.ts`, `shared/evolution.ts`, and `server/systems/enemyAI.ts`.

## Archetype Matrix

| Archetype | HP | DMG | Speed (m/s) | Windup (ms) | Scope / Role | Fairness Note |
|---|---:|---:|---:|---:|---|---|
| `shadow_tall` | 60 | 20 | 1.8 | 550 *(added)* | private / shared | Slow dread stalker; explicit windup added |
| `eye_cluster` | 0 | 0 | 0 | — | private | Pure lucidity/perception hazard |
| `whisperer` | 0 | 0 | 0 | — | private | Pure audio/chalk cue entity |
| `static_husk` | 90 | 22 | 2.6 | 650 | shared | Baseline melee threat (~4–5 hits) |
| `mimic` | 75 | 28 | 4.0 | 450 | shared (2+p) | Disguised ambush; clasp/check counterplay |
| `grinning_man` | 110 | 30 | 3.4 | 750 | shared | Heavy brawler; longest telegraph |
| `spiral_hound` | 45 | 14 | 5.4 | **320** *(was 260)* | shared | Fast pack chaser; windup widened for phone/latency fairness |
| `foreman` | ∞ | 45 | 3.1 | — | shared | Unkillable collapse chaser; run for the lift |
| `occupant` | `1e9` | **0** | 6.5 | — | den-gated | Contract intact: never `Infinity` (JSON-safe), 0 HP damage |

## Findings & Fixes in This Pass

1. **Tight telegraph on `spiral_hound` (`260 ms`)**: raised to **`320 ms`** in `shared/horror.ts` so players on touch/mobile or ~120 ms RTT can react reliably.
2. **Missing explicit `WINDUP_MS` entry for `shadow_tall`**: added **`550 ms`** so every damaging archetype has a single audited telegraph source of truth.
3. **Speed cap invariant**: `capSpeed(arch, speed)` keeps all non-hound enemies at `<= SPRINT_SPEED - 0.3` (players can always disengage by sprinting).
4. **Occupant JSON & fairness invariant**: `occupant.hp = 1e9 >= INVULN_HP (1e8)` and `occupant.dmg === 0`.
5. **Automated gate**: `shared/enemyBalance.test.ts` wired into `shared/package.json` enforces windup `>= 300 ms`, finite stats, `capSpeed`, and Occupant fairness on every test run.
