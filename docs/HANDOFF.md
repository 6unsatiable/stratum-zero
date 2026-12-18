# `STRATUM ZERO` — Full Game Design & Engineering Handoff

> **Working Title:** `STRATUM ZERO`  
> **Genre:** First-Person Co-op Split-Reality Extraction Roguelike (Horror)  
> **Targets:** Browser (Desktop + Mobile iOS/Android), 1–4 players  
> **Intended Use:** Drop directly into your GitHub repo as `docs/HANDOFF.md` for execution via Claude, Kilo CLI, or OpenHands.

---

## 1. Design Pillars & Tone

* **Unreliable Perception, Fair Rules:** Every hallucination looks surreal and disturbing, yet follows readable, learnable counterplay rules. Players feel paranoid because reality shifts—not because combat feels buggy or unfair.
* **Grounded Horror Aesthetic:** Draw visual inspiration from outsider charcoal/ink/ballpoint sketches, PS1-era compression, and industrial claustrophobia rather than cheap jumpscares. Keep the focus on sensory doubt, reality-testing, and teammate trust.
* **Co-op Friction Creates Stories:** Because the server deliberately isolates certain entities, sounds, and UI lies per client, communication (*"Do you see that tall thing by the track?"*) becomes a core survival mechanic.
* **Mobile-First Ergonomics:** Desktop gets full mouse-and-keyboard responsiveness; mobile gets a compact, low-button layout with forgiving melee/ping arcs so runs stay playable on a phone screen.

---

## 2. Core Roguelike Loop (Hybrid Extraction)

```text
[SURFACE HUB] (Solo/Squad Lobby: Character Creator, Loadout, Meta-Upgrades, Stash)
       │
       ▼  Descend (Seeded Run)
[FLOOR N: MINE STRATUM] ── Explore tunnels, loot ore/relics, survive Split Reality
       │
       ├── Odd Floors (1, 3, 5...): Reach Descend Lift ──► Floor N+1
       │
       └── Even Floors (2, 4, 6...): POWERED FREIGHT ELEVATOR (Checkpoint)
             ├── [BANK]      Send loot crate up safely (kept even if squad wipes later)
             ├── [PUSH]      Keep gear + unbanked buffs, descend for higher loot multiplier
             └── [EXTRACT]   End run safely, return to Surface Hub with banked + carried loot
```

* **Floor Timer / Pressure:** Each floor has a **Structural Collapse Meter** (default `~7–9 min`, scaled by depth). Once depleted, vents hiss, tremor shake increases, dust blinds vision, and a relentless shared entity (*The Foreman*) stalks toward players.
* **Death & Revive:** Downed players enter a `45s` bleed-out/dissociation state and can be stabilized with a **Med Kit** or **Grounding Kit**. Dead players drop their **unbanked backpack** as a physical crate; teammates can carry its contents to the next Freight Elevator. If the squad wipes, only **banked** loot returns to the Surface Hub.
* **Biomes / Strata Progression:**
  * *Floors 1–2 — Timber Shafts:* Rotten oak beams, dry dust, rusted minecart tracks.
  * *Floors 3–4 — Seepage Levels:* Ankle-deep flooded tunnels (shows player reflections!), dripping acoustics, exposed copper veins.
  * *Floors 5–6 — Sub-Basalt Bore:* Concrete bunkers, flickering fluorescent tubes, rusted breakers, chalk graffiti.
  * *Floors 7+ — The Scribble Core:* Geometry subtly warps with Lucidity loss; walls blend coal seam textures with animated graphite hatch marks.

---

## 3. Repository Structure & Tech Stack

**Monorepo Layout (TypeScript across all packages):**

```text
stratum-zero/
├── shared/                      # Zero DOM/Node deps; shared types & deterministic logic
│   ├── protocol.ts              # Client/Server WebSocket packet schemas
│   ├── constants.ts             # Tile sizes, tick rate, weapon/enemy/item tables
│   ├── rng.ts                   # Seeded mulberry32 PRNG + floor hash helpers
│   ├── levelGen.ts              # Modular grid generator + BFS connectivity check
│   └── types.ts                 # CharacterConfig, EntityState, InventoryItem
├── server/                      # Authoritative Node.js or Bun simulation server
│   ├── index.ts                 # HTTP /health + WebSocket upgrade server (ws)
│   ├── rooms/GameRoom.ts        # Lobby state, 20 Hz tick loop, floor transitions
│   ├── systems/
│   │   ├── splitReality.ts      # Per-client visibility filter & hallucination injector
│   │   ├── lucidity.ts          # Drain formulas, contagion checks, UI lie generator
│   │   ├── enemyAI.ts           # A* grid pathfinding + state machines per archetype
│   │   ├── physics.ts           # @dimforge/rapier3d-compat headless raycasts/colliders
│   │   └── loot.ts              # Floor loot tables, elevator banking, extraction
│   └── Dockerfile
├── client/                      # Vite + Three.js + Rapier3D browser client
│   ├── index.html
│   ├── src/
│   │   ├── engine/
│   │   │   ├── renderer.ts      # Low-res internal RT, NearestFilter upscale, PS1 shaders
│   │   │   ├── audio.ts         # Web Audio API 3D PannerNode + procedural mine drones
│   │   │   ├── input.ts         # Unified Desktop (PointerLock) + Mobile (Touch/Thumbstick)
│   │   │   └── physics.ts       # Local client collision prediction (Rapier3D)
│   │   ├── world/
│   │   │   ├── meshBuilder.ts   # Procedural modular tunnel tiles + puddle mirror planes
│   │   │   ├── characterMesh.ts # Low-poly modular avatar + FPS viewmodel sleeves/charm
│   │   │   └── entityVisuals.ts # 2.5D charcoal billboards + jagged static wireframes
│   │   ├── ui/                  # Lightweight DOM/CSS overlay (crisp pixel font over 3D RT)
│   │   │   ├── hud.ts           # Minimal diegetic HUD (supports server-injected lies)
│   │   │   ├── creator.ts       # Character creator preview + trait picker
│   │   │   └── lobby.ts         # Surface Hub, shop, meta-upgrades, room codes
│   │   └── net/wsClient.ts      # Reconnect logic, 100ms interpolation buffer, keepalive
│   └── Dockerfile
├── docker-compose.yml           # Local + prod behind Zoraxy reverse proxy
└── docs/
    ├── HANDOFF.md               # This file
    └── AGENTS.md                # Non-negotiable coding agent constraints
```

**Core Libraries:**
* **3D:** `three` (no heavy post-processing suites; use a single custom `ShaderMaterial` blit pass for pixelation + Bayer dithering to preserve mobile GPU frame budgets).
* **Physics:** `@dimforge/rapier3d-compat` (reused on client and server for identical capsules, walls, and line-of-sight raycasts).
* **Backend:** `ws` on Node.js 22+ or Bun (`20 Hz` authoritative tick rate, `50 ms` per tick).
* **Audio:** Native **Web Audio API** (`PannerNode` HRTF panning for whispers behind a single player's ear).

---

## 4. Split-Reality Multiplayer & WebSocket Protocol

**Core Security & Design Rule:** The server **never** broadcasts a `private` hallucination entity ID, position, or audio cue to any player other than its `ownerId`. Clients cannot peek at teammates' delusions via DevTools.

### Visibility Scopes
| Scope | Sent To | Examples | Damage / Interaction |
| :--- | :--- | :--- | :--- |
| `shared` | All players in room | *Static Husk*, *Mimic*, real loot crates, elevator | Physically damages players, takes weapon hits |
| `private` | Single `ownerId` only | *Shadow People*, *Eye-Cluster*, fake crates, fake footsteps | Drains Lucidity, deals phantom stun/panic damage, dissolves on **Reality Check** |
| `contagious` | Starts `private`; upgrades to dual-`private` if verifier Lucidity is under `50%` | *The Whisperer* mark, spreading *Eye-Cluster* | Forces players to manage Lucidity *before* checking each other |

### Core Packet Schema (`shared/protocol.ts`)

```ts
export type RealityScope = "shared" | "private";

// Client -> Server
export type ClientMsg =
  | { t: "join"; roomCode: string; name: string; character: CharacterConfig }
  | { t: "input"; seq: number; dt: number; move: [number, number]; yaw: number; pitch: number; headlamp: boolean; crouch: boolean; sprint: boolean }
  | { t: "action"; kind: "primary" | "secondary" | "interact" | "ping" | "reality_check"; slot: number; dir: [number, number, number]; targetId?: string }
  | { t: "elevator"; choice: "bank" | "push" | "extract" }
  | { t: "ping_keepalive"; ts: number };

// Server -> Client (tailored per socket every 50 ms)
export type ServerMsg =
  | { t: "floor_init"; floor: number; seed: number; biome: string; gridW: number; gridH: number; spawn: [number, number, number] }
  | {
      t: "snapshot";
      tick: number;
      ackSeq: number;
      self: { hp: number; stamina: number; lucidity: number; pos: [number, number, number]; inv: InventorySlot[] };
      hudOverride?: { fakeAmmo?: number; fakeTeammateHp?: Record<string, number>; breathingWallIntensity?: number };
      players: Array<{ id: string; pos: [number, number, number]; yaw: number; pitch: number; headlamp: boolean; state: "alive" | "down" | "dead"; distortion?: number }>;
      entities: Array<{ id: string; archetype: EnemyId; scope: RealityScope; pos: [number, number, number]; yaw: number; anim: string; frame: number }>;
      items: Array<{ id: string; itemId: string; pos: [number, number, number]; fake?: boolean }>;
    }
  | { t: "hallucination_audio"; soundId: string; offset: [number, number, number]; pitch: number; durationMs: number }
  | { t: "reality_result"; targetPos: [number, number, number]; outcome: "real" | "dissolved" | "spread" }
  | { t: "pong_keepalive"; ts: number };
```

### Key Split-Reality Mechanics
* **Teammate Distortion (`distortion` field `0–1`):** At low Lucidity, the server sends a non-zero `distortion` float for a real teammate—causing only that viewer to see the teammate's head slightly tilted, eyes widened, or headlamp flickering cold green.
* **Reality Check (`RMB` or Touch Focus Button):** Fires a `12m` raycast ping. If aimed at a `private` hallucination:
  * If **a teammate** checks the same tile within `4s` and has Lucidity **≥ 50%**, the hallucination shatters with a chalk-dust pop and restores `+8` Lucidity to the affected player.
  * If the verifying teammate has Lucidity **under 50%**, the entity triggers `"spread"`—spawning a copy in the verifier's own private stream as well.
* **False Loot Crates (`fake: true`):** Only sent privately. Opening one triggers a sharp static shriek, `-12` Lucidity, and vanishes into graphite dust. Using the **Pocket Watch / Totem** before opening freezes real items' physics glint while fake ones jitter.

---

## 5. Lucidity System & Formulas

Range: `0` (total psychosis) to `100` (clear).

| Band | State | Effects |
| :--- | :--- | :--- |
| `70–100` | **Clear** | Shared threats dominate; rare peripheral whispers only. |
| `30–69` | **Fractured** | Up to `2` active private entities; occasional fake footsteps (`1` every `~25–40s`); minor vignette & film grain. |
| `0–29` | **Psychosis** | Up to `4` active private entities; wall UV breathing shader; fake loot crates; occasional `hudOverride` lies (e.g., showing `1` bullet fewer than real, or fake low HP on a healthy teammate); teammate `distortion` triggers. |

**Drain & Recovery (tuned server-side in `lucidity.ts`):**
* **Darkness (headlamp off, not near flare/elevator):** `-0.6/s` solo, `-0.25/s` within `6m` of a teammate.
* **Direct eye contact with hallucination (`angle under 25°` + LOS):** `-4.0` to `-9.0/s` depending on archetype.
* **Firing loud weapon (revolver/rivet gun):** `-3.5` instant spike (plus draws real threats within `~28m`).
* **Standing in a Road Flare zone or Freight Elevator:** `+2.5/s` calm recovery (capped at `75` without meds).
* **Prescription Meds (Item):** `+35` over `10s`, brief slight blur (`2.5s`) and muffled audio.

---

## 6. Enemy Bestiary (Outsider Sketch & Ink Art Pipeline)

All hallucination visuals use **hand-drawn aesthetic rules**: transparent-background PNG/WebP sprite sheets rendered as camera-facing `2.5D` billboards with charcoal hatching, stark white highlights, jagged edge jitter (`4–8 FPS` stepped animation for eerie stop-motion feel), or low-poly wireframes overlaid with scribbled alpha textures.

| ID | Name | Reality | Visual (Sketch Motif) | Counterplay / Behavior | Stats (Approx. F1) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `shadow_tall` | **Shadow Person** | Private or Shared | 2.6m faceless ink silhouette, elongated fingers, pinprick white eyes. | **Don't stare + cut headlamp.** Looking directly builds anger over `2.5s` then lunges (`-20 HP` or `-18 Lucidity`). Walks past calmly if lights off. | HP `60` (if shared) / Spd `1.8→5.2 m/s` |
| `eye_cluster` | **Wall Watcher** | Private | Mass of 12+ frantic ballpoint eyes scratched straight onto tunnel wall decal. | **Break LOS or Grounding Totem.** Rapidly drains `-7 Lucidity/s` while inside `10m` vision cone. Cannot move. | Immobile / Dissolves on Reality Check |
| `static_husk` | **Static Husk** | Shared | Tall skeletal figure wrapped in scribbled barbed wire and jittering vertex spikes. | **Combat.** Slow stalker; flares briefly stagger it (`3s`). Vulnerable to pickaxe heavy swing and rivet/flare shots. | HP `90` / Dmg `22` / Spd `2.6 m/s` |
| `mimic` | **Doppelganger** | Shared (disguised) | Copies a real teammate's `CharacterConfig` JSON with jerky `6 FPS` animation and subtle wrong neck angle. | **Verify or strike.** Speaks garbled reverse-reverb audio cues; hitting with flare/pickaxe breaks disguise into a spindly ink spider. | HP `75` / Dmg `28` / Spd `4.0 m/s` |
| `whisperer` | **Tunnel Whisperer** | Private | Invisible except chalk scratch decals appearing rapidly on nearby walls + directional ear whisper. | **Keep moving.** Standing still for `4s` inside its radius locks on and spawns a brief ambush strike. | Non-targetable / Expires after `18s` chase |
| `grinning_man` | **The Grinner** | Shared | Oversized grinning face drawn in white chalk floating at waist height inside a tattered trench silhouette. | **Flare or group light.** Flees from 2+ simultaneous headlamps or a burning flare; stalks isolated players. | HP `110` / Dmg `30` / Spd `3.4 m/s` |
| `spiral_hound` | **Spiral Crawler** | Shared | Four-legged knotted wire mass that climbs ceilings and skitters down walls. | **Noise sensitive.** Drawn straight to gunshots/running; crouch-walk slips past it silently. | HP `45` / Dmg `14` (bleed) / Spd `5.4 m/s` |
| `foreman` | **The Foreman** | Shared (Timer) | Giant distorted miner dragging a screaming chain; bright amber searchlight face. | **Cannot be killed.** Spawns only when floor collapse meter hits `0%`; sprint straight to the lift. | Unkillable / Dmg `45` / Spd `3.1 m/s` |

---

## 7. Items, Weapons, Loot & Meta-Progression

### Inventory
* `4` active hotbar slots + `6` backpack loot slots (expandable via Hub upgrades).

### Tools & Weapons
| Item ID | Category | Damage / Effect | Noise Radius | Notes / Utility |
| :--- | :--- | :--- | :--- | :--- |
| `pickaxe` | Melee Tool | `28` dmg / `45` charged | `6 m` | Opens barricaded rooms & cracks rich ore veins. |
| `shovel` | Melee Tool | `20` dmg + high knockback | `5 m` | Fast arc; great for shoving *Static Husk* back in tight tunnels. |
| `flare_gun` | Ranged (Quiet-ish) | `15` dmg + burn + light zone | `16 m` | Breaks *Mimic* disguise & creates `8s` safe light cone on impact. |
| `rivet_gun` | Ranged (Makeshift) | `38` dmg (short-mid range) | `24 m` | High stagger; consumes salvage rivets; spikes Lucidity `-2.5`. |
| `rusty_revolver` | Ranged (Loud) | `65` dmg (crit `110`) | `38 m` | Huge aggro pull + `-3.5` Lucidity spike; scarce `.38` rounds. |
| `road_flare` | Grounding / Utility | Drops `20s` light zone (`8m`) | `4 m` | Reality-locks zone for entire squad (`+2.5 Lucidity/s`). |
| `rx_pills` | Grounding | `+35 Lucidity` over `10s` | `0 m` | Brief `2.5s` blur; stops hallucination spiral. |
| `pocket_watch` | Grounding Tool | Hold `1.5s` to check object | `0 m` | Exposes fake loot crates (`jitter`) & slows Whisperer lock-on. |
| `med_kit` | Healing | `+55 HP` or revives teammate | `3 m` | `3.0s` channel time. |

### Loot Tiers & Surface Hub Meta-Progression
* **Loot Examples:** Scrap Copper (`$25`), Quartz Cluster (`$60`), Vintage Survey Compass (`$140`), Redacted Mine Log (`$220`), Obsidian Eye Relic (`$450`, emits slight `-0.3 Lucidity/s` while carried!).
* **Persistent Upgrades (Purchased with banked `$` in Hub):**
  * *Headlamp Battery/Range* (Lv. 1–4)
  * *Backpack Capacity* (`6` → `8` → `10` slots)
  * *Starting Grounding Kit* (spawn with pills or extra flare)
  * *Reinforced Boots* (quiet sprint multiplier)
  * *Cosmetic Unlockables* (helmets, coats, charms)

---

## 8. 3D Modular Character Creator

Low-poly modular parts keep draw calls low and network sync tiny (under `180 bytes` JSON per player on join).

```ts
export interface CharacterConfig {
  bodyBuild: 0 | 1 | 2;           // Lean, Standard, Broad
  headStyle: 0 | 1 | 2 | 3;       // Angular low-poly head variants
  hairStyle: 0 | 1 | 2 | 3 | 4;   // Bald, Buzz, Shaggy, Ponytail, Beanie-tuck
  skinTone: string;               // Hex palette index
  helmet: 0 | 1 | 2 | 3;          // Vintage tin, Modern hard hat, Cloth cap, Gas-mask hood
  lampTint: "#fff2cc" | "#d8f0ff" | "#ffd6a5";
  outerwear: 0 | 1 | 2 | 3;       // Coveralls, Flannel, Trench coat, Heavy canvas vest
  coatColor: string;
  gloveStyle: 0 | 1 | 2;          // Visible in First-Person viewmodel!
  charm: 0 | 1 | 2 | 3;           // Dangles on wrist/tool (Coin, Rabbit foot, Brass cross, Key)
  trait: "hypervigilant" | "skeptic" | "hauler" | "quiet_step";
}
```

* **Starting Quirks (`trait`):**
  * `hypervigilant`: `+25%` headlamp cone & auto-pings nearby real crates, `+15%` Lucidity drain.
  * `skeptic`: Private hallucinations take `50%` longer to form, revives teammates `20%` slower.
  * `hauler`: `+2` backpack slots, `-8%` sprint speed.
  * `quiet_step`: `-35%` footstep noise radius, `-10` max HP.
* **First-Person Visibility:** Players constantly see their own chosen `gloveStyle`, `outerwear` cuffs, and dangling `charm` physics spring—plus full reflections in flooded **Seepage Level** puddles and the **Freight Elevator** scratched mirror.

---

## 9. Rendering Pipeline (Slightly Pixelated 3D + Mobile Budgets)

Target: crisp `60 FPS` on mid-range desktop and playable `30–60 FPS` on modern phones.

* **Low-Res Internal RenderTarget:** Render main 3D scene to an offscreen `WebGLRenderTarget` sized around `~480×270` (or `~0.42×` viewport scale, capped at `640px` wide) with `minFilter = magFilter = THREE.NearestFilter`. Blit to full-screen quad via custom shader.
* **PS1 / Gritty Shader Details (keep lightweight):**
  * **Vertex Jitter (optional toggle):** Snap vertex clip positions gently (`floor(pos.xy * 120.0) / 120.0`) inside custom `onBeforeCompile` material hooks.
  * **4×4 Bayer Ordered Dithering:** Applied in the fullscreen blit pass + subtle chromatic aberration & vignette scaled by `(100 - lucidity) / 100`.
  * **No Heavy Dynamic Shadow Maps:** Use **1 headlamp SpotLight** (with soft cookie texture for dirty glass look, shadow map disabled on mobile or `512×512` on desktop) + **Exponential Fog (`FogExp2`, density `0.075–0.11`)** to hide chunk pop-in and create oppressive darkness.
* **DOM HUD Overlay:** Render crisp pixel-style UI text *above* the upscaled WebGL canvas so inventory icons, pings, and subtitles stay readable on small mobile screens.
* **Textures:** `128×128` nearest-neighbor seamless tiles (coal rock, splintered timber, wet concrete, rusted sheet metal) — total art payload kept under `~6–8 MB` for fast browser load.
* **Memory Hygiene:** Explicitly call `.geometry.dispose()` / `.material.dispose()` on floor transitions so mobile Safari/Chrome tabs never OOM crash during long runs.

---

## 10. Unified Desktop & Mobile Controls

| Action | Desktop | Mobile (Landscape recommended, Portrait fallback) |
| :--- | :--- | :--- |
| Move / Sprint | `WASD` + `Shift` | Left-half floating virtual thumbstick (outer ring = auto-sprint) |
| Look | PointerLock mouse | Right-half touch drag (configurable sensitivity) |
| Primary (Swing / Fire) | `LMB` | Right-thumb primary button (generous `±12°` melee aim assist) |
| Reality Check / Watch | `RMB` (hold) | Eye/Watch button above primary |
| Interact / Loot / Revive | `E` | Contextual center-right button (auto-appears when looking at interactable) |
| Headlamp Toggle | `F` | Compact top-right bulb toggle |
| Crouch (Stealth) | `Ctrl` / `C` | Compact bottom-right crouch toggle |
| Hotbar Slots 1–4 | `1–4` / Scroll | Compact bottom-center tap bar |

* **Mobile Audio & Lifecycle Gotcha:** Unlock `AudioContext` strictly on the first `pointerdown`/`click` (`Join` / `Play` button), use `touch-action: none` on the canvas to block iOS pull-to-refresh/zoom, and warn gracefully if a user rotates or locks the screen (trigger clean WS reconnect without losing lobby slot for `30s`).

---

## 11. Procedural Mine Generator (`shared/levelGen.ts`)

1. **Grid:** `14×14` (Floor 1) scaling up to `24×24` (Floor 6+), cell size `4.0 m × 4.0 m`, ceiling height `3.6 m`.
2. **Deterministic Seed:** `mulberry32(runSeed + floor * 7919)` — client and server build identical static collision walls without streaming megabytes of geometry.
3. **Room Stamps:** Place Spawn Lift (`2×2`), **Exit/Freight Elevator** (`3×3`, placed at max BFS distance from spawn), `3–6` Loot Cavern rooms (`2×2` or `2×3`), and Breaker/Puddle alcoves.
4. **Tunnel Carving:** Connect room centers via randomized L-corridors + add `20–30%` extra loops so players aren't cornered in dead ends during chases.
5. **Validation:** Run BFS from Spawn; assert Exit Lift and at least `80%` of loot rooms are reachable before sealing wall faces and generating instanced props (timbers, tracks, debris, crates).

---

## 12. Deployment Spec (Docker + Zoraxy + Cloudflare)

```yaml
# docker-compose.yml (ready for self-hosted Proxmox/Docker behind Zoraxy)
services:
  server:
    build: ./server
    restart: unless-stopped
    environment:
      PORT: "8080"
      NODE_ENV: production
      ALLOWED_ORIGIN: "https://stratum.noahs.world"
    ports:
      - "127.0.0.1:8080:8080"

  client:
    build: ./client
    restart: unless-stopped
    ports:
      - "127.0.0.1:8081:80"
```

* **Zoraxy Reverse Proxy Rules:**
  * `/` → `http://127.0.0.1:8081` (static Vite bundle; enable gzip/brotli + cache hashed assets).
  * `/ws` → `ws://127.0.0.1:8080` (**WebSocket upgrade headers** enabled: `Upgrade`, `Connection "Upgrade"`, proxy read/send timeout set to `180s+`).
  * `/health` → `http://127.0.0.1:8080/health` (uptime check).
* **Cloudflare Compatibility:** Cloudflare's idle WebSocket timeout is typically around `100s` — the client sends `ping_keepalive` every **`25s`** so silent stealth camping never drops a socket. Keep packet payload sizes compact (JSON delta updates, or gzip/binary later if bandwidth climbs).
* **CI/Local Dev:** Single root `package.json` workspaces (`npm run dev` launches Vite + `tsx watch server/index.ts` concurrently with `/ws` proxied in `vite.config.ts`).

---

## 13. Phased Agent Execution Plan (Tickets & Acceptance Criteria)

Hand one phase (or one ticket) at a time to Claude / Kilo CLI / OpenHands.

| Phase | Tickets | Acceptance Criteria (Definition of Done) |
| :--- | :--- | :--- |
| **Phase 0: Skeleton & Shared** | `0.1` Monorepo workspace + TS configs + `shared/` schemas<br>`0.2` Seeded `levelGen.ts` + CLI ASCII preview test | `npm run build` succeeds for all 3 packages; `levelGen` prints valid connected grids for 50 consecutive seeds without unreachable exits. |
| **Phase 1: Dark Tunnel MVP (Solo)** | `1.1` Three.js PS1 RT + Bayer blit + headlamp + `FogExp2`<br>`1.2` Modular tunnel builder + Rapier3D FPS movement<br>`1.3` Unified Desktop + Mobile touch controls & audio unlock | Runs smoothly in Chrome Desktop & mobile browser; no wall clipping; headlamp toggles cleanly; touch thumbstick + look drag work simultaneously without page scroll. |
| **Phase 2: Co-op & Creator** | `2.1` `ws` server `GameRoom` (20 Hz tick, join codes, 25s ping)<br>`2.2` Client interpolation buffer (`100ms`) + prediction<br>`2.3` Modular `CharacterConfig` 3D mesh + Hub creator UI + puddle reflection | Two browser tabs (or PC + phone) see each other's custom outfits, headlamp beams, and crouching; disconnecting & reconnecting within `30s` restores slot. |
| **Phase 3: Split Reality & AI** | `3.1` Server `lucidity.ts` + `splitReality.ts` visibility filter<br>`3.2` 2.5D sketch billboards + first 4 enemies (*Shadow Person*, *Eye-Cluster*, *Static Husk*, *Mimic*)<br>`3.3` Spatial `PannerNode` whispers + Reality Check raycast + contagion logic<br>`3.4` Remaining 4 enemies (*Whisperer*, *Grinner*, *Spiral Crawler*, *Foreman*) | Inspecting Network tab in Player B confirms **zero** bytes referencing Player A's `private` hallucination entity IDs; teammate Reality Check dissolves hallucination at `≥50%` Lucidity and spreads it below `50%`. |
| **Phase 4: Combat, Loot & Loop** | `4.1` Mining tools, makeshift guns, flares, pills, pocket watch<br>`4.2` Loot spawns, barricaded rooms, `fake: true` crates<br>`4.3` Freight Elevator Bank / Push / Extract state machine + Hub upgrades (`localStorage` or SQLite persistence)<br>`4.4` Floor collapse timer + *Foreman* chase | Full loop works end-to-end: enter mine, loot & fight, bank on Floor 2, wipe on Floor 3 while retaining banked cash to buy a Hub upgrade. |
| **Phase 5: Polish & Prod Deploy** | `5.1` Mobile perf audit (dispose leaks, LOD, texture cap under `8 MB`)<br>`5.2` `hudOverride` psychosis lies + teammate `distortion`<br>`5.3` `docker-compose.yml` + Zoraxy `/ws` test + Cloudflare keepalive check | Playable over HTTPS (`wss://`) on both desktop and phone; zero memory growth across 5 consecutive floor reloads; clean reconnection test. |