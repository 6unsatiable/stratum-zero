import { BEAST_BY_ID } from "./lore";
import type { Emitter } from "../audio/worldSfx";
import { FEEL, NAIL_JAM, NailHeat, repeatsWhileHeld, useCooldownMs } from "./weaponFeel";
import { addSurveyPage } from "./surveyLog";
import { tagsHeld, takeTag } from "./story";
import { showEnding } from "../ui/ending";
import { buildMusterRoom, disposeRoom } from "../world/musterBoard";
import { type EnemyId, BOTTOM_CALLS, STORY_OPENING } from "@stratum/shared";
import { privateVoiceReaction } from "../ui/twoRoomsNote";
import { pickAimed, assistYaw, ASSIST_CONE, ASSIST_RANGE } from "./aim";
import { type OnceId, SLEDGE_CHARGE, setSiteCollider, encodePingHint, type PingKind } from "@stratum/shared";
import { showBeam } from "../ui/beamOverlay";
import { TwoRoomsVisual } from "../world/twoRoomsVisual";
import { track, setErrorContext, deathCauseTag } from "../ops/telemetry";
import { noteRun } from "../ops/visit";
import { PointerLock } from "../engine/pointerLock";
import * as THREE from "three";
import "../fx/hands";
import { isDreadCue, playDreadCue } from "../audio/dread";
import { SURVEY_LOG, setPieceForFloor, type SetPiece } from "@stratum/shared";
import {
  planFloorStory, TWO_ROOMS_COPY, greedFor, ACHIEVEMENTS as SERVER_ACHS, CELL_SIZE, EYE_HEIGHT, EYE_HEIGHT_CROUCH, ITEMS, TICK_MS, computeFloorProps, openViewYaw, stackMax, bestiaryDef, bfs, biomeForFloor, computeDens, cellWorld, generateLevel, midrunCells, hasLineOfSight, isWalkable, nextOpeningBeat, pushMultiplier, themeFor, worldToCell,
  type OpeningBeatId, type RunRewards, type ScarePref,
  type Biome, type CharacterConfig, type ClientMsg, type FxKind, type InventorySlot, type Level, type LobbyPlayer, type RunPhase,
  type ServerMsg, type Vec3,
} from "@stratum/shared";
import { Renderer, ps1Uniforms } from "../engine/renderer";
import { Input, setItemIconResolver, type InputState } from "../engine/input";
import { Prediction } from "../engine/prediction";
import { enterFullscreen, installFullscreen, autoFullscreen, setFullscreenNotice } from "../engine/fullscreen";
import { Interpolator } from "../engine/interpolation";
import { ServerClock } from "../engine/serverClock";
import { GuessedHits, contactMs, swingTarget } from "./swingPredict";
import { AudioEngine } from "../engine/audio";
import { EnemyAudio } from "../audio/enemies";
import { isMobileDevice } from "../engine/device";
import { buildFloorMesh, type FloorMesh } from "../world/meshBuilder";
import { FloorStory } from "../world/floorStoryVisuals";
import { edgePanelElement } from "../ui/edgePanel";
import { Avatar, MirrorRig, ViewModel } from "../world/characterMesh";
import { nameRange } from "../world/friendLook";
import { GuideCrumbs } from "../world/guideCrumbs";
import { EntityRenderer, type EntityView } from "../world/entityVisuals";
import { EventRoomVisual, type EventSite } from "../world/eventRoomVisual";
import { openingBeatElement } from "../ui/openingBeat";
import { WsClient, clearSession, loadSession, type NetStatus } from "../net/wsClient";
import { Hud, biomeName, subtitleFor, type RosterEntry, type HudState, type MarkerView, type TagView, type TargetView } from "../ui/hud";
import { Lobby, rememberCrew, type RoomView } from "../ui/lobby";
import { showDailyInvite } from "../ui/dailyInvite";
import { CardDraft } from "../ui/cards";
import { TradePanel } from "../ui/tradePanel";
import { InventoryPanel } from "../ui/inventoryPanel";
import { ElevatorPanel, LeaveWarn, Modal, PausePanel, type ElevatorData, type RoomPauseView } from "../ui/overlays";
import { Social } from "../ui/social";
import { itemIconHtml } from "../ui/icons";
import { h, money } from "../ui/dom";
import { chat } from "./chat";
import { HubScene } from "./hubScene";
import { FeatureLayer, setDenList } from "./featureLayer";
import { recordTodayBest } from "../ui/today";
import { selectedDarkRun, selectedStartFloor, selectedMode, selectedMutators, selectedTier } from "../ui/modeSelect";
import { rankToast, rankUpToast, clearRankToasts } from "../ui/rankToast";
import { revealUnlocks } from "../ui/unlockReveal";
import { quality } from "../fx/quality";
import { isBlockerKind, isRadioId, type ItemView } from "@stratum/shared";
import { Shell } from "./shell";
import { soul, type SoulBase, type SoulQuietBase } from "./soul";
import { RunTracker } from "./runTracker";
import { journal } from "./journal";
import { account, type Profile } from "../net/account";
import { AuthScreen, type AuthOutcome } from "../ui/auth";
import { prefs, applyPrefsToDom } from "./prefs";
import { dispatchFx, runFrameHooks, type FxEnv } from "../fx/registry";
import { installFeedback, juice, noteHp, resetLastStandScars } from "../fx/feedback";
import { haptic } from "../fx/haptics";
import { mountGfxProbe } from "../ui/gfxProbe";
import { installAtmosphere, isLastLampActive, resetAtmosphere, type AtmoFrame } from "../fx/atmosphere";
import { ChalkVisuals } from "../world/chalkVisuals";
import { ChalkWheel } from "../ui/chalkWheel";
import { noteChalkPlaced, resetChalkCounts } from "../ui/recap";
import { DeathBeat, BEAT_S, LAMP_OUT_AT, STING_AT, beatMode, lungeAmount } from "../ui/deathBeat";
import { THEMES, type ChalkKind } from "@stratum/shared";
import { Objective } from "../ui/objective";
import { ProximityVoice } from "../audio/voice";
import type { RigVisuals } from "../world/rigVisuals";
import type { EchoListener, VoiceEcho } from "../audio/voiceEcho";

import { DEFAULT_CHARACTER, meta, rankTitle, sanitizeCharacter, type Settings } from "./meta";

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type PlayerSnap = Snap["players"][number] & { id: string };
type View = "hub" | "run" | "ended";
const ECHO_AFTER_SCARE_MS = 20_000;
/** Messages that are a scare or its lead-in. */
const isScareMsg = (m: ServerMsg): boolean => (m.t === "event" && ["hush", "blackout", "whisper_storm", "tremor", "ambush"].includes(m.kind)) || (m.t === "fx" && ["jolt", "first_scare", "once", "hands"].includes(m.kind));

const LOOT_NAMES = new Set(Object.values(ITEMS).filter((i) => i.category === "loot").map((i) => i.name));
const CLIENT_BLEED_OUT_MS = 45_000; // mirrors server GameRoom BLEED_OUT_MS (display only)
const CLIENT_HAND_REVIVE_MS = 6000; // mirrors server HAND_REVIVE_MS (display only)
const STEP = TICK_MS / 1000; // client sim/input step == server tick
/** most movement one frame may catch up (5 steps); covers down to 4 fps, matches the server's 0.4 s move budget */
const MAX_MOVE_CATCHUP = 0.25;
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // unambiguous room code alphabet
const randCode = (n: number, prefix = "") => prefix + Array.from({ length: n }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join("");
/** Compact interact label for the touch button so no prompt overflows the square button at 844x390 or 390x844. */
/** seconds between two first-sighting beats */
const FIRST_SIGHT_GAP_S = 5.6;
const shortPrompt = (raw: string): string | null => {
  const s = raw.replace(/\s*\(.*?\)/g, "").trim();
  if (!s) return null;
  if (/^Trade with /i.test(s)) return "Trade";
  if (/^Start the generator/i.test(s)) return "Start";
  if (/^Generator running/i.test(s)) return "Running";
  if (/^Take Power Core/i.test(s)) return "Take Core";
  if (/^Seat the power core/i.test(s)) return "Seat Core";
  if (/needs the power core/i.test(s)) return "No Core";
  if (/^Kneel at /i.test(s)) return "Altar";
  if (/^Read the note/i.test(s)) return "Read";
  if (/^Workbench.*dead/i.test(s)) return "No Power";
  if (/^Use the workbench/i.test(s)) return "Bench";
  if (/^Elevator dead/i.test(s)) return "No Power";
  if (/^Locked:/i.test(s)) return "Locked";
  if (/^Unlock /i.test(s)) return "Unlock";
  if (/^Insert fuse/i.test(s)) return "Insert Fuse";
  if (/^Breaker panel/i.test(s)) return "Need Fuse";
  if (/^Breaker restored/i.test(s)) return "Powered";
  if (/^Recover /i.test(s)) return "Recover";
  if (/^Revive /i.test(s)) return "Revive";
  const cleaned = s
    .replace(/^Use the /i, "")
    .replace(/^Pick up /i, "Take ")
    .replace(/^Freight Elevator panel/i, "Lift Panel")
    .replace(/^Power the Freight Elevator/i, "Power Lift")
    .replace(/^Descend.*$/i, "Descend")
    .trim();
  if (cleaned.length <= 14) return cleaned;
  // Keep verb + first word of noun (e.g. "Take Quartz Cluster" -> "Take Quartz")
  const words = cleaned.split(/\s+/);
  if (words.length >= 2 && `${words[0]} ${words[1]}`.length <= 14) return `${words[0]} ${words[1]}`;
  return cleaned.slice(0, 13).trim() + "…";
};
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));


const LATE_HITS: Record<string, [number, number]> = { dynamite: [2300, 3300], arc_prod: [0, 1600] };
const PING_LABEL: Record<PingKind, string> = { here: "", danger: ": danger", loot: ": loot", door: ": door" };
interface Ping { id: string; label: string; pos: Vec3; until: number; kind: "ping" | "reality"; tone?: string }

/** the High-visibility setting (settings menu) */
const highVisOn = () => { try { return localStorage.getItem("sz_highvis_enemies") === "1"; } catch { return false; } };

export class Game {
  // engine
  readonly canvas: HTMLCanvasElement;
  readonly renderer: Renderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly input: Input;
  readonly audio = new AudioEngine();
  private enemyAudio = new EnemyAudio();
  readonly net = new WsClient();
  // hub
  private hubScene = new HubScene();
  private lobby: Lobby;
  private social: Social;
  // ui
  private root: HTMLElement;
  private hud = new Hud();
  private elevator = new ElevatorPanel();
  private tradeKind: "trader" | "bench" | "altar" = "trader"; private trade = new TradePanel(); // P17: Lamplighter / bench / altar panel + wall note card
  private inv = new InventoryPanel(); // I key: hotbar + pack screen (the game keeps running; movement is never blocked)
  private leaveWarn = new LeaveWarn();
  private cardDraft = new CardDraft();
  private pause = new PausePanel();
  /** Server room pause (co-op: the whole mine is frozen). Local deadlines in performance.now() terms. */
  private roomPause: RoomPauseView | null = null;
  private pauseReq = false; private pausedClock = 0; private pausedSince = 0;
  /** performance.now() minus every ms the room spent paused: interpolation and local game-time deadlines run on this, so a pause never makes entities vanish or snap. */
  private gameClock(): number { const n = performance.now(); return n - this.pausedClock - (this.pausedSince ? n - this.pausedSince : 0); }
  private modal = new Modal();
  readonly shell: Shell;
  private get runEnd() { return this.shell.recap; }
  private tracker = new RunTracker();
  private forceTutorial = false;
  private bobPhase = 0;
  private reconnectAt = 0;
  private lastNet: NetStatus = "idle";
  private lastBan = "";
  private lastRoomCode = "";
  private deathCard = false;
  private beat = new DeathBeat();
  /** While the beat plays out a wipe, the server's messages wait here so the mine stays on screen. */
  private heldMsgs: ServerMsg[] | null = null;
  private beatScene: { x: number; z: number; eye: number; killer: EntityView | null; from: [number, number] } | null = null;
  private lastByArch = new Map<string, EntityView>();
  private modalReturn: HTMLElement | null = null;
  private specLatch = 0;
  private lockHint = h("div", { class: "lockhint hidden" }, h("b", null, "Click to look around"));
  private connBanner = h("div", { class: "connbanner hidden" });
  private pauseBtn = h("button", { class: "pausebtn hidden", type: "button", "aria-label": "Pause" }, "II");
  private dust = h("div", { class: "dustfog" });
  private boot = h("div", { class: "boot" }, h("div", { class: "spin" }), h("span", null, "Reconnecting to your squad..."));

  // run scene
  private scene = new THREE.Scene();
  private entities = new EntityRenderer();
  private feat!: FeatureLayer;
  private baseItemsSrc: readonly ItemView[] | undefined;
  private baseItems: ItemView[] = [];
  private mirrors: MirrorRig;
  private view3d: ViewModel;
  private selfAvatar: Avatar | null = null;
  private fm: FloorMesh | null = null;
  private story: FloorStory | null = null;
  private edged = false;
  private edgeEl: HTMLElement | null = null;
  private edgeTimer = 0;
  /** "You see: edge / steady": shown for a few seconds when it changes, so a miner knows to double-check (with the others, if there are any). */
  private showEdge(edge: boolean) {
    this.edged = edge;
    this.edgeEl?.remove(); clearTimeout(this.edgeTimer);
    const el = edgePanelElement(edge ? "edge" : "steady", [], this.lobbyPlayers.length <= 1);
    el.id = "edge-readout";
    el.style.cssText = "position:fixed;left:8px;top:44%;max-width:min(22em,44vw);z-index:6";
    document.body.appendChild(el);
    this.edgeEl = el;
    this.edgeTimer = window.setTimeout(() => el.remove(), edge ? 7000 : 4000);
  }
  private twoRooms: TwoRoomsVisual | null = null;
  private lastClaspAt = -1e9;
  private chalkVisuals: ChalkVisuals | null = null;
  private chalkWheel!: ChalkWheel;
  private chalkCounts: Partial<Record<ChalkKind, number>> = {};
  private level: Level | null = null;
  private pred: Prediction | null = null;
  private avatars = new Map<string, Avatar>();
  private clock = new ServerClock(); // snapshots are placed by server tick, so jitter does not reach the screen
  private interpP = new Interpolator<PlayerSnap>(() => this.clock.now(this.gameClock()));
  private interpE = new Interpolator<EntityView & { id: string }>(() => this.clock.now(this.gameClock()));
  private guessed = new GuessedHits();
  private serverHitAt = 0;
  private lastFootPos = new Map<string, [number, number, number]>();
  private footAcc = new Map<string, number>();

  // session
  mode: View = "hub";
  private selfId = "";
  roomCode = "";
  private roomPublic = false;
  private hostId = "";
  private lobbyPlayers: LobbyPlayer[] = [];
  private lobbyPhase: RunPhase = "hub";
  private lobbyMutators: string[] | undefined;
  private autoStart = false;
  private autoResume = false;
  /** exposed for tests / devtools: the journal mirrors the server profile while signed in */
  readonly journal = journal;
  private auth = new AuthScreen();
  private myCfg: CharacterConfig = meta.data.character;
  private cashApplied = false;
  /** set while the current solo descent is today's mine or the weekly, so "again" repeats it */
  private soloDaily: { weekly: boolean } | null = null;
  private joining = false;

  // run state
  private snap: Snap | null = null;
  private floor = 1;
  private floorSeed = -1;
  private biome: Biome = "timber_shafts";
  private hasElevator = false; private needsBreaker = false; private floorT = 0;
  private objective = new Objective();
  private yaw = 0; private pitch = 0;
  private faceOpen = false;
  private acc = 0;
  private barricades = new Set<number>();
  /** guide arrow inputs: lock colours held or already used this floor, fuse spots seen empty */
  private crumbs!: GuideCrumbs; private crumbVer = -1;
  private guideKeys = new Set<string>(); private fuseGone = new Set<number>();
  private exhausted = false;
  private selLocal = 0; private selUntil = 0;
  private cooldownUntil = 0;
  private eyeY = EYE_HEIGHT;
  private prevSim: [number, number] = [0, 0];
  /** an attack tapped a moment before the weapon was ready: thrown as soon as it is, instead of being ignored */
  private earlyTap: { key: string; until: number } | null = null;
  private speed = 0; private lastRender: [number, number] = [0, 0];
  private shake = 0;
  private punch = 0; private punchSm = 0; private kickRoll = 0; // camera kick from your own weapon (visual only)
  private nailHeat = new NailHeat();
  private heldFeel = "";
  /** Rounds left by our own count, for the moment before the snapshot catches up: the last one must not be shown twice. */
  private shots = { key: "", left: 0, until: 0 };
  private chargeTimer = 0; private chargeDue = 0; private chargeLeft = 0; // chargeTimer -1 = wind-up held by a room pause
  private armCharge(item: string, ms: number) {
    this.chargeDue = performance.now() + ms;
    this.chargeTimer = window.setTimeout(() => {
      this.chargeTimer = 0; this.hud.charge(0);
      if (this.heldFeel !== item || this.snap?.self?.state !== "alive") return;
      this.view3d.release(); this.audio.weapon(item, "swing"); this.shake = Math.max(this.shake, 0.4); this.landAt(220);
    }, ms);
  }
  /** The server's wind-up stands still while the room is paused, so the one you see does too. */
  private holdCharge() { if (this.chargeTimer <= 0) return; clearTimeout(this.chargeTimer); this.chargeTimer = -1; this.chargeLeft = Math.max(0, this.chargeDue - performance.now()); this.hud.holdCharge(true); }
  /** A wind-up that will not land: hit out of it, hands changed, or down. */
  private dropCharge() { if (!this.chargeTimer) return; clearTimeout(this.chargeTimer); this.chargeTimer = 0; this.hud.charge(0); this.view3d.lower(); this.cooldownUntil = Math.min(this.cooldownUntil, performance.now() + SLEDGE_CHARGE.recoverMs); }
  private jamUntil = 0;
  /** Lock and shake the nail gun, once per jam: our own heat count calls it, and so does the server, whose count wins when frame timing makes them differ. */
  private nailJam() {
    const now = performance.now();
    if (now < this.jamUntil || this.heldFeel !== "nail_gun") return;
    this.jamUntil = now + NAIL_JAM.jamMs + 200; this.cooldownUntil = Math.max(this.cooldownUntil, this.jamUntil);
    this.view3d.jam(NAIL_JAM.jamMs / 1000); this.audio.weapon("nail_gun", "jam"); haptic("hit");
  }
  private shakeT = 0; private rollSm = 0; private heartT = 0; private fovSprint = 0;
  private roarT = 0;
  private flickerT = 6;
  /** Lamp Eater snuff: server says the lamp is out */
  private lampOut = false;
  private dustT = 0;
  private watchUntil = 0;
  /** the campaign bottom (floor 12): the elevator offers no PUSH there */
  private floorFinal = false;
  private elevData: ElevatorData | null = null; private elevAt = 0;
  private pings: Ping[] = [];
  private fakeAmmo: number | undefined;
  private spectateIdx = 0;
  private lastDissolveFx = 0;
  private lastSelf: Snap["self"] | null = null;
  private prevHp = -1;
  private uiBlock = false;
  private lastInput: InputState | null = null;
  private fps = 60; private lastFrame = performance.now();
  private tAbs = 0;
  private lockWanted = false;
  private plock!: PointerLock;
  private auto: { path: Array<[number, number]>; i: number } | null = null;
  private autoMode: "exit" | null = null;
  private frameCount = 0;
  private spawnXZ: [number, number] = [0, 0];
  private themeId = "";
  private tradeOpen = false;
  private vmAspect = 0;
  private lastRewards: RunRewards | undefined;
  private tgtView: TargetView = { name: "", frac: 1, elite: 0 };

  constructor(canvas: HTMLCanvasElement, root: HTMLElement) {
    this.canvas = canvas; this.root = root;
    soul.configure(() => this.soulBase(), () => this.soulQuiet());
    soul.setSink((x) => { if (!this.quiet && !this.talking) this.shell.voice.show(x, prefs.data.scare); });
    this.audio.occluder = (x, z) => this.wallsTo(x, z);
    soul.on((ev, ctx) => this.soulAudio(ev, ctx.lucidity));
    document.body.classList.toggle("mobile", isMobileDevice);
    this.renderer = new Renderer(canvas);
    if (new URLSearchParams(location.search).has("gfx")) mountGfxProbe(this.renderer);
    this.camera = this.renderer.createCamera();
    this.input = new Input({ element: canvas });
    this.plock = new PointerLock(canvas, this.input, () => this.wantsLock(), (show) => this.lockHint.classList.toggle("hidden", !show), !isMobileDevice);
    (window as unknown as { __plock?: PointerLock }).__plock = this.plock;
    this.audio.attachUnlock();
    // proximity voice: built always, running only while the Settings toggle is on and we are in a room. H mutes your mic.
    this.voice = new ProximityVoice((m) => this.net.send(m), () => this.audio.ctx);
    prefs.subscribe(() => this.syncVoice());
    window.addEventListener("keydown", (e) => {
      if (e.code !== "KeyH" || e.repeat || !this.voice?.active || (e.target as HTMLElement | null)?.closest?.("input,textarea")) return;
      this.voice.setMuted(!this.voice.muted); this.hud.notice(this.voice.muted ? "Mic muted" : "Mic live", "info");
    });
    setFullscreenNotice((m) => this.hud.notice(m, "info"));
    installFullscreen(() => this.mode !== "hub" || this.joining || !!this.roomCode);
    setItemIconResolver(itemIconHtml);
    this.mirrors = new MirrorRig(this.scene); this.crumbs = new GuideCrumbs(this.scene);
    this.entities.setCamera(this.camera);
    this.entities.setModelWarmer((o) => this.renderer.prewarm(o, this.camera, this.scene));
    this.scene.add(this.entities.group);
    this.view3d = new ViewModel(this.myCfg); this.wireViewmodel();
    this.renderer.attachViewmodel(this.view3d.group); // own scene + depth-only second pass: no more camera.add (hands were see-through in the world pass)
    this.view3d.setAspect(this.renderer.width / Math.max(1, this.renderer.height));
    this.entities.setLowTier(quality.level === "low");

    this.social = new Social({
      net: this.net, getMode: () => this.mode, selfId: () => this.selfId, players: () => this.lobbyPlayers,
      join: (code) => this.startRoom(code, false), create: (pub) => this.startRoom(randCode(5), false, pub),
    });
    this.lobby = new Lobby(this.hubScene, {
      social: this.social,
      ready: (r) => this.net.setReady(r), kick: (id) => this.net.kick(id), setPublic: (p) => this.net.setRoomPublic(p),
      solo: () => this.startRoom(randCode(6, "S"), true),
      daily: (weekly) => this.startDaily(weekly),
      resume: () => { this.soloDaily = null; if (this.roomCode) this.net.send({ t: "start", resume: true }); else this.startRoom(randCode(6, "S"), true, false, true); },
      logout: () => void this.logout(),
      saveProgress: () => void this.saveGuestProgress(),
      canSaveProgress: () => !account.loggedIn && this.net.guestKey !== "",
      create: () => this.startRoom(randCode(5), false, this.social.createPublic),
      join: (code) => this.startRoom(code, false),
      start: () => (this.soloDaily = null, this.net.startRun({ mode: selectedMode(), tier: selectedTier(), mutators: selectedMutators(), darkRun: selectedDarkRun(), startFloor: selectedStartFloor() })),
      leave: () => this.leaveRoom(),
      openSettings: () => this.openSettings(),
      openHelp: () => this.openHelp(),
      openMenu: () => this.shell.showTitle(),
      training: () => { this.forceTutorial = true; this.startRoom(randCode(6, "S"), true); },
      gesture: () => { void this.audio.ctx?.resume(); },
    });
    this.shell = new Shell(this.shellHost());
    chat.transport = { send: (p) => this.net.sendQuickChat(p.preset) };
    this.input.padSource = () => {
      if (this.shell.menuActive()) { this.shell.pad.consumeHeld(); return null; }
      return this.shell.pad.frame();
    };
    this.input.padResume = () => this.shell.pad.consumeHeld();
    prefs.subscribe(() => this.applySettings());
    prefs.onScare((sc) => { this.net.setScare(sc as ScarePref); this.applyJoltPrefs(); }); // live: server clamps/rate-limits; the room remembers it for reconnects
    this.lobby.mount(root);
    this.hud.mount(root);
    installFeedback(); installAtmosphere();
    this.chalkWheel = new ChalkWheel((kind) => this.placeChalk(kind), () => this.relockAfterWheel());
    document.body.append(this.chalkWheel.el);
    this.objective.mount(this.hud.el);
    this.objective.onComplete = () => { this.audio.playFx("banked"); this.hud.flash("#ffe08a", 320); this.shake = Math.max(this.shake, 0.15); };
    window.addEventListener("keydown", () => this.hud.dismissFloorCard()); canvas.addEventListener("pointerdown", () => this.hud.dismissFloorCard());
    this.feat = new FeatureLayer(this.featureHost(), root);
    root.append(this.dust, this.elevator.el, this.leaveWarn.el, this.trade.el, this.trade.noteEl, this.inv.el, this.cardDraft.el, this.pause.el, this.modal.el, this.lockHint, this.connBanner, this.pauseBtn, this.boot);
    root.append(...this.shell.elements);
    this.boot.classList.add("hidden");

    this.wireUi();
    this.wireNet();
    this.applySettings(meta.data.settings);
    this.enterHubView();
    const resuming = !!loadSession();
    this.shell.boot(resuming || !!new URLSearchParams(location.search).get("room"));
    if (!resuming) this.audio.setMusicState({ biome: "menu" }); // title/menu theme until Play enters the hub

    window.addEventListener("resize", () => this.resize());
    window.addEventListener("orientationchange", () => setTimeout(() => this.resize(), 250));
    this.resize();
    document.addEventListener("pointerlockchange", () => this.onLockChange());
    window.addEventListener("keydown", (e) => this.onKey(e));
    window.addEventListener("keyup", (e) => { if (e.code === "KeyT") this.objective.holding = false; });
    window.addEventListener("blur", () => { this.objective.holding = false; });
    requestAnimationFrame((t) => this.frame(t));

    journal.persist = (j) => (this.net.connected ? (this.net.send({ t: "journal_sync", journal: j }), true) : false);
    meta.buyHandler = (id) => this.buyUpgrade(id);
    meta.characterHandler = (c) => { if (this.net.connected && this.roomCode) this.net.send({ t: "set_character", character: c }); else void account.setCharacter(c); };
    root.append(this.auth.el);
    // drop the static boot splash from index.html once the first frame is up
    requestAnimationFrame(() => { const sp = document.getElementById("splash"); sp?.classList.add("out"); setTimeout(() => sp?.remove(), 500); });
    (window as unknown as { __game: Game }).__game = this;
    void this.initAccount();
  }

  /** Validate the stored session (no gate here: the title comes first), then resume a dropped room / invite link. */
  private async initAccount() {
    const s = loadSession();
    const me = await account.me();
    if (me && me !== "offline") { this.authDecided = true; this.applyProfile(me); }
    this.lobby.refreshAccount(); this.shell.title.refresh();
    if (!account.loggedIn) void this.loadGuestWallet();
    // resume a dropped session (page reload within the 30s slot grace)
    if (s) {
      this.authDecided = true;
      this.boot.classList.remove("hidden");
      this.joining = true;
      this.net.join({ roomCode: s.roomCode, name: this.lobby.name, character: meta.data.character, sessionToken: account.token || undefined, scare: prefs.data.scare as ScarePref, career: meta.data.stats.runs }, s.token);
      return;
    }
    // invite link: ?join=CODE joins that room (after the sign-in / guest choice)
    const invite = this.social.consumeDeepLink();
    const daily = this.social.consumeDailyLink();
    if (daily && !invite) showDailyInvite(daily, () => this.startDaily());
    // Friction budget: a friend on a link goes straight in as a guest (no sign-in gate); they can sign in from the lobby or the recap.
    if (invite) { this.inviteArrived = true; this.expectCrew = true; this.lobby.setInvite(invite); if (!account.loggedIn && !this.authDecided) { this.authDecided = true; this.applyProfile(null); } this.startRoom(invite, false); }
  }

  /** Account gate for the Play flow: shown once (login / create / key / guest). Resolves immediately when already decided. */
  private authDecided = false;
  /** Opened from a ?join= link: the first `joined` reports link-to-lobby time (budget: under 10 s). */
  private inviteArrived = false;
  /** host tapped "Same crew again": start as soon as everyone else is ready */
  private crewGo = false;
  private expectCrew = false;
  private ensureAuth(): Promise<void> {
    if (this.authDecided || account.loggedIn) { this.authDecided = true; return Promise.resolve(); }
    return this.auth.show().then((o) => { this.authDecided = true; this.applyAuth(o); });
  }
  private applyAuth(o: AuthOutcome) {
    if (o.guest) this.applyProfile(null); else this.applyProfile(o.profile);
    this.lobby.refreshAccount(); this.shell.title.refresh();
  }
  /** Apply a server profile (HTTP or WS) to the client stores. null = guest/blank. */
  private applyProfile(p: Profile | null) {
    if (!p) { meta.clearProfile(); journal.unbind(); void this.loadGuestWallet(); return; }
    meta.applyProfile(p);
    if (p.career) journal.bindServer(p.career, p.journal); else journal.unbind();
  }

  /** A returning guest's cash and upgrades, for the hub before any room is joined. */
  private async loadGuestWallet() {
    const p = await account.guestProfile();
    if (!p || account.loggedIn || this.roomCode) return; // in a room the server's own profile message rules
    meta.applyProfile(p);
    this.lobby.refreshAccount();
  }

  /** Guest finished a run: create an account that adopts the guest's cash/upgrades/career (server keyed by join token), then reload as that account. */
  private async saveGuestProgress() {
    const o = await this.auth.show(this.net.guestKey);
    if (o.guest) return;
    this.applyAuth(o);
    location.reload();
  }

  private async logout() {
    if (this.roomCode) this.leaveRoom();
    await account.logout();
    this.applyProfile(null);
    this.authDecided = false;
    const o = await this.auth.show();
    this.authDecided = true;
    this.applyAuth(o);
  }

  private async buyUpgrade(id: string): Promise<boolean> {
    if (this.net.connected && this.roomCode) { this.net.send({ t: "buy_upgrade", id }); return true; } // server answers with a profile message
    const p = await account.buy(id);
    if (!p) return false;
    this.applyProfile(p);
    return true;
  }

  // ───────────────────────── wiring ─────────────────────────
  private wireUi() {
    this.elevator.onChoice = (c) => this.net.send({ t: "elevator", choice: c });
    this.trade.onOp = (op, id) => this.net.trade(op, id);
    this.inv.onMove = (from, to, count, item) => { this.audio.world("pack_move"); this.net.invMove(from, to, count, item); };
    this.inv.onSplit = (from, count, item) => { this.audio.world("pack_move"); this.net.invSplit(from, count, item); };
    this.inv.onSort = () => { this.audio.world("pack_move"); this.net.invSort(); };
    this.inv.onDrop = (pos, count) => { this.net.drop(pos.i, pos.z, count); };
    this.inv.onClose = () => this.closeInventory();
    this.hud.onOpenInventory = () => this.toggleInventory(true);
    this.cardDraft.onVote = (id) => this.net.send(this.cardDraft.kind === "shaft" ? { t: "shaft_vote", id } : { t: "card_vote", id });
    this.runEnd.onLobby = (again) => {
      this.net.send({ t: "return_hub" }); this.runEnd.hide(); this.clearRun(); this.enterHubView(); this.lobby.setRoom(this.roomView()); this.shell.resetRun(); this.celebrateRewards();
      if (again && this.lobbyPlayers.length <= 1 && this.hostId === this.selfId) this.autoStart = true; // solo: one tap to the next descent
    };
    this.runEnd.onSameCrew = () => {
      const host = this.hostId === this.selfId;
      this.runEnd.onLobby(false);
      if (host) this.crewGo = true; else this.net.setReady(true);
    };
    document.body.append(this.beat.el);
    this.runEnd.onLeave = () => { this.leaveRoom(); };
    this.runEnd.canSaveProgress = () => !account.loggedIn && this.net.guestKey !== "";
    this.runEnd.onSaveProgress = () => { void this.saveGuestProgress(); };
    this.runEnd.onSpectate = () => { this.runEnd.hide(); this.updateBlocking(); };
    this.pause.onResume = () => this.resume();
    this.pause.onSettings = () => this.openSettings();
    this.pause.onHelp = () => this.openHelp();
    this.pause.onLeave = () => {
      void this.shell.confirm.ask("Abandon descent?", account.loggedIn ? "You will leave the mine. Your run is saved: Resume Run picks it up from the start of this floor. Your squad carries on without you." : "You will leave the mine. Guests cannot resume: unbanked loot is lost and your squad carries on without you.", "Abandon", "Stay").then((ok) => { if (ok) { this.pause.show(false); this.leaveRoom(); } else this.updateBlocking(); });
    };
    this.modal.onClose = () => { this.updateBlocking(); const r = this.modalReturn; this.modalReturn = null; if (r && document.contains(r)) r.focus({ preventScroll: true }); };
    this.pauseBtn.addEventListener("click", () => this.showPause());
    this.pauseBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
  }

  /** Back in the hub after a run: stamp new unlocks one by one, then the rank-up toast (the recap already animated the XP bar). Guests / old servers send no rewards. */
  private celebrateRewards() {
    const r = this.lastRewards; this.lastRewards = undefined;
    if (!r) return;
    const up = r.rankTo > r.rankFrom;
    const toast = () => { if (up) rankUpToast(r.rankTo, rankTitle(r.rankTo), () => this.audio.playFx("banked")); };
    if (r.unlocks.length) revealUnlocks(r.unlocks, { sound: () => this.audio.playFx("banked"), onDone: toast }); else toast();
  }

  private openSettings() { this.shell.openSettings(); }
  private openHelp() { this.shell.openHelp(); }

  /** Apply every persisted preference (meta.settings + prefs) live. Safe to call at any time. */
  applySettings(s: Settings = meta.data.settings) {
    const p = prefs.data;
    this.input.sensitivity = 0.0022 * s.sensitivity;
    this.input.touchSensitivity = s.touchSensitivity;
    this.audio.setMix({ master: s.volume, music: s.musicVolume, sfx: s.sfxVolume, muted: s.muted });
    ps1Uniforms.uJitter.value = s.jitter ? 1 : 0;
    if (Math.abs(this.renderer.resScale - s.renderScale) > 0.001) this.renderer.setResolutionScale(s.renderScale);
    this.renderer.ditherStrength = p.dither; this.renderer.brightness = p.brightness;
    const calm = p.reducedFlicker ? 0.2 : 1;
    this.renderer.flashScale = calm; this.hud.flashScale = calm; this.renderer.lamp.flickerScale = p.reducedFlicker ? 0 : 1;
    this.view3d.bobScale = p.viewBob;
    if (this.mode === "run") { this.camera.fov = p.fov; this.camera.updateProjectionMatrix(); }
    this.input.setTuning({ bindings: p.bindings, invertY: p.invertY, sprintToggle: p.sprintToggle, crouchHold: p.crouchHold, realityToggle: p.realityToggle, leftHanded: p.leftHanded, buttonSize: p.buttonSize });
    applyPrefsToDom(p);
    this.applyJoltPrefs();
  }
  /** Scares / reduced-motion feed the Occupant sting (scare 2 = silent, 1 = soft, reducedFlicker/Shake trim the flash and thump). */
  private applyJoltPrefs() { const p = prefs.data; this.audio.setJoltPrefs({ scare: p.scare as ScarePref, reducedFlicker: p.reducedFlicker, reducedShake: p.reducedShake }); }

  /** Floor-feature layer (ore, doors, hazards, scripted events) talks to the game only through this adapter. */
  private featureHost() {
    return {
      scene: this.scene,
      notice: (t: string, k: "info" | "warn" | "good" = "info") => this.hud.notice(t, k),
      flash: (c: string, ms = 200) => this.hud.flash(c, ms),
      flashScreen: (a: number, c: string) => this.renderer.flashScreen(a, c),
      lampFlicker: (sec: number) => this.renderer.lamp.flicker(sec),
      shake: (n: number) => { this.shake = Math.max(this.shake, n); },
      playFx: (k: FxKind, pos?: Vec3) => this.audio.playFx(k, pos),
      playHallu: (id: string, off: Vec3, pitch: number, ms: number) => this.audio.playHallucination(id, off, pitch, ms),
      dissolve: (pos: Vec3, kind: "graphite" | "chalk" | "spark", n: number) => this.entities.dissolve(pos, kind, n),
      dist: (p: Vec3 | undefined) => this.dist2Self(p),
      calm: () => prefs.data.reducedFlicker,
      hint: (id: string, text: string) => { this.shell.hints.trigger(id, text); },
    };
  }

  private vanillaItems(src: readonly ItemView[] | undefined): ItemView[] {
    if (src !== this.baseItemsSrc) { this.baseItemsSrc = src; this.baseItems = (src ?? []).filter((i) => !FeatureLayer.owns(i.kind)); }
    return this.baseItems;
  }

  private shellHost() {
    return {
      daily: () => this.startDaily(),
      inSession: () => this.joining || !!this.roomCode,
      onTitle: () => (this.audio.stopFloorAmbience(), this.audio.setMusicState({ biome: "menu", lucidity: 100, collapse: 0, threat: 0, inElevator: false, down: false, chase: false })),
      openModal: (t: string, c: HTMLElement) => {
        this.modalReturn = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
        this.modal.open(t, c); this.updateBlocking(); if (!isMobileDevice) setTimeout(() => this.shell.nav.focusFirst(), 30);
      },
      closeModal: () => this.modal.close(),
      modalOpen: () => this.modal.isOpen,
      applyAll: () => this.applySettings(),
      showLobby: (focus?: "code") => {
        // A brand new player presses Play and is in the mine: guest, solo, no forms (sign in waits in the hub).
        if (!focus && !account.loggedIn && !this.authDecided && !prefs.data.tutorialDone && meta.runStats().runs === 0) {
          this.authDecided = true; this.applyAuth({ guest: true }); this.audio.attachUnlock(); this.startRoom(randCode(6, "S"), true); return;
        }
        // Play: sign in / create an account / continue as guest first (once), then on to the lobby
        void this.ensureAuth().then(() => {
          void this.shell.screens.wipe(() => { this.shell.title.hide(); this.lobby.show(); this.lobby.setTab("play"); this.audio.setMusicState({ biome: "hub" }); });
          if (focus === "code") setTimeout(() => (document.getElementById("code-in") as HTMLInputElement | null)?.focus(), 500);
        });
      },
      startTraining: () => { this.forceTutorial = true; this.shell.title.hide(); this.lobby.show(); this.audio.attachUnlock(); this.startRoom(randCode(6, "S"), true); },
      mode: () => this.mode,
      paused: () => this.pause.visible,
      // Not the bare elevator panel: it is up whenever you stand in the lift, so gating on it would trap a pad player inside.
      // Pressing A (Interact) on a controller while in the open lift toggles `elevatorFocus`, letting D-pad/A pick Bank/Push/Extract and B return to walking.
      panelOpen: () => this.inv.isOpen || this.chalkWheel.isOpen || this.tradeOpen || this.cardDraft.open || (this.elevatorFocus && this.elevatorOpen),
      closePanel: () => {
        if (this.chalkWheel.isOpen) { this.chalkWheel.close(); return true; }
        if (this.inv.isOpen) { this.closeInventory(); return true; }
        if (this.tradeOpen) { this.net.trade("close"); return true; }
        if (this.elevatorFocus) { this.elevatorFocus = false; return true; }
        return false;
      },
      resume: () => this.resume(),
      pause: () => this.showPause(),
      send: (m: ClientMsg) => this.net.send(m),
      sendPing: () => this.sendPing(this.snap?.self.sel ?? 0),
      names: () => new Map(this.lobbyPlayers.map((p) => [p.id, p.name] as [string, string])),
      selfName: () => this.lobby.name,
      selfId: () => this.selfId,
      yaw: () => this.yaw,
      leaveRoom: () => this.leaveRoom(),
      retryJoin: () => { if (this.lastRoomCode) this.startRoom(this.lastRoomCode, false); },
      cycleSpectate: (d: number) => { this.spectateIdx += d; },
      haunt: (kind: "flicker" | "knock") => { if (this.spectateId) this.net.send({ t: "haunt", kind, targetId: this.spectateId }); },
    };
  }

  private wireNet() {
    this.net.onMessage = (m) => { try { this.onMsg(m); } catch (err) { console.error("message handler", m.t, err); } };
    this.net.onStatus = (s, info) => this.onNetStatus(s, info);
  }

  private onNetStatus(s: NetStatus, info?: string) {
    this.lastNet = s;
    if (s === "reconnecting") { if (!this.reconnectAt) this.reconnectAt = performance.now(); /* retries re-emit "reconnecting": keep the first drop time so the card appears */ this.hud.setConnection("CONNECTION LOST - RECONNECTING..."); }
    else if (s === "open") { this.connBanner.classList.add("hidden"); this.hud.setConnection(null); this.reconnectAt = 0; this.shell.reconnect.hide(); this.updateBlocking(); }
    else if (s === "lost") {
      this.connBanner.classList.add("hidden"); this.hud.setConnection(null); this.boot.classList.add("hidden"); this.reconnectAt = 0; this.shell.reconnect.hide();
      const wasPlaying = this.mode === "run" || this.mode === "ended";
      const ban = /\b(ban|banned|kick|kicked|removed|blocked|abuse)\b/i.test(info ?? "");
      this.joining = false; this.autoStart = false;
      this.lobby.setBusy(null);
      if (this.shell.screens.isActive) void this.shell.screens.reveal(300);
      this.toHubOffline(ban || wasPlaying ? "" : info || "Connection lost");
      if (ban || wasPlaying) { this.shell.endScreen.show(ban ? "ban" : "lost", info || "", !!this.lastRoomCode); this.updateBlocking(); }
    }
  }

  private roomView(): RoomView | null {
    if (!this.selfId || !this.roomCode) return null;
    return { code: this.roomCode, hostId: this.hostId, selfId: this.selfId, players: this.lobbyPlayers, public: this.roomPublic, mutators: this.lobbyMutators };
  }

  // ───────────────────────── session control ─────────────────────────
  private startRoom(code: string, solo: boolean, isPublic = false, resume = false) {
    if (this.joining) return;
    if (autoFullscreen() && (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive !== false) void enterFullscreen(); // an invite link has no user gesture yet: the browser would refuse
    if (this.shell.title.visible) { this.shell.title.hide(); this.lobby.show(); this.audio.setMusicState({ biome: "hub" }); } // invite link / deep join straight from the title screen
    this.joining = true; this.autoStart = solo; this.autoResume = resume; this.lastRoomCode = code; this.soloDaily = null;
    this.lobby.setBusy(solo ? "Entering the mine..." : "Joining room...");
    void this.shell.screens.cover({ title: solo ? "DESCENDING" : "JOINING", sub: solo ? (this.forceTutorial ? "Training descent" : "Solo descent") : `Room ${code}`, progress: true }, 380);
    this.shell.screens.setProgress(0.25);
    this.myCfg = sanitizeCharacter(meta.data.character, meta.data.upgrades);
    this.net.join({ roomCode: code, name: this.lobby.name, character: this.myCfg, sessionToken: account.token || undefined, public: isPublic, scare: prefs.data.scare as ScarePref, career: meta.data.stats.runs });
  }

  /**
   * The one way into today's mine (title, hub, ?daily=1 link): solo, one tap, guests included.
   * `weekly` takes the weekly contract instead. Inside a squad it only shows the lobby: the host picks there.
   */
  startDaily(weekly = false) {
    if (this.joining) return;
    this.audio.attachUnlock();
    if (!this.authDecided) { this.authDecided = true; if (!account.token) this.applyAuth({ guest: true }); }
    this.forceTutorial = false;
    if (!this.roomCode) { this.startRoom(randCode(6, "S"), true); this.soloDaily = { weekly }; return; }
    if (this.shell.title.visible) { this.shell.title.hide(); this.lobby.show(); this.audio.setMusicState({ biome: "hub" }); }
    if (this.hostId === this.selfId && this.lobbyPlayers.length <= 1 && this.mode === "hub") { this.soloDaily = { weekly }; this.net.startRun({ mode: "daily", weekly }); }
  }

  private leaveRoom() {
    this.net.leave(); clearSession();
    this.toHubOffline("");
  }

  private toHubOffline(err: string) {
    this.endDeathBeat(); this.heldMsgs = null; this.clock.reset();
    this.selfId = ""; this.roomCode = ""; this.hostId = ""; this.crewGo = false; this.lobbyPlayers = []; this.lobbyMutators = undefined; this.lobbyPhase = "hub"; this.autoStart = false; this.autoResume = false; this.joining = false;
    this.syncVoice();
    this.social.reset(); this.runEnd.hide(); this.pause.show(false); this.dropRoomPause(); this.elevator.update(null); this.leaveWarn.set(null, ""); this.hud.show(false); this.input.exitPointerLock();
    this.shell.tutorial.stop(); this.shell.resetRun(); this.shell.endScreen.hide(); this.shell.confirm.dismiss(); this.deathCard = false;
    if (this.shell.screens.isActive) void this.shell.screens.reveal(300);
    this.clearRun();
    this.enterHubView();
    this.lobby.setBusy(null); this.lobby.setRoom(null);
    if (err) this.lobby.setError(err);
  }

  // ───────────────────────── view switching ─────────────────────────
  private enterHubView(showLobby = true) {
    this.obEl?.remove(); this.obEl = null; // only updateOpeningBeat() (run frames) expires the whisper banner: a run that ends first would leave it over the lobby
    this.mode = "hub";
    const sc = this.hubScene.scene;
    sc.add(this.camera); sc.add(this.renderer.ambient);
    this.renderer.applyBiome(sc, "timber_shafts");
    this.audio.setBiome("timber_shafts"); this.audio.stopFloorAmbience(); this.audio.setDepth(0); this.audio.setRoomSpace("room");
    this.audio.resetMusicArea(); this.audio.setMusicState({ biome: "hub", floor: 1, lucidity: 100, collapse: 0, threat: 0, inElevator: false, down: false, chase: false }); this.enemyAudio.reset();
    this.camera.fov = 36; this.camera.updateProjectionMatrix();
    this.view3d.group.visible = false;
    this.renderer.lamp.setOn(false); this.renderer.lamp.setUpgradeLevel(0); this.renderer.lamp.setConeScale(1); this.renderer.lamp.setCold(0);
    this.renderer.setLucidity(100); this.renderer.setBlur(0); this.renderer.setBreathing(0);
    this.renderer.lampRed = 0; // the collapse alarm must not follow you into the lobby
    this.renderer.ambient.intensity = 8;
    this.audio.setLucidity(100); this.audio.setTremor(0); this.audio.setMuffle(0);
    this.input.setEnabled(false);
    if (showLobby) this.lobby.show(); else this.lobby.hide();
    this.hud.show(false);
    this.dust.style.opacity = "0";
    this.pauseBtn.classList.add("hidden"); this.lockHint.classList.add("hidden");
    this.root.classList.remove("in-run");
    this.hubScene.autoSpin = true;
  }

  private enterRunView() {
    this.mode = "run"; 
    this.scene.add(this.camera); this.scene.add(this.renderer.ambient);
    this.camera.clearViewOffset(); this.camera.fov = prefs.data.fov; this.camera.aspect = this.renderer.width / this.renderer.height; this.camera.updateProjectionMatrix();
    this.view3d.group.visible = true;
    this.lobby.hide(); this.hud.show(true);
    this.runEnd.hide();
    this.root.classList.add("in-run");
    this.pauseBtn.classList.toggle("hidden", !isMobileDevice);
    const lamp = this.renderer.lamp;
    lamp.setUpgradeLevel(meta.data.upgrades.headlamp ?? 0);
    lamp.setConeScale(this.myCfg.trait === "hypervigilant" ? 1.25 : 1);
    lamp.setTint(this.myCfg.lampTint);
    this.input.setHeadlamp(true);
    this.updateBlocking();
  }

  private clearRun() {
    showBeam(0, false, false);
    resetAtmosphere(); resetLastStandScars();
    this.audio.setMusicState({ powerless: false });
    document.body.classList.remove("panel-open"); soul.reset(); this.dropCharge(); this.shots.key = "";
    this.lampScare = null; this.endOnce(); this.endSights(); this.syncEventSite(); this.story?.dispose(); this.story = null; this.dropRigs(); if (this.muster) { disposeRoom(this.muster); this.muster = null; } this.edgeEl?.remove(); this.edged = false; this.fm?.dispose(); this.fm = null; this.level = null; this.pred = null; this.twoRooms?.dispose(); this.twoRooms = null;
    this.chalkVisuals?.dispose(); this.chalkVisuals = null; this.chalkWheel.close(); this.chalkCounts = {}; resetChalkCounts();
    this.entities.sync([], [], 0); this.entities.resetFloor(); this.feat.clear(); setDenList([]);
    juice.reset(); this.hud.setTarget(null); this.hud.setBoss(null); this.bossId = ""; this.tradeOpen = false; this.trade.hide(); this.themeId = "";
    this.interpP.clear(); this.interpE.clear(); this.downSince.clear(); this.reviveSince = null;
    this.lastByArch.clear(); this.snap = null; this.floorSeed = -1; this.elevData = null; this.elevatorFocus = false; this.pings = [];
    for (const a of this.avatars.values()) a.dispose();
    this.avatars.clear(); this.lastFootPos.clear(); this.footAcc.clear();
    this.selfAvatar?.dispose(); this.selfAvatar = null;
    this.mirrors.setPlanes([]);
  }

  private rebuildView() {
    this.renderer.detachViewmodel(this.view3d.group); this.view3d.dispose();
    this.view3d = new ViewModel(this.myCfg);
    this.wireViewmodel(); this.view3d.bobScale = prefs.data.viewBob; this.view3d.setAspect(this.renderer.width / Math.max(1, this.renderer.height));
    this.renderer.attachViewmodel(this.view3d.group);
    this.selfAvatar?.dispose();
    this.selfAvatar = new Avatar(this.myCfg, { beam: false });
    this.scene.add(this.selfAvatar.group);
    this.mirrors.track(this.selfAvatar.group, { hideSource: true });
    this.view3d.setItem(null);
    this.viewItem = "__none__";
  }
  private viewItem = "__none__";
  private lastScareAt = -Infinity;

  // ───────────────────────── messages ─────────────────────────
  private onMsg(m: ServerMsg) {
    if (this.heldMsgs) { this.heldMsgs.push(m); return; }
    if (isScareMsg(m)) this.lastScareAt = performance.now();
    if (m.t === "run_end" && m.reason === "wipe" && this.mode === "run" && (this.beat.active || !this.deathCard)) {
      this.heldMsgs = [m];
      if (!this.beat.active) this.startDeathBeat();
      return;
    }
    this.shell.onServerMsg(m);
    switch (m.t) {
      case "joined":
        this.selfId = m.id; this.roomCode = m.roomCode; this.hostId = m.hostId; this.joining = false; this.lastRoomCode = m.roomCode;
        this.boot.classList.add("hidden"); this.lobby.setBusy(null); this.tracker.setSelf(m.id);
        if (this.inviteArrived) { this.inviteArrived = false; const ms = Math.round(performance.now()); (window as unknown as { __linkToLobbyMs?: number }).__linkToLobbyMs = ms; track("link_to_lobby", { ms }); }
        this.shell.screens.setProgress(0.55);
        if (this.expectCrew) { this.expectCrew = false; if (m.hostId === m.id) setTimeout(() => { if (this.lobbyPlayers.length === 1) this.lobby.setError("Nobody else is in this room yet. Tap Invite Friends, or go down on your own."); }, 1200); }
        if (!this.autoStart && this.shell.screens.isActive) setTimeout(() => void this.shell.screens.reveal(420), Math.max(250, 700 - this.shell.screens.coveredFor));
        break;
      case "profile": this.applyProfile(m); break;
      case "lobby": this.onLobby(m); break;
      case "chat": this.social.onMsg(m); break;
      case "floor_init": this.onFloorInit(m); break;
      case "chalk_state": this.chalkVisuals?.sync(m.marks); this.scrawls = m.marks.filter((k) => k.note); break;
      case "voice_signal": void this.voice?.onSignal(m.from, m.data); break;
      case "snapshot": this.onSnapshot(m); break;
      case "fx":
        this.onFx(m);
        if (m.kind === "pickup" && this.tradeOpen) this.audio.world(this.tradeKind === "bench" ? "craft" : this.tradeKind === "altar" ? "offer" : /^Sold /.test(m.text ?? "") ? "sell" : "buy");
        break;
      case "hallucination_audio": this.onHallu(m); break;
      case "companion": this.onRadio(m); break;
      case "reality_result": this.onReality(m); break;
      case "elevator_state":
        if (m.open && !this.elevData?.open) { this.shell.hintElevator(); soul.emit({ k: "lift_open" }); }
        else if (!m.open && this.elevData?.open) soul.emit({ k: "lift_close" });
        this.elevData = { open: m.open, floor: m.floor, banked: m.banked, carried: m.carried, multiplier: m.multiplier, final: this.floorFinal }; this.elevAt = performance.now();
        break;
      case "leave_pending": if (m.ms > 0 && m.rollCall) this.shell.hintRollCall(); this.leaveWarn.set(m.ms > 0 ? { kind: m.kind, by: m.by, byId: m.byId, away: m.away, until: performance.now() + m.ms, rollCall: m.rollCall } : null, this.selfId); break;
      case "cards_offer": if (this.mode === "run") {
        const carried = this.snap?.self.carried ?? 0;
        if (m.floor === 1 && !this.cardDraft.open) { this.audio.playFx("banked"); this.hud.flash("#7cd68a", 420); }
        this.cardDraft.win = carried > 0 ? `You got out with ${money(Math.round(carried))} in your pack.` : "You found the power and got out alive.";
        this.cardDraft.show(m, this.selfId, new Map(this.lobbyPlayers.map((p) => [p.id, p.name] as [string, string])));
      } break;
      case "shaft_offer": if (this.mode === "run") this.cardDraft.show({ t: "cards_offer", floor: m.floor, deadlineMs: m.deadlineMs, votes: m.votes, picked: m.picked, offers: m.options.map((o) => ({ id: o.id, name: o.name, desc: o.desc, boon: o.id === "safe" })) }, this.selfId, new Map(this.lobbyPlayers.map((p) => [p.id, p.name] as [string, string])), "shaft"); break;
      case "run_end": this.cardDraft.hide(); this.onRunEnd(m); break;
      case "notice":
        if (this.pause.visible && /^(Pause limit|You can pause again|You can't pause)/.test(m.text)) this.pause.note(m.text); // the menu covers the HUD toasts
        if (this.inv.isOpen && /pack|toolbar|slot|stack|split|count|already|nothing|changed/i.test(m.text)) this.inv.setNote(m.text);
        if (this.mode === "run") {
          const pv = privateVoiceReaction(m.text, prefs.data.scare as ScarePref);
          if (pv) {
            if (!pv.show) break;
            if (pv.playTell) this.audio.playHallucination("whisper", [-1.2, 0.4, -1.2], 0.9, 1400); // SOUL B5 S07 fingerprint
            if (pv.playChime) this.audio.tuningFork();
            if (pv.caption) this.shell.captionHallu("whisper", [-1.2, 0.4, -1.2], pv.caption);
            this.hud.notice(m.text, pv.tone);
            break;
          }
        }
        if (this.mode === "run" || this.mode === "ended") this.hud.notice(m.text, /\b(down|died|dead|collapse|bleeding|empty|spent|snaps|locked|gas|flood(ing)?)\b/i.test(m.text) ? "warn" : "info");
        else { this.lobby.setError(m.text); if (this.shell.screens.isActive && !this.autoStart) void this.shell.screens.reveal(300); }
        break;
      case "event":
        if (isDreadCue(m.kind) && (m.ms > 0 || m.kind === "ambush" || m.kind === "mini_boss")) playDreadCue(this.audio, m.kind);
        if (m.kind === "blackout" && m.ms > 0) soul.emit({ k: "blackout" }); else if (m.kind === "ambush") soul.emit({ k: "ambush" }); else if (m.kind === "held_breath") { if (m.ms <= 0) this.renderer.lamp.flicker(0.35); /* the tell: the lamp ticks, the swell follows in ~3 s */ soul.emit({ k: "held_breath", ms: m.ms }); }
        if (m.kind === "lull" || m.kind === "swell" || m.kind === "hush") dispatchFx({ t: "fx", kind: m.kind as never, value: m.ms, text: m.text }, this.fxEnv(), 99); this.feat.onMsg(m); break;
      case "floor_state":
        if (m.powered && this.powered === false) this.audio.world("power_up", this.panelPos);
        this.powered = m.powered;
        if (m.genPct !== undefined && !this.genRunning) this.audio.world("power_up", this.panelPos);
        this.genRunning = m.genPct !== undefined && !m.powered;
        this.feat.onMsg(m); this.syncEventSite(m.site); break;
      case "achievement": this.feat.onMsg(m); break;
      case "bestiary": this.feat.onMsg(m); if (m.how === "seen" && journal.unsighted.delete(m.id)) this.sightQueue.push(m.id); break; // journal.onServerMsg already ran via shell.onServerMsg above (seen/killed + mutation idx)
      case "trade_state":
        if (m.open !== this.tradeOpen) this.audio.world(m.open ? "pack_open" : "pack_close");
        if (m.open) this.tradeKind = m.kind ?? this.tradeKind;
        this.tradeOpen = m.open; this.trade.update(m);
        if (m.open && !isMobileDevice) this.input.exitPointerLock(); // free the mouse for the panel (digits 1-9 also buy)
        else if (!m.open && m.note && this.mode === "run") this.hud.notice(m.note, "info");
        break;
      case "note_read":
        this.trade.showNote(m.id, m.first);
        if (!isMobileDevice) this.input.exitPointerLock();
        if (journal.noteFound(m.id)) this.audio.playFx("pickup");
        break;
      case "objective":
        if (this.mode === "run" && !m.done) this.hud.notice(`Side job: ${m.text}${m.target > 1 ? ` (${m.progress}/${m.target})` : ""}`, "info"); // done is announced by the server, with the pay
        break;
      case "lore_page": {
        const page = SURVEY_LOG.find((s) => s.id === m.id);
        if (page) addSurveyPage(page.id);
        if (page && this.mode === "run") { this.hud.notice(`Survey log, ${page.title}: ${page.text}`, "info"); }
        break;
      }
      case "contract_done":
        if (this.mode === "run") { this.audio.playFx("banked"); this.hud.notice(`Order complete: ${m.name} (+${money(m.reward)})`, "good"); }
        break;
      case "paused": this.onPaused(m); break;
      case "pong_keepalive": break;
    }
  }

  /** Server room pause: freeze the local world on the last snapshot, show who paused, count the resume down. */
  private onPaused(m: Extract<ServerMsg, { t: "paused" }>) {
    this.pauseReq = false;
    if (this.mode !== "run") return;
    if (!m.on) { this.endRoomPause(); return; }
    const now = performance.now();
    if (!this.roomPause) { this.pausedSince = now; this.holdCharge(); soul.emit({ k: "paused", by: m.pausedBy?.name ?? m.by, self: m.byId === this.selfId }); }
    this.roomPause = { by: m.by, byMe: m.byId === this.selfId, left: m.left, autoAt: m.until > 0 ? now + m.until : 0, countdownAt: m.cd ? now + m.cd : 0, solo: this.lobbyPlayers.length <= 1 };
    this.pause.setRoom(this.roomPause);
    if (!this.pause.visible) { this.closeInventory(false); this.pause.show(true); this.input.exitPointerLock(); }
    this.updateBlocking();
  }
  /** Resume: game-time deadlines that kept ticking on the wall clock are pushed back by the time the room stood still. */
  private endRoomPause() {
    if (!this.roomPause) return;
    const d = Math.max(0, performance.now() - this.pausedSince);
    this.pausedClock += d; this.pausedSince = 0;
    this.leaveWarn.shift(d); this.cardDraft.shift(d); this.elevAt += d; this.cooldownUntil += d; for (const p of this.pings) p.until += d;
    this.roomPause = null; this.pause.setRoom(null); this.pause.show(false); this.updateBlocking();
    if (this.chargeTimer < 0) { this.hud.holdCharge(false); this.armCharge("sledgehammer", this.chargeLeft); }
    soul.emit({ k: "resumed" });
  }
  private dropRoomPause() { this.roomPause = null; this.pausedSince = 0; this.pauseReq = false; this.pause.setRoom(null); }

  private onLobby(m: Extract<ServerMsg, { t: "lobby" }>) {
    this.voice?.syncPeers(m.players.map((p) => p.id));
    this.hostId = m.hostId; this.lobbyPlayers = m.players; this.lobbyPhase = m.phase; this.roomPublic = !!m.public; this.lobbyMutators = m.mutators;
    this.tracker.setNames(new Map(m.players.map((p) => [p.id, p.name] as [string, string])));
    this.syncVoice(); this.refreshVoicePanel();
    this.shell.screens.setProgress(0.8);
    const me = m.players.find((p) => p.id === this.selfId);
    if (me) this.myCfg = me.character;
    const cfgs = new Map<string, CharacterConfig>(m.players.map((p) => [p.id, p.character]));
    this.entities.setPlayerConfigs(cfgs);
    if (m.players.length > 1) rememberCrew(this.roomCode);
    if (this.crewGo && m.phase === "hub" && m.hostId === this.selfId && m.players.every((p) => p.id === m.hostId || !p.connected || p.ready)) {
      this.crewGo = false; this.net.startRun({ mode: selectedMode(), tier: selectedTier(), mutators: selectedMutators(), darkRun: selectedDarkRun(), startFloor: selectedStartFloor() });
    }
    if (m.phase === "run") this.crewGo = false;
    if (m.phase === "hub") {
      if (this.mode === "run") { this.runEnd.hide(); this.clearRun(); this.elevator.update(null); this.enterHubView(); }
      this.lobby.setRoom(this.roomView()); // (while reading the run summary we stay on it until the player chooses)
      if (this.autoStart && m.hostId === this.selfId) { this.autoStart = false; 
        // solo / training: honour the hub picker (mode, Dread tier, mutators); training and resume stay plain. The server re-validates tier + mutators against rank.
        const plain = this.forceTutorial || this.autoResume;
        this.net.startRun(plain ? { mode: "normal", resume: this.autoResume } : this.soloDaily ? { mode: "daily", weekly: this.soloDaily.weekly } : { mode: selectedMode(), tier: selectedTier(), mutators: selectedMutators(), darkRun: selectedDarkRun(), startFloor: selectedStartFloor() }); this.autoResume = false;
      }
    } else if (m.phase === "ended" && this.mode === "hub") {
      this.net.send({ t: "return_hub" }); // we missed the run_end (reconnect); just go back to the lobby
    }
    this.pruneAvatars();
  }

  private pruneAvatars() {
    const ids = new Set(this.lobbyPlayers.map((p) => p.id));
    for (const [id, a] of [...this.avatars]) if (!ids.has(id)) { a.dispose(); this.avatars.delete(id); }
  }

  private storyTimers: number[] = [];
  private muster: ReturnType<typeof buildMusterRoom> = null;

  /** A story line, once the floor card has left the screen; dropped if the floor or the run ends first. */
  private tellStory(text: string, ms: number) {
    this.storyTimers.push(window.setTimeout(() => { if (this.mode === "run") this.hud.notice(text, "info"); }, ms));
  }
  private dropStory() { for (const t of this.storyTimers) clearTimeout(t); this.storyTimers = []; }

  private onFloorInit(m: Extract<ServerMsg, { t: "floor_init" }>) {
    this.endRoomPause(); this.dropCharge();
    this.cardDraft.hide(); this.leaveWarn.set(null, "");
    this.shell.toasts.holdFor(5000); // the floor card owns the centre of the screen for ~4.6 s; mark/journal toasts wait their turn
    const first = this.mode !== "run"; const prevFloor = this.floor;
    if (first) {
      this.cashApplied = false;
      noteRun(m.seed);
      this.enterRunView();
      this.rebuildView();
      this.exhausted = false;
      this.tracker.reset(this.selfId); this.tracker.setNames(new Map(this.lobbyPlayers.map((p) => [p.id, p.name] as [string, string])));
      this.shell.resetRun(); this.deathCard = false; this.shell.endScreen.hide();
      journal.award("c_first_descent");
    }
    this.mode = "run"; 
    this.autoStart = false;
    if (this.fm && this.floorSeed === m.seed && this.floor === m.floor) { this.updateBlocking(); return; } // reconnect re-send
    this.tracker.onFloor(m.floor);
    this.dropStory();
    setErrorContext(m.floor, "run");
    if (first) track("run_start", { floor: m.floor, party: this.lobbyPlayers.length || 1 });
    else if (m.floor > prevFloor) track("floor_reached", { floor: m.floor, party: this.lobbyPlayers.length || 1 });
    this.hud.setQuotaTarget(m.quotaTarget ?? 0);
    if (!first) { this.shell.tutorial.stop(); void this.shell.screens.blip({ title: `FLOOR ${m.floor}`, sub: biomeName(m.biome) }, 900); }
    this.lampScare = null; this.endOnce(); this.tellSights(); this.endSights(); this.story?.dispose(); this.story = null; this.dropRigs(); this.fm?.dispose(); this.fm = null;
    this.entities.sync([], [], 0); this.entities.resetFloor(); // frees pose canvases, mark textures, death ghosts; clears the previous floor's den props
    juice.reset(); resetAtmosphere(); this.hud.setTarget(null); this.hud.setBoss(null); this.bossId = ""; this.tradeOpen = false; this.trade.hide();
    this.interpP.clear(); this.interpE.clear(); this.downSince.clear(); this.reviveSince = null;
    this.snap = null; this.barricades.clear(); this.pings = []; this.elevData = null; this.elevatorFocus = false;
    const level = generateLevel(m.seed, m.floor);
    this.level = level; this.floor = m.floor; this.floorSeed = m.seed; this.hasElevator = m.hasElevator; this.floorFinal = !!m.final; this.needsBreaker = !!m.breaker; this.floorT = 0; this.theme = (() => { const t = THEMES.find((x) => x.id === m.theme); return t ? { fogColor: t.fog } : null; })(); this.objective.reset(); this.guideKeys.clear(); this.fuseGone.clear();
    const biome = (["timber_shafts", "seepage", "sub_basalt", "scribble_core"].includes(m.biome) ? m.biome : biomeForFloor(m.floor)) as Biome;
    this.biome = biome;
    this.renderer.applyBiome(this.scene, biome);
    this.themeId = THEMES.some((x) => x.id === m.theme) ? m.theme! : "";
    this.spawnXZ = [m.spawn[0], m.spawn[2]];
    this.audio.setBiome(biome); this.enemyAudio.reset();
    this.audio.startFloorAmbience(m.seed, m.floor); this.powered = undefined; this.genRunning = false; this.panelPos = undefined; this.deployIds = undefined;
    // area music: palette from the floor theme, deep-floor drift from the floor number, next floor's tonic for the lift lullaby; per-area flags restart cleared
    this.audio.resetMusicArea();
    this.audio.setMusicState({ biome, theme: this.themeId as never, floor: m.floor, nextBiome: biomeForFloor(m.floor + 1), nextTheme: (m.final ? "" : themeFor(m.seed, m.floor + 1).id) as never });
    this.fm = buildFloorMesh(level, biome);
    this.scene.add(this.fm.group);
    if (this.muster) disposeRoom(this.muster);
    this.muster = null;
    // past a floor = its lamp tag
    const tag = !first && m.floor > prevFloor ? takeTag(prevFloor) : undefined;
    if (tag) this.tellStory(`Lamp tag: ${tag.name}. ${tag.memory}`, 5200);
    else if (first && m.floor === 1 && !tagsHeld().length) this.tellStory(STORY_OPENING, 6000);
    if (m.final) {
      this.muster = buildMusterRoom(level, tagsHeld());
      if (this.muster) this.scene.add(this.muster);
      BOTTOM_CALLS.forEach((line, i) => this.tellStory(line, 9000 + i * 9000));
    }
    this.story = new FloorStory(planFloorStory(level, biome, this.themeId));
    this.fm.group.add(this.story.group);
    this.mountTwoRooms();
    this.chalkVisuals?.dispose();
    this.chalkVisuals = new ChalkVisuals(this.scene);
    this.feat.onFloor(level, biome, meta.data.upgrades.ore_scanner ?? 0);
    // Occupant dens: EVERY den is drawn as a decoy prop (armed or not), ids come from the same pure computeDens the server uses; midrun cells (trader / bench / altar) are excluded on both sides
    const dens = computeDens(level, midrunCells(level)); this.entities.buildDens(dens); setDenList(dens);
    this.mirrors.setPlanes(this.fm.mirrors);
    if (!this.pred) this.pred = new Prediction(level, m.spawn[0], m.spawn[2]); else this.pred.setLevel(level, m.spawn[0], m.spawn[2]);
    const barred = (cx: number, cy: number) => this.barricades.has(cy * level.w + cx);
    this.pred.setBlocker(barred);
    this.entities.world = { level, blocked: barred };
    this.prevSim = [m.spawn[0], m.spawn[2]]; this.lastRender = [m.spawn[0], m.spawn[2]];
    this.yaw = this.openingYaw(level, biome, m.spawn[0], m.spawn[2]); this.pitch = 0; this.acc = 0; this.auto = null; this.faceOpen = true;
    this.camera.position.set(m.spawn[0], EYE_HEIGHT, m.spawn[2]);
    const piece = setPieceForFloor(m.floor);
    this.loadRigs(level, piece);
    if (!first && prefs.data.scare === 0 && !prefs.data.reducedFlicker) this.renderer.lamp.blackout(1.1, 1); // arrival: the lamp catches out of the dark
    this.hud.floorCard(m.floor, biome, piece ? piece.tagline : m.mode === "daily" ? `DAILY ${m.dailyId}` : m.mode === "endless" ? "ENDLESS" : m.final ? "THE BOTTOM" : "", piece?.name); // the objective line already says what to do
    if (!first) this.hud.dropFloorNotices();
    this.hud.evolution(m.evo?.tier ?? m.tier ?? 0); // one-line flavour per tier change (carries no spawn info)
    this.soulCollapse = 1; this.soulLamp = true; this.soulMates.clear(); if (first) soul.reset();
    this.audio.setDepth(m.floor); this.spaceCell = -1; this.occCache.clear(); // Sound+Depth: low-end pressure bed deepens with the floor; re-derive the room space
    if (!first && m.floor > prevFloor) this.audio.playLiftDescent(m.floor);
    soul.emit({ k: "floor_start" });
    if (!isMobileDevice) { try { this.plock.acquire(); } catch { /* needs a gesture */ } }
    this.updateBlocking();
    // link the floor's shaders now, behind the loading card, rather than on the first frame each thing comes into view
    this.renderer.prewarm(this.scene, this.camera);
    this.renderer.prewarm(this.renderer.vmScene, this.renderer.vmCamera);
    if (first) this.finishLoading(m.floor);
  }

  /** First floor of a run is built: hold the loading card a moment, then dither it away; start the training overlay if due. */
  private finishLoading(floor: number) {
    const sc = this.shell.screens;
    const begin = () => {
      const training = this.forceTutorial && floor === 1;
      // C4: no blocking cards. New players get four event toasts; veterans never see them.
      if (prefs.data.tutorialDone) this.shell.markOnboardSeen();
      else if (floor === 1) { prefs.data.tutorialDone = true; prefs.save(); }
      this.forceTutorial = false;
      if (training) { this.shell.tutorial.onFinish = (done) => { this.hud.notice(done ? "Training complete" : "Training skipped. Replay it from the menu.", "good"); this.updateBlocking(); }; this.shell.tutorial.start(); }
    };
    if (sc.isActive) {
      sc.setProgress(1);
      setTimeout(() => { void sc.reveal(520); begin(); }, Math.max(0, 1100 - sc.coveredFor));
    } else { void sc.blip({ title: "DESCENDING", sub: `Floor ${floor}`, progress: false }, 900); begin(); }
  }

  /** Face the longest open view from where you stand, so a floor never starts nose to a wall. */
  private openingYaw(level: Level, biome: Biome, x: number, z: number): number {
    const props = computeFloorProps(level, biome);
    const doors = new Set((level.features?.doors ?? []).map((d) => d.cy * level.w + d.cx));
    return openViewYaw(level, x, z, (px, pz) => {
      const cell = Math.floor(pz / CELL_SIZE) * level.w + Math.floor(px / CELL_SIZE);
      if (doors.has(cell)) return true;
      return !!props.buckets.get(cell)?.some((c) => c.kind === "box" ? Math.abs(px - c.cx) < c.hx && Math.abs(pz - c.cz) < c.hz : Math.hypot(px - c.cx, pz - c.cz) < c.r);
    });
  }

  /** Dev/test hook: mutate every incoming snapshot (e.g. to preview hudOverride lies and low lucidity). */
  debugPatch: ((s: Snap) => void) | null = null;
  injectMsg(m: ServerMsg) { this.onMsg(m); }

  /** SOUL B2: (re)mount the per-viewer Two Rooms facade for this floor; captions/tells are owner-only and respect Scares Soft/Off. */
  private mountTwoRooms() {
    this.twoRooms?.dispose(); if (this.twoRooms) this.scene.remove(this.twoRooms.group);
    this.twoRooms = new TwoRoomsVisual((e, facade, pos) => {
      const scare = prefs.data.scare as ScarePref;
      if (scare === 2) return;
      const at: Vec3 = pos ?? [this.camera.position.x, 0.8, this.camera.position.z];
      const rel: Vec3 = [at[0] - this.camera.position.x, 0.2, at[2] - this.camera.position.z];
      if (e === "appear") {
        const solo = this.lobbyPlayers.length <= 1;
        const text = solo ? TWO_ROOMS_COPY.wrenSoloNotebook : (facade === "collapsed_tunnel" ? TWO_ROOMS_COPY.banterB : TWO_ROOMS_COPY.banterA);
        this.hud.notice(text, "info");
        if (facade === "collapsed_tunnel" && scare === 0) {
          this.audio.playAt(at, "thud");
          this.shell.captionHallu("knock", rel, "stone shifts in the drift");
        }
      } else if (e === "bump") {
        const text = facade === "open_hall" ? TWO_ROOMS_COPY.bumpNotice : "Your boot passes straight through the rubble.";
        this.hud.notice(text, "info");
        if (scare === 0) this.audio.playHallucination(facade === "open_hall" ? "knock" : "scratch", rel, 0.88, 420);
        if (facade === "collapsed_tunnel") this.entities.dissolve(at, "graphite", 18);
        this.shell.captionHallu("knock", rel, facade === "open_hall" ? "dull thud against stone" : "dust shifts where stone looked solid");
      } else {
        const byClasp = performance.now() - this.lastClaspAt < 2500;
        this.hud.notice(byClasp ? TWO_ROOMS_COPY.claspResolved : TWO_ROOMS_COPY.checkResolved, "good");
        this.audio.playAt(at, "creak");
        this.entities.dissolve(at, "chalk", 28);
        this.shell.captionHallu("whisper", rel, "the dust settles");
      }
    });
    this.scene.add(this.twoRooms.group);
  }

  private onSnapshot(s: Snap) {
    for (const e of s.entities) this.lastByArch.set(e.archetype, e);
    if (this.mode !== "run" || !this.pred) return;
    this.debugPatch?.(s);
    this.snap = s;
    const prev = this.lastSelf;
    this.lastSelf = s.self;
    const ox = this.pred.x, oz = this.pred.z;
    this.pred.reconcile(s.ackSeq, s.self.pos);
    this.prevSim[0] += this.pred.x - ox; this.prevSim[1] += this.pred.z - oz; // keep the visual interpolation continuous across corrections
    if (this.faceOpen && this.level) { // floor_init names the middle of the lift; the first snapshot says which corner is yours
      this.faceOpen = false;
      this.yaw = this.openingYaw(this.level, this.biome, this.pred.x, this.pred.z);
    }
    this.pred.setSpeedMult((/^(Applying|Stabilising)/.test(s.self.prompt ?? "") ? 0.35 : 1) * greedFor(s.self.carried ?? 0, this.floor).speedMult);
    this.tracker.onSnapshot(s, this.lastInput?.headlamp ?? true);
    this.input.setRadio(this.lobbyPlayers.length <= 1);
    this.shell.onSnapshot(s, { headlamp: this.lastInput?.headlamp ?? true, dt: STEP, roster: Math.max(0, this.lobbyPlayers.length - 1), exhausted: this.exhausted });
    const at = this.clock.observe(s.tick, this.gameClock());
    this.interpP.delayMs = this.interpE.delayMs = this.clock.delayMs;
    this.interpP.push(s.players as PlayerSnap[], at);
    this.interpE.push(s.entities as Array<EntityView & { id: string }>, at);
    // barricade cells for prediction
    const lw = this.level!.w;
    this.barricades.clear();
    for (const it of s.items) if (isBlockerKind(it.kind)) { const [cx, cy] = worldToCell(it.pos[0], it.pos[2]); this.barricades.add(cy * lw + cx); }
    this.noteFuses(s);
    this.worldAudio(s);
    this.twoRooms?.sync(s.ghostFeatures, prefs.data.scare as ScarePref);
    this.twoRooms?.checkBump(s.self.pos[0], s.self.pos[2], performance.now(), prefs.data.scare as ScarePref);
    if (s.self.stamina <= 0) { if (!this.exhausted) this.audio.breath(0.8); this.exhausted = true; } else if (s.self.stamina >= 25) this.exhausted = false;
    if (prev && s.self.hp < prev.hp - 0.5 && prev.state === "alive") { /* hurt handled by fx; this covers silent bleed */ }
    if (performance.now() > this.selUntil || s.self.sel === this.selLocal) { this.selLocal = s.self.sel; }
    this.fakeAmmo = s.hudOverride?.fakeAmmo;
    this.soulOnSnapshot(s);
    if (s.self.maxHp > 0 && s.self.state === "alive") noteHp(this.fxEnv(), s.self.hp / s.self.maxHp);
  }

  // ───────────────────────── sounds of placed things and machines ─────────────────────────
  private genRunning = false; private powered: boolean | undefined; private panelPos: Vec3 | undefined; private deployIds: Set<string> | undefined;
  private worldAudio(s: Snap) {
    this.audio.setFlooded(!!s.self.status?.includes("flooded"));
    const loops: Emitter[] = [], placed = new Set<string>();
    for (const it of s.items) {
      if (it.kind === "panel") { this.panelPos = it.pos; loops.push({ kind: this.powered || this.genRunning ? "panel_live" : "panel_dead", pos: it.pos }); }
      else if (it.kind === "hazard" && it.itemId === "gas") loops.push({ kind: "gas", pos: [it.pos[0], 0.4, it.pos[2]] });
      else if (it.kind === "smoke" || it.kind === "ward" || it.kind === "decoy") {
        placed.add(it.id);
        if (it.kind !== "decoy") loops.push({ kind: it.kind, pos: it.pos });
        if (this.deployIds && !this.deployIds.has(it.id) && this.dist2Self(it.pos) < 24) this.audio.world(it.kind === "smoke" ? "smoke_pop" : it.kind === "ward" ? "ward_place" : "decoy_set", it.pos);
      }
    }
    this.deployIds = placed;
    const exit = this.level?.exit;
    if (exit && this.elevData?.open) { const [x, z] = cellWorld(exit.x, exit.y); loops.push({ kind: "lift", pos: [x, 1.5, z] }); }
    this.audio.setEmitters(loops);
  }

  // ───────────────────────── Sound+Depth: room space + wall occlusion (cheap, cached per cell) ─────────────────────────
  private spaceCell = -1; private readonly occCache = new Map<number, number>();
  /** Update the reverb room-size class only when the listener changes cell: open cells in the 7x7 around it (tunnel <= 18, room <= 34, else cavern). */
  private audioSpace(px: number, pz: number) {
    const lv = this.level; if (!lv || this.mode !== "run") return;
    const [cx, cy] = worldToCell(px, pz), key = cy * lv.w + cx;
    if (key === this.spaceCell) return;
    this.spaceCell = key; this.occCache.clear();
    let open = 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (isWalkable(lv, cx + dx, cy + dy)) open++;
    this.audio.setRoomSpace(open <= 18 ? "tunnel" : open <= 34 ? "room" : "cavern");
  }
  private readonly fwdTmp = new THREE.Vector3();
  /** Rock walls (runs of solid cells) between the listener and a world point: 0 open, 1, 2+. Grid line walk, cached per source cell until the listener moves a cell. */
  private wallsTo(x: number, z: number): number {
    const lv = this.level; if (!lv || this.mode !== "run") return 0;
    const [tx, ty] = worldToCell(x, z), tk = ty * lv.w + tx, hit = this.occCache.get(tk); if (hit !== undefined) return hit;
    const [lx, ly] = worldToCell(this.camera.position.x, this.camera.position.z);
    const n = Math.max(Math.abs(tx - lx), Math.abs(ty - ly)); let walls = 0, inWall = false;
    if (n > 0 && n <= 48) for (let i = 1; i < n; i++) {
      const wall = !isWalkable(lv, Math.round(lx + ((tx - lx) * i) / n), Math.round(ly + ((ty - ly) * i) / n));
      if (wall && !inWall) walls++; inWall = wall;
    }
    if (this.occCache.size > 256) this.occCache.clear();
    this.occCache.set(tk, walls); return walls;
  }
  /** Soul -> audio: Reality Check tuning fork, the squad's Settling groan, Wren's hummed motif at the lift and run end, a faint gear tick as the lift shuts. Quiet/Scares gating does not apply (audio only; jolts already honour Scares). */
  private soulAudio(ev: { k: string; cause?: string }, lucidity: number) {
    if (this.roomPause) return;
    if (ev.k === "check_clear" || ev.k === "check_real" || ev.k === "check_dissolved") this.audio.tuningFork();
    else if (ev.k === "settling" && prefs.data.scare !== 2) this.audio.settlingGroan();
    else if (ev.k === "lift_open" || (ev.k === "run_end" && ev.cause === "extract")) this.audio.humMotif(lucidity);
    else if (ev.k === "lift_close") this.audio.gearTick(biomeForFloor(this.floor));
  }

  // ───────────────────────── soul hook (docs/SOUL_HOOKS.md): local-state providers + edge detectors ─────────────────────────
  private soulCollapse = 1; private soulLamp = true; private readonly soulMates = new Map<string, string>();
  /** Local, snapshot-derived context for SoulCtx. Null outside a run. */
  private soulBase(): SoulBase | null {
    if (this.mode !== "run") return null;
    const s = this.snap, me = this.pred; let near = 0;
    if (s && me) for (const p of s.players) if (p.state === "alive" && Math.hypot(p.pos[0] - me.x, p.pos[2] - me.z) <= 12) near++;
    return { lucidity: s?.self.lucidity ?? this.lastSelf?.lucidity ?? 100, scare: prefs.data.scare, floor: this.floor, theme: this.themeId, soloOrParty: this.lobbyPlayers.length > 1 ? "party" : "solo", nearbyTeammates: near };
  }
  /** Inputs for quiet() (the ENEMIES.md "never while" gates) from the local snapshot. Shared enemies only: private entities are my own hallucinations. */
  private soulQuiet(): SoulQuietBase | null {
    if (this.mode !== "run") return null;
    const s = this.snap, me = this.pred;
    let foreman = false, hunt = Infinity;
    if (s) for (const e of s.entities) {
      if (e.archetype === "foreman") foreman = true;
      else if (e.scope === "shared" && (e.alert ?? 0) >= 0.5 && me) hunt = Math.min(hunt, Math.hypot(e.pos[0] - me.x, e.pos[2] - me.z));
    }
    return { hp: s?.self.hp ?? 100, maxHp: s?.self.maxHp ?? 100, down: s?.self.state === "down", lucidity: s?.self.lucidity ?? 100, foremanActive: foreman, collapseFrac: s?.collapse ?? 1, huntingEnemyM: hunt };
  }
  /** A real (shared) entity within 3 m of a Reality Check result: the check found something there. */
  private sharedThingAt(pos: Vec3): boolean {
    return !!this.snap?.entities.some((e) => e.scope === "shared" && Math.hypot(e.pos[0] - pos[0], e.pos[2] - pos[2]) < 3);
  }
  /** Edge-triggered soul events from each snapshot: lamp running low, collapse thresholds, a teammate going down. */
  private soulOnSnapshot(s: Snap) {
    const lamp = s.self.lamp;
    if (lamp !== undefined) { if (this.soulLamp && lamp < 0.2 && s.self.state === "alive") { this.soulLamp = false; soul.emit({ k: "lamp_low" }); } else if (lamp > 0.35) this.soulLamp = true; }
    const c = s.collapse;
    for (const step of [0.5, 0.25, 0.1]) if (this.soulCollapse > step && c <= step && c > 0) soul.emit({ k: "collapse", pct: Math.round(step * 100) });
    this.soulCollapse = c;
    for (const p of s.players) {
      const was = this.soulMates.get(p.id);
      if (was === "alive" && p.state === "down") soul.emit({ k: "teammate_down", name: this.lobbyPlayers.find((q) => q.id === p.id)?.name ?? "Someone" });
      this.soulMates.set(p.id, p.state);
    }
  }

  private onHallu(m: Extract<ServerMsg, { t: "hallucination_audio" }>) {
    this.audio.playHallucination(m.soundId, m.offset, m.pitch, m.durationMs);
    this.shell.captionHallu(m.soundId, m.offset, subtitleFor(m.soundId));
  }

  private onReality(m: Extract<ServerMsg, { t: "reality_result" }>) {
    this.hud.realityResult(m.outcome); this.tracker.onReality(m.outcome);
    if (m.outcome === "dissolved") soul.emit({ k: "check_dissolved" });
    else if (m.outcome === "real") soul.emit({ k: this.sharedThingAt(m.targetPos) ? "check_real" : "check_clear" });
    this.pings.push({ id: `rc${performance.now()}`, label: m.outcome === "real" ? "real" : m.outcome === "dissolved" ? "nothing" : "spreading", pos: m.targetPos, until: performance.now() + 1500, kind: "reality" });
    if (m.outcome === "dissolved") {
      if (performance.now() - this.lastDissolveFx > 400) { this.entities.dissolveNear(m.targetPos, 3); this.audio.playFx("dust_pop", m.targetPos); }
      this.renderer.flashScreen(0.3, "#f2efe4");
    } else if (m.outcome === "spread") {
      this.renderer.flashScreen(0.35, "#7cffc0"); this.renderer.lamp.flicker(0.8); this.audio.playHallucination("static", [0, 0.5, -2], 1, 700);
    } else this.audio.playFx("flash", m.targetPos);
  }

  /** nearest living player to a drop point (the dropper), as a hand-height origin for the toss arc */
  private tossOrigin(at: Vec3): Vec3 | null {
    let best: Vec3 | null = null, bd = 2.5;
    if (this.pred) { const d = Math.hypot(this.pred.x - at[0], this.pred.z - at[2]); if (d < bd) { bd = d; best = [this.pred.x, 1.1, this.pred.z]; } }
    for (const p of this.interpP.sample()) { const d = Math.hypot(p.pos[0] - at[0], p.pos[2] - at[2]); if (d < bd) { bd = d; best = [p.pos[0], 1.1, p.pos[2]]; } }
    return best;
  }

  private dist2Self(p: Vec3 | undefined): number {
    if (!p || !this.pred) return 999;
    return Math.hypot(p[0] - this.pred.x, p[2] - this.pred.z);
  }

  private fxEnvCache?: FxEnv;
  private lastActionAt = 0;
  /** When hits from a fused or channelled weapon land, so they still count as your own (matches server newWeapons.ts). */
  private lateHits: Array<[number, number]> = [];
  private theme: AtmoFrame["theme"] = null;
  private fxEnv(): FxEnv {
    return this.fxEnvCache ??= {
      hud: this.hud, audio: this.audio, renderer: this.renderer, entities: this.entities,
      trauma: (n: number) => { this.shake = Math.max(this.shake, clamp(n, 0, 1)); },
      roar: (sec: number) => { this.roarT = sec; },
      jolt: (pitch: number, roll: number) => {
        if (prefs.data.reducedShake) return;
        const k = Math.min(1, prefs.data.fxIntensity);
        this.punch += pitch * k; this.kickRoll += roll * k;
      },
      project: (p: Vec3) => {
        const v = new THREE.Vector3(p[0], p[1], p[2]).project(this.camera);
        if (v.z > 1 || v.z < -1) return null;
        const w = this.canvas.clientWidth, hh = this.canvas.clientHeight;
        return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * hh];
      },
      ownWeapon: () => this.heldFeel,
      guessedHit: (pos: Vec3) => this.guessed.take(pos, performance.now()),
      dropCharge: () => this.dropCharge(),
      nailJam: () => this.nailJam(),
      recentOwnAction: () => {
        const now = performance.now();
        return now - this.lastActionAt < 500 + this.net.rtt || this.lateHits.some(([from, to]) => now >= from && now <= to);
      },
      addPing: (who: string, pos: Vec3, ping: PingKind) => {
        const name = this.lobbyPlayers.find((p) => p.id === who)?.name ?? "Ping";
        this.pings = this.pings.filter((p) => !p.id.startsWith(`ping${who}:`));
        this.pings.push({ id: `ping${who}:${ping}`, label: `${name}${PING_LABEL[ping]}`, pos, until: performance.now() + 5000, kind: "ping", tone: ping });
        this.audio.world("ping", pos);
      },
      noteDissolve: () => { this.lastDissolveFx = performance.now(); },
      tossOrigin: (at: Vec3) => this.tossOrigin(at),
      playerAct: (at: Vec3, kind: "swing" | "fire") => {
        // a swing is reported 0.8 m ahead of the miner; your own body is not in this map
        let best: Avatar | null = null, bd = 1.1;
        for (const a of this.avatars.values()) {
          const reach = kind === "swing" ? 0.8 : 0, x = a.group.position.x - Math.sin(a.group.rotation.y) * reach, z = a.group.position.z - Math.cos(a.group.rotation.y) * reach;
          const d = Math.hypot(x - at[0], z - at[2]);
          if (d < bd) { bd = d; best = a; }
        }
        best?.act(kind);
      },
      viewTrigger: (name: string) => { this.view3d.trigger(name as never); },
      atmo: (): AtmoFrame => ({ floor: this.floor, collapse01: clamp((0.5 - (this.snap?.collapse ?? 1)) / 0.5, 0, 1), lucidity: this.snap?.self?.lucidity ?? 100, lamp01: this.snap?.self?.lamp, theme: this.theme }),
      playerPose: () => ({ x: this.pred?.x ?? this.camera.position.x, z: this.pred?.z ?? this.camera.position.z, yaw: this.yaw }),
    };
  }

  /** The first-shift scare (fx/lampScare), fetched only when the server calls for it. */
  private lampScare: import("../fx/lampScare").LampScare | null = null;
  private startLampScare(glimpse = false) {
    const floor = this.floor;
    this.entities.preload("occupant");
    void import("../fx/lampScare").then(({ LampScare }) => {
      if (this.mode !== "run" || this.floor !== floor || prefs.data.scare === 2) return;
      this.lampScare = new LampScare({
        pose: () => this.pred ?? { x: 0, z: 0 }, yaw: () => this.yaw, turn: (y) => { this.yaw = y; this.pitch = 0; },
        open: (x, z) => !!this.level && isWalkable(this.level, ...worldToCell(x, z)),
        lamp: this.renderer.lamp, audio: this.audio, shake: (k) => { if (!prefs.data.reducedShake) this.shake = Math.max(this.shake, k); },
        say: (t) => this.hud.notice(t, "warn"),
      }, prefs.data.scare === 1 || prefs.data.reducedFlicker, glimpse);
    });
  }

  /** First sights waiting their turn: the lamp dips and the thing is heard, one kind at a time. */
  private sightQueue: EnemyId[] = [];
  private sightWait = 0;
  private sightNames: string[] = [];
  private endSights() { this.sightQueue = []; this.sightWait = 0; this.sightNames = []; }
  private tellSights() { if (this.sightNames.length) this.hud.notice(`New in field guide: ${this.sightNames.join(", ")}`, "info"); this.sightNames = []; }
  private sightTick(dt: number) {
    this.sightWait -= dt;
    if (this.sightWait > 0 || !this.sightQueue.length || this.floorT < 4.8 || this.cardDraft.open || this.onceMoment || this.lampScare) return;
    const id = this.sightQueue.shift()!, def = BEAST_BY_ID.get(id);
    if (!def) return;
    this.sightWait = FIRST_SIGHT_GAP_S;
    this.sightNames.push(def.name); // said once the floor is behind you: a name on screen spends the scare
    const it = this.sampleEntities().find((e) => e.archetype === id);
    if (!it || prefs.data.scare === 2) return;
    // never dim the lamp on something already on top of you
    const near = !!this.pred && Math.hypot(it.pos[0] - this.pred.x, it.pos[2] - this.pred.z) < 5;
    if (!near && prefs.data.scare === 0 && !prefs.data.reducedFlicker) this.renderer.lamp.blackout(0.5, 1);
    this.audio.enemy(id, "alert", it.pos);
  }

  /** A once-ever moment (fx/onceMoment), fetched only when the server calls for it. */
  private onceMoment: import("../fx/onceMoment").OnceMoment | null = null;
  private onceCamera: THREE.PerspectiveCamera | null = null;
  private endOnce() { this.onceMoment?.dispose(); this.onceMoment = null; }
  private startOnce(id: OnceId) {
    const floor = this.floor;
    void import("../fx/onceMoment").then(({ OnceMoment }) => {
      if (this.mode !== "run" || this.floor !== floor || prefs.data.scare === 2) return;
      this.endOnce();
      this.onceMoment = new OnceMoment({
        pose: () => this.pred ?? { x: 0, z: 0 }, yaw: () => this.yaw, turn: (y) => { this.yaw = y; this.pitch = 0; },
        open: (x, z) => !!this.level && isWalkable(this.level, ...worldToCell(x, z)),
        lamp: this.renderer.lamp, audio: this.audio, say: (t) => this.hud.notice(t, "warn", undefined, true),
        scene: this.scene, me: { name: this.lobby.name, character: this.myCfg }, floor, soft: prefs.data.scare === 1 || prefs.data.reducedFlicker,
      }, id);
    });
  }
  /** What the run frame draws: the mine, or for a few seconds of one moment the lobby, through its own camera. */
  private drawRun(dt: number) {
    if (!this.onceMoment?.lobby) { this.renderer.render(this.scene, this.camera, dt); return; }
    const W = this.renderer.width, H = this.renderer.height, cam = (this.onceCamera ??= new THREE.PerspectiveCamera(36));
    cam.aspect = W / Math.max(1, H); cam.updateProjectionMatrix();
    this.hubScene.update(dt, cam, W, H);
    this.renderer.render(this.hubScene.scene, cam, dt);
  }

  private onFx(m: Extract<ServerMsg, { t: "fx" }>) {
    if (this.mode !== "run") return;
    if (m.kind === "first_scare") { this.startLampScare(m.value === 1); return; }
    if (m.kind === "once") { this.startOnce(m.text as OnceId); return; }
    if (this.feat.onFx(m)) return;
    if (m.kind.startsWith("rig_")) { this.rigs?.onFx(m.kind, m.value ?? 0); if (m.kind === "rig_drop" && m.pos) this.audio.playAt(m.pos, "thud"); return; }
    const pos = m.pos; const d = this.dist2Self(pos);
    // your own blow is felt when the tool arrives, not when the server's answer does: on a good link that is mid wind-up
    const wait = this.contactAt - performance.now();
    if ((m.kind === "hit" || m.kind === "shatter") && wait > 8 && d < 6) { window.setTimeout(() => this.onFx(m), wait); return; }
    if (m.kind === "hit" && d < 6) this.serverHitAt = performance.now();
    this.tracker.onFx(m, this.pred ? [this.pred.x, this.pred.z] : null);
    this.shell.captionFx(m, this.pred ? [this.pred.x, this.pred.z] : null);
    if (m.kind === "static_shriek") this.shell.hintFakeCrate();
    if (m.kind === "pickup" && d < 3) { this.shell.tutorial.noteLoot(); this.shell.hintFirstPickup(); const v = m.value ?? 0; soul.emit({ k: "pickup", rarity: v >= 250 ? "rare" : v >= 100 ? "uncommon" : "common" });
      // only loot carries a cash value here (tools send a count)
      if (v > 0 && m.text && LOOT_NAMES.has(m.text)) this.hud.lootPop(v, m.text); }
    if (m.kind === "hurt") soul.noteDamage();
    else if (m.kind === "foreman_roar") soul.emit({ k: "foreman_roar" });
    else if (m.kind === "mon_death") soul.emit({ k: "kill" });
    else if (m.kind === "radio" && isRadioId(m.text)) soul.emit({ k: "radio", id: m.text });
    else if (m.kind === "flash" && m.text === "clasp") { this.lastClaspAt = performance.now(); soul.emit({ k: "clasp" }); }
    else if (m.kind === "grounded") soul.emit({ k: "grounded" });
    else if (m.kind === "settling") soul.emit({ k: "settling" });
    else if (m.kind === "near_miss") { soul.emit({ k: "near_miss" }); juice.nearMissSlow(0.25); }
    else if (m.kind === "verified" && pos) { // Truth Dividend: a confirmed real threat stays marked for the squad
      const ms = m.value ?? 8000; soul.emit({ k: "verified", ms });
      this.pings.push({ id: `vf${performance.now()}`, label: "verified", pos, until: performance.now() + ms, kind: "reality" }); this.audio.playFx("flash", pos);
    }
    if (m.kind === "hurt" && m.text !== "bleed") this.shell.pad.rumble(clamp((m.value ?? 10) / 40, 0.25, 1), 180);
    if (m.kind === "den_tell" && pos && (m.value ?? 0) > 0) this.audio.joltTell(pos, clamp(1 - (m.value ?? 0) / 6000, 0, 1)); // den scratching + held breath (silent under Scares: Off)
    dispatchFx(m, this.fxEnv(), d);
  }

  private onRunEnd(m: Extract<ServerMsg, { t: "run_end" }>) {
    if (m.mode === "daily" && !m.weekly && m.dailyId) recordTodayBest(m.dailyId, m.floor);
    if (this.mode === "ended") return;
    soul.emit({ k: "run_end", cause: m.reason }); this.tracker.noteRunStats(m.stats);
    this.mode = "ended";
    const extracted = m.reason === "extract";
    track(extracted ? "run_extract" : "run_wipe", { floor: m.floor, party: this.lobbyPlayers.length || 1, carried: Math.round(m.carried), banked: Math.round(m.banked) });
    setErrorContext(0, "hub");
    if (!this.cashApplied) { this.cashApplied = true; if (!account.loggedIn) meta.recordRun({ extracted, floor: m.floor, earned: m.earned }); } // accounts: the server folds the run into the persisted career
    this.hud.show(false); this.elevator.update(null); this.leaveWarn.set(null, ""); this.pause.show(false); this.dropRoomPause(); this.lastRewards = m.rewards; clearRankToasts();
    this.input.exitPointerLock(); this.lockHint.classList.add("hidden");
    this.dust.style.opacity = "0";
    this.audio.playFx(extracted ? "banked" : "down");
    // squad stands on the hub landing behind the summary
    this.lobby.setRoom(this.roomView());
    const met = extracted ? this.sightNames.map((n) => `Field guide: ${n}`) : []; // got out: name what you met
    this.enterHubView(false); this.mode = "ended";
    this.dropStory();
    if (extracted) {
      const tag = takeTag(m.floor);
      if (this.floorFinal) { showEnding(tagsHeld()); this.audio.playLiftDescent(1); }
      else if (tag) this.hud.notice(`Lamp tag: ${tag.name}. ${tag.memory}`, "good");
    }
    this.audio.musicSting(extracted ? "extract" : "wipe"); // after the hub state reset so the sting owns the run-end moment
    const sm = this.tracker.summary(this.snap?.self.state ?? "alive", m.reason);
    if (extracted) { if (this.lobbyPlayers.length >= 3) journal.award("c_squad"); if (sm.collapsed) journal.award("c_late_exit"); }
    for (const id of m.achievements ?? []) journal.onServerMsg({ t: "achievement", id });
    for (const id of m.bestiary ?? []) journal.noteSeen(id, m.floor);
    this.shell.tutorial.stop(); this.shell.hints.clear(); this.shell.voice.clear(); this.shell.captions.clear(); this.shell.wheel.close(); this.shell.scoreboard.show(false); this.shell.spectBarHide();
    this.runEnd.show({ kind: m.reason, floor: m.floor, earned: m.earned, banked: m.banked, carried: m.carried, salvaged: m.salvaged, mode: m.mode, dailyId: m.dailyId, stash: meta.data.cash, summary: sm, stats: m.stats, marks: [...(m.achievements ?? []).map((id) => SERVER_ACHS.find((a) => a.id === id)?.name ?? id), ...met], rewards: m.rewards, score: m.score, sightings: m.sightings, selfId: this.selfId, roomCode: this.roomCode }, true);
    this.updateBlocking();
  }

  // ───────────────────────── input / pause ─────────────────────────
  private elevatorFocus = false;
  private get elevatorOpen() { return !!this.elevData?.open && performance.now() - this.elevAt < 3000 && this.mode === "run"; }

  /** A fuse spot inside the item view range with no fuse item on it has been taken (feeds the guide arrow's target choice). */
  private noteFuses(s: Snap) {
    const fz = this.level?.features?.fuses; if (!fz?.length) return;
    const lw = this.level!.w, present = new Set<number>();
    for (const it of s.items) if (it.kind === "fuse") { const [cx, cy] = worldToCell(it.pos[0], it.pos[2]); present.add(cy * lw + cx); }
    const [sx, sz] = [s.self.pos[0], s.self.pos[2]];
    for (const f of fz) {
      const i = f.cy * lw + f.cx; if (present.has(i)) { this.fuseGone.delete(i); continue; }
      const x = (f.cx + 0.5) * CELL_SIZE, z = (f.cy + 0.5) * CELL_SIZE;
      if (Math.abs(x - sx) < 36 && Math.abs(z - sz) < 36) this.fuseGone.add(i); // server shows items within 40 m
    }
  }

  /** True when nothing intentionally holds the mouse: in a run with no panel/modal/overlay/pause open. */
  private wantsLock() {
    return this.mode === "run" && !this.uiBlock && !this.inv.isOpen && !this.shell.screens.isCovered && !this.elevatorOpen && !this.tradeOpen && !this.trade.noteOpen && !this.shell.wheel.open && !this.deathCard && !this.chalkWheel.isOpen && !this.deathCard && this.net.status !== "reconnecting";
  }

  private updateBlocking() {
    const blocked = this.mode !== "run" || this.pause.visible || this.modal.isOpen || this.runEnd.visible || this.beat.active || !!this.shell?.blocking;
    this.uiBlock = blocked;
    this.input.setEnabled(!blocked);
    if (this.mode === "run" && !blocked) this.input.setOverlayVisible(true);
  }

  private onLockChange() {
    const locked = document.pointerLockElement === this.canvas;
    if (this.mode !== "run" || this.beat.active) return;
    if (!locked && !this.pause.visible && !this.modal.isOpen && !this.elevatorOpen && !this.tradeOpen && !this.trade.noteOpen && !this.inv.isOpen && !isMobileDevice && !this.lockWanted) this.showPause();
    if (locked && this.inv.isOpen) this.closeInventory(false); // clicking back into the game closes the inventory
    this.lockWanted = false;
  }

  /** The chalk wheel borrowed the mouse; take it back (the pick / K press is the gesture the browser wants). */
  private relockAfterWheel() {
    if (isMobileDevice || this.mode !== "run" || this.uiBlock || this.inv.isOpen || this.tradeOpen) return;
    this.lockWanted = true; try { this.plock.acquire(); } catch { /* needs a gesture */ }
  }
  private showPause() {
    if (this.mode !== "run" || this.beat.active) return;
    this.chalkWheel.close(); this.closeInventory(false); // a paused world must not accept inventory moves (the server also drops inv_* while frozen)
    this.pause.show(true); this.input.exitPointerLock(); this.updateBlocking();
    // opening the menu asks the server to pause the whole room (only while alive; the server also enforces the co-op limits and answers with `paused` or a notice)
    if (!this.roomPause && this.snap?.self.state === "alive") { this.pauseReq = true; this.net.pause(true); }
  }
  private resume() {
    if (this.roomPause || this.pauseReq) this.net.pause(false); // any player can resume; the server answers with a 3-2-1 countdown and then `paused` off
    this.modal.close();
    if (!this.roomPause) { this.pause.show(false); this.updateBlocking(); } // room paused: the overlay stays (countdown) until the server releases the world
    if (!isMobileDevice) { this.lockWanted = true; try { this.plock.acquire(); } catch { /* ignore */ } } // this click/key is the user gesture the browser wants for re-capturing the mouse
  }

  private invSnap(): { hotbar: InventorySlot[]; pack: InventorySlot[]; packCap: number; carried: number; sel: number } | null {
    const s = this.snap?.self;
    return s ? { hotbar: s.hotbar, pack: s.pack, packCap: s.packCap, carried: s.carried, sel: s.sel } : null;
  }
  /** I key / bag button / PACK readout. Opens the inventory (frees the mouse on desktop); the game keeps running. */
  private toggleInventory(open = !this.inv.isOpen) {
    if (this.mode !== "run") return;
    if (!open) { this.closeInventory(); return; }
    if (this.inv.isOpen || this.uiBlock || this.tradeOpen || this.trade.noteOpen || this.snap?.self.state !== "alive") return; // never stacked on the trader (its sell lines are slot indices)
    this.inv.open(this.invSnap());
    this.audio.world("pack_open");
    if (!isMobileDevice) { this.lockWanted = true; this.input.exitPointerLock(); this.shell.focusSoon(); }
  }
  private closeInventory(relock = true) {
    if (!this.inv.isOpen) return;
    this.inv.close();
    this.audio.world("pack_close");
    if (relock && !isMobileDevice && this.mode === "run" && !this.uiBlock) { this.lockWanted = true; try { this.plock.acquire(); } catch { /* needs a gesture */ } }
  }
  /** Z / Shift+Z while the inventory is open: drop the SELECTED slot (one unit of a stack; Shift = the whole stack). */
  private dropSelected(whole: boolean) {
    const sel = this.inv.selected, s = this.snap?.self;
    if (!sel || !s) { this.hud.notice("Select an item first", "warn"); return; }
    const sl = sel.z === "hotbar" ? s.hotbar[sel.i] : s.pack[sel.i];
    if (!sl?.itemId) return;
    this.net.drop(sel.i, sel.z, !whole && stackMax(sl.itemId) > 1 && sl.count > 1 ? 1 : undefined);
  }

  private onKey(e: KeyboardEvent) {
    if (this.mode === "run" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? "")) {
      if (e.code === "KeyI" && !this.pause.visible && !this.modal.isOpen && !this.runEnd.visible && !this.shell?.blocking) { this.toggleInventory(); e.preventDefault(); return; }
      if (this.inv.isOpen && e.code === "Escape") { this.closeInventory(); e.preventDefault(); e.stopPropagation(); return; }
      if (this.inv.isOpen && (e.code === "KeyZ" || e.code === "Delete" || e.code === "Backspace")) { this.dropSelected(e.shiftKey); e.preventDefault(); return; }
    }
    if (e.code === "KeyM" && !e.repeat && !e.ctrlKey && !e.metaKey && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? "")) {
      const st = meta.data.settings; st.muted = !st.muted; meta.save(); this.applySettings(st);
      if (this.mode === "run") this.hud.notice(st.muted ? "Audio muted (M)" : "Audio on", "good");
    }
    if (e.code === "KeyT" && !e.repeat && !e.ctrlKey && !e.metaKey && this.mode === "run" && !this.uiBlock && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? "")) this.objective.holding = true;
    if (this.mode === "run") {
      if (e.code === "KeyP" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !this.modal.isOpen && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement | null)?.tagName ?? "")) { if (this.pause.visible) this.resume(); else if (!this.shell.blocking) this.showPause(); return; }
      // E closes panels too: the browser's native Esc (pointer-lock exit / fullscreen exit) is not always ours to use.
      if (e.code === "KeyE" && !e.repeat && !this.pause.visible && !this.modal.isOpen) {
        if (this.inv.isOpen) { this.closeInventory(); return; }
        if (this.trade.noteOpen) { this.trade.hideNote(); return; }
        if (this.trade.isOpen && !this.uiBlock) { this.net.trade("close"); return; }
      }
      if (e.code === "Escape" && this.trade.noteOpen && !this.pause.visible && !this.modal.isOpen) { this.trade.hideNote(); return; }
      if (e.code === "Escape" && this.pause.visible && !this.modal.isOpen) { this.resume(); return; }
      if (this.trade.isOpen && !this.uiBlock && !e.repeat) {
        if (e.code === "Escape") { this.net.trade("close"); return; }
        if (this.trade.key1to9(e.code)) return;
      }
      // Esc with keyboard.lock active (fullscreen) is delivered as a key and does NOT release the mouse, so it must open the pause menu itself;
      // without the lock the browser eats Esc and onLockChange opens it. Never while any panel owns Esc (handled above) or while the world is blocked.
      if (e.code === "Escape" && !e.repeat && this.chalkWheel.isOpen) { this.chalkWheel.close(); return; }
      if (e.code === "KeyK" && !e.repeat && !this.uiBlock && !this.inv.isOpen && !this.tradeOpen && !this.elevatorOpen) {
        this.chalkWheel.toggle();
        if (this.chalkWheel.isOpen && !isMobileDevice && document.pointerLockElement) { this.lockWanted = true; this.input.exitPointerLock(); } // freeing the mouse for the wheel must not read as "player left": no pause menu
        return;
      }
      if (e.code === "Escape" && !e.repeat && !this.uiBlock && !this.inv.isOpen && !this.tradeOpen && !this.trade.noteOpen && !this.elevatorOpen && !this.shell.wheel.open && document.pointerLockElement === this.canvas) { this.showPause(); return; }
      if (this.elevatorOpen && !e.repeat && !this.uiBlock) {
        if (e.code === "KeyB") this.net.send({ t: "elevator", choice: "bank" });
        else if (e.code === "KeyN") this.net.send({ t: "elevator", choice: "push" });
        else if (e.code === "KeyX") this.net.send({ t: "elevator", choice: "extract" });
      }
    }
  }

  // ───────────────────────── frame ─────────────────────────
  private resize() {
    this.renderer.resize(window.innerWidth, window.innerHeight);
    this.camera.aspect = this.renderer.width / this.renderer.height;
    this.camera.updateProjectionMatrix();
    this.view3d.setAspect(this.renderer.width / Math.max(1, this.renderer.height)); // portrait rule: hands stay in frame at 390x844 / 844x390
  }

  private frame(now: number) {
    requestAnimationFrame((t) => this.frame(t));
    const elapsed = Math.max(0.0001, (now - this.lastFrame) / 1000); this.lastFrame = now;
    const realDt = Math.min(0.1, elapsed); // animation step: capped so a hitch never teleports visuals
    this.fps += (1 / realDt - this.fps) * 0.05; this.frameCount++;
    const frozen = !!this.roomPause && this.mode === "run"; // room pause: the world stands still on the last snapshot (no animation, interpolation or timers advance)
    const dt = frozen ? 0.0001 : realDt; this.tAbs += dt;
    if (frozen) this.pause.tick();
    try {
      if (this.mode === "run" && this.pred && this.level && this.fm) { this.chalkVisuals?.setLastLamp(isLastLampActive()); this.runFrame(dt, frozen ? dt : Math.min(MAX_MOVE_CATCHUP, elapsed)); }
      else this.hubFrame(dt);
    } catch (err) { console.error("frame error", err); }
  }

  private placeChalk(kind: ChalkKind) {
    if (this.mode !== "run" || !this.level || !this.pred) return;
    const px = this.pred.x, pz = this.pred.z;
    const dir = this.forward();
    const len = Math.hypot(dir[0], dir[2]);
    if (len < 0.01) return;
    const fx = dir[0] / len, fz = dir[2] / len;
    // Step along aim ray up to 4.2m (server enforces <= 4.5m reach)
    let hitX = 0, hitZ = 0, found = false, face = 0;
    let prevCx = Math.floor(px / CELL_SIZE), prevCy = Math.floor(pz / CELL_SIZE);
    for (let d = 0.25; d <= 4.2; d += 0.2) {
      const wx = px + fx * d, wz = pz + fz * d;
      const cx = Math.floor(wx / CELL_SIZE), cy = Math.floor(wz / CELL_SIZE);
      if (cx < 0 || cy < 0 || cx >= this.level.w || cy >= this.level.h || this.level.cells[cy * this.level.w + cx] === 0) {
        hitX = px + fx * Math.max(0.2, d - 0.15);
        hitZ = pz + fz * Math.max(0.2, d - 0.15);
        const dx = prevCx - cx, dz = prevCy - cy;
        if (Math.abs(dz) >= Math.abs(dx)) face = dz >= 0 ? 0 : 1;
        else face = dx >= 0 ? 2 : 3;
        found = true;
        break;
      }
      prevCx = cx; prevCy = cy;
    }
    if (!found) { this.hud.notice("Aim closer to a wall to mark it", "info"); return; }
    this.net.send({ t: "chalk_mark", kind, x: hitX, z: hitZ, face });
    this.chalkCounts[kind] = (this.chalkCounts[kind] ?? 0) + 1;
    noteChalkPlaced(kind);
  }

  private hubFrame(dt: number) {
    this.shell.frame(dt, { self: null, state: "alive", rtt: this.net.rtt, status: this.net.status, stale: 0, tracker: this.tracker, floor: this.floor, mode: this.mode });
    if (this.shell.title.visible) { this.audio.update(dt); return; } // the title paints its own backdrop: let the 3D hub sleep
    const W = this.renderer.width, H = this.renderer.height;
    this.renderer.setDetailBoost(this.hubScene.inCreator ? 2 : 1);
    this.hubScene.update(dt, this.camera, W, H);
    this.audio.setListener([0, 1.4, 4], 0); this.audio.update(dt);
    this.renderer.render(this.hubScene.scene, this.camera, dt);
    if (this.frameCount % 2 === 0) this.lobby.updatePlates((i, n) => this.hubScene.project(i, n, this.camera, W, H));
  }

  private forward(): Vec3 {
    const cp = Math.cos(this.pitch);
    return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
  }

  private send(m: ClientMsg) { this.net.send(m); }

  /** Enemies on this client's screen, private ones included (see aim.ts). */
  private aimEnemies() {
    return this.sampleEntities().filter((e) => e.hp === undefined || e.hp > 0).map((e) => ({ x: e.pos[0], z: e.pos[2] }));
  }

  private assisted(s: InputState, dt: number, alive: boolean): number {
    if (!alive || !s.analogAim || !prefs.data.aimAssist || !this.pred || !this.level) return s.yawDelta;
    const { x, z } = this.pred, level = this.level;
    const hit = pickAimed(this.yaw, x, z, this.aimEnemies(), ASSIST_CONE, ASSIST_RANGE, (t) => hasLineOfSight(level, x, z, t.x, t.z));
    return hit ? assistYaw(hit.off, s.yawDelta, s.primary, s.primaryHeld, dt) : s.yawDelta;
  }

  private sendPing(slot: number) {
    let targetId: string | undefined;
    if (this.pred && this.level) {
      const { x, z } = this.pred, level = this.level;
      const seen = (t: { x: number; z: number }) => hasLineOfSight(level, x, z, t.x, t.z);
      // an enemy wins over loot, loot over a barricade: warn before you shop
      const found: Array<[PingKind, { x: number; z: number }[], number]> = [
        ["danger", this.aimEnemies(), 0.2],
        ["loot", (this.snap?.items ?? []).map((i) => ({ x: i.pos[0], z: i.pos[2] })), 0.2],
        ["door", [...this.barricades].map((k) => ({ x: (k % level.w + 0.5) * CELL_SIZE, z: (Math.floor(k / level.w) + 0.5) * CELL_SIZE })), 0.3],
      ];
      for (const [kind, list, cone] of found) {
        // a barricade is itself solid, so test line of sight to just in front of it
        const hit = pickAimed(this.yaw, x, z, list, cone, 30, kind === "door" ? (t) => seen({ x: t.x + (x - t.x) * 0.4, z: t.z + (z - t.z) * 0.4 }) : seen);
        if (hit) { targetId = encodePingHint(kind, hit.dist); break; }
      }
    }
    this.send({ t: "action", kind: "ping", slot, dir: this.forward(), targetId });
  }

  private runFrame(rawDt: number, moveDt: number) {
    const dt = rawDt * juice.timeScale(); // hitstop: visuals only; network accumulator uses rawDt
    const pred = this.pred!, level = this.level!, fm = this.fm!;
    const snap = this.snap;
    const self = snap?.self ?? null;
    const state = self?.state ?? "alive";
    const alive = state === "alive";
    const s = this.input.poll();
    this.lastInput = s;
    const allow = !this.uiBlock && !this.shell.screens.isCovered;
    if (allow && !this.shell.wheel.open) {
      this.yaw += this.assisted(s, dt, alive);
      this.pitch = clamp(this.pitch + s.pitchDelta, -1.5, 1.5);
      if (this.shell.tutorial.active) this.shell.tutorial.noteTurn(s.yawDelta);
    }
    const connected = this.net.status === "open";

    // ── fixed-step prediction + input packets (20 Hz) ──
    let move: [number, number] = allow && alive && !this.snap?.self?.pinned ? s.move : [0, 0]; // The Weight: pinned miners cannot walk
    let sprint = allow && alive && s.sprint && !this.exhausted && !(self && self.stamina <= 0);
    if (this.auto) {
      const a = this.stepAuto();
      if (a) {
        sprint = false; this.yaw = a.yaw; move = a.swing ? [0, 0] : [0, 1];
        if (a.swing && performance.now() >= this.cooldownUntil) { this.cooldownUntil = performance.now() + 650; this.send({ t: "action", kind: "primary", slot: 0, dir: this.forward() }); }
      }
    }
    const crouch = allow ? s.crouch : false;
    if (connected) {
      this.acc += moveDt; // wall time, not the capped animation step: below 10 fps the player still walks at full speed
      let n = 0;
      while (this.acc >= STEP && n++ < 5) {
        this.acc -= STEP;
        this.prevSim = [pred.x, pred.z];
        const pkt = pred.apply({ move, yaw: this.yaw, pitch: this.pitch, headlamp: s.headlamp && !this.lampOut, crouch, sprint, lampLow: s.lampLow }, STEP);
        this.send({ ...pkt, seen: this.clock.seenTick(this.gameClock()) });
      }
      if (this.acc > STEP) this.acc = 0;
    }
    const [ex, ez] = pred.renderPos(rawDt);
    const k = clamp(this.acc / STEP, 0, 1);
    const px = this.prevSim[0] + (pred.x - this.prevSim[0]) * k + (ex - pred.x), pz = this.prevSim[1] + (pred.z - this.prevSim[1]) * k + (ez - pred.z);
    this.speed = Math.hypot(px - this.lastRender[0], pz - this.lastRender[1]) / Math.max(dt, 1e-3); this.lastRender = [px, pz];
    if (this.speed > 12) this.speed = 0; // teleport guard

    // ── actions ──
    if (allow) this.handleActions(s, alive, self);
    if (this.shell.tutorial.active) {
      this.shell.tutorial.noteMove(this.speed * dt);
      if (s.headlampToggled) this.shell.tutorial.noteLamp();
      if (s.hotbar !== undefined) this.shell.tutorial.noteSel();
      if (s.primary) this.shell.tutorial.notePrimary();
      if (s.realityCheckPressed) this.shell.tutorial.noteReality();
    }
    if (s.primary && alive && self) { const it = self.hotbar[self.sel]?.itemId; if (it && ITEMS[it]?.category === "ranged") this.tracker.noteFire(); }

    // ── camera ──
    runFrameHooks(this.fxEnv(), rawDt);
    this.floorT += rawDt;
    for (const k of this.feat.floorState?.keys ?? []) this.guideKeys.add(k);
    if (this.objective.crumbVer !== this.crumbVer) { this.crumbVer = this.objective.crumbVer; this.crumbs.set(this.objective.crumbs); }
    this.objective.update(rawDt, this.level && this.snap ? {
      level: this.level, floorState: this.snap.hudOverride?.fakeFuses !== undefined && this.feat.floorState ? { ...this.feat.floorState, fuses: this.snap.hudOverride.fakeFuses } : this.feat.floorState, needsBreaker: this.needsBreaker, hasElevator: this.hasElevator, px, pz, yaw: this.yaw, elevOpen: this.elevatorOpen, floorTime: this.floorT, alive,
      keys: this.guideKeys, blockers: this.barricades, fuseGone: this.fuseGone, hasPickaxe: !!self && (self.hotbar.some((sl) => sl.itemId === "pickaxe") || self.pack.some((p) => p.itemId === "pickaxe")),
      panelOpen: this.tradeOpen || this.modal.isOpen || this.hud.packOpen, newPlayer: this.floor === 1 && meta.runStats().runs < 3,
    } : null);
    if (self && alive && this.frameCount % 15 === 0) {
      let near = 99; for (const e of this.sampleEntities()) if (e.scope !== "private" || true) near = Math.min(near, Math.hypot(e.pos[0] - px, e.pos[2] - pz));
      this.shell.onboardTick({ stamina: self.stamina, lucidity: self.lucidity, nearestEnemy: near });
    }
    this.updateCamera(dt, px, pz, state, crouch, s);
    if (this.beat.active) this.beatCamera(dt);

    // ── lucidity / status driven rendering ──
    const luc = self?.lucidity ?? 100;
    this.renderer.setLucidity(luc); this.audio.setLucidity(luc);
    this.renderer.setBreathing(snap?.hudOverride?.breathingWallIntensity ?? 0);
    const blurring = (self?.blurMs ?? 0) > 0;
    this.renderer.setBlur(blurring ? 1 : 0); document.body.classList.toggle("room-paused", !!this.roomPause); this.audio.setMuffle(blurring || this.roomPause ? 1 : 0); // a paused room low-passes the music and ambience
    this.lampOut = self?.lampOut === 1;
    showBeam(self?.exposure ?? 0, !!self?.pinned, prefs.data.reducedFlicker || prefs.data.scare > 0);
    this.renderer.lamp.setOn(this.beat.active || (s.headlamp && state !== "dead" && !this.lampOut));
    this.renderer.lamp.setLow(s.lampLow);
    this.renderer.lamp.eaten = self?.lampDim ?? 0;
    this.renderer.lamp.setCold(luc < 25 ? (25 - luc) / 25 * 0.8 : 0);
    this.flickerT -= dt;
    if (this.flickerT <= 0) { this.flickerT = 3 + Math.random() * 7; if (luc < 35 || (snap?.collapse ?? 1) <= 0.0) this.renderer.lamp.flicker(0.25 + Math.random() * 0.4); }
    // collapse: tremor, dust fog, falling grit
    const collapse = snap?.collapse ?? 1;
    const tremor = collapse < 0.3 ? clamp((0.3 - collapse) / 0.3, 0, 1) : 0;
    const roar = this.roarT > 0 ? 1 : 0;
    this.roarT = Math.max(0, this.roarT - dt);
    this.audio.setTremor(clamp(tremor + roar * 0.4, 0, 1));
    { // adaptive score: shared-enemy pressure, foreman chase, collapse, elevator, downed
      this.enemyAudio.onFirstHeard ??= (p) => this.shell.captionFx({ t: "fx", kind: "cue", pos: [p[0], p[1], p[2]] }, this.pred ? [this.pred.x, this.pred.z] : null);
      const pr = this.enemyAudio.update(dt, snap?.entities ? this.sampleEntities() : [], px, pz, this.audio);
      // area flags are raw here: the music engine debounces them (boss/chase on at once, off after 5 s / 2 s; safe/dark on 0.5 s, off 4 s) and gates safe/dark by elevator + downed
      const st = self?.status, fs = this.feat.floorState;
      const flooded = this.themeId === "flooded_shaft" || !!st?.includes("flooded");
      const powerless = !!st?.includes("blackout") || (!!fs && fs.breaker && !fs.powered);
      const nearSpawn = this.floorT < 30 && Math.hypot(px - this.spawnXZ[0], pz - this.spawnXZ[1]) < 6;
      const safe = alive && !pr.chase && !pr.boss && (this.tradeOpen || (nearSpawn && pr.threat < 0.2));
      this.audio.setMusicState({
        lucidity: luc, collapse: clamp((0.5 - collapse) / 0.5, 0, 1), threat: pr.threat, chase: pr.chase || roar > 0, inElevator: this.elevatorOpen, down: state === "down",
        boss: pr.boss, boss2: pr.boss2, foreman: pr.foreman, safe, flooded, powerless,
      });
    }
    this.dust.style.opacity = String(clamp(tremor * 0.55 + roar * 0.25, 0, 0.7));
    this.dustT -= dt;
    if (tremor > 0.15 && this.dustT <= 0) {
      this.dustT = 0.25 - tremor * 0.15;
      const a = Math.random() * 6.28, r = 1 + Math.random() * 3;
      this.entities.dissolve([px + Math.cos(a) * r, 1.4, pz + Math.sin(a) * r], "graphite", 3);
    }

    // ── viewmodel / hotbar ──
    const asp = this.renderer.width / Math.max(1, this.renderer.height);
    if (asp !== this.vmAspect) { this.vmAspect = asp; this.view3d.setAspect(asp); } // the renderer can resize itself between window events
    this.hud.setTarget(alive ? this.aimedTarget(px, pz) : null);
    this.hud.setBoss(alive ? this.bossInFight(px, pz) : null);
    if (alive && this.scrawls.length) this.readChalk(px, pz);
    const selIdx = performance.now() < this.selUntil ? this.selLocal : (self?.sel ?? 0);
    const held = self?.hotbar[selIdx]?.itemId || null;
    if (held !== this.viewItem) { this.viewItem = held ?? ""; if (this.chargeTimer && held !== "sledgehammer") this.dropCharge(); this.view3d.setItem(held); this.heldFeel = held ?? ""; if (held) this.audio.weapon(held, "equip"); }
    this.view3d.update(dt, { speed: this.speed, sprint: s.sprint && this.speed > 1, crouch, yawDelta: s.yawDelta, pitchDelta: s.pitchDelta, lampOn: s.headlamp, down: state === "down" });
    if (this.input.isMobile && self) this.input.setHotbar(self.hotbar.map((sl) => ({ itemId: sl.itemId || undefined, count: sl.count })), selIdx);
    if (s.headlampToggled) this.audio.headlampClick(s.headlamp);
    this.entities.setWatchActive(performance.now() < this.watchUntil);
    if ((self?.edge === "edge") !== this.edged && this.mode === "run") this.showEdge(self?.edge === "edge");
    this.eventSite?.update(dt);
    this.story?.update(px, pz, this.yaw, !this.quiet && !this.talking && state === "alive" && this.speed < 2.5 && !this.tradeOpen && !this.modal.isOpen && !this.pause.visible);
    this.entities.setSight(this.renderer.lamp.sightScale, highVisOn());

    // ── world: remote players, entities, items ──
    this.updateRemote(dt, px, pz);
    if (this.lampScare) { if (this.beat.active || state !== "alive" || this.cardDraft.open) this.lampScare = null; else if (!this.roomPause) { this.lampScare.update(dt); if (this.lampScare.done) this.lampScare = null; } }
    if (!this.roomPause && !this.beat.active && state === "alive") this.sightTick(dt);
    if (this.onceMoment) { if (this.beat.active || state !== "alive" || this.cardDraft.open) this.endOnce(); else if (!this.roomPause) { this.onceMoment.update(dt); if (this.onceMoment.done) this.onceMoment = null; } }
    const ents = this.beat.active ? this.beatEntities() : this.lampScare ? this.lampScare.entities(this.sampleEntities()) : this.sampleEntities();
    this.entities.holdOff = !this.beatScene;
    this.entities.sync(ents, this.vanillaItems(snap?.items), dt);
    this.feat.sync(snap?.items ?? [], dt, this.camera.position); this.feat.update(self);
    if (this.selfAvatar) {
      this.selfAvatar.setHeld(held);
      this.selfAvatar.update(dt, { pos: [px, 0, pz], yaw: this.yaw, pitch: this.pitch, headlamp: s.headlamp, crouch, state, hold: !!held });
    }
    this.mirrors.update();
    fm.update(dt, this.tAbs, this.camera.position);
    this.twoRooms?.update(dt);

    // ── audio ──
    const quiet = (this.myCfg.trait === "quiet_step" ? 0.65 : 1) * (s.sprint ? 1 - 0.18 * (meta.data.upgrades.boots ?? 0) : 1);
    this.audio.setListener(this.camera.position, this.camera.rotation.y); this.audio.update(dt); this.audioSpace(this.camera.position.x, this.camera.position.z);
    if (alive && allow) this.audio.moveUpdate(dt, this.speed, crouch, s.sprint && this.speed > 1, quiet);

    this.renderer.setDetailBoost(1);
    this.drawRun(dt);

    // ── HUD (after render so projection matrices are current) ──
    this.updateHud(dt, s, self, snap, selIdx, state, level);
    const panelOpen = this.mode === "run" && (this.tradeOpen || this.trade.noteOpen || this.elevatorOpen);
    document.body.classList.toggle("panel-open", panelOpen);
    this.updateElevatorPanel();
    if (self) this.trade.setWallet(self.banked, self.carried);
    this.leaveWarn.tick();
    this.pings = this.pings.filter((p) => p.until > performance.now());
    if (this.inv.isOpen) {
      if (this.uiBlock || this.tradeOpen || state !== "alive" || !self) this.closeInventory(false); // a trader panel opening takes over the screen
      else { const is = this.invSnap(); if (is) this.inv.update(is); }
    }
    this.plock.tick(); // re-acquires the lock the moment no panel wants the mouse, and shows the hint if the browser refused
    if (this.net.status === "reconnecting" && this.reconnectAt && performance.now() - this.reconnectAt > 1200 && !this.shell.reconnect.visible) { this.shell.reconnect.show(); this.input.exitPointerLock(); this.updateBlocking(); }
    if (state === "dead" && !this.deathCard && !this.beat.active && !this.runEnd.visible && self) this.startDeathBeat();
    if (this.voice?.active) this.voice.pollLevel(performance.now(), (level) => { if (state === "alive") this.net.send({ t: "voice_level", level }); });
    if (this.voice?.active && self) this.voice.update({ x: px, z: pz, yaw: this.yaw, lucidity: self.lucidity }, this.interpP.sample().map((p) => ({ id: p.id, x: p.pos[0], z: p.pos[2] })));
    this.shell.frame(dt, { self, state, rtt: this.net.rtt, status: this.net.status, stale: this.roomPause ? 0 : this.net.snapAge(), tracker: this.tracker, floor: this.floor, spectatorName: this.spectateName, mode: this.mode });
  }

  private handleActions(s: InputState, alive: boolean, self: Snap["self"] | null) {
    const nowMs = performance.now();
    if (s.hotbar !== undefined && alive) {
      this.selLocal = s.hotbar; this.selUntil = nowMs + 600;
      this.send({ t: "hotbar", slot: s.hotbar });
    }
    const sel = nowMs < this.selUntil ? this.selLocal : (self?.sel ?? 0);
    const stack: InventorySlot | undefined = self?.hotbar[sel];
    const item = stack?.itemId || "";
    const dir = this.forward();
    const ready = nowMs >= this.cooldownUntil;
    if (!alive) {
      const down = self?.state === "down";
      if (s.interact) { if (down) this.shell.watchingWhileDown = !this.shell.watchingWhileDown; else this.spectateIdx++; }
      const lr = Math.sign(Math.round(s.move[0]));
      if (lr !== 0 && lr !== this.specLatch) this.spectateIdx += lr;
      this.specLatch = lr;
      return;
    }
    // holding attack keeps swinging (and keeps the nail gun firing), so a fight on a phone is not a tapping contest. Scarce rounds and
    // consumables still take one press each. The extra beat keeps a repeat from reaching the server before its own cooldown is over.
    const repeat = !s.primary && s.primaryHeld && item !== "" && repeatsWhileHeld(item, stack?.count ?? 0) && nowMs >= this.cooldownUntil + 70;
    const tapKey = `${sel}:${item}`, category = ITEMS[item]?.category;
    if (s.primary && !ready && this.cooldownUntil - nowMs <= 220 && (category === "melee" || category === "ranged")) this.earlyTap = { key: tapKey, until: this.cooldownUntil + 120 };
    const early = !!this.earlyTap && this.earlyTap.key === tapKey && ready && nowMs < this.earlyTap.until;
    if (early || (s.primary && ready)) this.earlyTap = null;
    if ((s.primary || repeat || early) && item && ready) {
      const def = ITEMS[item];
      const ranged = def?.category === "ranged";
      const key = `${sel}:${item}`, seen = stack?.count ?? 0;
      const left = this.shots.key === key && nowMs < this.shots.until ? Math.min(seen, this.shots.left) : seen;
      if (ranged && left <= 0) { this.audio.weapon(item, "empty"); this.view3d.trigger("dry"); this.cooldownUntil = nowMs + 300; }
      else {
        this.cooldownUntil = nowMs + useCooldownMs(item, stack?.cd);
        if (ranged) this.shots = { key, left: left - 1, until: nowMs + 1500 };
        this.send({ t: "action", kind: "primary", slot: sel, dir }); this.lastActionAt = nowMs;
        const late = LATE_HITS[item];
        if (late) this.lateHits = [...this.lateHits.filter(([, to]) => to > nowMs), [nowMs + late[0], nowMs + late[1]]];
        if (def?.category === "melee") { this.view3d.trigger("swing"); this.audio.weapon(item, "swing"); this.landAt(contactMs(item) ?? 0); this.guessContact(item); }
        else if (ranged) {
          const f = FEEL[item];
          this.view3d.trigger("fire"); this.audio.weapon(item, "fire");
          if (f?.flash) juice.flash(this.fxEnv(), f.flash, "#ffd890");
          this.shake = Math.max(this.shake, f?.shake ?? 0);
          if (!prefs.data.reducedShake) this.punch += (f?.punch ?? 0) * Math.min(1, prefs.data.fxIntensity);
          if ((stack?.count ?? 0) <= 1) haptic("last_round");
          if (item === "nail_gun" && this.nailHeat.shot(nowMs)) this.nailJam();
        }
        else { this.view3d.trigger("use"); this.audio.weapon(item, "use"); }
      }
    } else if (s.secondary && item && ready) {
      const k = stack?.cd ?? 1;
      this.cooldownUntil = nowMs + (item === "pickaxe" ? Math.round(1100 * k) + 25 : item === "sledgehammer" ? Math.round((SLEDGE_CHARGE.windupMs + SLEDGE_CHARGE.recoverMs) * k) + 25 : useCooldownMs(item, stack?.cd));
      if (item === "sledgehammer") {
        const ms = Math.round(SLEDGE_CHARGE.windupMs * k);
        this.send({ t: "action", kind: "secondary", slot: sel, dir });
        this.lateHits = [...this.lateHits.filter(([, to]) => to > nowMs), [nowMs + ms - 100, nowMs + ms + 600]];
        this.view3d.trigger("charge", ms / 1000); this.audio.weapon(item, "charge"); this.hud.charge(ms);
        clearTimeout(this.chargeTimer);
        this.armCharge(item, ms);
      } else if (item === "pickaxe") {
        this.send({ t: "action", kind: "secondary", slot: sel, dir }); this.lastActionAt = nowMs + 400;
        this.view3d.trigger("charge"); this.audio.weapon(item, "charge");
        this.landAt(520);
        setTimeout(() => { this.view3d.release(); this.audio.weapon(item, "swing"); }, 380);
      } else if (item === "pocket_watch") {
        this.send({ t: "action", kind: "secondary", slot: sel, dir }); this.view3d.trigger("check"); this.watchUntil = nowMs + 2200; this.audio.weapon(item, "use");
      } else { this.send({ t: "action", kind: "use", slot: sel, dir }); this.view3d.trigger("use"); this.audio.weapon(item, "use"); }
    }
    if (s.realityCheckPressed) {
      this.send({ t: "action", kind: "reality_check", slot: sel, dir });
      this.view3d.trigger("check"); this.audio.playFx("flash");
      if (item === "pocket_watch") this.watchUntil = nowMs + 2200;
    }
    if (s.drop && !this.inv.isOpen) this.requestDrop(s.drop, sel, self); // with the inventory open Z drops the selected slot instead (onKey)
    if (s.interact) {
      if (this.elevatorOpen && this.shell.pad.lastDevice === "gamepad" && (!self?.prompt || self.prompt === "Use the Freight Elevator panel")) {
        this.elevatorFocus = true;
        this.shell.pad.consumeMenuHeld();
        this.shell.nav.focusFirst();
      } else {
        this.send({ t: "action", kind: "interact", slot: sel, dir });
        if (/^(Take|Pick up|Recover) /.test(self?.prompt ?? "")) this.view3d.trigger("use"); // the hand reaches at once; the item goes when the server says
      }
    }
    if (s.ping) this.sendPing(sel);
    if (s.radio && this.lobbyPlayers.length <= 1 && performance.now() >= this.radioReadyAt) {
      this.send({ t: "action", kind: "radio", slot: sel, dir });
      this.radioReadyAt = performance.now() + 500; // the server's answer sets the real wait
    }
  }
  private radioReadyAt = 0;

  /** The solo radio speaks: squelch first (with or without the click), then the line. */
  private onRadio(m: Extract<ServerMsg, { t: "companion" }>) {
    if (this.mode !== "run") return;
    if (m.cooldownMs > 0) { this.radioReadyAt = performance.now() + m.cooldownMs; this.input.radioCooldown(m.cooldownMs); }
    else this.shell.hintRadio();
    this.audio.radioSquelch(m.click);
    window.setTimeout(() => { if (this.mode === "run") this.shell.voice.radio(m.text, m.click, 4200); }, 450);
  }

  private contactAt = 0;
  /** A swing started now reaches its target in `ms`: hold the hit, and the monster's reaction to it, until then. */
  private landAt(ms: number) { this.contactAt = performance.now() + ms; this.entities.hitsLandAt = this.contactAt; }

  /** At the moment the tool lands, sound the blow if it plainly connects here and the server has not answered yet. */
  private guessContact(item: string) {
    const ms = contactMs(item), tapped = performance.now();
    if (ms === null) return;
    setTimeout(() => {
      const level = this.level, pred = this.pred;
      if (!level || !pred || this.mode !== "run" || this.roomPause || this.serverHitAt >= tapped || this.snap?.self?.state !== "alive") return;
      const foes = this.sampleEntities().filter((e) => e.hp !== undefined && e.hp > 0).map((e) => ({ x: e.pos[0], z: e.pos[2] }));
      const hit = swingTarget(item, pred.x, pred.z, this.yaw, foes, (x, z) => hasLineOfSight(level, pred.x, pred.z, x, z));
      if (!hit) return;
      this.guessed.add(hit, performance.now());
      this.audio.playFx("hit", hit, "flesh", item); this.entities.impact(hit, "flesh", 12);
      this.shake = Math.max(this.shake, 0.12);
    }, ms);
  }

  /** Drop request from the keybind (held item; Shift = newest pack item) or a mobile control. The server validates everything. */
  private requestDrop(req: { from: "hotbar" | "pack"; slot?: number }, sel: number, self: Snap["self"] | null) {
    if (!self) return;
    let from = req.from, slot = req.slot ?? sel;
    if (from === "hotbar" && !self.hotbar[slot]?.itemId) {
      if (req.slot === undefined && self.pack.length > 0) from = "pack"; // empty hands: toss the newest pack item instead
      else { this.hud.notice("Nothing to drop", "warn"); return; }
    }
    if (from === "pack") { slot = self.pack.length - 1; if (slot < 0) { this.hud.notice("Nothing to drop", "warn"); return; } }
    this.net.drop(slot, from);
    this.view3d.trigger("use");
  }

  /** The viewmodel reports the moments in a reload that make a noise. */
  private wireViewmodel() { this.view3d.onCue = () => { if (this.heldFeel) this.audio.weapon(this.heldFeel, "cycle"); }; }

  private updateCamera(dt: number, px: number, pz: number, state: "alive" | "down" | "dead", crouch: boolean, s: InputState) {
    const cam = this.camera;
    let tx = px, tz = pz, yaw = this.yaw, pitch = this.pitch, targetEye = crouch ? EYE_HEIGHT_CROUCH : EYE_HEIGHT, roll = 0;
    this.spectateName = undefined; this.spectateId = undefined;
    if (state === "down" && !this.shell.watchingWhileDown) { targetEye = 0.45; roll = 0.45; pitch = clamp(pitch, -0.6, 0.5); }
    else if (state === "dead" || state === "down") {
      const others = this.interpP.sample().filter((p) => this.snapIds.has(p.id));
      const alive = others.filter((p) => p.state === "alive");
      const pool = alive.length ? alive : others;
      if (pool.length) {
        const t = pool[((this.spectateIdx % pool.length) + pool.length) % pool.length]!;
        tx = t.pos[0]; tz = t.pos[2]; yaw = t.yaw; pitch = t.pitch ?? 0; targetEye = t.crouch ? EYE_HEIGHT_CROUCH : EYE_HEIGHT;
        this.spectateName = this.lobbyPlayers.find((p) => p.id === t.id)?.name;
        if (t.state === "alive") this.spectateId = t.id;
      }
    }
    this.eyeY += (targetEye - this.eyeY) * Math.min(1, dt * 10);
    this.shake = Math.max(0, this.shake - dt * 1.3); // trauma 0..1
    const collapse = this.snap?.collapse ?? 1;
    const tremor = collapse < 0.3 ? clamp((0.3 - collapse) / 0.3, 0, 1) : 0;
    const fi = prefs.data.fxIntensity * (prefs.data.reducedShake ? 0.15 : 1);
    const tr = clamp(this.shake + tremor * 0.2 + (this.roarT > 0 ? 0.25 : 0), 0, 1);
    const amp = tr * tr * 0.09 * fi; // trauma squared: small hits are subtle, big ones violent
    this.shakeT += dt * 26;
    const n1 = Math.sin(this.shakeT * 1.7) + Math.sin(this.shakeT * 2.9 + 1.3) * 0.6, n2 = Math.sin(this.shakeT * 2.3 + 4) + Math.sin(this.shakeT * 3.7) * 0.6, n3 = Math.sin(this.shakeT * 1.9 + 2) + Math.sin(this.shakeT * 3.1 + 5) * 0.6;
    const sx = n1 * amp * 0.5, sy = n2 * amp * 0.5;
    // gentle walking bob (Settings > Graphics > View bob); the held item has its own sway
    this.bobPhase += dt * this.speed * 1.9;
    const spd = Math.min(1, this.speed / 3.2);
    const bob = state === "alive" ? Math.sin(this.bobPhase) * 0.022 * prefs.data.viewBob * spd : 0;
    const dip = state === "alive" ? -Math.abs(Math.sin(this.bobPhase * 0.5)) * 0.02 * prefs.data.viewBob * spd * (this.speed > 3.6 ? 1.4 : 1) : 0; // step dip
    // strafe roll + heartbeat at low HP
    const strafe = state === "alive" && !this.shell.watchingWhileDown ? (this.input.isMobile ? 0 : -(s.move[0] ?? 0)) * 0.012 * prefs.data.viewBob * fi : 0;
    this.rollSm += (strafe - this.rollSm) * Math.min(1, dt * 8);
    const hpF = this.snap?.self && this.snap.self.maxHp > 0 ? this.snap.self.hp / this.snap.self.maxHp : 1;
    this.heartT += dt * (1.2 + (0.3 - Math.min(0.3, hpF)) * 6);
    const beat = state === "alive" && hpF < 0.3 && fi > 0 ? Math.pow(Math.max(0, Math.sin(this.heartT * Math.PI * 2)), 8) * (0.3 - hpF) / 0.3 : 0;
    // FOV: sprint widens, hit-confirm punches
    const sprinting = state === "alive" && s.sprint && this.speed > 3.6;
    this.fovSprint += ((sprinting ? 5 * Math.min(1, prefs.data.fxIntensity) * (prefs.data.reducedShake ? 0.3 : 1) : 0) - this.fovSprint) * Math.min(1, dt * 6);
    const fov = prefs.data.fov + this.fovSprint + juice.fov() + beat * 1.2 * fi;
    if (Math.abs(cam.fov - fov) > 0.02) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.position.set(tx + sx, this.eyeY + sy + bob + dip - beat * 0.012 * fi, tz + n3 * amp * 0.5);
    this.kickRoll *= Math.exp(-dt * 8);
    this.punch *= Math.exp(-dt * 9); this.punchSm += (this.punch - this.punchSm) * Math.min(1, dt * 30); // snaps up, settles back
    cam.rotation.set(pitch + this.punchSm + sy * 0.6 - beat * 0.004 * fi, yaw + sx * 0.6, roll + n3 * amp * 0.9 + this.rollSm + this.kickRoll + this.renderer.lucidityRoll);
    cam.updateMatrixWorld();
    void s;
  }
  private voice: ProximityVoice | null = null;
  private voicePanel: HTMLDivElement | null = null;
  setVoiceChat(on: boolean) { prefs.set("voiceChat", on); }
  private voiceStarting = false;
  private voiceDenied = false;
  /** Match voice to the Settings toggle and the room: start when on and in a room, stop otherwise. A refused mic is not asked again until the toggle is flipped. */
  private rigs: RigVisuals | null = null;
  private dropRigs() { this.rigs?.dispose(); this.rigs = null; }
  /** Boss-arena winches and hanging loads: their art is only fetched on a floor that has them. */
  private loadRigs(level: Level, piece: SetPiece | null) {
    this.dropRigs();
    if (!piece) return;
    void import("../world/rigVisuals").then(({ RigVisuals }) => {
      if (this.level !== level || !this.fm) return;
      this.dropRigs();
      this.rigs = new RigVisuals(level, piece.id === "deep_foreman");
      this.fm.group.add(this.rigs.group);
    });
  }
  /** strangers' chalk on this floor, and the ones already read */
  private scrawls: Array<{ id: string; x: number; z: number; note?: string }> = [];
  private scrawlsRead = new Set<string>();
  private readChalk(x: number, z: number) {
    const k = this.scrawls.find((q) => !this.scrawlsRead.has(`${this.floor}:${q.id}`) && Math.hypot(q.x - x, q.z - z) < 4);
    if (!k || !this.level || !hasLineOfSight(this.level, x, z, k.x + (x - k.x) * 0.05, k.z + (z - k.z) * 0.05)) return;
    this.scrawlsRead.add(`${this.floor}:${k.id}`);
    this.hud.notice(`Scrawled in chalk. ${k.note}`, "info");
  }
  private voiceEcho: VoiceEcho | null = null;
  private voiceEchoLoading = false;
  /** "The mine borrows your voice": loaded the first time voice chat runs, then kept beside it. */
  private startVoiceEcho() {
    if (this.voiceEcho || this.voiceEchoLoading) return;
    this.voiceEchoLoading = true;
    void import("../audio/voiceEcho").then(({ VoiceEcho }) => {
      this.voiceEchoLoading = false;
      const v = this.voice; if (!v?.active) return;
      const echo = this.voiceEcho = new VoiceEcho(() => this.audio.ctx, () => (this.audio.ctx ? this.audio.bus : null));
      v.onEchoChange = echo.start(() => v.echoSources(), () => this.echoListener(),
        (from) => setTimeout(() => this.hud.notice(from === this.selfId ? "That was your voice." : `That sounded like ${this.lobbyPlayers.find((p) => p.id === from)?.name ?? "one of you"}.`, "info"), 2500));
    }).catch(() => { this.voiceEchoLoading = false; });
  }
  /** Where a borrowed voice may play right now: alive, below floor 1, not paused. */
  private echoListener(): EchoListener | null {
    const self = this.snap?.self;
    if (this.mode !== "run" || !self || self.state !== "alive" || this.floor < 2 || this.roomPause) return null;
    if (performance.now() - this.lastScareAt < ECHO_AFTER_SCARE_MS) return null; // a borrowed voice never treads on another scare
    const where = (id: string) => { const p = this.interpP.sample().find((q) => q.id === id); return p && { x: p.pos[0], z: p.pos[2] }; };
    return { me: { x: self.pos[0], z: self.pos[2], yaw: this.yaw }, scare: prefs.data.scare, where };
  }
  private syncVoice() {
    const v = this.voice; if (!v) return;
    v.setShareEcho(prefs.data.voiceEcho);
    if (!prefs.data.voiceChat) this.voiceDenied = false;
    const want = prefs.data.voiceChat && !!this.selfId;
    if (!want) { if (v.active) v.stop(); v.onEchoChange = () => {}; this.voiceEcho?.stop(); this.voiceEcho = null; this.voicePanel?.remove(); this.voicePanel = null; return; }
    if (v.active) this.startVoiceEcho();
    if (v.active || this.voiceStarting || this.voiceDenied) return;
    this.voiceStarting = true;
    void v.start(this.selfId, this.lobbyPlayers.map((p) => p.id)).then((ok) => {
      this.voiceStarting = false; this.voiceDenied = !ok;
      this.hud.notice(ok ? "Voice chat on. H mutes your mic." : "Microphone unavailable, voice chat is off", ok ? "good" : "warn");
      this.syncVoice(); // the toggle or the room may have changed while the mic prompt was open
      if (v.active) this.refreshVoicePanel();
    });
  }
  /** Voice prototype: one button per other player to silence just them (local only). */
  private refreshVoicePanel() {
    const v = this.voice; if (!v?.active) return;
    if (!this.voicePanel) {
      const d = document.createElement("div"); d.id = "voice-panel";
      (document.getElementById("ui") ?? document.body).appendChild(d); this.voicePanel = d;
    }
    const d = this.voicePanel; d.textContent = "";
    for (const p of this.lobbyPlayers) {
      if (p.id === this.selfId) continue;
      const b = document.createElement("button"); b.className = "btn small"; b.dataset.peer = p.id;
      const paint = () => { b.textContent = `${p.name}: ${v.isPeerMuted(p.id) ? "muted" : "voice"}`; };
      b.addEventListener("click", () => { v.setPeerMuted(p.id, !v.isPeerMuted(p.id)); paint(); });
      paint(); d.appendChild(b);
    }
  }
  private spectateName: string | undefined;
  private spectateId: string | undefined;
  private snapIds = new Set<string>();
  /** perf-clock ms a teammate was first seen down / when our hand-revive started (display estimates of the server timers) */
  private downSince = new Map<string, number>();
  private reviveSince: number | null = null;

  /**
   * The shared (real) enemy under the crosshair for the reticle bar: within 16 m, in line of sight, ray passes within ~0.7 m of it at a height it occupies.
   * Private (hallucinated) entities never qualify, the Foreman is unkillable, and entities without hp info are skipped, so the bar can never tell real from fake.
   */
  private aimedTarget(px: number, pz: number): TargetView | null {
    const lvl = this.level; if (!lvl) return null;
    const cp = Math.cos(this.pitch), dx = -Math.sin(this.yaw) * cp, dy = Math.sin(this.pitch), dz = -Math.cos(this.yaw) * cp;
    const flat = Math.hypot(dx, dz); if (flat < 1e-3) return null;
    const ex = this.eyeY;
    let best: EntityView | null = null, bt = 16;
    for (const e of this.sampleEntities()) {
      if (e.scope === "private" || e.archetype === "foreman" || !e.maxHp || e.hp === undefined || e.hp <= 0) continue;
      const rx = e.pos[0] - px, rz = e.pos[2] - pz;
      const t = (rx * dx + rz * dz) / (flat * flat); // param along the ray in units where |dir|=1 (horizontal projection)
      if (t <= 0.3 || t >= bt) continue;
      const perp = Math.abs(rx * dz - rz * dx) / flat; if (perp > 0.75) continue;
      const yAt = ex + dy * t; if (yAt < -0.2 || yAt > 2.9) continue;
      if (!hasLineOfSight(lvl, px, pz, e.pos[0], e.pos[2])) continue;
      best = e; bt = t;
    }
    if (!best) return null;
    if (best.hp! < best.maxHp!) journal.reveal(best.archetype);
    const tv = this.tgtView;
    tv.name = bestiaryDef(best.archetype)?.name ?? best.archetype; tv.frac = best.hp! / best.maxHp!; tv.elite = best.el === 2 ? 2 : best.el === 1 ? 1 : 0; tv.unknown = !journal.isRevealed(best.archetype);
    return tv;
  }

  /** A shared boss you have seen up close (or already hurt) and are still near. Never a private sight, so the bar cannot give one away. */
  private bossId = "";
  private bossInFight(px: number, pz: number): { name: string; frac: number } | null {
    const lvl = this.level; if (!lvl) return null;
    for (const e of this.sampleEntities()) {
      if (!e.boss || e.scope === "private" || e.archetype === "foreman" || !e.maxHp || e.hp === undefined || e.hp <= 0) continue;
      const d = Math.hypot(e.pos[0] - px, e.pos[2] - pz);
      if (d > 30) continue;
      if (this.bossId !== e.id && !(e.hp < e.maxHp) && !(d < 20 && hasLineOfSight(lvl, px, pz, e.pos[0], e.pos[2]))) continue;
      this.bossId = e.id;
      const def = bestiaryDef(e.archetype)?.name ?? e.archetype.replace("_", " ");
      const named = e.archetype === "static_husk" ? "The Bloated Husk" : e.archetype === "grinning_man" ? "The Grin Warden" : def; // as the director announces it
      return { name: e.nm ? e.nm : e.el === 2 ? `Apex ${def}` : named, frac: e.hp / e.maxHp };
    }
    return null;
  }

  private updateRemote(dt: number, px: number, pz: number) {
    const snap = this.snap; if (!snap) return;
    this.snapIds = new Set(snap.players.map((p) => p.id));
    const states = this.interpP.sample().filter((p) => this.snapIds.has(p.id));
    for (const p of states) {
      let a = this.avatars.get(p.id);
      if (!a) {
        const cfg = this.lobbyPlayers.find((q) => q.id === p.id)?.character ?? DEFAULT_CHARACTER;
        a = new Avatar(cfg, { beam: true });
        this.scene.add(a.group); this.mirrors.track(a.group); this.avatars.set(p.id, a);
      }
      a.setHeld(p.held ?? null);
      a.update(dt, { pos: [p.pos[0], 0, p.pos[2]], yaw: p.yaw, pitch: p.pitch ?? 0, headlamp: p.headlamp, crouch: p.crouch, state: p.state, distortion: p.distortion, hold: !!p.held });
      a.setFriendLook(Math.hypot(p.pos[0] - this.camera.position.x, p.pos[2] - this.camera.position.z), { highVis: highVisOn() });
      // teammate footsteps (positional)
      const last = this.lastFootPos.get(p.id);
      if (last && p.state === "alive") {
        const d = Math.hypot(p.pos[0] - last[0], p.pos[2] - last[2]);
        if (d < 3) {
          const acc = (this.footAcc.get(p.id) ?? 0) + d;
          const stride = p.crouch ? 1.4 : 1.9;
          if (acc >= stride) { this.footAcc.set(p.id, acc - stride); if (!p.crouch && Math.hypot(p.pos[0] - px, p.pos[2] - pz) < 22) this.audio.playAt([p.pos[0], 0.1, p.pos[2]], "footstep"); }
          else this.footAcc.set(p.id, acc);
        }
      }
      this.lastFootPos.set(p.id, [p.pos[0], p.pos[1], p.pos[2]]);
    }
    for (const [id, a] of [...this.avatars]) if (!this.snapIds.has(id)) { a.dispose(); this.avatars.delete(id); this.lastFootPos.delete(id); }
  }

  // ───────────────────────── death beat ─────────────────────────
  private startDeathBeat() {
    const self = this.snap?.self;
    this.deathCard = true;
    this.closeInventory(false); this.shell.wheel.close(); this.chalkWheel.close(); this.cardDraft.hide(); this.trade.hide(); this.tradeOpen = false; this.elevator.update(null);
    const mode = beatMode(prefs.data.scare);
    this.beat.start(mode, () => this.afterDeathBeat());
    this.input.exitPointerLock(); this.updateBlocking();
    this.hud.show(false); this.lockHint.classList.add("hidden");
    const x = this.lastRender[0], z = this.lastRender[1];
    const id = mode === "full" ? this.tracker.summary("dead").killedBy?.id : undefined;
    const seen = id ? (this.sampleEntities().find((e) => e.archetype === id) ?? this.lastByArch.get(id) ?? null) : null;
    let from: [number, number] = [x, z];
    if (seen) {
      // start where it really was if that is close and in the open; otherwise it comes out of the dark ahead
      const d = Math.hypot(seen.pos[0] - x, seen.pos[2] - z);
      const [fx, , fz] = this.forward(), flat = Math.hypot(fx, fz) || 1;
      from = d > 1.2 && d < 5 && this.wallsTo(seen.pos[0], seen.pos[2]) === 0 ? [seen.pos[0], seen.pos[2]] : [x + (fx / flat) * 2.6, z + (fz / flat) * 2.6];
    }
    this.beatScene = { x, z, eye: this.camera.position.y, killer: seen, from };
    if (self) track("player_death", { floor: this.floor, party: this.lobbyPlayers.length || 1, cause: deathCauseTag(this.tracker.summary("dead").killedBy) });
  }
  private beatKillerAt(): [number, number] {
    const b = this.beatScene!, k = lungeAmount(this.beat.t);
    const dx = b.from[0] - b.x, dz = b.from[1] - b.z, L = Math.hypot(dx, dz) || 1, stop = 1.15;
    return [b.from[0] + (b.x + (dx / L) * stop - b.from[0]) * k, b.from[1] + (b.z + (dz / L) * stop - b.from[1]) * k];
  }
  private beatEntities(): EntityView[] {
    const b = this.beatScene, list = this.sampleEntities(), e = b?.killer;
    if (!b || !e) return list;
    const [x, z] = this.beatKillerAt();
    return [...list.filter((o) => o.id !== e.id), { ...e, pos: [x, e.pos[1], z], yaw: Math.atan2(x - b.x, z - b.z), anim: "attack", disguise: undefined }];
  }
  private beatCamera(dt: number) {
    const b = this.beatScene; if (!b) return;
    this.beat.update(dt);
    if (!this.beat.active) return;
    this.view3d.group.visible = false;
    if (this.beat.mode !== "full") return;
    const fall = Math.min(1, this.beat.t / 0.7);
    this.camera.position.set(b.x, b.eye + (1.15 - b.eye) * fall, b.z);
    if (b.killer) {
      const [kx, kz] = this.beatKillerAt();
      this.camera.lookAt(kx, b.killer.pos[1] + 1.45, kz);
    }
    if (this.beat.cue("sting", STING_AT)) { this.audio.jolt(2); this.shake = 1; }
    if (this.beat.cue("dark", LAMP_OUT_AT)) { this.renderer.lamp.blackout(BEAT_S.full, 1); this.audio.cut(true); }
  }
  private endDeathBeat() {
    this.beat.abort(); this.audio.cut(false); this.beatScene = null;
  }
  /** The beat is over: show the death card (squad fights on) or play the run end that was waiting behind it. */
  private afterDeathBeat() {
    this.audio.cut(false); this.beatScene = null;
    this.view3d.group.visible = this.mode === "run";
    const held = this.heldMsgs; this.heldMsgs = null;
    if (held) { for (const m of held) this.onMsg(m); return; }
    const self = this.snap?.self;
    if (this.mode !== "run" || !self) return;
    this.runEnd.show({ kind: "died", floor: this.floor, earned: 0, banked: self.banked, carried: self.carried, stash: meta.data.cash, summary: this.tracker.summary("dead") }, false);
    this.updateBlocking();
  }

  private sampleEntities(): EntityView[] {
    const snap = this.snap; if (!snap) return [];
    const ids = new Set(snap.entities.map((e) => e.id));
    return this.interpE.sample().filter((e) => ids.has(e.id));
  }

  private project(p: Vec3): [number, number, boolean, number] {
    const v = new THREE.Vector3(p[0], p[1], p[2]).project(this.camera);
    const W = this.renderer.width, H = this.renderer.height;
    return [(v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H, v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1, v.z];
  }

  /** `project`, or a point on the left/right screen edge facing the target when it is out of view. Always drawable. */
  private projectOrEdge(p: Vec3): [number, number, boolean] {
    const [x, y, on] = this.project(p);
    const W = this.renderer.width, H = this.renderer.height;
    if (on && x >= 60 && x <= W - 60) return [x, clamp(y, H * 0.22, H * 0.7), true];
    const off = Math.atan2(-(p[0] - this.camera.position.x), -(p[2] - this.camera.position.z)) - this.yaw;
    const left = Math.atan2(Math.sin(off), Math.cos(off)) > 0; // positive yaw turns left
    return [left ? 70 : W - 70, H * 0.46, true];
  }

  /** "It is locked" notes have nothing to press; they step aside while a monster is on top of you, so the fight is not read through a text box. */
  private fightPrompt(prompt: string, snap: Snap): string {
    if (!this.pred || !/LOCKED|^Elevator dead|fuses? missing/.test(prompt)) return prompt;
    const { x, z } = this.pred;
    return snap.entities.some((e) => Math.hypot(e.pos[0] - x, e.pos[2] - z) < 4.5) ? "" : prompt;
  }

  private eventSite: EventRoomVisual | null = null;
  private syncEventSite(site?: EventSite) {
    if (this.level) setSiteCollider(this.level, site); // solid for prediction exactly as on the server
    const cur = this.eventSite;
    if (cur && site && cur.site.kind === site.kind && cur.site.x === site.x && cur.site.z === site.z) { cur.apply(site.done); return; }
    cur?.dispose(); this.eventSite = null;
    if (site) { this.eventSite = new EventRoomVisual({ ...site }); this.scene.add(this.eventSite.group); }
  }

  private updateHud(dt: number, s: InputState, self: Snap["self"] | null, snap: Snap | null, selIdx: number, state: "alive" | "down" | "dead", level: Level) {
    if (!self || !snap) return;
    const lies = snap.hudOverride?.fakeTeammateHp;
    // squad cards: only public snapshot data (state, held item) plus client-side estimates of the server's bleed-out / hand-revive timers
    const nowMs = performance.now();
    const claspName = /^Clasp hands with (.+)$/.exec(self.prompt ?? "")?.[1];
    const reviving = /^Stabilising/.test(self.prompt ?? "");
    if (reviving) { this.reviveSince ??= nowMs; } else this.reviveSince = null;
    let reviveTarget = "", reviveBest = 3.2 * 3.2; // hand-revive reach: nearest downed mate
    if (reviving && this.pred) for (const q of snap.players) {
      if (q.id === this.selfId || q.state !== "down") continue;
      const d2 = (q.pos[0] - this.pred.x) ** 2 + (q.pos[2] - this.pred.z) ** 2;
      if (d2 < reviveBest) { reviveBest = d2; reviveTarget = q.id; }
    }
    const roster: RosterEntry[] = this.lobbyPlayers.filter((p) => p.id !== this.selfId).map((p) => {
      const sp = snap.players.find((q) => q.id === p.id);
      const st = (sp?.state ?? "alive") as "alive" | "down" | "dead";
      if (st === "down") { if (!this.downSince.has(p.id)) this.downSince.set(p.id, nowMs); } else this.downSince.delete(p.id);
      return {
        id: p.id, name: p.name, connected: p.connected, state: st, fakeHp: lies?.[p.id],
        held: st === "dead" ? undefined : sp?.held,
        bleedMs: st === "down" ? Math.max(0, CLIENT_BLEED_OUT_MS - (nowMs - (this.downSince.get(p.id) ?? nowMs))) : undefined,
        reviveFrac: st === "down" && reviveTarget === p.id && this.reviveSince !== null ? Math.min(1, (nowMs - this.reviveSince) / CLIENT_HAND_REVIVE_MS) : undefined,
        claspReady: st === "alive" && p.connected && claspName === p.name,
      };
    });
    const tags: TagView[] = [];
    for (const p of this.interpP.sample()) {
      if (!this.snapIds.has(p.id) || p.state === "dead") continue;
      const dx = p.pos[0] - this.pred!.x, dz = p.pos[2] - this.pred!.z, dist = Math.hypot(dx, dz);
      if (dist > nameRange({ down: p.state === "down", highVis: highVisOn() }) || dist < 0.8) continue;
      if (!hasLineOfSight(level, this.pred!.x, this.pred!.z, p.pos[0], p.pos[2])) continue;
      const [x, y, on] = this.project([p.pos[0], (p.crouch ? 1.45 : 2.0) + (p.state === "down" ? -1 : 0), p.pos[2]]);
      if (!on) continue;
      tags.push({ id: p.id, name: this.lobbyPlayers.find((q) => q.id === p.id)?.name ?? "?", x, y, state: p.state, fakeHp: lies?.[p.id], dist });
    }
    const markers: MarkerView[] = [];
    for (const p of this.pings) {
      // a squad ping behind you points from the screen edge instead of vanishing
      const [x, y, on] = p.kind === "ping" ? this.projectOrEdge(p.pos) : this.project(p.pos);
      markers.push({ id: p.id, label: p.label, x: clamp(x, 20, this.renderer.width - 20), y: clamp(y, 20, this.renderer.height - 20), onScreen: on, kind: p.kind, tone: p.tone });
    }
    // a downed squadmate is never just a line of text: mark where they are (edge arrow when off screen) with time and distance
    if (state === "alive" && this.pred) for (const q of snap.players) {
      if (q.id === this.selfId || q.state !== "down" || tags.some((t) => t.id === q.id)) continue;
      const r = roster.find((e) => e.id === q.id); if (!r) continue;
      const [x, y] = this.projectOrEdge([q.pos[0], 1, q.pos[2]]);
      const secs = Math.ceil((r.bleedMs ?? 0) / 1000), m = Math.round(Math.hypot(q.pos[0] - this.pred.x, q.pos[2] - this.pred.z));
      markers.push({ id: `down:${q.id}`, label: `${r.name} DOWN ${secs}s · ${m} m`, x, y, onScreen: true, kind: "ping", tone: "danger" });
    }
    const dot = snap.hudOverride?.fakeTeammateDot;
    if (dot && Math.sin(nowMs / 90) > -0.6) { // the tell: a real teammate's marker never stutters
      const [x, y, on] = this.project([dot.x, 1.7, dot.z]);
      markers.push({ id: "lie-mate", label: dot.name, x: clamp(x, 20, this.renderer.width - 20), y: clamp(y, 20, this.renderer.height - 20), onScreen: on, kind: "mate" });
    }
    const hs: HudState = {
      hp: self.hp, maxHp: self.maxHp, stamina: self.stamina, lucidity: self.lucidity, state, bleedMs: self.bleedMs ?? 0,
      hotbar: self.hotbar, sel: selIdx, pack: self.pack, packCap: self.packCap, carried: self.carried, banked: self.banked,
      prompt: this.fightPrompt(self.prompt ?? "", snap), collapse: snap.collapse, floor: this.floor, biomeName: biomeName(this.biome),
      fakeAmmo: this.fakeAmmo, fakeTeammateHp: lies, roster, tags, markers,
      noise: self?.noise, lamp: self?.lamp, rtt: this.net.rtt, fps: this.fps, showStats: meta.data.settings.showStats, checking: s.realityCheck,
      spectating: this.spectateName, offline: this.net.status !== "open", hasElevator: this.hasElevator,
    };
    // one voice at a time: nothing chatty while a floor opens, and a tip, a beat and a toast never share the screen (warnings always pass)
    this.hud.setScareWindow(this.shell.scareActive);
    this.hud.setHold(this.quiet || this.floorT < 5 /* floor card */ || this.shell.hints.busy || !!this.obEl);
    this.shell.hints.hold = this.quiet || !!this.hud.currentToastText || !!this.obEl;
    this.hud.update(dt, hs);
    this.tickOpeningBeat(self, snap);
    if (this.input.isMobile) this.input.setInteractPrompt(state === "dead" ? "Next" : /^(Applying|Stabilising)|: (Break \(pickaxe\)|needs a pickaxe)$/.test(hs.prompt) ? null : shortPrompt(hs.prompt));
  }

  /** the first seconds of a floor show only the floor title and the objective */
  private get quiet() { return this.floorT < (this.floor <= 1 ? 10 : 4); }
  private get talking() { return this.shell.hints.busy || !!this.obEl || !!this.hud.currentToastText; }
  private obSeen = new Set<OpeningBeatId>();
  private obEl: HTMLElement | null = null;
  private obHideAt = 0;
  private obElapsedS = 0;
  private obLastFloor = 0;

  private tickOpeningBeat(self: NonNullable<typeof this.snap>["self"], snap: NonNullable<typeof this.snap>) {
    if (this.floor === 1 && this.floorT > 3.5 && this.mode === "run" && !this.shell.tutorial.active && !this.shell.screens.isActive) this.shell.hintBasics();
    if (this.floor === 1 && this.obLastFloor !== 1) {
      this.obSeen.clear();
      this.obElapsedS = 0;
    }
    this.obLastFloor = this.floor;
    const now = performance.now();
    if (this.obEl && (now >= this.obHideAt || !!this.roomPause || this.inv.isOpen || this.shell.scareActive)) {
      this.obEl.remove();
      this.obEl = null;
    }
    if (this.roomPause || this.inv.isOpen || this.shell.scareActive || this.obEl || meta.runStats().runs >= 3) return; // veterans know the premise
    this.obElapsedS = Math.min(200, this.obElapsedS + 1 / 60);
    if (this.quiet || this.talking) return;
    const beat = nextOpeningBeat({
      elapsedS: this.obElapsedS,
      heardThreat: snap.entities.some((e) => Math.hypot(e.pos[0] - self.pos[0], e.pos[2] - self.pos[2]) < 14),
      seen: this.obSeen,
    });
    if (!beat) return;
    this.obSeen.add(beat.id);
    const el = openingBeatElement(beat, this.input.isMobile);
    this.root.appendChild(el);
    this.obEl = el;
    this.obHideAt = now + 4200;
  }

  private updateElevatorPanel() {
    const lp = this.leaveWarn.pending, armed = lp && (lp.kind === "push" || lp.kind === "extract") ? lp.kind : undefined;
    if (!this.elevatorOpen) this.elevatorFocus = false;
    this.elevator.update(this.elevatorOpen && this.elevData ? { ...this.elevData, armed } : null);
    this.cardDraft.tick();
    if (this.elevatorOpen && this.elevData) { /* panel keeps pointer lock; B/N/X keys or click after Esc */ }
  }

  // ───────────────────────── debug autopilot (dev/test only) ─────────────────────────
  /** Compute a path from the player to the exit lift (BFS over the shared grid) and walk it. */
  autoWalkToExit(): boolean {
    if (!this.level || !this.pred) return false;
    const lv = this.level;
    const [sx, sy] = worldToCell(this.pred.x, this.pred.z);
    const ex = lv.exit.x, ey = lv.exit.y;
    const dist = bfs(lv, ex, ey);
    const path: Array<[number, number]> = [];
    let cx = sx, cy = sy, guard = 0;
    while ((cx !== ex || cy !== ey) && guard++ < 2000) {
      let best: [number, number] | null = null, bd = dist[cy * lv.w + cx]!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx, ny = cy + dy;
        if (!isWalkable(lv, nx, ny)) continue;
        const d = dist[ny * lv.w + nx]!;
        if (d >= 0 && d < bd) { bd = d; best = [nx, ny]; }
      }
      if (!best) return false;
      [cx, cy] = best; path.push([(cx + 0.5) * 4, (cy + 0.5) * 4]);
    }
    this.auto = { path, i: 0 };
    return true;
  }
  stopAuto() { this.auto = null; }
  get autoActive() { return !!this.auto; }
  private stepAuto(): { yaw: number; swing: boolean } | null {
    const a = this.auto!; const p = this.pred!; const lv = this.level!;
    while (a.i < a.path.length) {
      const [wx, wz] = a.path[a.i]!;
      const dx = wx - p.x, dz = wz - p.z;
      const [wcx, wcy] = worldToCell(wx, wz);
      const blocked = this.barricades.has(wcy * lv.w + wcx);
      if (!blocked && Math.hypot(dx, dz) < 0.6) { a.i++; continue; }
      return { yaw: Math.atan2(-dx, -dz), swing: blocked && Math.hypot(dx, dz) < 3.2 };
    }
    this.auto = null;
    return null;
  }
  debugInfo() {
    return {
      mode: this.mode, floor: this.floor, status: this.net.status, rtt: this.net.rtt, fps: Math.round(this.fps), selfId: this.selfId,
      pos: this.pred ? [this.pred.x, this.pred.z] : null, state: this.snap?.self.state, hp: this.snap?.self.hp, lucidity: this.snap?.self.lucidity,
      players: this.snap?.players.length ?? 0, entities: this.snap?.entities.length ?? 0, items: this.snap?.items.length ?? 0, prompt: this.snap?.self.prompt,
      mem: this.renderer.info(), pending: this.pred?.pendingCount, pushNext: pushMultiplier(this.floor + 1), sceneChildren: this.scene.children.length,
      exit: this.level ? [(this.level.exit.x + 0.5) * 4, (this.level.exit.y + 0.5) * 4] : null, elevOpen: this.elevatorOpen,
    };
  }
  /** Dev/test: rebuild the current floor mesh `n` times (dispose -> build) and report renderer memory after each cycle. */
  leakTest(n: number, floors?: number[]) {
    const out: Array<{ floor: number; geometries: number; textures: number; programs: number; texRefs: number }> = [];
    const seed = this.floorSeed;
    for (let i = 0; i < n; i++) {
      const f = floors ? floors[i % floors.length]! : this.floor;
      this.story?.dispose(); this.story = null; this.dropRigs(); this.fm?.dispose(); this.fm = null;
      this.eventSite?.dispose(); this.eventSite = null; // belongs to the floor being left, so it is no part of a clean rebuild
      const lv = generateLevel(seed, f);
      const biome = biomeForFloor(f);
      this.renderer.applyBiome(this.scene, biome);
      this.fm = buildFloorMesh(lv, biome);
      this.scene.add(this.fm.group);
      this.story = new FloorStory(planFloorStory(lv, biome)); this.fm.group.add(this.story.group);
      this.feat.onFloor(lv, biome, 0); // feature visuals (per-floor canvas textures) are swapped with the floor too
      this.entities.resetFloor(); { const dn = computeDens(lv, midrunCells(lv)); this.entities.buildDens(dn); setDenList(dn); } // pose canvases / ghosts / den props swap with the floor too
      this.mirrors.setPlanes(this.fm.mirrors);
      this.renderer.render(this.scene, this.camera, 0.016);
      const m = this.renderer.info();
      out.push({ floor: f, geometries: m.geometries, textures: m.textures, programs: m.programs, texRefs: this.sceneStats().texRefs });
    }
    return out;
  }
  sendRaw(m: ClientMsg) { this.net.send(m); }
  sceneStats() {
    // texRefs: unique per-floor textures (not the entity layer's cached sheets) referenced by scene materials. Unlike gl.info.memory.textures (counts only what has been
    // uploaded, so it moves with what happens to be in view) this is independent of the camera.
    const owned = this.entities.ownedTextures(); // lazily cached enemy/pickup sheets: bounded by the roster, not by floors
    let n = 0; const refs = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      n++;
      const mats = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!mats) return;
      for (const m of Array.isArray(mats) ? mats : [mats]) for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) { if (!owned.has(v as THREE.Texture)) refs.add(v as THREE.Texture); }
    });
    return { objects: n, texRefs: refs.size, geometries: this.renderer.gl.info.memory.geometries, textures: this.renderer.gl.info.memory.textures };
  }
}

