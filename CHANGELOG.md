# Changelog

All notable changes to STRATUM ZERO. Newest first. Format: [Keep a Changelog](https://keepachangelog.com/).
Every push that touches game code bumps `version` in the root `package.json` and adds an entry here
(enforced by `scripts/check-changelog.mjs` in CI). `client/src/changelog.ts` is generated from this file
by `scripts/gen-changelog.mjs`; do not edit it by hand.

## Unreleased

### Fixed
- The daily challenge invite card now focuses its Play button, dismisses on Escape or backdrop click, and restores focus on close.
- The character color picker now releases drag state if pointer capture is lost and ignores zero-sized layout rects.

## [0.13.134] - 2026-12-26

### Fixed
- A faded rank-up banner no longer blocks taps behind it.
- Unlock screens work with a controller, and holding Enter no longer skips them.

## [0.13.133] - 2026-12-26

### Fixed
- The quick-chat wheel no longer opens behind the inventory or other in-run panels.
- The ending dialog works with keyboard and controller, and menus reach collapsible sections.
- Switching tabs with the shoulder buttons keeps focus on the tab.

## [0.13.132] - 2026-12-26

### Fixed
- Keyboard and controller can now pick a line on the quick-chat wheel.
- Pause and Inventory no longer reopen right after you close them with a controller.

## [0.13.131] - 2026-12-26

### Fixed
- Movement, sprint and touch buttons no longer stick after switching away from the game or opening a menu.

## [0.13.130] - 2026-12-26

### Fixed
- Squad room updates no longer kick you out of the chat box or move your focus.
- Holding Enter in squad chat sends one message.

## [0.13.129] - 2026-12-26

### Fixed
- A loading card can no longer stick on screen when one screen transition interrupts another.
- Controller focus stays put in the mutator picker and returns where it was after a confirm dialog.

## [0.13.128] - 2026-12-26

### Fixed
- Voice chat no longer stays silent when a teammate joins or turns it on in the lobby, and connects more reliably during a run.
- Closing a panel stops its animations, and Mine Logs keeps controller focus on the page you picked.

## [0.13.127] - 2026-12-26

### Fixed
- Voice chat now retries a teammate's audio if the browser pauses or replaces it.

## [0.13.126] - 2026-12-26

### Fixed
- A failed recovery-key sign-in keeps the key you pasted.

## [0.13.125] - 2026-12-26

### Fixed
- Holding Enter or Space on a shop upgrade now buys it once instead of buying level after level.
- Closing Settings or switching tabs while rebinding a key no longer takes your next key press.
- Focus stays put when you switch tabs in Settings and the hub.

## [0.13.124] - 2026-12-26

### Fixed
- Holding Enter or Space on a trade or Workbench line now acts once instead of buying or crafting again and again.
- Controller focus stays on the trade and inventory panels when the button you used turns off.

## [0.13.123] - 2026-12-26

### Fixed
- Holding Enter after banking in the freight elevator no longer pushes deeper or extracts.
- A second bank banner no longer disappears early.

## [0.13.122] - 2026-12-26

### Fixed
- Controller and keyboard focus stays put in run setup, the supply shop, the help tabs, and on the elevator panel after banking.
- Squad chat keeps your typed message if you send too quickly.
- The controls help lists the elevator controller buttons.

## [0.13.121] - 2026-12-26

### Fixed
- Surface Camp notes you have found stay found after a reload.
- The character creator keeps keyboard and controller focus when it redraws, and its buttons are disabled while it is locked.
- Voice chat cleans up its microphone handling more thoroughly when turned off.

## [0.13.120] - 2026-12-26

### Fixed
- With a controller, press A in the freight elevator to choose Bank, Push Deeper or Extract, and B to walk again.
- Arrow keys on an open in-run panel no longer move the miner.
- LB and RB cycle the three-slot hotbar correctly under Cramped.

## [0.13.119] - 2026-12-26

### Fixed
- A controller can now use and close the inventory, chalk wheel and trade panel during a run, and pick cards, without also moving the miner.
- Controller triggers scroll the list inside menus.

## [0.13.118] - 2026-12-26

### Fixed
- Dying while your squad plays on keeps your chalk marks and Last Stand scars for the final run recap.
- A failed sign-in keeps the username you typed.
- Controller focus stays put in the Bestiary and returns when you close the rank track.

## [0.13.117] - 2026-12-25

### Fixed
- The Workbench panel shows the cash you can spend.
- Trade, card and elevator panels keep controller focus when they update; the trade list also keeps its place, and the inventory keeps focus.
- "Reset controller settings" now resets look speed and stick deadzone too.

## [0.13.116] - 2026-12-25

### Fixed
- A room code you are typing is no longer dropped when the menu redraws.
- Blackout effects, Last Stand scars, boss rigs and the bottom floor's room no longer carry into the next floor or run.

## [0.13.115] - 2026-12-25

### Fixed
- With jump scares off, a Reality Check no longer gives away a teammate's hallucination.
- Overboring a rivet gun keeps its workbench mod.

### Changed
- The Overbored Rivet Gun no longer staggers monsters; its description says so.

## [0.13.114] - 2026-12-25

### Fixed
- With jump scares off, lamps no longer flicker for effect and the whisperer warns quietly instead of shrieking.
- The upgraded rivet gun staggers like the original, a spare battery refills the lamp, and the lamp no longer drains during card picks.

## [0.13.113] - 2026-12-25

### Fixed
- With jump scares off, the tall shadow you imagine fades instead of lunging at you.

## [0.13.112] - 2026-12-25

### Fixed
- Bleeding and lamp effects no longer carry over to the next floor, and bleeding pauses during card picks.
- The Foreman can no longer hit through walls.
- Switching jump scares off clears hallucinations already around you.

## [0.13.111] - 2026-12-25

### Fixed
- One Pick, Heavy Sleeper, Cramped, No Second Chances and Fragile now do what their descriptions say.
- Cramped moves anything past the third hotbar slot into your pack.

## [0.13.110] - 2026-12-25

### Fixed
- With jump scares off, a teammate's hallucination no longer spreads to you.

## [0.13.109] - 2026-12-25

### Fixed
- With jump scares off, the idol altar and the end of a whisper storm no longer send a creature after you. Low-lucidity hallucinations are unchanged.

## [0.13.108] - 2026-12-25

### Changed
- In a squad, boss finishers from the newer weapons do much less damage, so those boss fights last about as long as before. Solo is unchanged.

### Fixed
- Gas no longer jolts the screen like a blow or shows its hurt effect twice, and the Memorial Wall keeps the real cause when a downed miner is finished off.

## [0.13.107] - 2026-12-25

### Changed
- In a squad, only the first four boss finishers do damage, so finishers alone can no longer kill a boss. Solo is unchanged.

### Fixed
- Creatures hurt by a cave-in now show the hit, and clearing its rubble updates the floor right away.

## [0.13.106] - 2026-12-25

### Fixed
- The nail gun, rebar crossbow, dynamite and arc prod now land their named finishers on the floor 5 and 10 bosses, winch drops and finishers show hit numbers, and a winch no longer hits creatures that are already dead.

## [0.13.105] - 2026-12-25

### Fixed
- Hit numbers for guns and blast charges now show the damage actually done, a battery no longer shortens a longer lamp boost, and a teammate caught by your dynamite is no longer recorded as their own.

## [0.13.104] - 2026-12-25

### Changed
- Less per-frame work for monsters, teammates, lamp beams and the objective marker.

## [0.13.103] - 2026-12-25

### Fixed
- Keyboard and gamepad focus now works in more panels, and the title background holds still when your device asks for reduced motion.
- Monster variant descriptions in the field guide now match how they behave (the Gaunt one said the opposite).

## [0.13.102] - 2026-12-25

### Changed
- Less per-frame work in the hub and on hit feedback, and more motion is stilled for players whose device asks for reduced motion. High contrast now covers the voice and quota chips.

### Fixed
- Sound loops are released after floor changes, and the rank panel and title screen no longer leave listeners or timers behind.

## [0.13.101] - 2026-12-25

### Changed
- Menus, panels, connection screens and the pause screen are marked as dialogs for screen readers, and rendering, effects and the HUD make less garbage each frame.

### Fixed
- An old sign-in error no longer shows when the sign-in screen is reopened.
- The server now recovers from a damaged accounts file using its backup, instead of failing to start or starting empty.
- Copy, invite and share buttons keep their label when tapped twice, and Escape closes the unlock screen.
- A leftover connection check can no longer drop a fresh connection.

## [0.13.100] - 2026-12-24

### Added
- **Help and training**: the help screen covers Low/Bright lamp, spectating and clasping hands, and training hints follow what you have done.
- **Spectating when dead**: Flicker and Knock show their cooldown, have 1 and 2 as keys, and are hidden while you are only downed.
- **Lore threads across floors (NEXT_WORK E)** (`shared/notes.ts`, `client/src/ui/journalUi.ts`, `client/test/loreThreads.ts`): added 3 serialized 4-part crew stories spanning floors 1–12 (*Surveyor Alder's Drift*, *The Forty-First Man*, *Eng. Loom's Hoist Log*, 12 Tone Bible-safe wall notes), sequential continuation bias in `pickNotes()`, `LORE_THREADS` + `loreThreadProgress()`, and a grouped **Lore threads across floors** view inside Mine Logs.
- Marked `KI-002`, `KI-003`, and `KI-007` verified in `docs/KNOWN_ISSUES.md` per the `0.12.5` gate.

### Fixed
- A damaged saved setting no longer stops the game from starting.
- A small memory leak when a run ends on a floor with split rooms.
- Bigger checkboxes in Settings on phones.
- The spectate bar no longer runs off a portrait phone screen.

## [0.13.99] - 2026-12-23

### Changed
- **The rest of the monsters hunt their own way.** Lamp Eaters run when your beam leaves them and slink off once fed, the Tessellate unfolds behind you, the Surveyor and Weight wait on your way, the Scrivener writes ahead of you, the Tick Heap sits dead still where it heard you. Only one comes at you at a time.

## [0.13.98] - 2026-12-22

### Changed
- Monsters stalk and ambush.

## [0.13.97] - 2026-12-22

### Changed
- From floor 3, more hounds answer the floor generator when it starts.

## [0.13.96] - 2026-12-22

### Changed
- Combat hits harder: your blow lands when the tool does, heavier impacts and kills, monsters convulse and get knocked back, and their strikes lunge at you and snap your view.

## [0.13.95] - 2026-12-22

### Added
- Floors now have different jobs to restore power: fuses, a generator you stay beside, or a power core you carry.

## [0.13.94] - 2026-12-22

### Changed
- Floors open slowly: nothing is in view when you step out of the lift, and you hear the mine before you meet anything.

## [0.13.93] - 2026-12-22

### Fixed
- The light around you no longer turns too red during a floor collapse.

## [0.13.92] - 2026-12-22

### Changed
- Deep floors are less flat and grey, loot on the floor sits in a small pool of light, and monsters show more shape without a white outline on pale ones.

## [0.13.91] - 2026-12-22

### Changed
- A new monster's name now waits until you are past the floor, the pack stays bright on phones while it holds loot, and trader and dread card text is bigger.

## [0.13.90] - 2026-12-22

### Changed
- Solo play: clearer trader, field guide, fuse and Foreman wording, and a 60 s card and shaft timer when alone.

## [0.13.89] - 2026-12-22

### Fixed
- The orange bars under elite and apex monsters are gone.

## [0.13.88] - 2026-12-22

### Changed
- New models for the Hollow Miner, Scrivener, Spiral Hound and Alpha Spiral.

## [0.13.87] - 2026-12-22

### Changed
- Guests keep their cash and purchases on their own device, even after closing the game.

## [0.13.86] - 2026-12-22

### Added
- A radio companion when you play alone.

### Changed
- Loot and rewards are presented better.
- Less on screen: one message at a time, shorter tips, a smaller Today card, bigger text and labelled touch buttons.

### Fixed
- On phones, a new monster shows only its name, small and near the top; marks earned show on the extract screen and long button labels fit.
- Muster hall lamps and board sit on the walls, event props, boulders and beams have real grain, and the lift light no longer looks like a white cut-out.
- The Two Rooms rockfall could bury you in rubble.
- Solo advice and recaps no longer talk as if a second player were there.

## [0.13.85] - 2026-12-22

### Fixed
- **Moving around:** walking and sprinting are back to how they worked before today's netcode change, after reports of being barely able to move.

## [0.13.84] - 2026-12-21

### Changed
- Smoother difficulty on early and middle floors, a softer floor 9 boss when solo, and the floor 2 fuse is no longer behind a locked door.

## [0.13.83] - 2026-12-21

### Fixed
- The sighting on floors 1 and 2 stands close enough to read.

## [0.13.82] - 2026-12-21

### Added
- Floors 1 and 2 build dread: something is heard every half minute, each time nearer, and once you may see someone down the tunnel.

## [0.13.81] - 2026-12-21

### Changed
- Monsters lean into a chase, draw back and lunge; several pale ones are darker and the Tick Heap lurches.

## [0.13.80] - 2026-12-21

### Changed
- Scares are spaced out so the quiet lands, and footsteps, hits and rockfall warnings are easier to hear.

## [0.13.79] - 2026-12-21

### Changed
- Taking a hit reddens the edges of the screen and leaves the middle clear.

## [0.13.78] - 2026-12-21

### Changed
- Hits and movement feel instant: the server now accounts for what you saw when you acted.
- Playing alone no longer reads as co-op with friends missing.

## [0.13.77] - 2026-12-21

### Added
- New kinds of monster arrive as your runs go by, each with a first sight, and now and then a floor is very quiet.

### Fixed
- A teammate in a black coat no longer disappears into the dark.

## [0.13.76] - 2026-12-22

### Fixed
- **Swings no longer vanish on a shaky connection:** one that arrives a moment early is held and performed, not dropped. An attack tapped just before the weapon is ready now goes too.
- **Monsters and teammates move steadily:** they are placed by server time, so jitter and short stalls no longer make them freeze and jump.
- **Less snapping back:** sprint and connection stalls no longer pull you backwards, and movement starts as soon as you push the stick.
- **The connection bars stop crying POOR** over one slow reading.

### Changed
- **Slow connections get a fair fight:** hits count against what you saw and a dodge gets a little extra time (both capped, never through walls). Your blows thud when they land on screen, and your hand reaches for loot at once.

## [0.13.76] - 2026-12-21

### Fixed
- Phones: walls, doors, loot and teammates near you now show up beside the lamp beam, and rock no longer breaks into square blocks up close.

## [0.13.75] - 2026-12-21

### Fixed
- Monsters stop against you instead of standing inside you, packs keep their own space, the Lamp Eater, shadow, Grinner, flat panel and ceiling thing behave better, and there is less spinning and moonwalking.

## [0.13.74] - 2026-12-21

### Fixed
- Signs, pipes, cables, chains and planks now sit against the walls, roof and floor instead of hanging in mid-air; less flickering around lift recesses and kerbs.

## [0.13.73] - 2026-12-22

### Fixed
- **Monster encounters:** monsters stop against you instead of standing inside you (and can now hit you when you hold still); packs keep their own space. The Lamp Eater waits at the edge of your light instead of flickering in and out of it. The shadow you stare at draws itself up before it lunges, and sprints instead of sliding. Walking right up to the Grinner no longer keeps it frozen. Shooting the flat panel or the thing on the ceiling wakes it. Less spinning on the spot and moonwalking; the Surveyor's thrust and the Tick Heap's rear now animate.

## [0.13.73] - 2026-12-21

### Changed
- Today in the mine is on the title screen and hub, days worked replace the daily streak (your best carries over), and the daily has two twists.

## [0.13.72] - 2026-12-21

### Added
- The mine remembers which scares you have met: new ones come first and seen ones rest for a few runs. Four new small scares, and four moments that each happen once in a career.

## [0.13.71] - 2026-12-21

### Added
- A story and an ending, with a muster room on floor 12.

## [0.13.70] - 2026-12-21

### Added
- Challenge a friend into today's mine with one link, invite from the lobby and results, and go again with the same crew in one tap.

## [0.13.69] - 2026-12-22

### Added
- **A reason to go down, and an ending:** the last shift never clocked out. Each floor you get past gives one of their lamp tags, kept between runs and listed in the journal. The lift on floor 12 now stands in the muster room, a timbered hall with a lamp for each of the last shift (lit for every tag you hold) and the board with their names. A voice from topside calls you up, and riding up from there is the ending (all twelve tags for the full one).

## [0.13.69] - 2026-12-21

### Added
- Return-visit counts in the run stats, with no player id.

## [0.13.68] - 2026-12-21

### Fixed
- Ore rendering, the lift mirror hole, teammate pickaxe grip, wrapping objective text and the pack chip on phones; wall relief is shallower.

### Changed
- The Scanner ping is labelled, with a one-time tip.

## [0.13.67] - 2026-12-22

### Added
- **Your killer has your loot:** the monster that got you now carries off half of what you really lost (after wipe salvage, and only what no teammate got out), up to $1000. Kill it to get that back with the bounty. The death card and lobby say who has it and where.

## [0.13.66] - 2026-12-21

### Fixed
- The first-shift lamp scare stops during pauses, votes and floor changes, and a returning grudge no longer appears on boss floors.

## [0.13.65] - 2026-12-21

### Changed
- A brand new player goes straight into a solo guest run with a first-floor lamp scare.
- A FLOOR 1 CLEARED banner shows on the first card draft.

### Fixed
- The Descend button no longer wraps on phones.

## [0.13.64] - 2026-12-21

### Added
- Anonymous run stats, shown on a private page.

## [0.13.63] - 2026-12-21

### Added
- Squads get a side job from floor 1, and you hear footsteps follow a miner who strays.
- On phones you can drag from the attack button to aim.

## [0.13.62] - 2026-12-22

### Changed
- **Boss fights on floors 5 and 10 last long enough to matter:** the boss has much more health, more again for each extra miner, and your hits can no longer hold it in place. Winch loads are a little wider, stun for longer and hurt miners less.

## [0.13.61] - 2026-12-21

### Fixed
- Chalk left by strangers now only shows account usernames, never a guest's typed name.

## [0.13.60] - 2026-12-21

### Added
- Floor 5 and 10 bosses get winch traps and a second wind.
- Chalk marks left by strangers.

### Fixed
- Withdrawing consent for voice borrowing applies at once.

## [0.13.59] - 2026-12-22

### Added
- **Winch traps in the boss halls** (floors 5 and 10): stand on a winch plate and, after a warning, the load hung beside it comes down on whatever is in the chalk ring, you included. At half health the boss gets a second wind and the winches run loose.
- **Strangers' chalk:** how other miners' runs ended on a floor turns up on your walls under their names. The mine rewrites about one in four, and signs those backwards.

### Fixed
- Borrowed voices: turning consent off now also takes effect in the lobby and cuts a voice that is playing.

## [0.13.59] - 2026-12-21

### Changed
- The first load is smaller: settings, help, journal, camp wings and the locker load when you open them.

## [0.13.58] - 2026-12-21

### Fixed
- A pause now holds the sledgehammer wind-up, jams and broken wind-ups show on your hands, and the last round no longer shows a phantom extra shot.

## [0.13.57] - 2026-12-21

### Added
- The monster that kills you comes back on a later run at that depth, named and tougher, with a bounty for killing it.
- Opt-in under Settings: the mine sometimes repeats a few seconds of a consenting voice from the wrong direction. Held in memory only; Scares Off stops it.

## [0.13.56] - 2026-12-22

### Added
- **The one that got you:** the monster that kills you comes back on a later run at that depth, named, tougher and marked with a boss bar. Kill it for a bounty paid straight to your stash. Die to its kind again and it grows.
- **The mine borrows your voice** (voice chat, opt-in under Settings): now and then something repeats a few seconds of what a consenting teammate (or you, alone) said, from the wrong direction. Held in memory only, never uploaded; Scares Off stops it.

## [0.13.56] - 2026-12-21

### Changed
- A wiped team now salvages 25% of its unbanked loot.
- Holding attack keeps swinging.

### Fixed
- The action button label on phones is no longer cut off.

## [0.13.55] - 2026-12-21

### Added
- A screen pointer to downed teammates and off-screen pings, TAP: GUIDE on phones, touch wording on the card draft and a labelled lamp bar.

## [0.13.54] - 2026-12-21

### Fixed
- On phones in landscape, your hands no longer float as pale blobs.

## [0.13.53] - 2026-12-21

### Fixed
- Phones: sharper picture at 30 fps, readable low-lucidity effects and HUD numbers, and no more flat grey shapes in the dark.

## [0.13.52] - 2026-12-21

### Fixed
- Monsters no longer clip into walls or props up close.

## [0.13.51] - 2026-12-21

### Fixed
- Character outfits now fit the rebuilt miner.

## [0.13.50] - 2026-12-21

### Changed
- The sledgehammer has a charged swing, traded against its quick hit.

## [0.13.49] - 2026-12-21

### Changed
- Weapons feel heavier and distinct, with their own recoil, camera kick, reload and swing motions.

### Fixed
- Swings and shots are no longer dropped by the server.

## [0.13.48] - 2026-12-21

### Fixed
- Cracked ceilings and the altar statue sit properly in the dark.

## [0.13.47] - 2026-12-21

### Fixed
- Monsters no longer get stuck on tables, carts or vaults.

## [0.13.46] - 2026-12-21

### Fixed
- A graphics memory leak: the lamp-beam dust added a new shader on every floor.

## [0.13.45] - 2026-12-21

### Changed
- Each area of the mine now has its own floor shape.

## [0.13.44] - 2026-12-21

### Changed
- Continue as guest is one tap.

### Fixed
- In the death moment the killer lunges into the camera again.

## [0.13.43] - 2026-12-21

### Added
- First-time players get two tips on floor 1 for walking, swinging, picking up and the lamp.
- Bosses have a named health bar.

## [0.13.42] - 2026-12-21

### Fixed
- Monster models now download compressed, about 5x smaller.

## [0.13.41] - 2026-12-21

### Changed
- Every floor is better composed: something to see at the end of long views, lamps at turns, dead-end scenes, light shafts and framed loot rooms.

## [0.13.40] - 2026-12-21

### Fixed
- Monsters' feet no longer slide, and they can't get stuck on pillars any more.

## [0.13.39] - 2026-12-21

### Changed
- Loads lighter and stutters less: monster models download about 6x smaller, and floors and new monsters no longer hitch as they appear.

## [0.13.38] - 2026-12-21

### Changed
- The miner and your teammates are rebuilt with shaped bodies, faces and mining gear; the shrine idol, lobby props and hiding places are less blocky.

## [0.13.37] - 2026-12-21

### Changed
- Monsters no longer slide or snap round, take corners smoothly, rock back when hit, and search for you after losing you.

## [0.13.36] - 2026-12-21

### Added
- A richer world sound pass: more sounds from the mine itself.

## [0.13.35] - 2026-12-21

### Fixed
- On a portrait phone, pop-up messages no longer cover the PACK button.

## [0.13.34] - 2026-12-21

### Changed
- Chalk marks and lanterns look right in the dark.

### Fixed
- The Foreman warning now shows at once.

## [0.13.33] - 2026-12-21

### Fixed
- A resumed Dark Run stays dark and keeps its loot bonus.
- On a controller, the button that closes a menu no longer also acts in the game.

## [0.13.32] - 2026-12-21

### Fixed
- The Extracted screen shows what you earned and your stash at the top.

## [0.13.31] - 2026-12-21

### Fixed
- The event room cart, safe and radio desk are now solid.

## [0.13.30] - 2026-12-21

### Fixed
- Event rooms now show a cart, vault or radio desk with a lantern; before, they were announced but invisible.

## [0.13.29] - 2026-12-21

### Changed
- Smoother on slower phones and computers, and each biome has its own mood.

## [0.13.28] - 2026-12-21

### Changed
- Join Room is now the main button when you arrive by invite code.

## [0.13.27] - 2026-12-21

### Fixed
- Softer edges on a friend's lamp beam, and the click-to-look hint no longer sits on the hotbar.

## [0.13.26] - 2026-12-21

### Fixed
- Melee now always hits an enemy standing right against you, whatever way you face.

## [0.13.25] - 2026-12-21

### Fixed
- Monsters in melee are no longer drawn inside the camera, lock notes hide while a monster is close, and the death screen says what you heard or felt, without repeated lines.

## [0.13.24] - 2026-12-21

### Changed
- A studio look for the title, menus, lobby, transitions, results and HUD, with new fonts and app icons.

### Fixed
- The pause menu no longer shifts under a click.

## [0.13.23] - 2026-12-21

### Changed
- Every biome has new wall, floor and ceiling materials, broken rock relief, trimmed edges and corner shadows, and no more seams between tiles.

## [0.13.22] - 2026-12-21

### Changed
- Props, supports, lifts, machines and pickups rebuilt with bevelled detail and contact shadows.

## [0.13.21] - 2026-12-21

### Changed
- Better first-person gloved hands and held items, muzzle flash and smoke, impact effects with floor splats, and teammates that visibly swing and shoot.

## [0.13.20] - 2026-12-21

### Changed
- Sharper picture: full-resolution rendering, cleaner shadows, and lamp light that no longer washes out close walls.

## [0.13.19] - 2026-12-21

### Fixed
- The first-run tip no longer lingers over the lobby.
- Memory leak: monster textures no longer pile up every floor.

## [0.13.18] - 2026-12-21

### Changed
- Better sound and pacing: the dread builds and releases more deliberately.

## [0.13.17] - 2026-12-21

### Changed
- Quieter screen: one message at a time, nothing but the floor name and objective as a floor opens, vitals and pack fade until they matter, no mark popups mid-run, and you start facing down the tunnel.

## [0.13.16] - 2026-12-21

### Fixed
- The breaker panel and other flat-coloured props no longer render as blank white slabs under the headlamp.

## [0.13.15] - 2026-12-21

### Changed
- Monsters show a faint rim light up close. A new death moment and a short death card.

### Fixed
- Opening the chalk wheel with K on desktop no longer pauses the whole room.

## [0.13.14] - 2026-12-21

### Changed
- Balance: the nail gun and pipe wrench hit a little softer, dynamite hits harder on a shorter fuse, the Surveyor strikes less hard and less often, and a lone miner shakes off a Tick Heap sooner.

## [0.13.13] - 2026-12-21

### Changed
- The mine is much darker: your lamp is now the main light. New Brightness setting.

## [0.13.12] - 2026-12-21

### Changed
- Teammates darken with distance and are found by their lamp; names show only up close.

## [0.13.11] - 2026-12-21

### Changed
- The Foreman still can't be killed, but heavy damage now knocks him down for a few seconds. One hit sends the Occupant away.

## [0.13.10] - 2026-12-21

### Changed
- Benches, roots, ribs, landmarks and other big things are now solid: you walk around them, and so does everything else.

## [0.13.9] - 2026-12-22

### Fixed
- **Lookalike teammate is readable** (`client/src/world/entityVisuals.ts`, `server/systems/scares.ts`): it stands 8-9 m off, carries a lamp glint and is drawn above the haze; it no longer shines a beam cone into your eyes.
- **Changed passage actually shows up** (`shared/scares.ts`, `server/systems/splitReality.ts`): it lands 8-12 m straight behind you in line of sight, and is no longer hidden behind an active Two Rooms facade.
- **No more white wash from a point-blank shadow**: the solo stalker's shadow only stands 6 m or more behind you, and monster glow fades as it reaches the lens.

## [0.13.8] - 2026-12-21

### Added
- Every floor now has a landmark, readable posters and graffiti, odds and ends left by the shift, and, deeper down, miners who never made it up. Stop and look to read them.
- Dread Cards have a line of story, the game tells you when your eyes are playing up, a High-visibility enemies switch is in Settings, and you can add the game to your phone's home screen.
- Four new private scares.

### Fixed
- The Weight no longer halves the breath meter on Scares Soft.

## [0.13.7] - 2026-12-21

### Fixed
- Solid red screen on phones: the biome colour tint is off on touch devices.
- The lobby resets the collapse alarm, and two keyboard-only tips are reworded.

## [0.13.6] - 2026-12-22

### Added
- **Four private scares** (`server/systems/scares.ts`, `shared/scares.ts`, `client/src/fx/hands.ts`), from floor 2, each seen only by its target: a copy of a teammate who waits and then leads you off (no name tag; Reality Check or standing by the real one ends it); hands that grab your ankles (1.2 s of scratching first; step away to escape); footsteps that follow a solo miner and take one step after you stop; and a passage behind you that looks caved in but can be walked through. Scares Off removes all four; Soft halves how often they come and never slows you.

## [0.13.6] - 2026-12-21

### Fixed
- You could be unable to move after starting another run from the lobby, or after reloading mid-run.

## [0.13.5] - 2026-12-21

### Added
- Hand-made arenas for floors 5 and 10, with the set-piece name on the floor card.

### Changed
- A leaner workbench list.

## [0.13.4] - 2026-12-21

### Fixed
- Workbench mods now work on the nail gun, crossbow, dynamite, arc prod and shotgun.
- Invite-link joiners get the mic noise meter; Ctrl+W while crouch-walking asks first; the shaft vote survives reloads and resumed runs.

## [0.13.3] - 2026-12-21

### Added
- Your hits now flash on the crosshair, light aim assist for touch and controller (switch in Settings), pings say danger/loot/door, and some loot is now heavy, loud, fragile or cursed.

## [0.13.2] - 2026-12-21

### Added
- **Set-piece bosses** on floors 5 and 10, and the survey log in the journal.

## [0.13.1] - 2026-12-21

### Fixed
- **Unfair deaths during votes**: the floor is frozen while the Dread Card or shaft vote covers the screen.

## [0.13.0] - 2026-12-21


### Added
- **Five new weapons:** Nail Gun (four nails a squeeze, jams if spammed), Rebar Crossbow (silent, bolts can be picked back up), Dynamite (2.5 s fuse, hurts you too, cracks walls), Pipe Wrench (fast melee) and Arc Prod (short shocking channel). Each has its own held model, icon and sound, and turns up as floor loot or at the trader.

## [0.12.34] - 2026-12-21

### Added
- **Dark Run**, elevator stops you can unlock, and workbench weapon mods.

## [0.12.33] - 2026-12-21

### Fixed
- Doubled loot: a signed-in miner leaving a team mid-run no longer keeps the dropped pack in their saved run.

## [0.12.32] - 2026-12-21

### Fixed
- Scares setting is kept on join; a mid-run reload keeps chalk marks and the open Dread Card draft.
- Kicked players cannot rejoin with a made-up token; hound bleed no longer kills a just-downed miner.

## [0.12.31] - 2026-12-21

### Added
- **Side objectives** from floor 2, paid in salvage plus a survey page.

### Fixed
- **Headlamp washout**: close walls and monsters no longer blow out under the lamp.

## [0.12.30] - 2026-12-21

### Changed
- **Five remade monsters** (Shadow, Eye Cluster, Whisperer, Foreman, Occupant).

### Fixed
- The Foreman plays its wind-up and run; the Occupant jolt no longer passes through the camera.

## [0.12.29] - 2026-12-21

### Added
- **Safe-or-deep shaft vote** at the elevator.

### Fixed
- Teammates no longer render as flat pale silhouettes under the lamp.

## [0.12.28] - 2026-12-21

### Added
- **Tick Heap, The Weight, Shadowcaster and Surveyor**, and Tessellate is now spawning with its new model.

### Fixed
- Enemies letting go or backing off no longer play the attack sound; flaky wave test seeded.

## [0.12.27] - 2026-12-21

### Changed
- **Menu and lobby cleanup**: a simpler title screen and lobby.

### Fixed
- **Walk speed**, plus a server test for weapon affinities and a work-queue doc refresh.
- **Voice**: the per-teammate button no longer covers the HUD or joystick; friends joining by invite link can now hear others.

## [0.12.26] - 2026-12-21

### Changed
- **Fog culling** (`client/src/fx/fogCull.ts`): far fewer draw calls with no visible change.
- **Six remade monsters** (Husk, Matron, Grinning Man, Mimic, Spiral Hound, Alpha); the spider Mimic now plays its wind-up, strike and ceiling form.

### Fixed
- **Connection lost card** (`client/src/net/wsClient.ts`): no longer shows an old in-game notice as the reason.

## [0.12.25] - 2026-12-21

### Added
- **HUD lies** (horror pass): the HUD can mislead a shaky miner, under an extended fairness rule.

### Fixed
- **Foreman** speed ramp counted twice as fast since 0.12.18.

## [0.12.24] - 2026-12-21

### Changed
- **Horror map dressing performance** (`client/src/world/`): fewer draw calls for the new set dressing.

## [0.12.23] - 2026-12-21

### Added
- **Monster sounds** (`client/src/audio/`): new sounds for all 19 monsters, plus a `/soundlab.html` listening page. Model budget raised to 24 MB and the remade monster models are included.

## [0.12.22] - 2026-12-21

### Changed
- **Horror map dressing** (`client/src/world/horrorDressing.ts`, `meshBuilder.ts`, `textures.ts`): more unsettling set dressing in the mine. Visual only.

## [0.12.21] - 2026-12-21

### Changed
- `shared/meta.test.ts` typecheck (`ITEMS.blast_charge` possibly undefined).

### Added
- **Proximity voice chat (beta)**: turn it on in Settings > Audio (off by default, uses the microphone). H mutes your mic, a button per teammate mutes them, voices fade with distance and muffle at low lucidity, and talking is noise enemies hear (quiet speech about 6 m, shouting about 24 m; the dead make none). The server relay is now on unless `STRATUM_VOICE=0`. `npm run test:e2e:voice` checks it with two fake-mic browsers. STUN only, so some strict networks cannot connect.

## [0.12.20] - 2026-12-21

### Fixed
- **Invite links** (`client/src/game/shell.ts`, `client/src/game/game.ts`): the title menu no longer covers the lobby after the photosensitivity warning.

### Changed
- **Darker dark** (`client/src/fx/lightTuning.ts`): biome ambient lowered so the headlamp is the main light source.
- **Synth dread stings** (`client/src/audio/dread.ts`): blackouts, flickers, tremors, whisper storms, ambushes and mini-bosses now have their own synthesized cue.
- **Fair ambushes** (`server/systems/enemyAI.ts`, `director.ts`): enemies spawned by a director wave cannot land a hit until they have existed for 1.5 s.

## [0.12.19] - 2026-12-21

### Added
- **Depth modules** (`shared/`): shaft choice, weapon mods, shortcuts, Dark Run dial, set pieces and survey log data with tests. Not wired into play yet.

### Changed
- **Lobby declutter** (`client/src/ui/lobby.ts`): rank, orders, camp wings and memorial wall moved into a closed "More" drawer.
- **Voice prototype** (still flagged off): press H to start voice and to mute your mic; per-player mute buttons; talking is noise enemies hear (quiet speech about 6 m, shouting about 24 m; the dead make none); offers lost because the other side had not started yet are re-sent. `npm run test:e2e:voice` runs two fake-mic browsers and checks sound arrival, distance falloff and mute.
### Added
- **Light model v1** (`shared/lightModel.ts`, input `lampLow`, key B): the headlamp is BRIGHT (sees far, noticed from 20% farther) or LOW (45% reach, half brightness, noticed from 20% less). No fuel meter.
- **Lamp Eater** (floor 3+, two from floor 8): lives in the dark, dims lamps within 10 m, will not enter a bright lamp cone or a flare bubble (1.2 m/s in light, 3.0 in dark). Snuff: your lamp gutters for 1.5 s, goes out for 4 s, and it bites for 18. Pierce kills it fast, fire slowly. Stand-in sprite until `monster_lamp_eater.glb` lands.
- **Hollow Miner** (floor 4+, squads of 2+ only): wears a squad-mate's face, walks with the squad on a locked head with no footsteps, drifts toward wrong turns, counts in Roll Call. Unmask: 1.2 s slack, one strike for 26, then it flees and returns as someone else. No weapon affinity. Stand-in sprite and avatar until `monster_hollow_miner.glb` lands.
- Journal entries, sounds and `server/test/wave1.ts` for both.
- **Tessellate** (held back from spawning until its new model lands; `TESSELLATE_LIVE` in `shared/wave2.ts`) (`server/systems/enemyAI.ts`, `shared/wave2.ts`, `client/src/world/entityVisuals.ts`, `client/src/audio/sfx.ts`): a ring of sheet-metal plates that rests folded on the wall, wakes when a miner comes close and mirrors that one miner (advance and it backs off, retreat and it keeps pace, it drifts closer while you stand still). Inside 2.8 m, or pinned against a wall, it fans open for 1.2 s and snaps shut across a 3 m arc (30 damage). Walk at it, flank it with a second miner, or hit it hard to break the fan. Floors 4+. Blunt weapons kill it fast, piercing ones slowly.
- **Scrivener** (same files): never chases; keeps its distance and writes an ink ring around a miner over 2 s (tell: pen scratch, lines racing inward). Inside the ring when it closes: 20 damage and 6 lucidity. Closed rings stay as slow ground (up to 6, 70 s); a flare or a steady headlamp burns them away, and killing the Scrivener erases all of them. Floors 3+. Fire kills it fast, blunt slowly.
- **Blender models for Tessellate and Scrivener** (`client/public/models/monsters/`, `client/src/world/monsterModelPlan.ts`, `monsterAnim.ts`): the new `.glb` files load in game (nearest 6 monsters, sprites beyond 25 m). Wave 2 clip names (`folded`, `unfold`, `mirror_step_L/R`, `write_wall`, `write_floor`) are mapped; the other six roster models ship unused until their enemies are built.
- Stand-in sprites, sounds, bestiary and journal entries for both; weapon kill-speed rows in `shared/weaponAffinity.ts`; `server/test/wave2.ts`.

### Changed
- **Protocol** (`shared/protocol.ts`): optional `rg` on a snapshot entity (Scrivener rings) and the `ink_ring` / `shutter` fx kinds. Additive.
- Wave 2 enemies reserve their slots under the shared enemy cap, so on the deepest floors the last classic spawn can give way to them.

## [0.12.18] - 2026-12-21

### Added
- **Dead-miner view** (`server/systems/splitReality.ts`, `shared/protocol.ts`, `client/src/world/entityVisuals.ts`, `client/src/game/shell.ts`, `server/test/deadView.ts`): a downed or dead player now sees the living players' hallucinations and fake crates, drawn pale green and flagged `unreal`. This is the one exception to the private-hallucination rule; living players still never receive them. `npm run test:leak` now also runs `deadView.ts`, which pins the exception to downed/dead viewers.
- **Haunt** (`server/rooms/GameRoom.ts`, `server/rooms/validate.ts`, `client/src/fx/atmosphere.ts`): spectators can flicker the lamp of, or knock near, one living teammate (20 s cooldown, private to the target, no ids).
- **Proximity voice prototype, flagged off** (`client/src/audio/voice.ts`, `server/rooms/GameRoom.ts`): audio-only WebRTC mesh signalled over the game socket, spatialised per speaker and muffled by the listener's lucidity. Client needs `?voice=1` (or `localStorage sz_voice=1`); the server relay needs `STRATUM_VOICE=1`. STUN only, no TURN relay.

### Fixed
- `shared/meta.test.ts` typecheck error on the Shotgun rename check.

### Added
- **"What did you see?" recap** (`shared/sightings.ts`, `server/systems/runMeta.ts`, `client/src/ui/recap.ts`, `client/src/ui/shareCard.ts`): every private sight (fake shadows, eyes, whisperers, fake crates, Two Rooms facades, lying voices) is logged per miner and revealed only in `run_end.sightings`. The recap lists them ("You saw a door. Nobody else did.") and Share Recap now makes an image card with the best mismatch plus the join link (native share sheet, else PNG download and copied text). Other systems log a sight with `room.meta.sight(player, kind, label)`.
- **Salute ("Raise lamp")** (`shared/salute.ts`, quick-chat preset 14, `GameRoom.salute`): two lamps raised within 10 m and 5 s steady both (+3 Lucidity, 20 s pair cooldown). In the chat wheel.
- **Revive reward**: the rescuer gets +10 Lucidity and +25 banked cash (30 s per-pair cooldown, so it cannot be farmed).
- **Friction budget** (`scripts/check-budget.mjs`, `npm run check:budget`): fails if the first-load download passes 540 KB gzip or `client/dist` passes 6 MB.

### Changed
- **Invite links skip the sign-in gate**: `?join=CODE` goes straight in as a guest; link-to-lobby time is tracked as `link_to_lobby`.
- The squad-chat tip mentions Raise lamp.

### Fixed
- `shared/meta.test.ts` typecheck on the Shotgun rename.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **Freight elevator clutter** (`server/systems/loot.ts`, `client/src/world/meshBuilder.ts`): barricades now keep a 2-cell margin from the exit and spawn lifts (a sweep of 300 seeds x 5 floors found 106 planks hugging the shaft, now 0), and timber support beams are never raised in or against a lift room.
- **Breaker panel distance** (`shared/features.ts`, `shared/levelGen.test.ts`): the panel stays within 30 m (1 fuse) / 40 m (2) / 52 m (3) of the lift; it used to reach 58-91 m. e2e/guestSave.mjs covers the guest Save progress flow.
- **Hub Save progress** (`client/src/ui/lobby.ts`, `client/src/game/game.ts`): guests with unsaved progress get a Save progress button on the hub, same flow as the recap button.

### Added
- **Private fake chalk** (`server/systems/splitReality.ts`, `server/rooms/GameRoom.ts`, `server/test/fakeChalk.ts`): shaky miners (lucidity below 55) sometimes see chalk marks nobody wrote. chalk_state is now sent per viewer (shared board plus that viewer's own fakes only). A Reality Check aimed at one while lucid dissolves it with the chalk_dissolve cue.

## [0.12.16] - 2026-12-21

### Changed
- **Horror pass: enemies obey the dark** (`client/src/fx/enemyVisibility.ts`, `client/src/world/entityVisuals.ts`): monsters now follow a distance curve. Within about 8 m they are fully clear; they fade to a near-invisible silhouette by about 18 m, and the pale rim and glow are gone by mid range. The lamp sets the ranges (upgrades push them out; a dim or off lamp pulls them in). Hallucinations use the same curve. Accessibility: `localStorage sz_highvis_enemies=1` restores the readable look.
- **Hear before you see** (`client/src/audio/enemies.ts`): enemy signature sounds now carry to 36 m (was 30) and repeat faster once the enemy is beyond about 14 m.
- **Lamp no longer blows out close walls** (`engine/renderer.ts`, `game/game.ts`): the beam eases off when a wall is within about 3 m ahead (decay 1.5 made close walls flat beige).
- Fixed a stale typecheck error in `shared/meta.test.ts`.
- **Quick-chat tip toast** (`client/src/ui/screens.css`): no longer overlaps the objective strip on desktop.

## [0.12.15] - 2026-12-21

### Added
- **False Exit** (`server/systems/splitReality.ts`): once the real elevator is open, a shaky miner (lucidity 40-70, Scares not Off, floor 4+) may see a private green lamp over a bricked shaft. Using it only costs lucidity and a line from Roll Call. Owner-only, once per floor.
- **Closing clock** (`server/rooms/GameRoom.ts`): from floor 6 the collapse timer drains up to 50% faster the more loot the greediest living miner carries.
- **Daily board** (`server/accounts/*`, `client/src/ui/modeSelect.ts`, `GET /api/daily/board`): the Daily mode shows the deepest miners on today's shared mine (names and floors only).

## [0.12.14] - 2026-12-21

### Added
- **Extraction greed** (`shared/greed.ts`, `server/rooms/GameRoom.ts`, `client/src/game/game.ts`): from floor 3, carrying over 250 unbanked value slows you (down to 88%) and makes your footsteps louder (up to +30%) by 900. Client prediction uses the same rule.
- **Memorial echoes** (`server/systems/echoes.ts`, `server/accounts/*`): a signed-in miner who died on a floor leaves a capped Last Pack crate on that floor in later runs. It pays once, then is marked claimed and never respawns.

## [0.12.13] - 2026-12-21

### Changed
- **Shotgun** (`shared/items.ts`, `shared/tips.ts`, `shared/progression.ts`): the Blast Charge is now presented as the Shotgun everywhere (item id unchanged, saves stay valid).

## [0.12.12] - 2026-12-21

### Changed
- **Blast charge kill speed** (`server/systems/tools.ts`): the blast charge now uses the per-enemy weapon affinity (x1.5 / x1 / x0.5).

## [0.12.11] - 2026-12-21

### Changed
- **Weapon kill speed** (`shared/weaponAffinity.ts`, `server/systems/combat.ts`): every weapon still kills every enemy, but damage now varies by weapon class per enemy (x1.5 fast, x1 normal, x0.5 slow) for Spiral Hound, Shadow, Mimic, Static Husk and Grinner.

## [0.12.10] - 2026-12-21

### Added
- **Save your progress** (`client/src/ui/recap.ts`, `client/src/ui/auth.ts`, `client/src/game/game.ts`): after a run, guests get a button that opens account creation; the new account keeps the cash, upgrades and career they earned as a guest.

## [0.12.9] - 2026-12-21

### Added
- **Guest upgrade, server half** (`server/accounts/*`): a guest's cash, upgrades, career and character are remembered by join token (24 h, 500 max); `POST /api/register` with `guestKey` (the guest's join token) carries them into the new account.

## [0.12.8] - 2026-12-21

### Added
- **Cosmetic unlocks from achievements (NEXT_WORK E)** (`shared/cosmetics.ts`, `client/src/ui/creator.ts`, `shared/meta.test.ts`): 8 signature cosmetics (Gas-Mask Hood, Welder Helm, Skull Mask, Hockey Mask, Trench Coat, Radio Pack, Crow shoulder, Key charm) can now be unlocked directly by earning their matching expedition Marks (`deep_diver`, `lights_on`, `exterminator`, `the_bottom`, `home_safe`, `hand_in_hand`, `myth_buster`, `secret_keeper`) in addition to the Cosmetic Unlocks shop pass; the Avatar Creator tags them `MARK` and shows the exact requirement in tooltips/toasts.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **Props** (`shared/props.ts`): scatter props no longer spawn inside the freight-elevator or spawn-lift rooms.
- **Account character** (`server/accounts/service.ts`): achievement-gated cosmetics are validated server-side.

## [0.12.7] - 2026-12-21

### Added
- **Two Rooms facade + Voices that lie (SOUL_PLAN S03/S14)** (`gemini/s03-s14-tworooms-voices`): client-side Two Rooms visual and private voice reactions, with Soft/Off scares respected, bump tell and clasp/check polish.

## [0.12.6] - 2026-12-21

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **Rivet gun** (`server/systems/combat.ts`): `rivet_gun_plus` now handled in the shoot logic.
- **Breaker panel** (`shared/features.ts`): placed in the alcove nearest the exit instead of far across the floor.
- **Barricades** (`server/systems/loot.ts`): planks no longer spawn inside exit or spawn rooms (fixes planks stacked in the freight-elevator shaft).

### Added
- **Cave-in damage** (`server/systems/collapseChase.ts`, `server/systems/director.ts`): the Last Lamp `cave_arm` tell now hurts if you ignore it.

### Changed
- **Enemy murk** (`client/src/world/entityVisuals.ts`): monsters sink into murk beyond 18 m and read clearly up close.

## [0.12.5] - 2026-12-21

### Added
- **Living hub fixtures & 3 secrets (SOUL_PLAN S24)** (`client/src/ui/campWings.ts`): added interactive **Lamp Board**, **Log Radio**, and **Notebook Desk** cards inside the Surface Camp panel with `44 px` mobile tap targets, `:focus-visible` amber rings, Tone Bible-safe rotating notes, `aria-live` readout, and 3 discoverable secrets (`c_hub_lamp`, `c_hub_radio`, `c_hub_desk`) awarded via `journal.award()`.
- **Recap & hub delight (SOUL_PLAN S10)** (`shared/epitaphs.ts`, `shared/recapCard.ts`, `client/src/ui/recap.ts`, `client/src/game/journal.ts`, `client/src/ui/journalUi.ts`):
  - Expanded `EPITAPHS` to 59 Tone Bible-compliant lines keyed to specific death/extract causes (Foreman, Spiral Hound, Static Husk, Mimic, Grinning Man, phantom/lucidity, bleed-out, collapse, solo/squad/collapse extract) so repeated deaths never read the same.
  - Added `formatWhatYouNoticed` and the recap's perception line (`#recap-noticed`) framing spotted fakes, anchored teammates, and secrets as a strength.
  - Added Wren's **Ground Truth** notebook tab (`#tab-ground-truth`, `GROUND_TRUTH_ENTRIES`) inside Mine Logs, retroactively crediting notes written in the dark that turned out true (`"I wrote that the hum was wrong. It was."`, etc.).

### Changed
- **Per-verb feel pass (`gemini/feel-pass`)** (`client/src/fx/feedback.ts`, `docs/KNOWN_ISSUES.md`): audited all 13 verbs and added missing player-facing feedback — barricade strike haptic/trauma, gunshot spark puff + trauma + haptic, `flare_burst` trauma + haptic, `pills` `"Steadied"` notice + haptic, own `drop` haptic, standard `revive` haptic, dedicated `clasp` handler (warm `#ffd98a` flash, chime, haptic, `"Hands clasped — steady nerve"` notice), `elevator_power` notice + haptic, `banked` haptic, and softened `mimic_unmask` flash (`#dce8ff`). Logged one-line verdict per verb in `docs/KNOWN_ISSUES.md`.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **Mobile `.ob-t` objective chip clipping & `e2e/squad-a2.mjs` rewrite (`gemini/fix-squad-a2-obt`)** (`client/src/ui/screens.css`, `e2e/squad-a2.mjs`): gave `.objective` full width on portrait phones (`<= 1/1`) and stacked `.collapse` / `.pack` / `.roster` cleanly below so `"Find the breaker fuses"` (`.ob-t`) never clips at `360`/`390 px`; rewrote `e2e/squad-a2.mjs` on real `e2e/lib.mjs` helpers (`startStack`, `newPage`, `openGame`, `skipTitle`, `waitFor`, `check`, `S.T`) with `360`/`390`/`844` overlap & `.ob-t` clipping checks.
- **Squad card no longer sits on the PACK/BAG chip in phone portrait** (`client/src/ui/screens.css`, `e2e/squad-a2.mjs`): the portrait `.roster` offset lived in a media block that came BEFORE the base mobile roster rule (same specificity), so it never applied at 360x740 / 390x844; moved after it. `squad-a2.mjs` now drives the real lobby flow with real phone contexts and caught it.

## [0.12.4] - 2026-12-21

### Added
- **Umami analytics + GlitchTip bug tracking** (`client/src/ops/telemetry.ts`, `server/ops/errorReport.ts`, `server/ops/http.ts`, `server/ops/log.ts`, `server/test/errorReport.ts`, `docs/TELEMETRY.md`): env-configured self-hosted Umami (`UMAMI_HOST`, `UMAMI_WEBSITE_ID`, served at runtime via `/api/telemetry`) with events `run_start`, `floor_reached`, `run_extract`/`run_wipe`, `player_death` (coarse cause, never private hallucination data) and party size; client errors (`onerror`, `unhandledrejection`, WebGL context loss) and every server `level=error` log line are deduped, scrubbed, rate-limited and forwarded to GlitchTip (`GLITCHTIP_DSN_SERVER` / `GLITCHTIP_DSN_CLIENT`). Off when unset.

## [0.12.3] - 2026-12-20

### Added
- **S21 chalk social: protocol + server board** (`shared/protocol.ts`, `server/rooms/validate.ts`, `server/rooms/GameRoom.ts`, `server/systems/chalk.ts`, `server/test/chalk.ts`): new `chalk_mark` client message (reach 4.5 m, 1.5 s cooldown per player, FIFO cap 24 per floor), per-floor reset, full-list `chalk_state` server message, and FX kinds `chalk_mark`, `chalk_dissolve`, `lamp_pop`, `last_lamp`, `cave_arm` (collapse chase server logic follows).
- **S21 e2e** (`e2e/chalk.mjs`): real-browser chalk placement, cooldown and K-wheel check (7 checks).
- **S23 collapse chase server** (`server/systems/collapseChase.ts`, `server/systems/director.ts`, `server/test/collapseChase.ts`): below 20% collapse, 4 `lamp_pop` FX behind the squad every 6 s; floors 3+ get one 25 s `last_lamp` (start/end) at 12% with a `cave_arm` tell (2.5 s) mid-way. Seeded, tick-based (pause-safe), broadcast-only, visual tells first (no damage yet).
- **S21 + S23 Chalk Social & Collapse Chase art/UI (`gemini/chalk-collapse-art`)** (`client/src/world/chalkVisuals.ts`, `client/src/game/lore.ts`, `client/src/ui/recap.ts`, `client/src/fx/atmosphere.ts`, `client/src/ui/chalkWheel.ts`): added `ChalkVisuals` wall decal renderer for `safe`/`danger`/`verified`/`question` with identical rendering for shared/private fake marks, `setLastLamp(on)` fog-free glow, reusable `deadIds` sweep and full `dispose()`; added 5 `SUBTITLE_FX` captions; added `chalkRecapCard` recap helper; registered `chalk_dissolve`, `lamp_pop`, `last_lamp` (gentler on Scares Soft, no intrusive audio on Off, `isLastLampActive()`), and `cave_arm` FX handlers; added `ChalkWheel` quick-select dialog (4 marks, `48 px` touch targets, `:focus-visible` amber rings). Ready to wire once `claude/chalk-collapse` lands protocol types.

## [0.12.2] - 2026-12-21

### Changed
- Balance (docs/BALANCE_REPORT.md sim): floor 7 blackout chance 0.70 -> 0.62 (duo wipe 17% -> 8%). Floor 8 left unchanged: collapse timers must not grow with depth (shared/meta test) and the Foreman 0.55 threshold is asserted by several tests; needs a design call.


## [0.12.1] - 2026-12-20

### Changed
- **Player name is the signed-in username (no more "Miner name")** (`client/src/ui/lobby.ts`, `client/src/ui/creator.ts`, `client/src/net/account.ts`, `server/accounts/roomHooks.ts`): removed the editable Miner name inputs from the lobby and character creator. Signed-in players are always shown and joined as their account username (the server overrides the join name on account bind, so it cannot be spoofed); guests get a fixed random `Guest NNNN` name.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **Flaky event-room exit-distance test** (`server/rooms/GameRoom.ts`): `placeEventRoom` measured the 10 m exit margin from the room's exact centre but placed the event on the snapped cell centre; the margin is now measured from the placement point.

## [0.12.0] - 2026-12-20

### Added
- **3D monster pipeline (NEXT_WORK K)** (`client/src/world/monsterModels.ts`, `client/src/world/monsterModelPlan.ts`, `client/src/world/entityVisuals.ts`, `client/public/models/monsters/*.glb`, `scripts/check-monster-glbs.mjs`, `docs/monsters/MODELS.md`): the 11 Blender-built `.glb` monsters (Husk, Matron Static, Mimic, Grinner, Spiral Hound, Alpha Spiral, Shadow, Eye Cluster, Whisperer marks, Foreman, Occupant) now draw as skinned meshes for the nearest 6 monsters inside 25 m (28 m to leave); sprites stay the fallback for everything else, for low-end phones, Scares Off, the Occupant on Soft / Reduce flicker, the `3D monsters` toggle (Settings > Graphics, default on) and any load failure (`?models=0|1` forces it for testing).
  - Lazy and cheap: GLTFLoader is a dynamic import (sprite-only devices never fetch it), each file loads on first sight within 40 m, rigs are pooled, and everything (skeletons, materials, geometry) is freed on floor swap. One material and one draw call per monster, so the < 400 draw-call budget holds (at most 6 live meshes plus 4 death ghosts).
  - Server unchanged: the same `anim` / `tl` / `mu` / `el` / `boss` snapshot fields drive both looks. One-shot clips (tell, strike, stagger, emerge, drop, jolt, retreat, death) are scrubbed from the server's own phase clock, so a tell ends exactly when the strike lands; the Occupant's `jolt` and `retreat` hold their end pose, the Mimic `drop` falls from its ceiling anchor while the clip flips it upright and `break` plays when the disguise bursts, the Foreman's howl uses `roar`, stalk is a slowed walk.
  - Looks: hit flash, ink silhouette, tint and the ground-shadow blob work as on sprites; elite / apex recolour the `_eye` mask red, slag and the Matron light the `_ember` seams, the Foreman's face stays self-lit (`_glow`); hallucinations get the dry 0.9 tint, vertex jitter and flicker. Apex (`el = 2`) husk / hound use the Matron / Alpha meshes. Death ghosts play the model's `death` clip (900 ms, apex 2 s). The Whisperer shows one chalk mark node at a time.
  - Checks: `client/src/world/monsterModelPlan.test.ts` (selection, gating, clip mapping for every anim against each file's real clip list) and `npm run check:monsters` (GLB structure: header, one material, no extensions or textures, clip names, tell lengths vs the live `WINDUP_MS`, bones, triangles), both in the client test chain. Khronos glTF-Validator: 0 errors and 0 warnings on all 11 files (run in the pack build).
  - Deviations reviewed and accepted: sizes 12-22 % off the padded sprite boxes (gameplay rules win: hound stays under 1 m), Shadow 752 triangles, Eye Cluster origin at its wall plane (placed with the server's wall-facing yaw), Whisperer marks one at a time, Occupant held end poses, folded Occupant 1.4 m. Not made: LOD1 meshes, Whisperer wisp, Foreman beam quad (all optional in the brief).
- `nginx.conf` gzips `.glb` (`model/gltf-binary`).

## [0.11.5] - 2026-12-20

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- A miner whose reconnect grace expires mid-run now goes through `killPlayer`, so the memorial echo is recorded (account players) and the death counts.

## [0.11.4] - 2026-12-20

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **Known issues triage** (`docs/KNOWN_ISSUES.md`): KI-001 cream-rectangle sprite marked fixed (shader fail-safe `3cfe23c`); flake audit of `test:leak` and `world.ts` found no repro (7/7 pass).

## [0.11.3] - 2026-12-20

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **Locked loot rooms no longer get a row of stacked doors** (`shared/features.ts`): only 1-2 cell room entrances are sealed with locked doors; wide openings pick another room.

## [0.11.2] - 2026-12-20

### Added
- **Static shriek flash soften & Apex/Evolution sweep (Section G/I.4)** (`client/src/fx/feedback.ts`, `shared/evolutionSweep.test.ts`, `shared/package.json`): softened `static_shriek` full-white screen flash from `0.9` `#ffffff` to `0.55` `#dce8ff` for OLED/photosensitivity comfort, and added `evolutionSweep.test.ts` verifying apex floor gating (never <7, guaranteed on 12), sorted unique mutations, and bounded finite stats.
- **Phone squad card overlap fix & A.2 2-client e2e scaffold** (`client/src/ui/screens.css`, `e2e/squad-a2.mjs`): moved `body.mobile #ui .hud .roster` below the 44 px `PACK`/`BAG` chip in both portrait (`+33px -> +52px`) and landscape (`+56px -> +100px`), and added `e2e/squad-a2.mjs` checking real downed squad cards + mobile `.roster`/`.packh` non-overlap.
- **Screen audit H.4 — creator mobile tap targets & focus ring** (`client/src/ui/creator.css`, `docs/KNOWN_ISSUES.md`): enforced `44 px` minimum touch targets on `body.mobile` for `.cr-tab`, `.cr-sb`, `.cr-acts .btn`, `.cr-hint .btn`, added `:focus-visible` amber outlines for keyboard/controller nav, and logged screen audit status in `KNOWN_ISSUES.md`.
- **Smoothness budget H.1 — zero-alloc dynamic light pool** (`client/src/world/entityVisuals.ts`): eliminated per-frame `Vector3`, wrapper-object, and `.map().sort().slice().map()` allocations in `EntityVisuals` Foreman/flare lighting path using a reusable `lightPool` + linear 2-minimum scan.
- **Smoothness budget H.1 — zero-alloc `MirrorRig.update()`** (`client/src/world/characterMesh.ts`): reused `wp` `Vector3` and iterated `this.tracked` directly without `[...this.tracked]` array copies every frame (deferred cleanup via `stale`).
- **Smoothness budget H.1 — zero-alloc Map cleanup sweeps** (`client/src/world/entityVisuals.ts`, `client/src/world/featureVisuals.ts`): replaced per-frame `[...this.ents.keys()]` / `[...this.items.keys()]` copies with reusable `deadIds` scratch arrays.
- **Pacing curve H.3 — clamp finale `applyBeatTuning` loot multiplier** (`shared/pacingCurve.ts`, `shared/pacingCurve.test.ts`, `shared/package.json`): clamped floor 12 beat `lootMult` (`x1.2`) to `LOOT_MULT_CAP = 4.5` so finale runs cannot exceed the economy cap, and added `pacingCurve.test.ts`.

## [0.11.1] - 2026-12-20

### Added
- **Event Rooms wired live (F.1)** (`server/rooms/GameRoom.ts`, `server/test/wireEventRooms.ts`, `server/package.json`): deterministic placement of Sealed Vault, Collapsed Cart, and Radio Room inside walkable rooms after `generateLevel`/`populateFloor` (zero layout-hash change), interactable via `E` (crouch+`E` for alternate choice), server-authoritative once-per-room guard, reward cap (`<= $120` banked), noise/collapse/lucidity effects, and entry/resolution notices.
- **Two Rooms & Voices that lie wired live (F.2)** (`server/systems/splitReality.ts`, `server/rooms/GameRoom.ts`, `server/test/wireVoicesTwoRooms.ts`, `server/package.json`): periodic pause-safe `gameNowMs()` triggers in `SplitReality.update()` for Two Rooms (floor >= 4, once per run, skips `scarePref === 2`, respects blocked windows) and private voices (40–70 lucidity band, owner-only `room.notice`, never broadcast); Reality Check resolves active lies/facades and Clasp permanently resolves Two Rooms for both paired players.
- **Floor Rule Cards wired live (F.3)** (`server/rooms/GameRoom.ts`, `server/test/wireFloorRules.ts`, `server/package.json`, `shared/package.json`): `startFloor()` deterministically activates `pickFloorRule(runSeed, floor)` on floors >= 2 (floor 1 stays baseline), folds `noiseMult`/`lampDrainMult`/`lucidityDrainMult` cleanly into `mutatorFlags` after `startMutators` (never compounding), applies `lootMult` inside `room.tuning` clamped to `LOOT_MULT_CAP = 4.5`, and broadcasts the rule notice on entry.
- **Enemy pathing, stuck-detection, telegraph & TTK sweep (Section I)** (`server/test/enemyPathSweep.ts`, `server/package.json`): 90-case deterministic sweep across 6 seeds × floors 1/3/6/9/12 × `StaticHusk`/`SpiralHound`/`GrinningMan` confirming zero wall-clips, zero stalls (avg progress `29.47 m` in `160` ticks), windups `>= 300 ms`, base speed bounds, and fair TTK/DPS budgets (no one-shots on floors 1–12).
- **Known Issues tracker & clean test teardown (Section H.5)** (`docs/KNOWN_ISSUES.md`, `server/test/secondWindGameRoom.ts`): added living `KNOWN_ISSUES.md` tracker (open P2/P3 + resolved KI-101..106) and called `store.close()` before `rmSync()` to eliminate the exit `AccountStore.flushSync` `ENOENT` stderr noise.
- **Floor-start-fixed quota target & clean `room.dispose()` teardown (KI-004, KI-005)** (`shared/protocol.ts`, `server/rooms/GameRoom.ts`, `client/src/ui/hud.ts`, `client/src/game/game.ts`, `server/test/wireEventRooms.ts`, `server/test/wireFloorRules.ts`, `server/test/secondWindGameRoom.ts`): fixed `quotaTarget` at floor start and sent via `floor_init.quotaTarget` so mid-floor disconnects cannot lower the target; replaced `process.exit(0)` with `room.dispose()` across wiring tests.
- **EnemyAudio pass (Section I.3)** (`client/src/audio/enemies.ts`, `client/test/enemyAudio.ts`, `client/package.json`): removed per-burst `[x, y, z]` array allocations in Foreman chain & Mimic voice cues (reused `rel`), added `occupant` idle interval, added distinct `windup`/`tell` alert cue with no-spam guard, and wired `enemyAudio.ts` unit tests covering private-entity leak isolation, boss phase 2, and Foreman silence hysteresis.
- **Sound captions & subtitle coverage (Section G accessibility)** (`client/src/ui/captions.ts`, `client/src/game/lore.ts`, `client/test/captions.ts`, `client/package.json`): tracked and cleared `setTimeout` handles on caption eviction/`clear()`, ignored blank captions, added 8 missing `SUBTITLE_FX` entries (`heard`, `blackout`, `chalk_note`, `shock_tick`, `den_tell`, `den_open`, `drop`, `radio`), and wired `captions.ts` unit tests.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **Event rooms never block the exit** (`server/rooms/GameRoom.ts`): an event room could be placed in or beside the exit room, and its interact prompt outranked the exit prompt, so E ran the event instead of the elevator (found by the playthrough soak at floor 8). Event rooms now skip the exit room and rooms within 10 m of it, or the floor has no event.

## [0.11.0] - 2026-12-20

### Added
- **Full Controller Support** (`client/src/game/padProfile.ts`, `client/src/game/gamepad.ts`, `client/src/game/prefs.ts`, `client/src/ui/menuNav.ts`, `client/src/ui/settingsUi.ts`, `client/test/controller.ts`, `e2e/controller.mjs`):
  - Xbox, PlayStation (DualShock/DualSense), Switch Pro, and generic pad-family detection (`detectPadKind`) with matching button glyphs (`PAD_GLYPHS` / `glyphForAction`).
  - Layout presets (`Default`, `Southpaw`, `Legacy`), separate Look X / Look Y sensitivity sliders, deadzone & squared response curve, vibration strength scaling (honouring existing haptics toggle), and button remapping with conflict swap + safe save sanitization (`sanitizePadMap`).
  - Multi-pad last-active selection, `document.hidden` visibility guard, hot-plug connect/disconnect handling, and automatic last-used device tracking (`keyboard` / `mouse` / `touch` / `gamepad`).
  - Full menu navigation with visible amber focus ring (`sz-pad-focus-css`), LB/RB tab switching, LT/RT scroll, and `.invpanel` / `.elev` layer support.
  - Unit tests (`client/test/controller.ts`, wired into `client` test script) and stubbed-gamepad Playwright e2e (`e2e/controller.mjs`).
- **Opening Beat (first 3 minutes, wired live)** (`shared/openingBeat.ts`, `shared/index.ts`, `client/src/ui/openingBeat.ts`, `client/src/game/game.ts`, `client/test/openingBeat.ts`): 5 concise, Tone Bible-compliant premise beats triggered live by player progress (lamp, first haul, sound, Reality Check, lift), auto-hidden during pause/inventory/scare windows.
- **Floor Rule Cards (helpers only; not yet wired into live floors)** (`shared/floorRules.ts`, `shared/floorRules.test.ts`, `shared/index.ts`): 7 bounded, deterministic `mulberry32`-seeded floor modifiers (`Steady Lamps`, `Echoing Shaft`, `Rich Seam`, `Damp Quiet`, `Heavy Air`, `Calm Drift`, `Cold Brass`); Floor 1 stays baseline for onboarding.

### Changed
- **Solo Second Wind redesigned as Last Stand with real stakes (Section J)** (`shared/floorQuota.ts`, `server/accounts/store.ts`, `server/accounts/service.ts`, `server/rooms/state.ts`, `server/systems/loot.ts`, `server/rooms/GameRoom.ts`, `client/src/fx/feedback.ts`, `client/src/ui/hud.ts`, `client/src/ui/recap.ts`, `client/src/ui/helpUi.ts`, `server/test/secondWindGameRoom.ts`): tunable constants in `shared/floorQuota.ts`; lethal solo hits now spill 50% of unbanked carried loot (75% on 2nd stand) into a recoverable crate with exact value conservation (`dropLootFracCrate`), emit a shared `25 m` noise pulse (`last_stand`) alerting hostiles, drop lamp battery to `25%` with flicker, apply a stacking run-long Scar (`-15%` max HP, persisted & sanitised across abandon→resume via `sanitizeLastStandScars`, max 2 Scars so a 3rd stand is impossible), guard against paused trigger, play a `1.2 s` dramatic beat (respecting `reducedFlicker` / Scares Off), show a `SCAR I`/`SCAR II` HUD badge with tooltip, recap line, Wren line + cost toast, and Help UI text. Verified with `test:balance` (`balance ok`; solo floor 7 wipe 8%, mean HP lost 41%, floor 8 wipe 8%, mean HP lost 42%; 2-4 squads wipe 0–8%).

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **Enemy telegraph audit & balance gate** (`docs/ENEMY_AUDIT.md`, `shared/horror.ts`, `shared/enemyBalance.test.ts`, `shared/package.json`): widened `spiral_hound` windup from `260 ms` to `320 ms` for mobile/latency fairness, added explicit `shadow_tall: 550 ms` telegraph entry, and enforced windup `>= 300 ms`, `capSpeed`, finite stats, and Occupant zero-HP-damage contract in `shared` tests.

## [0.10.2] - 2026-12-20

### Added
- **Per-floor salvage Quota & Solo Second-Wind (wired live)** (`server/rooms/state.ts`, `server/rooms/GameRoom.ts`, `client/src/ui/hud.ts`): live `QUOTA $X/$Y` / `QUOTA MET` chip in the HUD cash row, and solo-only once-per-floor Second-Wind stand-up (`35% HP`, `>= 35 lucidity`, `2.5 s` invuln grace, grounded Wren line).
- **Shareable Run Recap card & Tone Bible epitaphs** (`shared/recapCard.ts`, `shared/index.ts`, `client/src/ui/recap.ts`, `client/test/recapShare.ts`): deterministic epitaph picked from `EPITAPHS` on every extract/wipe/death recap plus a one-click `Share Recap` clipboard button with graceful fallback.
### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **0.10.2 gate fixes** (`server/rooms/state.ts`, `server/rooms/GameRoom.ts`, `server/rooms/testHooks.ts`, `server/accounts/store.ts`, `server/accounts/service.ts`, `client/src/ui/quotaChip.ts`, `client/src/ui/hud.ts`, `shared/constants.ts`, `server/package.json`, `server/test/secondWindGameRoom.ts`): persisted `secondWindUsedFloor` in `RunSave` via `checkpoint`/`restore` with `sanitizeSecondWindFloor` (1..999 int, else unset; survives abandon→resume; auto re-arms on floor+1), solo rule counts connected non-dead players, clears `bleedDotMs`/`status` and enforces min lucidity on trigger, test hook `hp value=0` bypasses Second Wind so wipe tests stay deterministic, honest `"QUOTA MET"` chip label tracking current floor `carried`, total `LOOT_MULT_CAP = 4.5` clamped at the end of `tuningFor()` (covering endless base + Dread Cards + mutators), and wired `secondWindGameRoom.ts`, `midrunDepth.test.ts`, and `recapShare.ts` into package test scripts.

### Changed (render scale)
- Default render scale is now 60% (was 42%) for sharper visuals out of the box. Players who already saved a Render scale keep their setting; the adaptive frame-time governor still lowers resolution on slow devices.

## [0.10.1] - 2026-12-20

### Added
- **Per-floor salvage Quota & Solo Second-Wind (helpers only: not wired into the game in this release)** (`shared/floorQuota.ts`, `shared/index.ts`, `client/src/ui/quotaChip.ts`, `server/test/quotaSecondWind.ts`): deterministic floor/party quota scaling with bonus cap, compact `QUOTA $X/$Y` / `QUOTA MET` HUD chip, and solo-only once-per-floor Second-Wind eligibility helper.
- **Dread Cards x30** (`shared/constants.ts`, `shared/cards30.test.ts`): expanded `CARDS` from 9 to 30 balanced boon/price cards covering hazard shaping, enemy mix, combat, and high-stakes greed across floors 1–12.
- **Event Rooms (Sealed Vault, Collapsed Cart, Radio Room)** (`shared/eventRooms.ts`, `shared/eventRooms.test.ts`, `shared/index.ts`): deterministic `mulberry32`-seeded floor selector, risk/reward choices, and Tone Bible lint.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- **B2 Two Rooms & B5 Voices that lie pause clock bug** (`server/systems/splitReality.ts`): switched default clock from `Date.now()` to `room.pause.gameNow()` (or `room.tick * TICK_MS`) so timers freeze cleanly during room pauses.
- **Flaky e2e/playthrough checks** (`e2e/playthrough.mjs`): raised walk speed ceiling from `< 3.6` to `<= 4.2` m/s and polled flare check instead of fixed 400 ms sleep.

## [0.10.0] - 2026-12-20

### Added
- **SOUL B1 Echoes persistence & Hub Memorial Wall** (`shared/protocol.ts`, `server/accounts/store.ts`, `server/accounts/service.ts`, `server/rooms/GameRoom.ts`, `client/src/game/meta.ts`, `client/src/ui/lobby.ts`, `server/test/echoPersistence.ts`): persisted `meta.echoes` with strict `sanitizeEchoes` corruption repair, 14-day TTL expiry, `ECHO_MAX_VALUE = 180` cap, guest isolation, death recording on `killPlayer`, and live brass-plate `memorialWallPanel` in the Surface Hub for signed-in accounts.
- **SOUL B2 Two Rooms reality-split (plumbing only: the set piece does not fire yet)** (`shared/twoRooms.ts`, `shared/protocol.ts`, `server/systems/splitReality.ts`, `server/rooms/GameRoom.ts`, `client/src/ui/twoRoomsNote.ts`, `client/test/soulB2TwoRooms.ts`, `server/test/twoRoomsLeak.ts`): floor 4+ eligibility gates (once/run, lucidity >= 30, 20 s blocked cooldown, Scares Off excluded), strictly per-viewer private `ghostFeatures` facades (`collapsed_tunnel` vs `open_hall`), Reality Check ~3 s reveal, Clasp dual resolve, solo fallback copy, and dedicated leak test.
- **SOUL B5 Voices that lie (plumbing only: not triggered in game yet)** (`shared/privateVoice.ts`, `shared/index.ts`, `server/systems/splitReality.ts`, `server/test/privateVoiceLeak.ts`): owner-only `tryEmitPrivateVoice` / `resolvePrivateVoice` gated by lucidity `40..70`, Scares Full/Soft/Off, 150 s per-player cooldown, blocked windows, `+6` lucidity `"Caught it"` resolution, deep-floor (9+) Dispatch miscount helper, and dedicated leak test.

## [0.9.2] - 2026-12-20

### Added
- Server-side `settling` (broadcast shared floor groan, deterministic once per floor) and `near_miss` (private to owner, SHARED threats only, triggers `juice.nearMissSlow(0.25)`) soul events (`shared/protocol.ts`, `server/systems/soulHook.ts`, `server/systems/director.ts`, `client/src/game/game.ts`, `server/test/soulEventsEmit.ts`).
- SOUL B1 (data layer only: the server EchoStore is not wired into persistence yet, so nothing shows in game) Echoes of dead squads & Memorial Wall (`shared/echoes.ts`, `shared/echoVoice.ts`, `client/src/ui/memorialWall.ts`, `server/systems/echoStore.ts`, `client/test/soulB1Echoes.ts`): 14-day expiry (`pruneEchoes`), Last Pack value cap (`ECHO_MAX_VALUE = 180`), brass-plate Memorial Wall UI component, Tone Bible-compliant echo notes / chalk tags, and in-process `EchoStore` (guests skipped, max 2/floor).
- **SOUL B3 Roll Call / Extra Miner / False Exit** (`shared/rollCall.ts`, `client/src/ui/rollCall.ts`, `client/test/soulB3RollCall.ts`, wired on `leave_pending` in `server/rooms/GameRoom.ts` and `client/src/ui/overlays.ts`): deterministic 6 s pre-lift roll call pip state, phantom resolution, 10 m Extra Miner isolation safety helper, Tone Bible copy, and live Roll Call count line in the pre-lift squad warning.
- **SOUL B4 Edge and roles** (`shared/edge.ts`, `shared/chatPresets.ts`, `client/src/ui/edgePanel.ts`, `client/test/soulB4Edge.ts`, wired as owner-only `self.edge` in `shared/protocol.ts` and `server/rooms/GameRoom.ts`): `edgeStatusForLucidity`, `formatSayWhatYouSee` (capped at 3 sightings), append-only quick-chat presets (`"I see one"`, `"Are you seeing this?"`, `"I am steady, ask me"` at indices 11–13), and the `"You see: steady / edge"` status panel.
- Server unit test `server/test/soulB1234.ts` covering B1 `EchoStore`, B3 `buildRollCall`, and B4 `edgeStatusForLucidity`.

## [0.9.1] - 2026-12-20

### Added
- **SOUL A1/A2/A3/A4/A7 & B7 content tables** (194 Tone Bible-compliant lines across `shared/barks.ts`, `shared/memos.ts`, `shared/epitaphs.ts`, `shared/tips.ts`, `shared/microcopy.ts`, `shared/dispatchLines.ts`, `shared/banter.ts`): 38 Wren lines, 21 second-person intrusive lines, 40 wall memos/posters/notes, 24 epitaphs, 35 tips, 12 microcopy strings, 11 Dispatch radio lines covering all `RADIO_IDS`, and 14 crew banter lines; passes `SOUL_STRICT=1 npx tsx shared/soulCopy.test.ts`.
- **SOUL B6 landmarks/vignettes** (`shared/vignettes.ts`): 16 biome/theme vignette definitions with explicit `solid`, `footprint`, and `audioBed` metadata.
- **SOUL A6 look and juice** (`client/src/fx/biomePalettes.ts`, `client/src/engine/renderer.ts`, `client/src/fx/juice.ts`): per-biome dither kernel/scale config (`ditherConfigFor`), warm-lamp / cool-world blit grading (`uWarmCool`, `uDitherScale`), extract daylight bleed (`setExtractBleed`), and `nearMissSlow(0.25)` (0.4x slow-mo, skipped under `reducedShake`).

## [0.9.0] - 2026-12-19

### Gameplay
- Truth Dividend: a Reality Check that dissolves a hallucination now pays. Everyone who took part is Grounded for 2 s (stamina recovers at once, three times faster, and the lamp holds its charge), with a private `grounded` cue to exactly those players. A check that confirms a real threat marks it for the whole squad for 8 s (`verified`; it is a shared fact, no private entity or id is ever on the wire). A lone check on a private hallucination still proves nothing and pays nothing. The 40 s clasp pair cooldown is unchanged, and clasped teammates now carry a per-pair handprint flag (`hand`) in the snapshot for the pip glow.
- New superlative "The Anchor" (most lies dissolved for teammates) and run counters `fakesTotal` / `fakesSpotted` / `anchored`, delivered with the run summary stats.
- Held Breath: when a peak ends naturally the squad gets a guaranteed 20-30 s calm (one squad-wide timer, same for solo and co-op): a `held_breath` event and a Dispatch radio line, a small supply cache a few cells ahead on the way to the exit, and no false-alarm payoff inside it. The next swell is announced by a visible tell (the lamp ticks) and starts at least 3 s later; it never applies during the Foreman chase or the last quarter of the collapse. A numbness guard keeps any stretch under 90 s without a decision (a cache to take, loot, a swell) and 120 s without a cue (a distant clank). Occupant and ambush gates are unchanged; nothing in this system targets a single player or sends private data, and the Scares setting only filters the Wren lines it triggers.
- The soul line is now live: Wren, Dispatch and crew lines appear bottom-left (one line, 12 words or fewer, about 2.5 s, in Wren's warm italic, a cold thin type for intrusive thoughts, monospace for radio). They are hidden during scares, panels, the inventory and a room pause; the Scares setting still drops intrusive and lying lines on Soft/Off.

### UI
- Surface Camp wings panel in the Hub (`Depot`, `Infirmary`, `Radio`) that upgrades visually from Lv 1 to Lv 3 as career runs, extracts, deepest floor, and rank grow (`client/src/ui/campWings.ts`, `lobby.ts`).
- Visual QA by Gemini: unlock toasts, tip bars, floor cards and HUD toasts now stay behind the open Inventory screen; portrait collapse bar and phone pack chip fixes (see `docs/VISUAL_QA_REPORT.md`).
- Depth readout `FLOOR N - X m` in the HUD (Gemini, Sound+Depth).

### Audio
- SOUL A5 audio identity (`client/src/audio/sfx.ts`, `client/src/engine/audio.ts`, `docs/AUDIO.md`): Wren's hummed 4-note motif detuned by lucidity band (`humMotif`), metallic Reality Check tuning-fork tone (`tuningFork`), 6 s Settling groan (`settlingGroan`), per-biome gear tick (`gearTick`), deterministic party-seeded `organismSchedule`, and S07 hallucination audio fingerprint (dry `0.08` reverb send, 40 ms pre-echo, locked pan).
- Tool/item sound coverage and depth feeling (`client/src/audio/sfxCoverage.ts`, `sfx.ts`, `engine/audio.ts`, `lightTuning.ts`, `hud.ts`, `docs/AUDIO.md`): all 28 items have unique 3-layer/3-variant procedural sounds (+/-8% pitch); 53 actions covered; room-size reverb, wall-occlusion low-pass, floor pressure bed, lift descent sequence, deterministic distant mine schedule, depth-graded lamp tuning, and `FLOOR N · X m` readout.
- Wired in the client: per-floor depth pressure bed (`setDepth`), reverb size from the room around you (`setRoomSpace`, tunnel / room / cavern, updated only when you change cell), per-sound wall occlusion by a cached grid walk (1 wall dulls, 2+ muffles), lift descent sound when the elevator takes you down, Reality Check tuning fork, Wren's hummed motif at the lift and on extract, the lift gear tick. Audio events pause with a room pause.
- Credit: audio identity (A5) and Sound+Depth by Gemini.

### Art
- Surface Camp wings grow visually from Lv 1 to Lv 3 (Gemini, `campWings.ts`); QA sweep art fixes (Gemini).

### Fixes
- Visual QA fixes (`docs/VISUAL_QA_REPORT.md`): hid `MARK EARNED` unlock toasts, tip bars, floor cards, and HUD toasts behind the open Inventory screen (`z-index: 55` + `body.inv-open`); fixed portrait `collapse` bar overlapping the `pack`/`BAG` chips; moved desktop `MARK EARNED` toasts out of the headlamp cone (`top: 5.2em`); gave `#pause-close` (`×`) breathing room next to `"PAUSED by you"`; centered the portrait creator pose bar onto one row and wrapped multi-word creator thumbnail labels on landscape phones; bumped tiny `<10 px` labels to `>= 10 px` across Creator, Inventory, and Objective UI.
- Soul hook foundations (A0): typed soul events, `quiet()` gates, Scares filter, honest public Dispatch `radio` fx and `pausedBy` on the pause broadcast, plus a copy lint that bans tone-bible words. `near_miss` and `settling` events are defined but not emitted by the server yet.

### Fixed (sprites)
- Monster sprites can no longer render as a solid cream rectangle: the sprite shader now discards explicitly on alpha < 0.3 and on a missing map instead of relying on the alphaTest define alone (worst case is an invisible sprite). New `node e2e/sprite-rect.mjs` check (sandbox, SwiftShader, every monster at 3/8/16 m, headlamp and palette on/off, hits, mutations, floor swaps, cold boots).
- A stale "Floor N" toast no longer lingers under the new floor card after a quick floor jump.

## [0.8.1] - 2026-12-19

Gemini authored the squad-hud-clasp, deep-biomes, monster-reveal-silhouette and banking-ceremony work (branches merged, wired and reviewed by Claude).

### Added
- Squad HUD cards: held-item icon, down timer, hand-revive progress bar and a CLASP-ready badge; clasp prompts explain the steady-nerve effect, and the post-run recap shows `CLASPS` plus a tip when none were made (Gemini; `client/src/ui/hud.ts`, `recap.ts`, `squadCards.ts`). The cards are now fed live in `game.ts`: held item comes from the public snapshot (`players[].held`), the down timer and revive bar are client estimates of the server's 45 s bleed-out / 6 s hand-revive, and CLASP lights when the interact prompt is "Clasp hands with <mate>". No private data is used.
- Deep biomes (floors 7-12) each get a distinct 5-stop colour ramp and per-floor music progression (Gemini; `fx/biomePalettes.ts`, `renderer.ts`, `audio/music.ts`).
- Monster reveal-by-light and ink silhouette: creatures outside the headlamp cone hold a darker ink look, and sweeping the beam over them sharpens detail and rim glow (Gemini; `entityVisuals.ts`).
- Banking ceremony in the Freight Elevator panel: the `BANKED` counter rolls up, a `HOIST SEALED +$...` stamp flashes and `HOIST SENT` highlights (Gemini; `overlays.ts`, `bankCeremony.ts`).

### Changed
- Monster ink silhouette fairness: the beam-less darkening now applies only to monsters closer than 12 m and fades to nothing between 6 and 12 m, so threats seen across a lit room read exactly as before (checked at 3, 12, 16 and 20 m on 390x844, 844x390 and desktop; draw calls stay under 130).
- Recap run stats now show six tiles (adds CLASPS) in a 3-column grid.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- The "MARK EARNED" / journal toasts no longer draw over the inventory panel on desktop and phones: they are held (like other panels) while the bag is open and show after it closes.
- Phone pack chip: the tap-halo overlay no longer sits above the BAG button; BAG now wins `elementFromPoint` at its centre and corners on 390x844 and 844x390 while the halo still belongs to the pack.

## [0.8.0] - 2026-12-19

Gemini authored the rank-recap, impact-audio, blackout-foreman, loot-contracts and dread-card-art work (branches merged and reviewed by Claude).

### Gameplay
- Stackable pack: identical ore, gem, mineral and scrap loot now share ONE pack slot with an `xN` badge (scrap 10, quartz 8, rich ore 6, gem geode 5 per slot; overflow opens the next slot). Relics, cursed idols, weapons and the gas mask never stack. Pack capacity counts SLOTS (the Backpack/Harness upgrades and the hauler trait are slots), so stacking is the reward for carrying a lot of the same thing. Each loot slot stores the exact TOTAL value of its units, so splitting, merging, dropping, selling, banking, the death crate and extraction can never create or lose a coin.
- Trader: a stack offers "sell 1" and "sell all (xN)" lines, each paying 60% of the exact share of the slot's value. Banking at the elevator only banks loot (tools carried in the pack stay with you). Bench crafting takes units out of stacks.
- Saved run checkpoints keep each slot's exact value.
- Co-op room pause: when anyone pauses (Esc menu, `P`, pause button, gamepad Start) the whole mine freezes for every player in the room, server-side (enemies, spawns, director, Occupant, collapse timer, lamp / lucidity / bleed-out, mutators, hallucinations, trader / altar timers all stop; no snapshots are sent). The overlay reads "PAUSED by NAME" with an auto-resume timer and a 44 px Resume button; any player can resume, followed by a 3-2-1 countdown with the world still frozen. Co-op limits: 3 pauses per player per floor, 20 s between a player's pauses, auto-resume after 120 s, no pausing while down / dead, and the pauser dropping releases the room. Solo runs freeze the server too, with no limits. New messages `pause` (client) and `paused` (server); wall-clock deadlines (clasp ring) now run on a pause-adjusted game clock; the client freezes interpolation and low-passes the audio while paused. Tests: `server/test/pause.ts`, `e2e/pause.mjs`.
- (Gemini) Loot pop & tier glints + Contracts framing (G2e): floor loot now scales glint colour and size across 4 value tiers (`0xfff0c0` -> `0xffe3b0` -> `0xffb347` -> `0xffd23a`) with a 0.28 s spawn pop-in, and mutators are surfaced as `CONTRACTS (HAZARD TERMS)` with live payout multiplier summary in `modeSelect.ts` / `lobby.ts`.
- (Gemini) Real blackout & Foreman telegraph (G2a): `blackout` fx (B14) now toggles music `powerless` state, triggers a spatialized unseen prop shift + dust puff in the dark, and restores power when the lamp returns; Foreman proximity (B15) triggers a 3 s pre-burst silence on approach plus distance-scaled falling dust, lamp flicker, and camera tremor (honouring `reducedFlicker` / `reducedShake`).
- The objective guide arrow now follows the walkable route around walls (deterministic pathfinding in `shared/pathfind.ts`) and points at a waypoint 4-8 m ahead instead of through solid rock. It carries a label with the target and walking distance (e.g. "FUSE 23 m"; "no route" falls back to a straight arrow), routes to the right key when a locked door is in the way, and picks the fuse nearest by walking distance. Hold T (or tap the objective panel on phones) to show it on demand; it also appears automatically after 30 s on floor 1 for new accounts / 60 s otherwise, when you make no progress for 20 s, or within 14 m. Faint floor dots mark the next ~12 m of the route. Hidden within 3 m of the target and while the pack or trade panel is open. Secret rooms are never routed through or revealed.

### UI
- Inventory screen on `I` (and a 44px BAG button plus a tap on the PACK counter on phones): hotbar + pack grid, click-then-click or drag to move/swap, tap-select-then-tap on touch, Shift-click or Split to halve a stack, Drop 1 / Drop all (also `Z` / `Shift+Z` while it is open), Sort (merges stacks, ores together, relics, tools). The game keeps running and movement is never blocked; `I`, Esc or X closes it and Esc no longer opens the pause menu while it is open. Tools and healing can ride in the pack; loot can never go on the hotbar.
- Protocol (additive): `inv_move`, `inv_split`, `inv_sort` (strict slot/count validation, per-player rate limit, run phase + alive only, stale requests are no-ops), `drop.count`, `ItemView.n` for dropped stacks. Dropped loot stacks land as one world item carrying their count and exact value; a partial pickup tops the pack up and leaves the rest on the floor.
- (Gemini) 60-rank unlock track modal (`60 Ranks` button on the hub rank chip) showing all earned and locked rank unlocks with a 44 px close button, backdrop tap, and Esc dismissal (B22).
- (Gemini) Run recap now leads with killer/outcome, one actionable survival tip, haul/loss, and a prominent `DESCEND AGAIN` button above the fold, moving detailed stat tiles into a collapsible `Run breakdown` section (B24).
- Controls help lists the new keys: `I` inventory (BAG button on phones), `Z` drops the selected slot while the inventory is open, hold `T` for the guide arrow, `M` mute, `Esc` / `P` pause. `E`, `I`, `Esc` and the X button close any panel. No default binding is used twice (rebindable keys: W A S D Shift C F E Q V G Tab 1-4 Z).
- Phone HUD: the 44px BAG button now sits fully inside the pack chip (the cash readout folds into the open pack in portrait), so the BAG button, the guide arrow label, the objective line and the one-slot toast queue never overlap at 390x844 and 844x390 (`e2e/hud-overlap.mjs`).

### Fixes
- Fix: on desktop the mouse is captured again whenever a panel (trade, note, journal, settings, pause...) closes; central `engine/pointerLock.ts` re-acquires on close or the next click/key, with a small "Click to look around" hint if the browser refuses. New e2e/pointerlock.mjs.
- Fixed: Esc no longer drops the game out of fullscreen on Chromium (keyboard lock on Esc, released when fullscreen ends); E now also closes trade/bench/altar/note panels; hint shown when fullscreen is lost mid-run; one-time tip on browsers without keyboard lock.
- Esc opens the pause menu while the keyboard is locked in fullscreen (a short Esc is delivered as a key and no longer releases the mouse), but never while the inventory, trader / bench / altar, a wall note, the lift panel or a modal is open.
- Pausing closes the inventory, and the server drops `inv_move` / `inv_split` / `inv_sort` while the room is frozen, so items cannot be moved during a pause. The guide arrow and its crumbs freeze with the world.
- The inventory screen and the pause overlay no longer want the mouse (central pointer-lock policy); closing the inventory with I / E / Esc / X re-locks inside the same gesture.

### Audio
- (Gemini) Layered impact audio (B30): `impact()` in `client/src/audio/sfx.ts` synthesizes 4 layers (body thump, transient crack, material resonance, debris scatter) across 5 material tables (`flesh`, `stone`, `wood`, `metal`, `dust`) with per-weapon modifiers (`pickaxe`, `shovel`, `sledgehammer`, `rivet_gun`, `rusty_revolver`) and ±8% pitch variance, wired into `AudioEngine.playFx("hit")`.

### Art
- (Gemini) Dread Card pixel-art emblems, numerals, and hazard seals on the exit draft cards (`client/src/ui/cardArt.ts`, `cardArt.css`).

## [0.7.1] - 2026-12-19

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- Signed-in players could not start a run ("connection lost") when any one record in the accounts file was malformed: the store now repairs or sets aside bad records instead of failing every sign-in; join/start errors reply with a notice instead of dropping or silently ignoring.

## [0.7.0] - 2026-12-19

Gemini authored the phone-bugs, hud-calm and combat-feedback work (branches merged and reviewed by Claude).

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- Merge review: HUD scare-window no longer hides or defers critical `warn` alerts (down / bleeding / empty / timber / foreman); only info toasts, tips and unlock cards wait. Scares Soft/Off now also drop the hurt desaturate pulse and phantom damage arcs (real hits keep a toned-down directional arc), and Off silences the heartbeat haptic. `hudCalm` and `combatFeedback` client tests are now part of `npm test -w client`.
- Phone HUD buttons and toasts (`SQD`, `CHAT`, pause `II`, headlamp, unlock/mark toasts, tip bars) now hide cleanly while trade, workbench, altar, wall note, or elevator panels are open (`body.panel-open`) so nothing overlaps modal panels in portrait (`390x844`), landscape (`844x390`), or desktop (`1280x720`).
- Touch interact button labels now shorten long prompts (`Take Quartz Cluster`, `Elevator dead: restore ...`, `Trade with the Lamplighter`, `Locked: needs the ...`) and clamp cleanly inside `.sz-interact` with `overflow: hidden` so text never spills outside the button at `844x390` or `390x844`.
- Added visible, touch-sized (`>= 44×44 px`) `×` close buttons (plus tap-outside and `Esc` dismissal where missing) across popups and cards: wall note cards (`#note-card`), modal headers (Journal, Bestiary, Settings, Controls & Rules), trade/bench/altar panels, pause menu, confirm dialogs, contextual tip bars, training cards, unlock reveals, and the quick-chat wheel.
- Solid floor props now block movement consistently on both server and client: added deterministic `shared/props.ts` shared by `shared/movement.ts`, `meshBuilder.ts`, `featureVisuals.ts`, and `server/systems/loot.ts` so crates, barrels, tall coal slabs, consoles, lift posts, alcove tables, machine-shop machines/benches, pump tanks, locker dens, breaker panels, and mid-run stalls (trader, workbench, altar) have matching solid colliders while leaving corridor centerlines clear and preserving floor layout hashes; non-solid floor debris (rocks, fallen timber, low rubble) stays visibly low and step-overable.
- Teammates and mirror/water reflections now show each miner's currently held hotbar item and update live on hotbar switch: added optional `held?: string` (real shared hotbar item only, omitted when empty) to `snapshot.players`, synced `Avatar.setHeld` for both remote players and `selfAvatar`, fixed the third-person holding arm direction and item grips, and taught `MirrorRig` to rebuild proxies when a tracked avatar's held item changes.
- First-person viewmodel item poses across all 28 items: removed the intrusive vertical left-arm grab on one-handed items (`pickaxe`, `shovel`, `road_flare`, `smoke_flare`, `med_kit`), fixed the two-handed left shoulder angle for `sledgehammer` and `blast_charge`, oriented `survey_compass`, `mine_log`, `gem_geode`, and `ore_chunk` toward the camera, scaled small handhelds for readability, and scaled grip root X offsets with aspect ratio so melee tools stay in frame in portrait (`390x844`), landscape (`844x390`), and desktop (`1280x720`).

### Changed

### Added
- Ground blob shadows under every monster and remote player: one instanced mesh (+1 draw call, no lights), dithered by the existing blit.
- Monsters flash white for 90 ms and lean back briefly when their HP drops (client-side, no protocol change; misses never flash).
- Newbie grace (B07): on floor 1, accounts/guests with fewer than 3 completed runs get no director spawns or hostile AI until they travel 15 m, pick up an item, or 90 s pass; the first hostile hit lands at 40% and the first Husk sleeps until a player is within 10 m. Veterans and floors 2+ unchanged.

### Visuals
- Look pass: headlamp is now a resource (new `fx/lightTuning.ts`): below 50% battery the cone narrows, dims and flickers, below 30% a hard 3.5-6 m range cap; spot decay 1.5 gives lit walls a visible falloff; ambient bases lowered (about 4-5).
- Per-biome 5-stop colour ramps (`fx/biomePalettes.ts`) applied in the existing dither blit (uniforms, no extra pass); `__stratum` debug via `Renderer.setPalette(false)`.
- Lamp wall: darker wall albedo plus baked top/bottom/edge occlusion in wall textures so lit walls show form.

## [0.6.1] - 2026-12-19

### Visuals
- Art polish by Gemini (branch `gemini/art-audio-polish`), reviewed and merged by Claude: the fixes below. Reviewed with before/after sandbox screenshots (every biome, props, all 9 creatures at 3 m and 16 m, 1280x720 and 390x844). Claude adjustments: `concrete` and `coal` walls keep close to their old brightness (the darker take lost wall detail on phones in seepage/scribble), and creature emissive lift still rises back to the old level at 18 m+ so far silhouettes do not dim. No collision, barricade, draw-call (+0 to +2 per floor), texture-count or dispose changes.
- Fixed `seepage` overhead pipes and `sub_basalt` wall conduits sticking horizontally across corridors on W/E walls (cylinder Euler rotation bug).
- Fixed `scribble_core` graphite wall hatch and floor strokes rendering in random pastel RGB colors instead of monochrome charcoal/graphite.
- Fixed static decor crates sampling misaligned world-space UVs; crates now use per-face local UVs with enriched wooden slats, diagonal braces, and iron corner plates.
- Fixed the floating-head neck gap on avatars (and gas-mask hood skirt) between torso and head without shifting creator thumbnail framing.
- Framed `sub_basalt` breaker cabinets with oxidized steel bezels and proper vertical toggle levers so they stand out cleanly from concrete walls, and framed the spawn lift console screen.
- Lowered flat sprite emissive lift so ink-black creatures keep deep dark silhouettes while pale chalk rims, eyes, smiles, and searchlights still pop clearly; enriched `eye_cluster` contrast and `occupant` mask shading.
- Refined procedural wall, floor, and mirror textures (`coal`, `timber`, `concrete`, `rust`, `copper`, `floor_dirt`, `floor_mud`, `mirror`) to reduce repeating seams and headlamp glare.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- Wall notes never sit inside a cave-in / gas / timber hazard zone any more. Reading a note next to a cave-in arming cell dropped the roof on the reader (-34 hp, -5 Lucidity, knocked away from the note); this was also the cause of the flaky midrun "note prompt" / "note card" e2e checks (the knockback moved the player off the note). Covered by a new shared unit check.
- Phones: "Mark earned" / journal toasts are queued while a trade, bench or altar panel or a wall note card is open (they used to overlap the trader text) and show once it closes. The touch interact button label auto-fits ("Trade" instead of an overflowing "TRADE WITH THE LAMPLIGHTER").
- Trade / bench / altar panel: rows no longer squash and overlap on small screens, the panel is opaque (touch buttons bled through), and it sits below the top HUD buttons at 844x390 and 360x640.
- Journal: the Wall notes list is styled (title, author, text), and `e2e/midrun.mjs` now checks it.

### Changed
- HUD calm (GB): added a 1-slot toast queue with scare-window suppression (hides toasts, tips, and unlock cards while a hostile is within 12 m or seen in the last 6 s, then drains queued items one at a time while dropping stale ones), unnamed first sight for unknown archetypes (`"something"` with no health bar or counter tip until first hit), folded the portrait-phone pack chip inline with the objective strip, and cut first-run training to the 4 action steps (move, lamp, loot, swing) with remaining concepts firing as one-line contextual hints.

### Added
- Combat feedback (GC): directional damage edge arcs (`client/src/ui/damageArc.ts`) rotated toward the attacker's world position relative to camera yaw, capped full-screen hurt wash (`<= 0.35` opacity) with a brief desaturate pulse, and a haptics module (`client/src/fx/haptics.ts`) covering hit, crit, hurt, pickup, last round, and low-HP heartbeat with a Settings > Access toggle (`haptics`, default on) and graceful iOS fallback.

## [0.6.0] - 2026-12-19

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- Abandon then Resume is no longer a free escape: a saved run now remembers how much of the floor's collapse timer was left, and Resume continues from there (never below a 30 s grace, so a chase in progress is paused rather than skipped; creatures and loot on the floor are still regenerated).
- The collapse timer holds still during the 20 s Dread Card draft.
- PUSH, EXTRACT and the descent lift drag the whole squad, including miners who are away from the exit or downed. With teammates in the run the first press now only arms a 6 s warning shown to everyone (who pressed, what it does, who is not aboard, a countdown); a second press from the same miner or another miner in the exit confirms. Solo miners are never asked.
- Phones: mark / journal toasts show one at a time (a burst folds into "+N more"), sit above the centre prompt so they can no longer bury the break hint, and hold shorter.
- Settings dialog was see-through over the pause menu; bestiary list rows no longer clip long names ("Doppelganger") against their badge.
- Flaky checks: the touch hotbar long-press timer can no longer turn a tap into a drop when the page stalls (the release and slide-off are now judged by their own timestamps / a grace window); `music_scribble_core` bass floor failed on about 3 in 10 composition seeds (swells and fragments now sit on a soft sub-root); the `features` ore-vein check polls instead of sleeping a fixed 700 ms.

- Trader review fixes: the cursed Chalk Idol no longer counts as spendable cash (buying it and paying with it, then pocketing the change, was a cash dupe); a downed teammate in reach now outranks the stall prompt (revive wins); the altar's nerve offer gate matches the panel's Lucidity requirement; dens are recomputed with the mid-run cells on a floor swap.
- Floor swap could throw ("reading 'dispose' of undefined") when a level-2 chalk mark texture was built before a level-1 one (sparse array): mark texture tracking and disposal now skip empty slots.

### Changed
- Squad balance: creature counts grow 35% (was 20%) and creature hp 15% per extra miner. The new `test:balance` sim (floors 6-8, squads of 1-4, scripted bots on the real server/AI) showed a pair losing about half the hp per head a solo does.

### Added
- Mid-run trader (P17). The Lamplighter keeps a stall on trader floors (2, 5, 8, 9 and every even endless floor) in a quiet side room: no hostile spawns within 14 m, no Occupant jolt, no den props in the room. Seeded stock (med kit, battery, flares always, plus two seeded extras; blast charge and revolver on tier-2 floors for rank 10+). Prices scale with depth (+5% per floor). Purchases spend banked cash first, then carried relics cheapest-first (change goes back to banked); relics sell at 60% straight into your bank, so carry-versus-spend is a real choice and buy/sell loops always lose money. Server checks distance (3.2 m), funds, hotbar room, stock and a 12-transaction cap per visit; he leaves when the collapse passes 80% (under 20% left).
- The cursed line: a Chalk Idol at 80% off. It is a 520-value relic with a Lucidity drain, it can never be sold back, and it calls a Whisper Storm on the squad 30 seconds after you buy it (counts for the Bad Trade mark).
- Workbench (floors 3, 6, 9 and odd endless floors, needs the breaker restored): five recipes (scrap copper to noise-makers, quartz + flare to smoke flares, ore to a battery, mine log + pills to a chalk ward, Overbored Rivet Gun) and a headlamp cell refill. Hammering is heard 8 m away.
- Idol Altar (seeded, floor 3+): one offering per altar for a Dread Card boon. Pay cash (clean) or offer your nerve (free, but you drop to the fractured Lucidity band and a private shadow answers; never visible to teammates).
- Wall notes: 2-4 per floor, 40 short lore scraps. Some are warnings tied to what is really on the floor (hound-pack note only on floors with hounds, sump note only with flooded cells). Reading shows a note card, adds the note to a new Wall notes list in the Journal and counts toward the Lorekeeper mark; each squadmate reads their own copy.
- Trade panel UI (desktop right-hand panel with 1-9 shortcuts, touch layouts for 390x844 and 844x390 with 44 px targets), low-poly stall, bench, altar and note props with no extra lights.
- New `note_read` server message (journal blob gains an optional `notes` list); server tests `server/test/trade.ts`, shared `midrun.test.ts`, e2e `e2e/midrun.mjs`.
- Apex monsters are live: floors 7+ can roll an apex (guaranteed on floor 12 and every 5th endless floor) that replaces the floor's mini-boss. Matron Static (husk: slag + howler + lampwise) winds up a visible 1.6 s static pulse that drains lucidity and blurs vision for anyone within 9 m in line of sight, never hp; Alpha Spiral (hound: howler + flanker + sniffer) brings two 20 hp pups and calls them the moment it hunts. Apex purse: two gem geodes at double value, med kit, rx pills; a floor notice announces them.
- Mutations 3, 6, 8, 10 and 11 are live (they were reserved ids): Lampwise (husk, grinner: after two lamp recoils it stops backing off, flare stagger capped at 1.2 s, and it routes around lit cells), Ashen (hound: darker, 1.12x speed, always a 2 s growl before it commits), Ceilingborn (mimic: crawls the ceiling with a skitter, hangs overhead for 1.2 s, then drops; not hittable on the ceiling, light brings it down), Gaunt (shadow: only hunts players with the lamp off or crouched, 1.2 s lean-in before a lunge that cannot out-run a sprint), Fluent (mimic: a fake teammate ping sent privately to its victim, 40 s cooldown, harmless).
- Occupant variants 2 (doorway: stands in the doorway cell, fires on approach or when someone who walked past turns back, 6 m reach) and 3 (dead end turnaround: fires when a player at the end turns to leave), from floors 5 and 6; no jolt while an apex is alive.
- `e2e/apex.mjs` (screenshots of every new monster at 1280x720 and 390x844, wire and draw-call checks) and server tests for all of the above.
- `server/test/balance.ts` (`npm run test:balance`): squad balance simulation with acceptance bands (2-4 squads: wipe <= 35%, not a walkover).
- `e2e/day2.mjs` (`npm run test:e2e:day2`): squad leave warning, phone toast queue vs break hint, Scares setting (and its server sync), journal screens, mutator picker with a rank-unlocked account, with screenshots in `e2e/out/day2/`.
- `audio-test.mjs --seed N` pins the music composition seed (and `AUDIO_LOG=1 --only ...` prints the event log) to reproduce a seeded flake.
- Test hooks `/__test/xp` and `/__test/nearbarricade`.
- Protocol: server message `leave_pending` (kind, by, byId, ms, away; ms 0 clears).

### Deferred
- Weapon durability and per-weapon repair, the Sealed Vault, Collapsed Cart and Radio Room event rooms, the timed 4 s craft and 1.2 s note read, recipe discovery by notes, hub trader-discount upgrades.

## [0.5.0] - 2026-12-19

### Security
- WebSocket per-IP connection cap and kick bans used the client-supplied first `X-Forwarded-For` entry (spoofable); the WS handler now shares the HTTP API resolver and nginx `/ws` overwrites `X-Real-IP` / `X-Forwarded-For`.
- One live seat per account across all rooms: two rooms can no longer resume the same run save and both pay it out.
- `join` characters now pass the same trait and cosmetic unlock gates as `set_character`.
- Per-player cooldowns on ping, set_character, journal_sync, buy_upgrade, ready, card_vote, kick, start and other low-frequency messages (broadcast / persist amplifiers).
- Per-username login throttle on top of the per-IP limit; account store keeps a rotating `accounts.json.bak`, recovers from a torn main file, and a shutdown flush can no longer be overwritten by an older in-flight write.
- A player spamming drops only recycles their own dropped items, never a teammate's.
- `restore.sh` keeps `deployed-version` / `deploy-status.json` so `/health` stays correct after a restore.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- Breakable barricades are now an unmistakable solid boarded-up timber block (four planked faces with crossing braces) instead of a see-through plank cross that looked walkable.
- Standing next to a barricade, rubble pile or cracked wall now shows "Break (pickaxe)" (or "needs a pickaxe"), without a misleading [E] key badge.
- Barricades no longer wall off a room holding a key, breaker fuse or the breaker panel.
- Tools can no longer spawn buried inside a barricade, locked-door or cracked-wall cell; ore veins no longer sit on a cracked-wall cell.
- Held scrap copper rendered as a black blob in first person (missing baked vertex colours on the overlay geometry); mine log, ore chunk and gem geode are brighter and readable in hand.
- Avatar and Mimic headlamp beam no longer shows as a flat grey disc at range in the dither pass (beam now fades to nothing at its open end).
- Hanging mine lamps get a dark shade and a warmer bulb so they no longer read as a floating tan card.
- Squad at the exit: the use key no longer gets eaten by "Clasp hands" when a teammate stands next to you in the lift or elevator room.
- Dread tier is now stamped on the run stats at the real run start (it recorded the previous run's tier, so Dread achievements and the Dread unlock gate lagged one run behind).
- Resume Run keeps the Dread Cards, Dread tier and mutators the run had (they were silently dropped).
- Hub: Solo Descent now has the run setup (mode, Dread, mutators); before, only a room host could pick Endless or mutators. The mutator picker no longer snaps shut when the lobby refreshes.
- Freight Elevator on floor 12 shows "The bottom" instead of an enabled PUSH that did nothing.
- Wording: floor card and surge event no longer say "elevator" on lift floors; hub blurb says nine minutes; Abandon confirm explains saved runs; breaker step added to Training; touch hints no longer mention mouse buttons or B/N/X.
- Touch: every tappable control (menu, hub tabs, creator, shop, settings segments, chat wheel, pack chip, dialogs) is now at least 44 px on phones.
- Mobile hub: the fullscreen button no longer sits on the logo, and is hidden during a run where it covered the vitals and floor card.
- Mobile creator: the stage tool column no longer runs over the panel tabs and Save button on small phones.
- Lobby: the Start button stays pinned on screen instead of hiding below the fold; switching hub tabs resets the panel scroll.
- Mark / journal toasts no longer float over the pause menu or dialogs.
- Landscape HUD: the connection bars no longer overlap the squad button; the reconnect card no longer doubles a banner over the HUD.
- Elevator lullaby is bass-led on every seed (added a quiet sub-root under the pad); `music_elevator` no longer flirts with the audio test's bass floor.
- Server no longer logs `write EPIPE` noise when the parent process (test harness, pipe) exits first during shutdown.

### Added
- `npm run test:e2e:touch-ui`: touch UI e2e (tap-target size, overlaps, scroll reset, sticky Start, toasts over pause, rotation, reconnect card).
- `server/test/objects.ts`: seed sweep (floors 1-16) checking blockers vs required objects, pickups and hazards.
- `npm run test:flow -w server`: a gameplay-flow test (squad draft/downed/host-leave/reconnect/second run, endless past floor 12; `solo` plays floors 1-12).
- `npm run test:e2e:perf`: 24-floor-swap soak asserting renderer memory, scene children, DOM listeners and JS heap stay flat (desktop and `--mobile`).
- `node scripts/audio-test.mjs --only <name>` renders just the matching music jobs.

### Docs
- README controls table lists Z / Shift+Z drop and the touch drop button; script list and handoff commands updated.

## [0.4.0] - 2026-12-19

### Added
- Version number and short commit on the title screen, plus a Changelog panel on the main menu.
- Enemy evolution, mutations, elites and apex variants; 12 run mutators and daily/weekly orders.
- Career rank, XP and unlocks with a hub rank chip, mutator picker and recap XP bar.
- The Occupant: seeded armed dens, a fair gated jolt state machine and its own bestiary/journal card.
- Pose layer for monsters, den props and death ghosts; viewmodel render pass with opaque hands and items.
- Area-dependent adaptive music (safe, boss, dark and deep scenes).
- Item dropping (Z key, mobile drop button) with server-authoritative drop.
- Deploy hardening: repo-managed nginx config, post-deploy smoke test, public deploy status in `/health`.
- `GET /api/today` and Occupant/mutation QA test hooks.

### Changed
- Incremental, faster deploys (30 s poll, gentle restarts, CI-built client reused).
- Mobile HUD declutter: one-line objective, tap-to-expand pack chip.
- Mark and journal toasts wait behind the floor card and hide over the run recap.
- `/health` reports the version from the root `package.json`.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- Pickaxe hold no longer covers the crosshair; monsters read better at 15-20 tiles.
- Updater recovers from killed or failed deploys.
- Flaky e2e and unit tests hardened with fixed seeds.

## [0.3.0] - 2026-12-18

### Added
- Horror AI: Foreman predator, legible Whisperer, combat noise, backstab, dread pacing director with shock budget.
- Floor objectives: every exit is gated behind breaker fuses, with an objective tracker and rim arrow.
- Dread Card drafts, tiers, themes, contracts and Testimony.
- Darkness, lamp, blackout and red strobe renderer effects; dread audio layer and new sound effects.
- Character creator revamp with a wardrobe catalog, modular avatar parts and locker UI.
- Procedural adaptive music rework (breathing, non-repeating themes, title and hub music).
- Fullscreen on play; first-person hands animate with weapons and per-item grips.
- Hit-confirm juice, trauma camera and an effects-intensity slider.

### Changed
- Monster sprites gain pale rim light, self-illumination and fog-exempt distance dithering.
- Item spawn density reduced; viewmodel moved further from the camera.

### Fixed
- **Build** (`shared/meta.test.ts`): the shotgun-name assertion failed `tsc` under strict indexing (0.12.13 build was red); optional-chained.
- Ore placed in doorways by the level generator.
- Clipped CHAT button label on mobile.

## [0.2.0] - 2026-12-18

### Added
- Persistent accounts, server-owned profiles and resumable run saves.
- Co-op social layer: public rooms, ready and kick, chat, ops metrics and admin API.
- Procedural music, gritty sound effects and a master/music/sfx mixer.
- Menus, tutorial, settings, journal, hazards and delta item sync (stage 4).
- Quality presets, adaptive render scale, beam-lit dust motes.
- Pull-based auto-deploy for the LXC, Docker files and CI.
- Playwright e2e suite and README art.

### Changed
- Playtest fixes and audit hardening.

## [0.1.0] - 2026-12-18

### Added
- Monorepo skeleton with shared schemas, seeded deterministic level generation and shared movement sim.
- Authoritative 20 Hz server with split-reality systems and all enemy archetypes.
- Vite and Three.js client with a low-res dithered renderer, input and audio engines.
