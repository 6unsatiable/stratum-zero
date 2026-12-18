# Client UX layer (menus, onboarding, accessibility)

Everything here lives in `client/src/ui/` and `client/src/game/` and talks to the game through two narrow seams, so it merges cleanly with
server, accounts and audio work.

| Concern | Files |
| :-- | :-- |
| Title screen, photosensitivity notice, credits | `ui/title.ts`, `ui/inkTunnel.ts` (canvas-2D dithered mine drift, no WebGL) |
| Dither wipes, loading / floor-transition cards (tips + mine-log excerpts) | `ui/screens.ts`, `game/lore.ts` |
| Settings (graphics, controls, accessibility) | `ui/settingsUi.ts`, `game/prefs.ts` (localStorage `stratum-zero/prefs/v1`) |
| Controls reference (keyboard / touch / gamepad / rules) | `ui/helpUi.ts` |
| Training overlay + one-time hints | `game/tutorial.ts`, `game/hints.ts` |
| Recap, squad scoreboard, spectate bar | `ui/recap.ts`, `game/runTracker.ts` |
| Quick-chat wheel, chat feed | `ui/chatWheel.ts`, `game/chat.ts` |
| Captions with direction arrows | `ui/captions.ts` |
| Bestiary, mine logs, achievements | `ui/journalUi.ts`, `game/journal.ts` (guests: localStorage `stratum-zero/journal/v1`; signed in: built from the server profile and synced back as `journal_sync`), `game/lore.ts` |
| Account gate (login / create / key / guest) | `ui/auth.ts`, `net/account.ts`; shown when Play is pressed (see `docs/ACCOUNTS.md`) |
| Lobby social (ready-up, kick, public browser, invite links, lobby chat) | `ui/social.ts`, `ui/lobby.ts` |
| Reconnect / ban / confirm / unlock toasts / signal bars | `ui/netUi.ts` |
| Keyboard + gamepad menu navigation, gamepad gameplay | `ui/menuNav.ts`, `game/gamepad.ts` |
| Wiring | `game/shell.ts` (owns all of the above), a few hook calls in `game/game.ts` |

## Seams for other work

* **Chat**: `game/chat.ts` is wired to the real server chat. A wheel pick sends `{ t: "chat", preset }` (the preset index into the shared
  `QUICK_CHAT` list in `shared/chatPresets.ts`) and, for phrases that point at something, also the `ping` action. The server relays
  `{ t: "chat", from, name, text }` to the whole room (sender included); `chat.onServerMsg` turns that into the feed line. Lobby chat
  (`ui/social.ts`) uses the same messages plus free text. Mute is per listener and enforced server-side.
* **Journal**: `journal.onServerMsg` accepts `achievement` / `bestiary` pushes; for signed-in players `journal.bindServer(career, blob)`
  swaps the journal over to the account's persisted career (`ProfileData`) plus its journal blob, and `journal.persist` syncs edits back.
* **Settings**: add a new persisted value to `Prefs` in `game/prefs.ts`, a control in `ui/settingsUi.ts`, and read it in
  `Game.applySettings` (called on every change and at boot).
* **Audio**: the Audio tab of the settings holds Master / Music / SFX volume and the mute toggle (also the `M` key); captions are driven by the same `hallucination_audio` / `fx` messages the audio engine receives.

## Accessibility options

Reduced flicker (steady lamp, 20% flashes, no title apparition, animation-free UI), reduced camera shake, sound captions (phantom only or
all) with direction arrows, colour-blind palettes (deuteranopia, protanopia, tritanopia, mono; plus hatching so bars never rely on hue
alone), high-contrast text, text size 85-150%, hold-vs-toggle for sprint, crouch and Reality Check, invert Y, left-handed touch layout
and button size, one-time hints can be turned off.

## Controls

Keyboard (rebindable), mouse, touch, and a standard-mapping gamepad (sticks, triggers, face buttons, D-pad menus). During play the mouse
is captured, so the training card is also keyboard driven: `Enter` next / skip step, `Backspace` skip training.

## Character creator ("locker")
- Wardrobe data (catalogs, unlock tiers, palettes, defaults) and the ONE sanitizer live in `shared/cosmetics.ts`; server (`validate.ts`, `accounts/service.ts`) and client (`game/meta.ts`) both call `sanitizeCharacterConfig`. New `CharacterConfig` fields are optional, short-keyed and omitted at default (JSON < 400 B, checked in `shared/meta.test.ts`). Ids are append-only. Items with `tier: 1` need the "cosmetics" shop upgrade.
- Avatar parts: `client/src/world/avatarParts.ts` (`dressAvatar`) builds into `Kit` with `batch=true`, merged per (parent, material) in `Kit.flush()`. `gloveColor`/`sleeveInfo` keep the first-person ViewModel in sync.
- UI: `ui/creator.ts` (tabs, grids, undo/random/reset, 5 saved outfit slots in `meta.data.outfits`), `creatorThumbs.ts` (real-avatar thumbnails from one offscreen WebGL context), `colorPicker.ts`, `creator.css`. The hub stage gains a spot-lit plinth, focus/zoom/pose via `HubScene.setCreatorMode`.
