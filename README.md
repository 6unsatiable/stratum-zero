<!-- hello from deepseek -->
<p align="center"><img src="docs/art/banner.jpg" alt="STRATUM ZERO" width="100%"></p>

# STRATUM ZERO

**A co-op extraction horror game where you and your squad each see a different mine.**

[![version](https://img.shields.io/badge/version-0.12.5-b8860b)](CHANGELOG.md) [![play](https://img.shields.io/badge/play-stratum.noahs.world-8b0000)](https://stratum.noahs.world) ![players](https://img.shields.io/badge/co--op-1--4-444) ![platform](https://img.shields.io/badge/browser-desktop%20%2B%20phone-444)

**[Play it now: stratum.noahs.world](https://stratum.noahs.world)** (no install, works on desktop and phone)

<p align="center"><img src="docs/readme/mine.jpg" alt="Inside the Timber Shafts with a headlamp and pickaxe" width="80%"></p>

## What is it

STRATUM ZERO is a browser horror roguelike for 1-4 players, built to be tense solo and loud with friends. You are a miner whose
perception does not always agree with everyone else's. Some of what you see and hear is real and some of it is yours alone,
and your squad is the only way to tell which is which. That unreliable perception is the whole premise: it is the source of the dread, and also your edge,
because you notice what others miss. Descend, loot, survive, and get out with what you carry.

## Screenshots

<p align="center">
  <img src="docs/readme/hub.jpg" alt="Surface hub with the miner and run setup" width="49%">
  <img src="docs/readme/monster.jpg" alt="A Grinner appears in the dark" width="49%">
</p>
<p align="center">
  <img src="docs/readme/inv.jpg" alt="Inventory screen; the game keeps running" width="49%">
  <img src="docs/readme/deep.jpg" alt="Floor 7, the Scribble Core, at 35 lucidity" width="49%">
</p>
<p align="center">
  <img src="docs/readme/phone.jpg" alt="Phone portrait HUD with thumbstick and buttons" height="440">
  &nbsp;
  <img src="docs/art/hud-low-lucidity.jpg" alt="HUD at low lucidity" height="440">
</p>
<p align="center"><sub>Hub, a monster in the dark, the inventory (the mine keeps going while it is open), floor 7 with shaken lucidity, and the phone layout.</sub></p>

## How to play in 30 seconds

1. Find the **breaker fuses** on each floor and power the panel.
2. Reach the **lift** (odd floors: descent lift; even floors: **Freight Elevator** checkpoint).
3. At the elevator choose **Bank** (send loot up safely), **Push** (go deeper for a bigger multiplier) or **Extract** (go home with what you hold).
4. Greed is the game: unbanked loot is lost if the squad wipes. When the collapse meter runs out, the Foreman comes. Run.

| Action | Desktop | Phone |
| :-- | :-- | :-- |
| Move / sprint | `WASD` / `Shift` | Left stick (push to the rim) |
| Look | Mouse (click to lock) | Drag right side |
| Swing / fire | Left mouse | Big button |
| **Reality Check** (hold) | Right mouse | Eye button |
| Interact / loot / revive | `E` | Hand button |
| Headlamp | `F` | Bulb button |
| Crouch | `C` / `Ctrl` | Crouch button |
| Hotbar / use item | `1`-`4` / `Q` | Tap slot (tap again to use) |
| Drop item | `Z` (`Shift`+`Z` newest) | Drop button or long-press a slot |
| Inventory | `I` | BAG |
| Guide arrow to objective | hold `T` | n/a |
| Ping / chat wheel / squad | `V` / hold `G` / hold `Tab` | CHAT / SQD |
| Pause / mute | `Esc` or `P` / `M` | II button |
| Elevator Bank / Push / Extract | `B` / `N` / `X` | Tap buttons |

## Mechanics cheat sheet

- **Lucidity** (0-100) is your mind's health. Darkness and staring at things that are not there drain it; flares, the elevator and Rx Pills restore it. As it falls, the mine gets stranger: private entities, fake loot, a HUD that lies.
- **Private vs shared.** Shared threats (Husk, Mimic, Grinner, Crawler, Foreman) are real for everyone. Private hallucinations exist in one player's view only.
- **Reality Check.** Hold it on something suspicious. A teammate with Lucidity 50+ checking the same spot shatters it. A shaken teammate can catch it instead.
- **Light and battery.** The lamp is life and it drains. Refill at the workbench. Blackouts hurt lucidity.
- **Noise.** Guns, sprinting and swinging carry. Crouch to sneak. Enemies hunt what they hear.
- **Pickaxe and barricades.** Swing to fend off, break walls and loot, and block corridors behind you.
- **Fuses, panel, exit.** Fuses power the panel; the panel unlocks the lift.
- **Banking vs carrying.** Banked loot is safe. Carried loot multiplies with depth but dies with you (it drops as a crate your squad can haul).
- **Trader, workbench, altar.** The Lamplighter's stall sells gear, the bench crafts and refills, idol altars trade cash or nerve for a Dread Card boon.
- **Dread Cards and mutators.** Draft cards and tiers that remix each run. Depth evolves enemies, with apex monsters from floor 7.
- **The Occupant.** Scratching behind a locker or vent: it never hurts you and guards a reward.
- **Co-op.** Clasp hands to verify who is who, revive downed friends with a Med Kit (45 s window), ping, quick-chat, shared pause.
- **Modes.** Campaign (12 floors), Endless, and Daily (same mine for everyone).
- **Accounts and saves.** Optional accounts keep your stash, career and in-progress run; guests work too.
- **Scares setting.** Settings > Access > Scares: Full, Soft or Off. Tune the horror to your table.

## Ten pro tips

1. Bank early on even floors; push only when your pack is light and your lamp is full.
2. Say what you see out loud. If only you see it, check it.
3. Keep lucidity above 50 if you are the squad's verifier.
4. Crouch past anything you have not identified.
5. Hold `T` when lost; do not wander in the dark.
6. Drop junk (`Z`) to make room before the pack fills.
7. Flares are lucidity and light. Save one for the bad floor.
8. Listen: scratching means an Occupant reward, footsteps with no one near may be private.
9. Clasp hands with a teammate when you are unsure they are really there.
10. The Foreman cannot be killed. When the vents hiss, stop looting.

## Run it yourself

```bash
git clone https://github.com/6unsatiable/stratum-zero.git && cd stratum-zero
npm ci
npm run dev        # server :8080 + client :5173
npm run test:quick # ~10 s typecheck + unit tests
npm run test:e2e   # real browser run (needs playwright)
```

## Controller (Gamepad)

Xbox, PlayStation (DualShock/DualSense), Switch Pro, and generic standard-mapping pads are supported automatically (matching button glyphs, hot-plug connect/disconnect, vibration strength, Default/Southpaw/Legacy presets, separate Look X/Y sensitivity, and deadzone tuning under **Settings > Controls > Controller**).

| Action | Default (Xbox) | PlayStation | Switch |
|---|---|---|---|
| Move / Look | Left / Right stick | Left / Right stick | Left / Right stick |
| Sprint / Crouch | `L3` / `R3` | `L3` / `R3` | `L3` / `R3` |
| Swing / Fire | `RT` | `R2` | `ZR` |
| Reality Check | `LT` | `L2` | `ZL` |
| Interact / Loot / Revive | `A` | `✕` | `B` |
| Toggle Lamp / Use Item | `X` / `Y` | `□` / `△` | `Y` / `X` |
| Hotbar Prev / Next (Menu Tabs) | `LB` / `RB` | `L1` / `R1` | `L` / `R` |
| Ping / Inventory / Quick Chat | `D↑` / `D↓` / `D→` | `D↑` / `D↓` / `D→` | `D↑` / `D↓` / `D→` |
| Pause / Scoreboard | `Menu` / `View` | `Options` / `Share` | `+` / `-` |

Docs: [Game reference](docs/GAME_REFERENCE.md) | [Agent guide](docs/AGENTS.md) | [Owner rules](docs/OWNER_RULES.md) | [Deploy (LXC)](docs/DEPLOY_LXC.md) | [Changelog](CHANGELOG.md)

Built with Claude Code and Gemini.
