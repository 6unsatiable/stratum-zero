import type { CharacterConfig, EnemyId, EvoTier, InventorySlot, Vec3 } from "./types";
import type { PrivateSighting } from "./sightings";
import type { RunMode } from "./constants";
import type { InvPos } from "./inventory";
import type { JournalData, ProfileData, QuestState, RunStats, StreakState } from "./achievements";

/** WS contract between client and server. Any change here MUST update server handlers and client/src/net/wsClient.ts. */
export type RealityScope = "shared" | "private";
export type RunPhase = "hub" | "run" | "ended";
export type ActionKind = "primary" | "secondary" | "interact" | "ping" | "reality_check" | "radio" | "use";
export type FxKind =
  | "hit" | "hurt" | "shatter" | "static_shriek" | "flash" | "pickup" | "down" | "revive"
  | "gunshot" | "swing" | "flare_burst" | "break_barricade" | "banked" | "foreman_roar" | "dust_pop" | "drop"
  // fun & fear batch (additive): 1.5s blackout, "that noise was heard", chalk note, minor shock, glimpse dissolve
  | "blackout" | "heard" | /** boss-arena traps (shared/arenaRigs.ts); value = rig index */ "rig_arm" | "rig_drop" | "rig_ready" | "chalk_note" | "shock_tick" | /** a new player's floor-1 scare, played on the owner's client (fx/lampScare) */ "first_scare" | /** a once-ever moment (fx/onceMoment); text = OnceId, value = floor */ "once" | "glimpse_fade"
  // enemies batch (additive). den_tell: pos=den, value=ms of tell left. den_open: pos=den, value=variant 0..3 (0 locker, 1 vent, 2 doorway, 3 dead end), text=den id.
  // jolt: pos=occupant face, value=intensity 0..1 (already scaled for the viewer's scare pref), text="hit"|"miss" (hit = the viewer landed melee on it).
  // mon_death: pos, value=yaw, text=archetype id (client plays the death ghost). peek_hint: pos=edge of a peeking monster, value=ms visible.
  | "den_tell" | "den_open" | "jolt" | "mon_death" | "peek_hint"
  // soul hook (docs/SOUL_HOOKS.md). radio: BROADCAST, text = RadioId (shared/soulEvents.ts), an honest fact every player could verify, no pos.
  | "radio"
  // grounded (A8): to the players in a Reality Check that dissolved a fake only; verified (A8): broadcast, pos = a REAL shared threat, value = ms it stays marked. No entity ids.
  | "grounded" | "verified"
  // private: hands at the ankles (text "tell" then "grab", value = ms). Sent to that player only.
  | "hands"
  // settling (S12): broadcast shared floor groan, no pos. near_miss (S16): private to the player who dodged a close shared threat, no pos/id.
  | "settling" | "near_miss"
  // S21 chalk social / S23 collapse chase. chalk_mark: broadcast scrape sound at pos. chalk_dissolve: private to the Reality Check owner, text = mark id.
  // lamp_pop: broadcast, pos = the lamp that died, value = sequence idx. last_lamp: broadcast, text "start"|"end", value = ms. cave_arm: broadcast, pos = rubble drop point, value = ms until it falls (>= 2000).
  | "chalk_mark" | "chalk_dissolve" | "lamp_pop" | "last_lamp" | "cave_arm"
  // wave 2. ink_ring: broadcast, pos=ring centre, text="write"|"close"|"burn" (scratch / snap / hiss). shutter: broadcast, pos=Tessellate, text="unfold"|"open"|"snap" (wakes / fan opens for Shutter / clap).
  | "ink_ring" | "shutter"
  // wave 3 discrete beats. broadcast, pos = where, text = "<archetype>:<event>" (the sound hook: client/src/fx/atmosphere.ts "cue").
  | "cue"
  // haunt (dead-miner role): PRIVATE to the one living player a dead or downed teammate reached. haunt_flicker: no pos. haunt_knock: pos = a faint knock a few metres off, no ids.
  | "haunt_flicker" | "haunt_knock";

/** Chalk kinds. face: 0 = +Z, 1 = -Z, 2 = +X, 3 = -X (wall face the mark sits on). `by` is set on shared marks only; private fake marks (owner stream) omit it. */
export type ChalkKind = "safe" | "danger" | "verified" | "question";
export const CHALK_KINDS: readonly ChalkKind[] = ["safe", "danger", "verified", "question"];
export interface ChalkMarkView { id: string; kind: ChalkKind; x: number; z: number; face: number; by?: string; /** strangers' chalk: what it says, read on coming close */ note?: string }
export const CHALK_MAX_PER_FLOOR = 24;

/** Per-viewer scare setting: 0 full, 1 soft, 2 off. Server clamps; "off" means the Occupant never arms near that player. */
export type ScarePref = 0 | 1 | 2;
/** One buy/sell/craft/repair line of an open trade panel (Lamplighter trader, repair bench, altar). Prices are final (floor multiplier baked in). */
export interface TradeLine { id: string; op: "buy" | "sell" | "craft" | "repair"; itemId?: string; label: string; price: number; qty?: number; soldOut?: boolean; desc?: string }
/** End-of-run progression result for the receiving player (accounts only; guests get cash only). */
export interface RunRewards {
  cash: number; xp: number; rankFrom: number; rankTo: number; unlocks: string[];
  /** xp earned per source (display only) */
  breakdown?: { floor: number; loot: number; kills: number; contracts: number; achievements: number; mutator: number; streak?: number };
  /** xp into the current rank bar before / after the run, and the span of the rank after the run (recap XP bar) */
  xpFrom?: number; xpTo?: number; xpNeed?: number;
  /** mutator score multiplier applied to cash and xp (1 = none) */
  mult?: number;
}
export interface LoadoutView { perks: string[]; startItem: string | null }

/** One shaft choice as shown in the post-floor vote (defs + seeded options live in shared/shaftChoice.ts). */
export interface ShaftView { id: "safe" | "deep"; name: string; desc: string; enemyMult: number; lootMult: number; lengthMult: number; cache?: boolean }
/** Dread card as shown in a draft / HUD strip (full defs live in shared/constants CARDS). */
export interface CardView { id: string; name: string; desc: string; boon?: boolean }
/** Per-floor contract as shown to clients (defs + seeded picking live in shared/contracts.ts). */
export interface ContractView { id: string; name: string; desc: string; target: number; reward: number; squad?: boolean }
/** One line of the end-of-run Testimony timeline. */
export interface TestimonyEntry { tMs: number; floor: number; kind: string; text: string; playerId?: string; score?: number }
export interface Superlative { id: string; title: string; playerId: string; name: string; detail: string }
/** Private per-viewer feature override ("rooms that change"). Only ever sent to the viewer it applies to. */
export interface GhostFeature { id: string; kind?: ItemKind; state?: number; hidden?: boolean; pos?: Vec3; /** SOUL B2: per-viewer visual-only room facade (never broadcast). */ facade?: "collapsed_tunnel" | "open_hall" }

export interface LobbyPlayer { id: string; name: string; character: CharacterConfig; connected: boolean; ready?: boolean }
export type ItemKind =
  | "loot" | "tool" | "crate" | "barricade" | "flare"
  // floor content (features): blockers first
  | "door" | "crack" | "rubble"
  | "ore" | "key" | "fuse" | "panel" | "hazard" | "ward" | "decoy" | "smoke"
  // mid-run depth (additive; a client that does not know a kind renders nothing and never treats it as a blocker)
  | "trader" | "bench" | "altar" | "vault" | "note";
/** Kinds that physically block movement (the client feeds these to its prediction blocker). */
export const BLOCKER_KINDS: ReadonlySet<string> = new Set(["barricade", "door", "crack", "rubble"]);
export const isBlockerKind = (k: string): boolean => BLOCKER_KINDS.has(k);
export interface ItemView {
  id: string; itemId: string; pos: Vec3; kind: ItemKind; fake?: boolean; value?: number;
  /** units in a dropped loot / tool stack (omitted when 1). `value` is then the whole stack's value. */
  n?: number;
  /** kind-specific phase: hazard (0 armed, 1 warning, 2 spent), ore tier, door lock index, ... */
  state?: number;
  /** ore veins seen through the rock thanks to the Ore Scanner */
  scan?: boolean;
  /** yaw (radians) of the wall face for wall-mounted things (ore) */
  face?: number;
}
/** Per-viewer item list delta. Ids only ever refer to items already in that viewer's own list. */
export interface ItemDelta { add?: ItemView[]; upd?: ItemView[]; del?: string[] }
export type StatusTag = "gas" | "masked" | "flooded" | "lamp" | "warded" | "blackout" | "smoke";
export type EventKind = "blackout" | "whisper_storm" | "power_flicker" | "mini_boss" | "ambush" | "tremor" | "lull" | "swell" | "hush"
  /** soul hook: Held Breath guaranteed calm begins (ms = its length), broadcast, carries no private data */
  | "held_breath";

// ───────────── Client -> Server ─────────────
export type ClientMsg =
  | { t: "join"; roomCode: string; name: string; character: CharacterConfig; token?: string; sessionToken?: string /* account session; omitted = guest */; guestId?: string /* guest only: random id this browser keeps, so purchases persist */; public?: boolean /* only honoured when this join creates the room */; newbie?: boolean /* client hint: first run, enables tutorial beats */; /** completed runs on this browser: paces new monsters for guests */ career?: number; scare?: ScarePref /* initial scare setting, same as a `prefs` message */; device?: "phone" | "desktop" /* anonymous run stats only */; auto?: boolean /* automated browser: never counted */; visit?: { back: boolean; ranToday: boolean; runs: number } /* stats: client/src/ops/visit.ts */; via?: "invite" | "daily" /* arrived by link */ }
  | { t: "chat"; preset?: number /* index into shared QUICK_CHAT */; text?: string /* <=120 chars, filtered server-side */ }
  | { t: "ready"; ready: boolean }                   // lobby ready-up
  | { t: "kick"; id: string }                        // host only, lobby only
  | { t: "mute"; id: string; muted: boolean }        // per-listener chat mute
  | { t: "room_opts"; public: boolean }              // host only: list room in the public browser
  | { t: "start"; mode?: RunMode; resume?: boolean; tier?: number /* 0..3 difficulty tier, gated by the host account's career */; mutators?: string[] /* run modifiers (max 3), gated by the host's rank; unknown/locked ids are dropped server-side */; weekly?: boolean /* Foreman's Contract: only with mode "daily" */; darkRun?: number /* 0..3 Dark Run dial, shared/darkRun.ts; host only, clamped to what the host has unlocked */; startFloor?: number /* unlocked elevator stop (shared/shortcuts.ts); host only, server drops a locked stop */ } // host only (solo ok): hub -> run. mode defaults to "normal"; resume = continue the host's saved run
  | { t: "buy_upgrade"; id: string }                 // server-validated purchase (hub phase)
  | { t: "set_character"; character: CharacterConfig }
  | { t: "journal_sync"; journal: JournalData }       // account players: client-side journal progress (logs, c_* achievements) to persist
  | { t: "input"; seq: number; dt: number; move: [number, number]; yaw: number; pitch: number; headlamp: boolean; crouch: boolean; sprint: boolean; /** light model v1: lamp on LOW (short sight, quiet) */ lampLow?: boolean; /** server tick of the world this client is drawing: how far behind it sees (hit and dodge tolerance, capped) */ seen?: number }
  | { t: "action"; kind: ActionKind; slot: number; dir: [number, number, number]; targetId?: string }
  | { t: "hotbar"; slot: number }
  /** Per-player settings the server must know (rate limited ~2/s). scare: 0 full, 1 soft, 2 off. */
  | { t: "prefs"; scare: ScarePref }
  /** Trader / bench / altar panel action (server checks distance <= 3.2 m, cash, pack space, transaction cap). op "close" just closes the panel. */
  | { t: "trade"; op: "buy" | "sell" | "craft" | "repair" | "close"; id: string }
  /** Reserved (perks + starting item, account players). Clamped to the account's unlocks; hub phase only. */
  | { t: "set_loadout"; perks: string[]; startItem: string | null }
  /** Drop an inventory slot as a normal world item in front of the player. from defaults to "hotbar"; count (default: the whole slot) drops part of a stack. */
  | { t: "drop"; slot: number; from?: "hotbar" | "pack"; count?: number }
  /**
   * Inventory screen (I key). Run phase, alive only, rate limited (~10/s). inv_move: move count (default all) of a slot onto another slot:
   * empty slot = place, same stackable item = merge up to its stack cap, other item = whole-slot swap. A pack index >= pack length means "an empty
   * pack slot". inv_split: split count (default half) off a stack into a new pack slot. inv_sort: merge, group and order the pack (idempotent).
   * `item` (optional) is the itemId the client saw in the source slot; a mismatch is a harmless no-op. Keys and fuses are team counters, not items: they can never be moved.
   * The next snapshot carries the result (self.hotbar / self.pack); failures come back as a `notice`.
   */
  | { t: "inv_move"; from: InvPos; to: InvPos; count?: number; item?: string }
  | { t: "inv_split"; from: InvPos; count?: number; item?: string }
  | { t: "inv_sort" }
  | { t: "elevator"; choice: "bank" | "push" | "extract" | "recall"; targetId?: string /* recall: dead mate to bring back */ }
  | { t: "card_vote"; id: string }                   // vote for a Dread Card during the post-floor draft
  /** Depth C1: vote for the next shaft ("safe" | "deep", shared/shaftChoice.ts) after the card draft. Same rules as card_vote: living players, majority, host breaks ties. */
  | { t: "shaft_vote"; id: string }
  | { t: "return_hub" }                              // after run_end
  /** Room pause (run phase only): on=true freezes the whole simulation for everyone in the room, on=false asks for a resume (3-2-1 countdown, then the world continues). Any player may resume. */
  | { t: "voice_signal"; to: string; data: VoiceSignal } // voice prototype: relayed to `to` (same room) as { t: "voice_signal", from }, dropped when the server runs with STRATUM_VOICE=0
  | { t: "voice_level"; level: number } // voice prototype: how loud this player is talking right now (0..1, sent ~4/s while speaking). Feeds the noise system: enemies hear shouting. Dropped when STRATUM_VOICE=0
  | { t: "haunt"; kind: "flicker" | "knock"; targetId: string } // dead/downed only: a weak nudge to one living teammate (lamp flicker or a faint knock); 20 s cooldown, server checked
  | { t: "chalk_mark"; kind: ChalkKind; x: number; z: number; face: number } // S21: place a wall mark (server checks reach, rate, cap)
  | { t: "pause"; on: boolean }
  | { t: "ping_keepalive"; ts: number };

// ───────────── Server -> Client ─────────────
/** Proximity voice prototype (player opt-in in Settings; STRATUM_VOICE=0 turns the relay off): WebRTC signalling only. The server relays it between two players in one room and never sees audio. */
export type VoiceSignal = { kind: "bye"; gen?: number } | /** "the mine may borrow my voice" consent, told to each peer (client/src/audio/voiceEcho.ts) */ { kind: "echo"; on: boolean } | { kind: "offer" | "answer"; sdp: string; gen?: number } | { kind: "ice"; candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; gen?: number };
export type ServerMsg =
  | { t: "joined"; id: string; token: string; roomCode: string; hostId: string }
  | { t: "profile"; cash: number; upgrades: Record<string, number>; character: CharacterConfig | null; hasRunSave: boolean; resumeFloor?: number; resumeMode?: RunMode; username?: string; /** persisted career: stats, achievements, bestiary (accounts only) */ career?: ProfileData; journal?: JournalData;
      /** progression spine (accounts only; additive) */ rank?: number; xp?: number; xpInto?: number; xpNeed?: number; unlocks?: string[]; quests?: QuestState; streak?: StreakState; loadout?: LoadoutView; mutatorTokens?: number; /** SOUL B1: persisted recent echoes for Hub Memorial Wall (accounts only) */ echoes?: import("./echoes").EchoRecord[]; /** the monster that got you (also sent to guests) */ grudge?: import("./grudge").Grudge; settled?: string[] }
  | { t: "lobby"; phase: RunPhase; hostId: string; players: LobbyPlayer[]; public?: boolean; /** mutators the host picked for the next run */ mutators?: string[] }
  | { t: "chat"; from: string; name: string; text: string; preset?: number; ts: number } /* player-authored text only, NEVER game state */
  | { t: "floor_init"; floor: number; seed: number /* runSeed: client calls generateLevel(seed, floor) */; biome: string; gridW: number; gridH: number; spawn: Vec3; collapseTotalMs: number; hasElevator: boolean; mode: RunMode; dailyId?: string; /** deepest campaign floor: elevator only extracts */ final: boolean; breaker: boolean; miniBoss?: EnemyId; theme?: string; title?: string; contracts?: ContractView[]; cards?: string[] /* active card ids */; tier?: number;
      /** evolution flavour only (tier + squad career rank); carries no spawn info */ evo?: { tier: EvoTier; rank: number };
      /** endless epoch 1..n (floors 13+), 0/absent = campaign */ epoch?: number;
      /** active run mutator ids */ mutators?: string[];
      /** depth: shaft taken to reach this floor (absent on floor 1 / old clients), Dark Run level 0..3 */ shaft?: "safe" | "deep"; darkRun?: number;
      /** floor-start-fixed salvage quota target (so mid-floor disconnects cannot lower the target) */ quotaTarget?: number }
  | {
      t: "snapshot";
      tick: number;
      ackSeq: number;
      collapse: number; // 1 -> 0 remaining fraction of structural collapse meter
      self: {
        hp: number; maxHp: number; stamina: number; lucidity: number; pos: Vec3;
        state: "alive" | "down" | "dead"; bleedMs?: number;
        sel: number; hotbar: InventorySlot[]; pack: InventorySlot[]; packCap: number;
        carried: number; banked: number;
        prompt?: string; // contextual interact hint (e.g. "Loot Quartz", "Revive Sam")
        status?: StatusTag[]; // gas / masked / flooded / lamp boost / chalk ward ... (HUD strip)
        blurMs?: number; // rx_pills blur
        noise?: number; // 0..1 how loud you currently are (HUD ear meter)
        lamp?: number; // 0..1 headlamp battery
        /** 0..1 how far something is eating your light (Lamp Eater); omitted when 0 */ lampDim?: number;
        /** 1 = your lamp is snuffed out right now (forced off client-side); omitted otherwise */ lampOut?: 1;
        /** 1 = The Weight is on you: you cannot walk (look, lamp and swing still work) */ pinned?: 1;
        /** 0..1 how washed out your view is in a Shadowcaster beam; omitted when 0 */ exposure?: number;
        /** SOUL B4: owner-only edge indicator (omitted when steady; never sent in players[]). */
        edge?: "steady" | "edge";
      };
      hudOverride?: { fakeAmmo?: number; fakeTeammateHp?: Record<string, number>; breathingWallIntensity?: number; fakeTeammateState?: Record<string, "down">; fakeTeammateDot?: { name: string; x: number; z: number }; fakeFuses?: number };
      players: Array<{ id: string; pos: Vec3; yaw: number; pitch: number; headlamp: boolean; crouch: boolean; state: "alive" | "down" | "dead"; distortion?: number; /** 1 = you clasped hands with this player in the last 60 s (handprint on their pip; pair-specific) */ hand?: 1; /** currently selected hotbar itemId (real shared inventory only; omitted when empty) */ held?: string }>;
      entities: Array<{ id: string; archetype: EnemyId; scope: RealityScope; pos: Vec3; yaw: number; anim: string; frame: number; hp?: number; maxHp?: number; boss?: boolean; /** proper name (a returning grudge) */ nm?: string; disguise?: string /* mimic: player id it imitates */; alert?: number /* 0..1 */; staggered?: boolean;
        /** dead-miner view ONLY: this is another player's private hallucination, sent to a dead/downed spectator and marked unreal. Never set for a living viewer. */ unreal?: true;
        /** mutation bitmask (bit = shared/evolution mutation idx, idx <= 30); omitted when 0 */ mu?: number;
        /** 1 elite, 2 apex; omitted when 0 */ el?: 1 | 2;
        /** ms of tell / windup remaining (0..2000, quantised to 50); omitted when 0; only inside the 48 m interest radius */ tl?: number;
        /** Scrivener only: its ink rings, flat groups of RG_STRIDE numbers [x, z, radius, msToClose (0 = closed slow ground)] (shared/wave2.ts) */ rg?: number[];
        /** Shadowcaster only: beam length in metres while aiming/holding/rushing */ bm?: number;
        /** Shadowcaster only: the shadow shape it is throwing on a wall, [x, z, facingYaw, shapeIndex 0..3] */ sw?: number[] }>;
      /** Full item list when `itemsFull`; otherwise empty and the delta below applies (wsClient rebuilds the full list). */
      items: ItemView[];
      /** private per-viewer feature overrides (never broadcast) */
      ghostFeatures?: GhostFeature[];
      itemsFull?: boolean;
      itemsD?: ItemDelta;
    }
  | { t: "fx"; kind: FxKind; pos?: Vec3; value?: number; text?: string }
  /** the solo radio (shared/companion.ts): owner only. No click = it was not really the radio. cooldownMs 0 = an unprompted line. */
  | { t: "companion"; text: string; click: boolean; cooldownMs: number }
  | { t: "hallucination_audio"; soundId: string; offset: Vec3; pitch: number; durationMs: number }
  | { t: "reality_result"; targetPos: Vec3; outcome: "real" | "dissolved" | "spread" }
  | { t: "elevator_state"; open: boolean; floor: number; banked: number; carried: number; multiplier: number; countdownMs?: number; kind?: "hoist" | "last_call"; recallCost?: number; recallable?: boolean }
  /** A squad member pressed PUSH / EXTRACT / the lift with teammates alive: everyone is warned, a second press within `ms` confirms. ms 0 = cleared. `away` = names not in the exit room. */
  | { t: "leave_pending"; kind: "push" | "extract" | "descend"; by: string; byId: string; ms: number; away: string[];
      /** SOUL B3: shared pre-lift roll call count (omitted when cleared). */
      rollCall?: { expected: number; counted: number; hasPhantom: boolean } }
  | { t: "cards_offer"; floor: number; offers: CardView[]; deadlineMs: number; votes?: Record<string, string>; picked?: string }
  /** Depth C1: the two shafts below the floor just finished. picked is set once resolved. Mirrors cards_offer. */
  | { t: "shaft_offer"; floor: number; options: ShaftView[]; deadlineMs: number; votes?: Record<string, string>; picked?: string }
  /** Depth C2: this floor's side objective (omitted on floor 1). progress/target count items, glyphs or 0/1. done=true once rewarded. Broadcast. */
  | { t: "objective"; id: string; kind: "lost_tool" | "glyph_trio" | "rescue_note"; text: string; progress: number; target: number; done?: boolean; reward?: { scrap: number; page?: string } }
  /** Depth C5: a survey-log page the receiving player just earned (owner only). Text lives in shared/surveyLog.ts. */
  | { t: "lore_page"; id: string; first: boolean }
  | { t: "contract_progress"; id: string; progress: number; target: number }
  | { t: "contract_done"; id: string; name: string; reward: number }
  | { t: "run_end"; reason: "extract" | "wipe"; floor: number; earned: number; banked: number; carried: number; /** wipe only: the part of `earned` salvaged from the unbanked haul */ salvaged?: number; mode?: RunMode; dailyId?: string; stats?: RunStats; achievements?: string[]; bestiary?: EnemyId[]; testimony?: TestimonyEntry[]; /** private sights, revealed only at run end */ sightings?: PrivateSighting[]; superlatives?: Superlative[]; cards?: string[]; contractsDone?: string[]; killer?: string;
      /** accounts only: xp / rank / unlock result of this run */ rewards?: RunRewards; /** mutator-weighted score (cash x mult) */ score?: number; mutators?: string[]; weekly?: boolean }
  | { t: "floor_state"; keys: string[]; fuses: number /* held */; fusesInserted?: number; fusesNeeded: number; breaker: boolean; powered: boolean; job?: "fuses" | "generator" | "core"; /** present once the generator has been started */ genPct?: number; genStalled?: boolean; /** world x,z of the power core while nobody carries it */ coreAt?: [number, number]; secretsFound: number; secretsTotal: number; oreLeft: number; /** the floor's Event Room site, so the client can put something there */ site?: { kind: string; x: number; z: number; done: boolean } }
  | { t: "event"; kind: EventKind; ms: number; text: string; pos?: Vec3 }
  | { t: "achievement"; id: string; name: string; description: string }
  | { t: "bestiary"; id: EnemyId; how: "seen" | "killed"; /** mutation idx newly seen / killed on this archetype */ mut?: number }
  /** Trader / bench / altar panel. open=false closes it (walked away, collapse closed the trader, or a `close`). cash = run cash available to spend (banked + carried). */
  /** A wall note the receiving player just read (owner only). `first` = not read earlier this run. The text lives in shared/notes.ts. */
  | { t: "note_read"; id: string; first: boolean }
  | { t: "trade_state"; open: boolean; kind?: "trader" | "bench" | "altar"; stock?: TradeLine[]; cash: number; /** why a panel closed or an action failed (toast text) */ note?: string }
  | { t: "voice_signal"; from: string; data: VoiceSignal }
  | { t: "chalk_state"; marks: ChalkMarkView[] } // S21: FULL per-viewer list (shared marks + this viewer's private fakes); resent on change and on floor start
  | { t: "notice"; text: string }
  /** Room pause state. on=true: the world is frozen (no snapshots). `until` = ms left before the auto-resume (0 = none, solo). `left` = pauses the pauser has left on this floor. `cd` = resume countdown ms left while still frozen (absent = not resuming). on=false: simulation continues. */
  | { t: "paused"; on: boolean; by: string; byId: string; until: number; left: number; cd?: number; /** who stopped the room (present while on=true): drives the "someone stopped for you" caption; `by`/`byId` stay for older clients */ pausedBy?: { id: string; name: string } }
  | { t: "pong_keepalive"; ts: number };
