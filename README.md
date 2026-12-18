<p align="center">
  <img src="docs/art/banner.jpg" alt="STRATUM ZERO — co-op split-reality extraction horror" width="100%">
</p>

<p align="center">
  <b>The mine remembers what you take. Your eyes lie. Your squad is the only truth you have.</b>
</p>

<p align="center">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="Three.js" src="https://img.shields.io/badge/Three.js-PS1%20renderer-000000?style=flat-square&logo=threedotjs&logoColor=white">
  <img alt="Node" src="https://img.shields.io/badge/Node-22%2B-5fa04e?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Players" src="https://img.shields.io/badge/co--op-1%E2%80%934%20players-c1352a?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/browser-desktop%20%2B%20mobile-d9a441?style=flat-square">
  <img alt="Server authority" src="https://img.shields.io/badge/hallucinations-zero%20leak-8fb7c9?style=flat-square">
</p>

---

**STRATUM ZERO** is a first-person, browser-based, 1-4 player co-op **extraction horror roguelike**. You descend through a
procedurally generated, collapsing mine, haul out whatever you can carry, and try to bank it before the structure gives out and
**the Foreman** comes looking.

The twist: **reality is per-player.** The server deliberately shows each miner a *slightly different mine*. A shadow only you can see. A loot crate
that is not there. A teammate whose head sits at the wrong angle. Everything is rendered like an outsider-art charcoal and ballpoint sketch dragged
through a PS1 dither filter, and the only way to find out what is real is to ask the person next to you: *"Do you see that tall thing by the track?"*

<p align="center">
  <img src="docs/art/biome-timber.jpg" alt="Timber Shafts: dark tunnel, chalk spiral on the wall" width="49%">
  <img src="docs/art/ingame-shadow.jpg" alt="A Shadow Person stands in the Freight Elevator cage" width="49%">
</p>
<p align="center"><sub>Real in-game captures from the dev build. Nothing is mocked up.</sub></p>

## How it plays

```text
 SURFACE HUB  ──►  FLOOR 1  ──►  FLOOR 2  ═══ FREIGHT ELEVATOR ═══►  FLOOR 3  ──►  FLOOR 4  ═══ FREIGHT ELEVATOR ═══►  …
 (creator, shop)   find the     loot, survive   ├─ BANK     send loot up, safe even if the squad wipes
                   descent      the dark        ├─ PUSH     keep everything, descend, better multiplier
                   lift                         └─ EXTRACT  end the run and go home with what you hold
```

**The hybrid extraction loop.** Odd floors are a sprint to the descent lift. **Even floors have a powered Freight Elevator**, the run's checkpoint. Power it, then choose:
**Bank** (send carried loot up at the floor multiplier), **Push** (keep everything and go deeper for a bigger multiplier, `x1.2` at floor 2, `x1.4` at floor 4...), or **Extract** (end the run with
banked + carried loot). Greed is the game: *unbanked loot dies with you.*

<p align="center">
  <img src="docs/art/freight-elevator-panel.jpg" alt="Freight Elevator panel with Bank, Push Deeper and Extract options" width="75%">
</p>

- **The collapse meter and the Foreman.** Every floor has a *Structural Integrity* meter (about 9 minutes on floor 1, shrinking toward a 7 minute floor with depth). When it
  hits zero the vents hiss, the tremors start, and **The Foreman**, a giant miner dragging a screaming chain with an amber searchlight for a face, begins to walk toward you. He cannot be killed. **Run for the lift.**
- **Split-reality co-op.** *Shared* threats (Static Husk, Mimic, Grinner, Crawler, Foreman) are real and hurt everyone. *Private* hallucinations (Shadow Person, Wall Watcher, Tunnel Whisperer, fake loot crates, phantom footsteps, lying HUD numbers) exist only in **one player's** stream. Talk. Compare. Trust, carefully.
- **Lucidity.** A second health bar for your mind (`0-100`). Darkness, staring at things that should not be there, and firing loud guns drain it; flare light and the elevator restore it; Rx Pills are the emergency button.

  | Band | State | What the mine does to you |
  | :-- | :-- | :-- |
  | `70-100` | **Clear** | Shared threats dominate. Rare whispers at the edge of hearing. |
  | `30-69` | **Fractured** | A couple of private entities, fake footsteps, vignette and film grain creep in. |
  | `0-29` | **Psychosis** | Up to four private entities, breathing walls, fake loot crates, HUD that lies, teammates who look *wrong*. |

- **Reality check and contagion.** Hold **Reality Check** on something suspicious. If a teammate with a **clear mind (Lucidity ≥ 50%)** checks the same spot within a few seconds, the hallucination
  **shatters** in a puff of chalk dust and gives Lucidity back. If the verifier is *also* shaken (below 50%), it **spreads** into their view as well. Manage your own head before you check your friends.
- **Down, revive, death crates.** Go down and you have `45 s` to bleed out. A teammate with a **Med Kit** can stabilize you. Die, and your **unbanked pack drops as a physical crate** your squad can haul to the next elevator. If everyone dies, only **banked** loot makes it home.

<p align="center">
  <img src="docs/art/hud-low-lucidity.jpg" alt="HUD at 22 Lucidity: chromatic aberration, grain, red eye icon" width="49%">
  <img src="docs/art/biome-scribble.jpg" alt="Scribble Core biome with chalk marks on the walls" width="49%">
</p>
<p align="center"><sub>Left: the HUD at <b>22 Lucidity</b>. Static, fringing, a bleeding eye. Right: the Scribble Core.</sub></p>

## Features

### Server-authoritative, zero-leak split reality
The 20 Hz Node server owns **all** truth: positions, damage, Lucidity, loot, banking. Every snapshot is built **per client** by a visibility filter. A `private` hallucination's ID, position and audio cue are only ever
serialized to its owner, so there is nothing for a teammate to find in DevTools. This is enforced by an automated leak test (`npm run test:leak`) that inspects every packet sent to the *other* players.

### The bestiary: eight things that want you out of the mine

| | Creature | Reality | Counterplay |
| :-: | :-- | :-- | :-- |
| <img src="docs/art/card-shadow_tall.png" width="170" alt="Shadow Person"> | **Shadow Person** (`shadow_tall`) | Private (or shared) | 2.6 m faceless ink silhouette, pinprick eyes. **Don't stare, cut the headlamp.** Eye contact builds anger, then it lunges. |
| <img src="docs/art/card-eye_cluster.png" width="170" alt="Wall Watcher"> | **Wall Watcher** (`eye_cluster`) | Private | A mass of frantic ballpoint eyes scratched into the wall. Drains Lucidity in its cone, cannot move. **Break line of sight.** Dissolves on a Reality Check. |
| <img src="docs/art/card-static_husk.png" width="170" alt="Static Husk"> | **Static Husk** (`static_husk`) | Shared | Skeleton wrapped in scribbled barbed wire. Slow, hits hard. **Flares stagger it**; pickaxe and rivet gun hurt it. |
| <img src="docs/art/card-mimic.png" width="170" alt="The Mimic"> | **The Mimic** (`mimic`) | Shared, disguised | Wears a **real teammate's** character with a wrong neck angle and a jerky walk. **Verify or strike**: a hit breaks the disguise into a spindly ink spider. |
| <img src="docs/art/card-whisperer.png" width="170" alt="Tunnel Whisperer"> | **Tunnel Whisperer** (`whisperer`) | Private | Only chalk tally marks scrawling across nearby walls, plus a whisper in one ear. **Keep moving.** Stand still and it locks on. |
| <img src="docs/art/card-grinning_man.png" width="170" alt="The Grinner"> | **The Grinner** (`grinning_man`) | Shared | A chalk-white grin in a tattered trench. Stalks the isolated; **flees from group light and flares.** |
| <img src="docs/art/card-spiral_hound.png" width="170" alt="Spiral Crawler"> | **Spiral Crawler** (`spiral_hound`) | Shared | Knotted wire mass, fast, noise-sensitive. Drawn to gunshots and sprinting. **Crouch-walk and it slips past.** |
| <img src="docs/art/card-foreman.png" width="170" alt="The Foreman"> | **The Foreman** (`foreman`) | Shared, timer | Unkillable. Spawns when the collapse meter hits `0%`. **Sprint to the lift.** |

<sub>Sprites are the game's own procedural canvas art (`client/src/world/entityVisuals.ts`), rendered headlessly to PNG with <code>tools/art/</code>.</sub>

### Tools, weapons and utility
Pickaxe and shovel (melee, quiet), Flare Gun, Rivet Gun, and the loud **Rusty Revolver** (huge damage, huge aggro, a Lucidity spike on every shot). Utility: **Road Flares** (an 8 m reality-locking light zone), **Rx Pills**, the **Pocket Watch** (exposes fake crates: real glints freeze, fakes jitter), and **Med Kits**.
Every weapon has a **noise radius**: guns call real threats, and the Crawler hears everything.

### Loot and meta-progression
Scrap Copper, Quartz Cluster, Survey Compass, Redacted Mine Log, and the **Obsidian Eye Relic**, worth the most and quietly draining your Lucidity while you carry it. Bank it and spend it in the Surface Hub on persistent upgrades:
**Headlamp** (4 levels), **Backpack** (6 → 8 → 10 slots), **Starting Grounding Kit**, **Reinforced Boots** (quieter sprint), and **Cosmetics** (helmets, coats, charms).

<p align="center">
  <img src="docs/art/hub.jpg" alt="Surface Hub with miner avatar and descend panel" width="49%">
  <img src="docs/art/hub-shop.jpg" alt="Shop tab with upgrade stash" width="49%">
</p>

### 3D character creator
Build a miner from modular low-poly parts: **build, head, hair, skin tone, helmet, lamp tint, outerwear and coat colour, gloves, charm and a trait**. Your squad sees your exact outfit (and so does the Mimic).
Cosmetics are unlocked in the shop.

<p align="center"><img src="docs/art/character-creator.jpg" alt="Character creator" width="75%"></p>

### Four biomes, deterministic procedural mines
| Floors | Biome | Vibe |
| :-: | :-- | :-- |
| 1-2 | **Timber Shafts** | Rotten oak beams, dry dust, rusted track. |
| 3-4 | **Seepage Levels** | Flooded tunnels, drips, copper veins, **puddle reflections**. |
| 5-6 | **Sub-Basalt Bore** | Concrete bunkers, dying fluorescents, chalk graffiti. |
| 7+ | **The Scribble Core** | Coal seams crawling with animated graphite hatching. |

Floors come from a **seeded, modular grid generator with a BFS connectivity check**. The same seed produces the same mine on the server and in every client. No `Math.random()` anywhere in map generation.

<p align="center">
  <img src="docs/art/biome-timber.jpg" alt="Timber Shafts" width="49%">
  <img src="docs/art/biome-seepage.jpg" alt="Seepage Levels" width="49%">
  <img src="docs/art/biome-basalt.jpg" alt="Sub-Basalt Bore" width="49%">
  <img src="docs/art/biome-scribble.jpg" alt="The Scribble Core" width="49%">
</p>
<p align="center"><sub>Timber Shafts, Seepage Levels, Sub-Basalt Bore, The Scribble Core.</sub></p>

### A PS1-style renderer that respects your phone
The scene renders to a **low-resolution target** and upscales with nearest-neighbour filtering through **one** full-screen blit pass: **Bayer dithering**, grit, chromatic aberration, vignette and grain that all scale with your Lucidity.
No SSAO, no bloom, no multi-pass post stack. A hard performance rule, so it holds up on mobile GPUs. Audio is procedural Web Audio: mine drones, HRTF-panned whispers behind *one* player's ear.

### Mobile-first controls
Desktop gets pointer-lock mouse and keyboard. Phones get a **floating thumbstick** (push to the rim to sprint), a look-drag zone, and a compact set of big buttons: swing, reality check, crouch, interact when needed. UI is tested at `390x844` portrait and `844x390` landscape.

<p align="center">
  <img src="docs/art/mobile-portrait-hud.jpg" alt="Mobile portrait HUD" height="420">
  &nbsp;
  <img src="docs/art/mobile-portrait-hub.jpg" alt="Mobile portrait hub" height="420">
  &nbsp;
  <img src="docs/art/mobile-landscape-hud.jpg" alt="Mobile landscape HUD" height="420">
</p>

### Accounts and saved progress
Sign in with a **username and password**, or just an **account key**, and your stash, upgrades, character and resume point follow you across devices. Close the tab mid-descent and pick the run back up.
*(Landing on `main` soon; currently developed on its own branch.)* Until then, progress is stored locally in the browser.

## Controls

| Action | Desktop | Touch |
| :-- | :-- | :-- |
| Move / Sprint | `W A S D` + `Shift` | Left stick (push to the rim to sprint) |
| Look | Mouse (click to lock pointer) | Drag the right side of the screen |
| Primary: swing / fire | `Left mouse` | Big button |
| **Reality Check** (hold) | `Right mouse` | Eye button |
| Interact / loot / revive | `E` | Hand button (appears when needed) |
| Headlamp | `F` | Bulb button |
| Crouch (stealth) | `C` / `Ctrl` | Crouch button |
| Hotbar | `1`-`4` / scroll | Tap slot (tap again to use) |
| Use item (flare, pills, kit) | `Q` | Tap the selected slot |
| Ping a location | `V` | n/a |
| Elevator: Bank / Push / Extract | `B` / `N` / `X` | Tap buttons |

## Tech stack

- **Language:** TypeScript across the whole monorepo (`npm` workspaces: `shared`, `server`, `client`)
- **Client:** [Vite](https://vitejs.dev) + [Three.js](https://threejs.org), custom low-res dither pipeline, Web Audio API, DOM/CSS pixel-font HUD
- **Server:** Node.js 22+, [`ws`](https://github.com/websockets/ws), a 20 Hz authoritative tick, A* grid pathfinding per enemy archetype
- **Shared:** deterministic level generator, seeded `mulberry32` RNG, movement model, item/enemy tables and the typed WebSocket protocol, with no DOM or Node dependencies

## Architecture

```mermaid
flowchart LR
  subgraph shared["shared/ (pure TS, no DOM/Node)"]
    proto["protocol.ts<br/>packet schemas"]
    gen["levelGen.ts + rng.ts<br/>deterministic floors"]
    tables["constants.ts / items.ts<br/>enemy, weapon, loot tables"]
    move["movement.ts<br/>shared movement model"]
  end

  subgraph server["server/ (authoritative, 20 Hz)"]
    room["GameRoom<br/>lobby, tick loop, floors, elevator"]
    ai["enemyAI + pathing<br/>perception"]
    luc["lucidity<br/>drain, contagion, UI lies"]
    split["splitReality<br/>per-client visibility filter"]
    loot["loot + combat<br/>banking, extraction"]
  end

  subgraph client["client/ (browser)"]
    net["wsClient<br/>interpolation + prediction"]
    render["renderer<br/>low-res RT + Bayer blit"]
    world["meshBuilder / entityVisuals / characterMesh<br/>procedural world + sketch billboards"]
    ui["HUD / creator / hub"]
  end

  gen --> room
  gen --> world
  proto --- net
  proto --- room
  tables --> room
  move --> room
  move --> net
  room --> ai --> room
  room --> luc --> split
  room --> loot --> split
  split == "tailored snapshot per socket<br/>(private entities only to ownerId)" ==> net
  net --> world --> render
  net --> ui
  net -. "input, actions, elevator choice" .-> room
```

The key line is the thick arrow: the **visibility filter** is the only path from simulation to socket. Shared entities go to everyone; `private` ones go to exactly one `ownerId`; contagion
copies them into a second player's private stream only when the verifier's Lucidity is under 50%.

## Quick start

```bash
git clone https://github.com/6unsatiable/stratum-zero.git
cd stratum-zero
npm ci
npm run dev          # server on :8080 + Vite client on :5173 (proxies /ws)
```

Open <http://localhost:5173>. Press **Solo Descent**, or **Create Room**, share the code or link, and have a friend join from another tab or from their phone.

Other scripts:

```bash
npm run typecheck    # all workspaces
npm run build        # tsc + vite build
npm test             # server bot test
npm run test:leak    # proves private hallucinations never reach other sockets
```

A visual sandbox lives at `client/sandbox.html` (floors, entities, lucidity and avatars via URL params such as `?floor=3&demo=1&luc=30`).

## Deployment

The game is a **Node WebSocket server** plus a **static Vite build**. The documented path is a single unprivileged Debian LXC with nginx for the static client and `/ws`, a `systemd` unit for the server,
Zoraxy as the public reverse proxy, and Cloudflare in front. The full runbook is in **[`docs/DEPLOY_LXC.md`](docs/DEPLOY_LXC.md)**. It includes a pull-based auto-update timer
(`deploy/auto-update.sh`) that builds, restarts, health-checks `/health`, and rolls back on failure. Set `ALLOWED_ORIGIN` to lock the WebSocket origin and `PORT` to move the server.
`docker-compose up --build` runs the server and an nginx-served client (see `docker-compose.yml`; the nginx config proxies `/ws` and `/health`).

## Repo layout

```text
stratum-zero/
├── shared/    deterministic level gen, RNG, movement, item/enemy tables, protocol types
├── server/    authoritative simulation: rooms/, systems/ (splitReality, lucidity, enemyAI, loot, combat), tests
├── client/    Vite + Three.js client: engine/ (renderer, input, audio), world/ (meshes, sketch sprites),
│              game/ (hub scene, meta), ui/ (HUD, creator, lobby), net/, sandbox.html
├── deploy/    pull-based auto-update scripts
├── tools/art/ README art pipeline (Playwright renders enemy sprites + real screenshots)
└── docs/      HANDOFF.md (design bible), AGENTS.md (engineering rules), DEPLOY_LXC.md, art/
```

## Roadmap

- [x] Authoritative server, deterministic floors, low-res dithered renderer
- [x] Split reality: visibility filter, Lucidity, reality check, contagion, all eight creatures
- [x] Hybrid extraction loop: Freight Elevator, collapse meter, the Foreman, revive and death crates
- [x] Character creator, Surface Hub, shop and meta-upgrades, mobile controls
- [ ] Accounts and cloud-saved progress with resume (in progress on its own branch)
- [x] `docker-compose.yml` and production hardening, plus mobile performance audit
- [ ] More strata beyond the Scribble Core, more cosmetics, more things in the dark

## Regenerating the art

```bash
npm run dev                                   # (with STRATUM_TEST=1 for the HUD shots)
node tools/art/render-enemies.mjs             # transparent enemy sprites -> docs/art/enemy-*.png
node tools/art/render-cards.mjs               # banner + bestiary cards
node tools/art/shots.mjs && node tools/art/game-shots.mjs
python3 tools/art/compress.py                 # JPEG-compress screenshots (keeps docs/art under 6 MB)
```
Needs `playwright` (with Chromium) resolvable from Node.

---

<p align="center"><sub><i>Seven minutes of rock above your head. Something wrong in the dark beside you.</i></sub></p>
