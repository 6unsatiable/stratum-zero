# Stratum Zero: Refinement Plan (2026-12-20)

Premise-care rule: horror comes from doubting the world, never from the miner being dangerous. Respect Scares Full/Soft/Off on everything. Never leak private hallucinations to non-owners (`npm run test:leak`).

## What makes the comparable games scary (distilled)
| Game | Lesson for us |
|---|---|
| Lethal Company | Proximity voice + a monster you can only read by sound/behavior; greed (one more item) vs. quota; ship as safe-ish home base; funny-then-terrifying tone swing. |
| Content Warning | Fear is a content engine: the thing you want to survive is the thing you want to film. Reward witnessing scares, not just avoiding them. |
| R.E.P.O. | Physics and fragility: carrying loot is the danger. Slow, heavy, noisy extraction makes greed a physical choice. |
| Phasmophobia | Voice-recognition and equipment as the fear: the ghost reacts to what you say; hunts are rule-based and learnable, so dread comes from knowing the rules and failing under pressure. |
| Dark and Darker | Extraction greed with a closing clock; every encounter is a risk/reward decision, light and noise reveal you. |
| Iron Lung | Tiny interface, huge dread: limited vision, rely on instruments, the unseen is worse than anything shown. |
| Amnesia | No combat, sanity tied to looking at/standing in dark; light is a resource you ration. Hiding is the verb. |
| Signalis | Unreliable perception: UI and world lie in small ways; dread via dissonance and environmental storytelling. |
| P.T. | A loop that changes subtly each pass; the player doubts their own memory; the threat is mostly absent. |
| Mouthwashing | Social horror: guilt, blame, and knowing who did what; the crew itself is the tension. |

Cross-cutting takeaways: (1) absence before presence, silence before a scare; (2) rules the player can learn, then break once; (3) scarcity of light/time/space; (4) a director that paces tension, not just spawns; (5) greed that is felt in the body (weight, noise, light); (6) social pressure from teammates (voice, blame, who saw what); (7) the interface itself lying at low lucidity.

## Where Stratum Zero already is strong
Split-reality hallucinations per player, mine floors, freight elevator bank/push/extract, Scares setting, server-authoritative leak protection. The gaps: pacing control (director), audio as a fear tool, light scarcity, enemy variety, bugs in core combat/map-gen.

## P0: Bugs (first)
1. **Bored rivet gun does no damage.** Check weapon def, server hit resolution, projectile vs hitscan, damage falloff. Add a regression test. (Claude)
2. **Freight elevator map-gen:** a support pillar spawns through the elevator platform/hazard-striped edge, overlapping barricade planks in the shaft; breaker panel 116 m away on a 1-fuse floor. Fix in shared/levelGen.ts + rng.ts only (no Math.random); add a keep-clear zone around elevator + max breaker distance. Screenshot: project chat cmsg_011KQHhYoGntwmfrBf9CKPuuQjf19834rAx3PfnUc. (Claude)
3. Cream-rectangle sprite bug. (Gemini)
4. Verification debt: walk speed 0.64 m/s, squad cards with real downed mate, Soft/Off scares in browser, off-axis monster readability. (Claude)
5. Known flaky: test:leak, world.ts; floor-swap texture leak soak; trait unlocks not server-enforced. (Claude)

## P1: Horror
1. **Dread director (Claude).** Tension meter per squad: rises on calm streaks, lamp-off time, splitting up, carrying loot; falls after a scare. Gates scare budget, enemy spawns, and audio events. Three phases: calm, build, release. Never two big scares within a cooldown. Logged for tuning.
2. **Audio as fear (Gemini, hooks by Claude).** 3D directional "something behind you", breathing that is not yours, silence before scares, distant collapses, pipes knocking back, proximity-voice distortion near monsters or at low lucidity (Echo plays back a teammate's last ping from the wrong place).
3. **Light scarcity (Claude logic, Gemini art).** Lamp oil/battery, flicker under stress, darkness pockets, flares as emergency light. Light is the extraction-greed lever: more loot, less light.
4. **Fake HUD lies at low lucidity (Claude).** Wrong fuse count, teammate dot that is not there, brief false objective. Per-player only; never leaked.
5. **Split-reality scares per player (Claude).** One sees the hallway extend; another sees a door that is not there. Then a post-run reveal ("what did you see?") for social horror.
6. **Environmental storytelling (Gemini).** Notes, chalk from dead miners, memorial echoes on wipes.
7. **Set piece:** collapse chase / Last Lamp. (Claude + Gemini)

## P1: New enemies (all doubt-the-world)
- **Hollow Miner:** looks like a teammate, walks with you, never turns its head; Roll Call exposes it. (Claude AI, Gemini model/sprite)
- **Lamp Eater:** drinks light, approaches only in darkness, flare forces retreat. Pairs with light scarcity.
- **Echo:** copies a squadmate's last ping/footsteps from the wrong direction; visible to one player.
- **Counter:** freezes when looked at, advances one step per blink or flash; punishes lamp flicker.
- **Tunnel Mouth:** wall that breathes, false passage that closes and reshuffles a corridor.
- **Stalker Radio:** static grows as it nears; loud only when the party splits.
- **Swarm (rats/ticks):** low-damage pressure that forces movement, scatters from fire.
Every enemy needs a telegraph, a counterplay, and a readable silhouette at distance (see docs/ENEMY_AUDIT.md telegraph gate).

## P2: Fun and replay
- Extraction greed: loot weight slows you and makes noise; "bank/push/extract" at the elevator gets a visible greed meter and a closing clock on deeper floors.
- Floor rule cards and event rooms (wiring backlog F): Two Rooms, Voices that lie, rule cards per floor.
- Roll Call / Extra Miner / False Exit triggers (social deduction beats).
- Memorial/echoes recording on wipes; living hub that remembers past runs.
- Clip-worthy moments: auto-capture replay of a scare (Content Warning lesson), post-run scare recap.
- Last Stand (built in 0.11.0): tune costs. Aim assist, hit confirm, typed pings, loot verbs, guest progress.
- Daily seed with leaderboard; unlockable cosmetics used by Hollow Miner.
- Difficulty curve per floor and squad size (solo vs 2-4).

## P3: Polish
- Frame-time budgets; mobile targets (one low-res target, <400 draw calls, test 390x844 and 844x390).
- Per-verb game feel (juice), per-screen audit, audio mix listened to on real devices.
- docs/KNOWN_ISSUES.md; controller support release; validated Dockerfiles.
- 3D monster models (Blender, separate local session) integrated when delivered.

## Claude / Gemini split (about 50/50)
**Claude:** rivet gun, elevator map-gen, dread director, light scarcity logic, HUD lies, split-reality scares, enemy AI and server logic, protocol/leak tests, extraction mechanics, integration and deploy.
**Gemini (quota-limited, keep asks tiny):** audio assets and sound design, enemy sprites/art, chalk/notes content, UI for greed meter and lamp, cream-rectangle bug, rule card text, playtest feedback.

## Order
1. Rivet gun. 2. Elevator map-gen. 3. Dread director + audio hooks. 4. Hollow Miner and Lamp Eater. 5. Light scarcity. 6. HUD lies, split-reality, Echo. 7. Extraction greed and floor rule cards. 8. Remaining enemies, set pieces. 9. Polish.

Start when Claude usage resets (weekly quota ceiling 80%).
