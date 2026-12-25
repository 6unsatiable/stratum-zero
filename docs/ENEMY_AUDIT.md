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
| `tessellate` | 100 | 24 | 3.2 | 1200 | shared (Wave 2) | Unfolds behind the player; generous 1.2 s tell |
| `scrivener` | 60 | 14 | 1.4 | 2000 | shared (Wave 2) | Writes ahead of the player, never chases; 2.0 s tell |
| `tick_heap` | 50 | 3/s | 2.2 | 1200 | shared (Wave 3) | Freezes where it heard noise; bite DoT after 1.2 s tell |
| `weight` | 120 | 8/s | 1.0 | 2000 | shared (Wave 3) | Waits on path; breath-meter DoT after 2.0 s tell |
| `shadowcaster` | 85 | 24 | 2.0 | 2000 | shared (Wave 3) | Light/shadow counterplay; 2.0 s tell |
| `surveyor` | 100 | 18 | 3.6 | 1200 | shared (Wave 3) | Waits along route; 1.2 s tell, disengageable by sprint |
| `lamp_eater` | 80 | 18 | 3.0 *(1.2 lit)* | 1500 | shared (Wave 3) | Slows in beam, bolts when beam leaves, slinks off once fed |
| `hollow_miner` | 70 | 26 | 3.6 | 1200 | shared (co-op) | Lookalike miner; 1.2 s tell, co-op verification counterplay |
| `foreman` | ∞ | 45 | 3.1 | — | shared | Unkillable collapse chaser; run for the lift |
| `occupant` | `1e9` | **0** | 6.5 | — | den-gated | Contract intact: never `Infinity` (JSON-safe), 0 HP damage |

## Findings & Fixes in This Pass

1. **Tight telegraph on `spiral_hound` (`260 ms`)**: raised to **`320 ms`** in `shared/horror.ts` so players on touch/mobile or ~120 ms RTT can react reliably.
2. **Missing explicit `WINDUP_MS` entry for `shadow_tall`**: added **`550 ms`** so every damaging archetype has a single audited telegraph source of truth.
3. **Speed cap invariant**: `capSpeed(arch, speed)` keeps all non-hound enemies at `<= SPRINT_SPEED - 0.3` (players can always disengage by sprinting).
4. **Occupant JSON & fairness invariant**: `occupant.hp = 1e9 >= INVULN_HP (1e8)` and `occupant.dmg === 0`.
5. **Wave 2/3 coverage (`0.13.100`)**: audited all 8 Wave 2/3 archetypes (`tessellate`, `scrivener`, `tick_heap`, `weight`, `shadowcaster`, `surveyor`, `lamp_eater`, `hollow_miner`). Every one has a generous telegraph (`1200–2000 ms`), bounded HP (`50–120`), bounded speed (`<= SPRINT_SPEED`), and passes hear-before-see (`3.2 s` lead in client audio tests).
6. **Automated gate**: `shared/enemyBalance.test.ts` wired into `shared/package.json` enforces explicit `WINDUP_MS >= 300 ms`, finite stats, `capSpeed`, and Occupant fairness across all 13 killable combat archetypes on every test run.
