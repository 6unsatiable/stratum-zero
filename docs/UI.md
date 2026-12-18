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
| Bestiary, mine logs, achievements | `ui/journalUi.ts`, `game/journal.ts` (localStorage `stratum-zero/journal/v1`), `game/lore.ts` |
| Reconnect / ban / confirm / unlock toasts / signal bars | `ui/netUi.ts` |
| Keyboard + gamepad menu navigation, gamepad gameplay | `ui/menuNav.ts`, `game/gamepad.ts` |
| Wiring | `game/shell.ts` (owns all of the above), a few hook calls in `game/game.ts` |

## Seams for other work

* **Chat**: `game/chat.ts`. Phrases are echoed locally and, where they point at something, sent as the existing `ping` action. To
  add server chat, set `chat.transport = { send: (p) => net.send({ t: "chat", phrase: p.id } as ClientMsg) }`; incoming
  `{ t: "chat", from, phrase | text }` messages are already rendered.
* **Journal**: `journal.onServerMsg` accepts `{ t: "achievement", id, name?, desc? }` and `{ t: "bestiary", archetype | id, floor? }`
  structurally, so nothing breaks before or after those types land in `shared/protocol.ts`.
* **Settings**: add a new persisted value to `Prefs` in `game/prefs.ts`, a control in `ui/settingsUi.ts`, and read it in
  `Game.applySettings` (called on every change and at boot).
* **Audio**: no audio code is touched; captions are driven by the same `hallucination_audio` / `fx` messages the audio engine receives.

## Accessibility options

Reduced flicker (steady lamp, 20% flashes, no title apparition, animation-free UI), reduced camera shake, sound captions (phantom only or
all) with direction arrows, colour-blind palettes (deuteranopia, protanopia, tritanopia, mono; plus hatching so bars never rely on hue
alone), high-contrast text, text size 85-150%, hold-vs-toggle for sprint, crouch and Reality Check, invert Y, left-handed touch layout
and button size, one-time hints can be turned off.

## Controls

Keyboard (rebindable), mouse, touch, and a standard-mapping gamepad (sticks, triggers, face buttons, D-pad menus). During play the mouse
is captured, so the training card is also keyboard driven: `Enter` next / skip step, `Backspace` skip training.
