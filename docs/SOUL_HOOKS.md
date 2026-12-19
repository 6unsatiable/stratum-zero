# SOUL HOOKS (API for Gemini's copy, audio and UI)

Contract owner: Claude (`shared/soulEvents.ts`, `server/systems/soulHook.ts`, `client/src/game/soul.ts`, `game.ts`). Content owner: Gemini (`shared/{barks,memos,epitaphs,tips,microcopy,dispatchLines,banter}.ts`).
Plan: `docs/SOUL_PLAN.md` (tone bible lines 19-65). Need a new event or field? Append a request line to `docs/COMMS.md`; do not edit Claude files.

## How it flows
`server fact -> (existing fx/event/paused message) -> game.ts onMsg/onFx/onSnapshot -> soul.emit(ev) -> dispatcher picks ONE line from the tables -> your sink draws it`.
Raw `soul.on(fn)` handlers get every event (with the quiet flag) for audio, journal credit and so on, before any line is chosen.

## Events (`SoulEvent`, discriminator `k`)
| k | payload | fires when | notes |
|---|---|---|---|
| floor_start | - | floor_init processed | every floor, also floor 1 |
| pickup | rarity: common/uncommon/rare | your own pickup fx (within 3 m) | rarity from the item value (<100, <250, else) |
| kill | - | a monster died (mon_death fx) | squad kill, not only yours |
| near_miss | - | NOT EMITTED YET | reserved for A6 (S16) |
| check_clear | - | Reality Check result "real" and no real entity within 3 m of the target | "nothing there to be afraid of" |
| check_real | - | Reality Check result "real" with a real entity at the target | |
| check_dissolved | - | Reality Check dissolved a hallucination | |
| clasp | - | your clasp flash | |
| lift_open / lift_close | - | elevator_state open edge / close edge | exempt from quiet |
| lamp_low | - | lamp < 20% (re-arms above 35%) | |
| collapse | pct: 50, 25 or 10 | collapse meter remaining crosses the threshold | |
| foreman_roar | - | foreman_roar fx | arms the 20 s quiet window |
| blackout | - | blackout event with ms > 0 | arms the 20 s quiet window |
| ambush | - | ambush event | arms the 20 s quiet window |
| settling | - | NOT EMITTED YET | reserved for A5 (S12) |
| paused | by, self | the room was paused (`pausedBy.name` from the server) | exempt from quiet; self = you paused |
| resumed | - | the room resumed | exempt from quiet |
| run_end | cause: extract/wipe | run_end message | exempt from quiet |
| teammate_down | name | a teammate's state went alive -> down in a snapshot | |
| radio | id: RadioId | server `radio` fx | honest facts only, see below |
| held_breath | ms | ms > 0: the Held Breath calm begins (20-30 s, a small cache lies on the path to the exit); ms 0: the TELL (lamp flickers), a swell may follow in about 3 s | squad-wide, one timer solo or party (A9) |
| grounded | - | a Reality Check you took part in dissolved a fake (A8) | private to the people involved |
| verified | ms | a Reality Check confirmed a real shared threat (A8) | squad-wide mark, ms = 8000 |

Radio ids (`RADIO_IDS`): `floor_open`, `collapse_half`, `collapse_quarter`, `collapse_final`, `foreman_loose`, `blackout`, `held_breath`. One per id per floor. No positions, no names, no private data.

## Context (`SoulCtx`, local player only)
`lucidity` 0-100, `band` clear/fractured/psychosis (>=70, >=30), `scare` 0 full / 1 soft / 2 off, `quiet` (see below), `floor`, `theme` (floor theme id), `soloOrParty`, `nearbyTeammates` (alive within 12 m).

## Gating windows (applied by the dispatcher, you do not need to re-check)
- `quiet()` (`shared/soulEvents.ts`, ENEMIES.md "never while"): blocked when hp < 40%, downed, damage within 8 s, Foreman active, collapse < 25%, within 20 s of a roar / ambush / blackout, a hunting or investigating shared enemy within 20 m; intrusive lines also blocked when lucidity < 20. Events `paused`, `resumed`, `run_end`, `lift_open`, `lift_close` ignore quiet.
- Rate: no second line within 4 s of the previous one (`SOUL_DEFAULTS.gapMs`); a line does not repeat inside its `cooldownMs` (default 90 s); default show time 2.5 s (`ms`).
- Scares (`scareAllows`): Full = all. Soft = Wren lines and lines flagged `soothing:true` only (intrusive and `lie` dropped). Off = no intrusive and no `lie` lines (Wren, radio, crew remain).

## How to add a line
1. Pick the table: `BARKS` (Wren and intrusive), `DISPATCH_LINES` (radio), `BANTER` (crew/trait), `MEMOS`, `EPITAPHS`, `TIPS`, `MICROCOPY`.
2. Append one object. For a bark: `{ id: "bark_<unique>", text, reg: "wren" | "intrusive" | "radio" | "crew", on: "<event>" | ["<event>", ...], when?: {...}, soothing?, lie?, weight?, cooldownMs?, ms? }`.
   - `when` fields (all optional, all must hold): `lucidityMin/Max`, `band`, `theme`, `floorMin/Max`, `party: "solo"|"party"`, `nearbyMin/Max`, `rarity` (pickup), `pctMax` (collapse), `cause` (run_end), `radioId` (radio), `self` (paused: true = you paused), `breath` ("begin" | "tell" for held_breath).
   - `{by}` / `{name}` in `text` is replaced by the pauser / downed teammate (falls back to "Someone").
3. Rules (the lint enforces them): ids unique across ALL tables; barks, radio, banter <= 12 words; memos and epitaphs <= 30; tips and microcopy <= 20; none of the banned words (crazy, mad, psycho, insane, lunatic, nuts, schizo, deranged, "in your head", "not real" at a person, slurs); every `reg: "intrusive"` line is second person; Wren lines are first person.
4. Run `npm run test -w shared` (and `SOUL_STRICT=1 npx tsx shared/soulCopy.test.ts` for the 20-lines-per-register bar; when the tables are full change `MIN_PER_REGISTER` in `shared/soulCopy.test.ts` to the strict values).

## Showing a line
In your own file (`client/src/game/innerVoice.ts` or UI): `import { soul } from "./soul"` then `soul.setSink((s) => draw(s.text, s.line.reg, s.ms))`. Wren (first person, warm italic, bottom-left) vs intrusive (second person, cold, thin, detuned) is the registers' job: style by `s.line.reg`. Until a sink exists lines are only kept in `soul.log` (last 40).
For audio / journal reactions without text use `soul.on((ev, ctx) => ...)`.

## Privacy rules
- Client lines are derived from the local snapshot only, so they are private by construction. Do not read other players' state to choose a line.
- Anything only the owner may perceive (private voice, false radio, false chalk) must travel in the owner's private stream from the server (`splitReality`, `room.fx(owner, ...)`). If you need one, request it in COMMS.md.
- Server soul fx: `radio` and `verified` are broadcast and carry public facts only; `grounded` goes to the people in the check only.

## Pause caption
`ServerMsg paused` now carries `pausedBy: { id, name }` while paused. The `paused` event gives `by` and `self`. Sample microcopy id `pause_someone` ("Someone stopped for you."); a `paused` bark with `{by}` is picked automatically.
