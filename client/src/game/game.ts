import * as THREE from "three";
import {
  EYE_HEIGHT, EYE_HEIGHT_CROUCH, ITEMS, TICK_MS, bfs, biomeForFloor, generateLevel, hasLineOfSight, isWalkable, pushMultiplier, worldToCell,
  type Biome, type CharacterConfig, type ClientMsg, type FxKind, type InventorySlot, type Level, type LobbyPlayer, type RunPhase,
  type ServerMsg, type Vec3,
} from "@stratum/shared";
import { Renderer, ps1Uniforms } from "../engine/renderer";
import { Input, setItemIconResolver, type InputState } from "../engine/input";
import { Prediction } from "../engine/prediction";
import { Interpolator } from "../engine/interpolation";
import { AudioEngine } from "../engine/audio";
import { isMobileDevice } from "../engine/device";
import { buildFloorMesh, type FloorMesh } from "../world/meshBuilder";
import { Avatar, MirrorRig, ViewModel } from "../world/characterMesh";
import { EntityRenderer, type EntityView } from "../world/entityVisuals";
import { WsClient, clearSession, loadSession, type NetStatus } from "../net/wsClient";
import { Hud, biomeName, subtitleFor, type HudState, type MarkerView, type TagView } from "../ui/hud";
import { Lobby, type RoomView } from "../ui/lobby";
import { ElevatorPanel, Modal, PausePanel, RunEndPanel, helpPanel, settingsPanel, type ElevatorData } from "../ui/overlays";
import { itemIconHtml } from "../ui/icons";
import { h, money } from "../ui/dom";
import { HubScene } from "./hubScene";
import { account } from "../net/account";
import { AuthScreen } from "../ui/auth";
import { DEFAULT_CHARACTER, meta, sanitizeCharacter, type Settings } from "./meta";

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type PlayerSnap = Snap["players"][number] & { id: string };
type View = "hub" | "run" | "ended";

const STEP = TICK_MS / 1000; // client sim/input step == server tick
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // unambiguous room code alphabet
const randCode = (n: number, prefix = "") => prefix + Array.from({ length: n }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join("");
/** compact interact label for the touch button: drop "(60)" value suffixes and filler words */
const shortPrompt = (p: string) => p.replace(/\s*\(.*?\)/g, "").replace(/^Use the /, "").replace(/ Freight Elevator panel/, " Lift Panel").trim() || null;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Client-side action cooldowns (ms) mirroring the server so we don't spam animations the server will drop. */
const COOLDOWN: Record<string, number> = { pickaxe: 600, shovel: 450, flare_gun: 800, rivet_gun: 550, rusty_revolver: 900, road_flare: 800, rx_pills: 1000, med_kit: 400, pocket_watch: 300 };

interface Ping { id: string; label: string; pos: Vec3; until: number; kind: "ping" | "reality" }

export class Game {
  // engine
  readonly canvas: HTMLCanvasElement;
  readonly renderer: Renderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly input: Input;
  readonly audio = new AudioEngine();
  readonly net = new WsClient();
  // hub
  private hubScene = new HubScene();
  private lobby: Lobby;
  // ui
  private root: HTMLElement;
  private hud = new Hud();
  private elevator = new ElevatorPanel();
  private runEnd = new RunEndPanel();
  private pause = new PausePanel();
  private modal = new Modal();
  private lockHint = h("div", { class: "lockhint hidden" }, h("b", null, "CLICK TO CAPTURE MOUSE"), h("span", null, "Esc to release - F to toggle headlamp"));
  private connBanner = h("div", { class: "connbanner hidden" });
  private pauseBtn = h("button", { class: "pausebtn hidden", type: "button", "aria-label": "Pause" }, "II");
  private dust = h("div", { class: "dustfog" });
  private boot = h("div", { class: "boot" }, h("div", { class: "spin" }), h("span", null, "Reconnecting to your squad..."));

  // run scene
  private scene = new THREE.Scene();
  private entities = new EntityRenderer();
  private mirrors: MirrorRig;
  private view3d: ViewModel;
  private selfAvatar: Avatar | null = null;
  private fm: FloorMesh | null = null;
  private level: Level | null = null;
  private pred: Prediction | null = null;
  private avatars = new Map<string, Avatar>();
  private interpP = new Interpolator<PlayerSnap>();
  private interpE = new Interpolator<EntityView & { id: string }>();
  private lastFootPos = new Map<string, [number, number, number]>();
  private footAcc = new Map<string, number>();

  // session
  mode: View = "hub";
  private selfId = "";
  roomCode = "";
  private hostId = "";
  private lobbyPlayers: LobbyPlayer[] = [];
  private lobbyPhase: RunPhase = "hub";
  private autoStart = false;
  private autoResume = false;
  private auth = new AuthScreen();
  private myCfg: CharacterConfig = meta.data.character;
  private cashApplied = false;
  private joining = false;

  // run state
  private snap: Snap | null = null;
  private floor = 1;
  private floorSeed = -1;
  private biome: Biome = "timber_shafts";
  private hasElevator = false;
  private yaw = 0; private pitch = 0;
  private acc = 0;
  private barricades = new Set<number>();
  private exhausted = false;
  private selLocal = 0; private selUntil = 0;
  private cooldownUntil = 0;
  private eyeY = EYE_HEIGHT;
  private prevSim: [number, number] = [0, 0];
  private speed = 0; private lastRender: [number, number] = [0, 0];
  private shake = 0;
  private roarT = 0;
  private flickerT = 6;
  private dustT = 0;
  private watchUntil = 0;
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
  private auto: { path: Array<[number, number]>; i: number } | null = null;
  private autoMode: "exit" | null = null;
  private frameCount = 0;

  constructor(canvas: HTMLCanvasElement, root: HTMLElement) {
    this.canvas = canvas; this.root = root;
    document.body.classList.toggle("mobile", isMobileDevice);
    this.renderer = new Renderer(canvas);
    this.camera = this.renderer.createCamera();
    this.input = new Input({ element: canvas });
    this.audio.attachUnlock();
    setItemIconResolver(itemIconHtml);
    this.mirrors = new MirrorRig(this.scene);
    this.entities.setCamera(this.camera);
    this.scene.add(this.entities.group);
    this.view3d = new ViewModel(this.myCfg);
    this.camera.add(this.view3d.group);

    this.lobby = new Lobby(this.hubScene, {
      solo: () => this.startRoom(randCode(6, "S"), true),
      resume: () => { if (this.roomCode) this.net.send({ t: "start", resume: true }); else this.startRoom(randCode(6, "S"), true, true); },
      logout: () => void this.logout(),
      create: () => this.startRoom(randCode(5), false),
      join: (code) => this.startRoom(code, false),
      start: () => this.net.send({ t: "start" }),
      leave: () => this.leaveRoom(),
      openSettings: () => this.openSettings(),
      openHelp: () => this.openHelp(),
      gesture: () => { void this.audio.ctx?.resume(); },
    });
    this.lobby.mount(root);
    this.hud.mount(root);
    root.append(this.dust, this.elevator.el, this.runEnd.el, this.pause.el, this.modal.el, this.lockHint, this.connBanner, this.pauseBtn, this.boot);
    this.boot.classList.add("hidden");

    this.wireUi();
    this.wireNet();
    this.applySettings(meta.data.settings);
    this.enterHubView();

    window.addEventListener("resize", () => this.resize());
    window.addEventListener("orientationchange", () => setTimeout(() => this.resize(), 250));
    this.resize();
    document.addEventListener("pointerlockchange", () => this.onLockChange());
    window.addEventListener("keydown", (e) => this.onKey(e));
    requestAnimationFrame((t) => this.frame(t));

    meta.buyHandler = (id) => this.buyUpgrade(id);
    meta.characterHandler = (c) => { if (this.net.connected && this.roomCode) this.net.send({ t: "set_character", character: c }); else void account.setCharacter(c); };
    root.append(this.auth.el);
    void this.initAccount();
    (window as unknown as { __game: Game }).__game = this;
  }

  /** Validate the stored session (or show the login gate), then resume a dropped room session if there is one. */
  private async initAccount() {
    const s = loadSession();
    const me = await account.me();
    if (me && me !== "offline") meta.applyProfile(me);
    else if (!s) {
      const o = await this.auth.show();
      if (o.guest) meta.clearProfile(); else meta.applyProfile(o.profile);
      this.lobby.refreshAccount();
    }
    this.lobby.refreshAccount();
    // resume a dropped session (page reload within the 30s slot grace)
    if (s) {
      this.boot.classList.remove("hidden");
      this.joining = true;
      this.net.join({ roomCode: s.roomCode, name: this.lobby.name, character: meta.data.character, sessionToken: account.token || undefined }, s.token);
    }
  }

  private async logout() {
    if (this.roomCode) this.leaveRoom();
    await account.logout();
    meta.clearProfile();
    const o = await this.auth.show();
    if (o.guest) meta.clearProfile(); else meta.applyProfile(o.profile);
    this.lobby.refreshAccount();
  }

  private async buyUpgrade(id: string): Promise<boolean> {
    if (this.net.connected && this.roomCode) { this.net.send({ t: "buy_upgrade", id }); return true; } // server answers with a profile message
    const p = await account.buy(id);
    if (!p) return false;
    meta.applyProfile(p);
    return true;
  }

  // ───────────────────────── wiring ─────────────────────────
  private wireUi() {
    this.elevator.onChoice = (c) => this.net.send({ t: "elevator", choice: c });
    this.runEnd.onLobby = () => { this.net.send({ t: "return_hub" }); this.runEnd.hide(); this.clearRun(); this.enterHubView(); this.lobby.setRoom(this.roomView()); };
    this.runEnd.onLeave = () => { this.leaveRoom(); };
    this.pause.onResume = () => this.resume();
    this.pause.onSettings = () => this.openSettings();
    this.pause.onHelp = () => this.openHelp();
    this.pause.onLeave = () => { this.pause.show(false); this.leaveRoom(); };
    this.modal.onClose = () => { this.updateBlocking(); };
    this.pauseBtn.addEventListener("click", () => this.showPause());
    this.pauseBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
  }

  private openSettings() { this.modal.open("Settings", settingsPanel((s) => this.applySettings(s))); this.updateBlocking(); }
  private openHelp() { this.modal.open("Controls & Rules", helpPanel()); this.updateBlocking(); }

  applySettings(s: Settings) {
    this.input.sensitivity = 0.0022 * s.sensitivity;
    this.input.touchSensitivity = s.touchSensitivity;
    this.audio.setMasterVolume(s.volume);
    ps1Uniforms.uJitter.value = s.jitter ? 1 : 0;
    if (Math.abs(this.renderer.resScale - s.resScale) > 0.001) this.renderer.setResolutionScale(s.resScale);
  }

  private wireNet() {
    this.net.onMessage = (m) => { try { this.onMsg(m); } catch (err) { console.error("message handler", m.t, err); } };
    this.net.onStatus = (s, info) => this.onNetStatus(s, info);
  }

  private onNetStatus(s: NetStatus, info?: string) {
    if (s === "reconnecting") { this.connBanner.textContent = "CONNECTION LOST - RECONNECTING..."; this.connBanner.classList.remove("hidden"); this.hud.setConnection("CONNECTION LOST - RECONNECTING..."); }
    else if (s === "open") { this.connBanner.classList.add("hidden"); this.hud.setConnection(null); }
    else if (s === "lost") {
      this.connBanner.classList.add("hidden"); this.hud.setConnection(null); this.boot.classList.add("hidden");
      this.joining = false; this.autoStart = false;
      this.lobby.setBusy(null);
      this.toHubOffline(info || "Connection lost");
    }
  }

  private roomView(): RoomView | null {
    if (!this.selfId || !this.roomCode) return null;
    return { code: this.roomCode, hostId: this.hostId, selfId: this.selfId, players: this.lobbyPlayers };
  }

  // ───────────────────────── session control ─────────────────────────
  private startRoom(code: string, solo: boolean, resume = false) {
    if (this.joining) return;
    this.joining = true; this.autoStart = solo; this.autoResume = resume;
    this.lobby.setBusy(solo ? "Entering the mine..." : "Joining room...");
    this.myCfg = sanitizeCharacter(meta.data.character, meta.data.upgrades);
    this.net.join({ roomCode: code, name: this.lobby.name, character: this.myCfg, sessionToken: account.token || undefined });
  }

  private leaveRoom() {
    this.net.leave(); clearSession();
    this.toHubOffline("");
  }

  private toHubOffline(err: string) {
    this.selfId = ""; this.roomCode = ""; this.hostId = ""; this.lobbyPlayers = []; this.lobbyPhase = "hub"; this.autoStart = false; this.autoResume = false; this.joining = false;
    this.runEnd.hide(); this.pause.show(false); this.elevator.update(null); this.hud.show(false); this.input.exitPointerLock();
    this.clearRun();
    this.enterHubView();
    this.lobby.setBusy(null); this.lobby.setRoom(null);
    if (err) this.lobby.setError(err);
  }

  // ───────────────────────── view switching ─────────────────────────
  private enterHubView(showLobby = true) {
    this.mode = "hub";
    const sc = this.hubScene.scene;
    sc.add(this.camera); sc.add(this.renderer.ambient);
    this.renderer.applyBiome(sc, "timber_shafts");
    this.audio.setBiome("timber_shafts");
    this.camera.fov = 36; this.camera.updateProjectionMatrix();
    this.view3d.group.visible = false;
    this.renderer.lamp.setOn(false); this.renderer.lamp.setUpgradeLevel(0); this.renderer.lamp.setConeScale(1); this.renderer.lamp.setCold(0);
    this.renderer.setLucidity(100); this.renderer.setBlur(0); this.renderer.setBreathing(0);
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
    this.camera.clearViewOffset(); this.camera.fov = 74; this.camera.aspect = this.renderer.width / this.renderer.height; this.camera.updateProjectionMatrix();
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
    this.fm?.dispose(); this.fm = null; this.level = null; this.pred = null;
    this.entities.sync([], [], 0);
    this.interpP.clear(); this.interpE.clear();
    this.snap = null; this.floorSeed = -1; this.elevData = null; this.pings = [];
    for (const a of this.avatars.values()) a.dispose();
    this.avatars.clear(); this.lastFootPos.clear(); this.footAcc.clear();
    this.selfAvatar?.dispose(); this.selfAvatar = null;
    this.mirrors.setPlanes([]);
  }

  private rebuildView() {
    this.view3d.dispose();
    this.view3d = new ViewModel(this.myCfg);
    this.camera.add(this.view3d.group);
    this.selfAvatar?.dispose();
    this.selfAvatar = new Avatar(this.myCfg, { beam: false });
    this.scene.add(this.selfAvatar.group);
    this.mirrors.track(this.selfAvatar.group, { hideSource: true });
    this.view3d.setItem(null);
    this.viewItem = "__none__";
  }
  private viewItem = "__none__";

  // ───────────────────────── messages ─────────────────────────
  private onMsg(m: ServerMsg) {
    switch (m.t) {
      case "joined":
        this.selfId = m.id; this.roomCode = m.roomCode; this.hostId = m.hostId; this.joining = false;
        this.boot.classList.add("hidden"); this.lobby.setBusy(null);
        break;
      case "profile": meta.applyProfile(m); break;
      case "lobby": this.onLobby(m); break;
      case "floor_init": this.onFloorInit(m); break;
      case "snapshot": this.onSnapshot(m); break;
      case "fx": this.onFx(m); break;
      case "hallucination_audio": this.onHallu(m); break;
      case "reality_result": this.onReality(m); break;
      case "elevator_state":
        this.elevData = { open: m.open, floor: m.floor, banked: m.banked, carried: m.carried, multiplier: m.multiplier }; this.elevAt = performance.now();
        break;
      case "run_end": this.onRunEnd(m); break;
      case "notice":
        if (this.mode === "run" || this.mode === "ended") this.hud.notice(m.text, /down|died|collapse/i.test(m.text) ? "warn" : "info");
        else this.lobby.setError(m.text);
        break;
      case "pong_keepalive": break;
    }
  }

  private onLobby(m: Extract<ServerMsg, { t: "lobby" }>) {
    this.hostId = m.hostId; this.lobbyPlayers = m.players; this.lobbyPhase = m.phase;
    const me = m.players.find((p) => p.id === this.selfId);
    if (me) this.myCfg = me.character;
    const cfgs = new Map<string, CharacterConfig>(m.players.map((p) => [p.id, p.character]));
    this.entities.setPlayerConfigs(cfgs);
    if (m.phase === "hub") {
      if (this.mode === "run") { this.runEnd.hide(); this.clearRun(); this.elevator.update(null); this.enterHubView(); }
      this.lobby.setRoom(this.roomView()); // (while reading the run summary we stay on it until the player chooses)
      if (this.autoStart && m.hostId === this.selfId) { this.autoStart = false; this.net.send({ t: "start", resume: this.autoResume }); this.autoResume = false; }
    } else if (m.phase === "ended" && this.mode === "hub") {
      this.net.send({ t: "return_hub" }); // we missed the run_end (reconnect); just go back to the lobby
    }
    this.pruneAvatars();
  }

  private pruneAvatars() {
    const ids = new Set(this.lobbyPlayers.map((p) => p.id));
    for (const [id, a] of [...this.avatars]) if (!ids.has(id)) { a.dispose(); this.avatars.delete(id); }
  }

  private onFloorInit(m: Extract<ServerMsg, { t: "floor_init" }>) {
    const first = this.mode !== "run";
    if (first) {
      this.cashApplied = false;
      this.enterRunView();
      this.rebuildView();
      this.exhausted = false;
    }
    this.mode = "run";
    this.autoStart = false;
    if (this.fm && this.floorSeed === m.seed && this.floor === m.floor) { this.updateBlocking(); return; } // reconnect re-send
    this.fm?.dispose(); this.fm = null;
    this.entities.sync([], [], 0);
    this.interpP.clear(); this.interpE.clear();
    this.snap = null; this.barricades.clear(); this.pings = []; this.elevData = null;
    const level = generateLevel(m.seed, m.floor);
    this.level = level; this.floor = m.floor; this.floorSeed = m.seed; this.hasElevator = m.hasElevator;
    const biome = (["timber_shafts", "seepage", "sub_basalt", "scribble_core"].includes(m.biome) ? m.biome : biomeForFloor(m.floor)) as Biome;
    this.biome = biome;
    this.renderer.applyBiome(this.scene, biome);
    this.audio.setBiome(biome);
    this.fm = buildFloorMesh(level, biome);
    this.scene.add(this.fm.group);
    this.mirrors.setPlanes(this.fm.mirrors);
    if (!this.pred) this.pred = new Prediction(level, m.spawn[0], m.spawn[2]); else this.pred.setLevel(level, m.spawn[0], m.spawn[2]);
    this.pred.setBlocker((cx, cy) => this.barricades.has(cy * level.w + cx));
    this.prevSim = [m.spawn[0], m.spawn[2]]; this.lastRender = [m.spawn[0], m.spawn[2]];
    this.yaw = this.openingYaw(level, m.spawn[0], m.spawn[2]); this.pitch = 0; this.acc = 0; this.auto = null;
    this.camera.position.set(m.spawn[0], EYE_HEIGHT, m.spawn[2]);
    this.hud.floorCard(m.floor, biome, m.hasElevator ? "Find the Freight Elevator" : "Find the Descent Lift");
    if (!first) this.hud.notice(`Floor ${m.floor}`, "info");
    if (!isMobileDevice) { try { this.input.requestPointerLock(); } catch { /* needs a gesture */ } }
    this.updateBlocking();
  }

  /** Face the longest open run of tunnel from the spawn so the first view is a corridor, not a wall. */
  private openingYaw(level: Level, x: number, z: number): number {
    const [cx, cy] = worldToCell(x, z);
    let best = 0, bestRun = -1;
    for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      let run = 0;
      while (run < 14 && isWalkable(level, cx + dx * (run + 1), cy + dz * (run + 1))) run++;
      if (run > bestRun) { bestRun = run; best = Math.atan2(-dx, -dz); }
    }
    return best;
  }

  /** Dev/test hook: mutate every incoming snapshot (e.g. to preview hudOverride lies and low lucidity). */
  debugPatch: ((s: Snap) => void) | null = null;
  injectMsg(m: ServerMsg) { this.onMsg(m); }

  private onSnapshot(s: Snap) {
    if (this.mode !== "run" || !this.pred) return;
    this.debugPatch?.(s);
    this.snap = s;
    const prev = this.lastSelf;
    this.lastSelf = s.self;
    const ox = this.pred.x, oz = this.pred.z;
    this.pred.reconcile(s.ackSeq, s.self.pos);
    this.prevSim[0] += this.pred.x - ox; this.prevSim[1] += this.pred.z - oz; // keep the visual interpolation continuous across corrections
    this.pred.setSpeedMult(/^(Applying|Stabilising)/.test(s.self.prompt ?? "") ? 0.35 : 1);
    this.interpP.push(s.players as PlayerSnap[]);
    this.interpE.push(s.entities as Array<EntityView & { id: string }>);
    // barricade cells for prediction
    const lw = this.level!.w;
    this.barricades.clear();
    for (const it of s.items) if (it.kind === "barricade") { const [cx, cy] = worldToCell(it.pos[0], it.pos[2]); this.barricades.add(cy * lw + cx); }
    if (s.self.stamina <= 0) this.exhausted = true; else if (s.self.stamina >= 25) this.exhausted = false;
    if (prev && s.self.hp < prev.hp - 0.5 && prev.state === "alive") { /* hurt handled by fx; this covers silent bleed */ }
    if (performance.now() > this.selUntil || s.self.sel === this.selLocal) { this.selLocal = s.self.sel; }
    this.fakeAmmo = s.hudOverride?.fakeAmmo;
  }

  private onHallu(m: Extract<ServerMsg, { t: "hallucination_audio" }>) {
    this.audio.playHallucination(m.soundId, m.offset, m.pitch, m.durationMs);
    if (!meta.data.settings.subtitles) return;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const f = m.offset[0] * fx + m.offset[2] * fz, r = m.offset[0] * rx + m.offset[2] * rz;
    const dir = Math.hypot(f, r) < 0.5 ? "close" : Math.abs(f) > Math.abs(r) ? (f > 0 ? "ahead" : "behind you") : r > 0 ? "right" : "left";
    this.hud.subtitle(`${subtitleFor(m.soundId)} - ${dir}`);
  }

  private onReality(m: Extract<ServerMsg, { t: "reality_result" }>) {
    this.hud.realityResult(m.outcome);
    this.pings.push({ id: `rc${performance.now()}`, label: m.outcome === "real" ? "real" : m.outcome === "dissolved" ? "nothing" : "spreading", pos: m.targetPos, until: performance.now() + 1500, kind: "reality" });
    if (m.outcome === "dissolved") {
      if (performance.now() - this.lastDissolveFx > 400) { this.entities.dissolveNear(m.targetPos, 3); this.audio.playFx("dust_pop", m.targetPos); }
      this.renderer.flashScreen(0.3, "#f2efe4");
    } else if (m.outcome === "spread") {
      this.renderer.flashScreen(0.35, "#7cffc0"); this.renderer.lamp.flicker(0.8); this.audio.playHallucination("static", [0, 0.5, -2], 1, 700);
    } else this.audio.playFx("flash", m.targetPos);
  }

  private dist2Self(p: Vec3 | undefined): number {
    if (!p || !this.pred) return 999;
    return Math.hypot(p[0] - this.pred.x, p[2] - this.pred.z);
  }

  private onFx(m: Extract<ServerMsg, { t: "fx" }>) {
    if (this.mode !== "run") return;
    const pos = m.pos; const d = this.dist2Self(pos);
    const k: FxKind = m.kind;
    switch (k) {
      case "hurt": {
        const dmg = m.value ?? 10; const phantom = m.text === "phantom";
        this.hud.hurt(phantom ? 12 : Math.max(8, dmg)); this.shake = Math.max(this.shake, clamp(dmg / 30, 0.25, 1));
        this.renderer.flashScreen(phantom ? 0.35 : clamp(0.3 + dmg / 60, 0.3, 0.9), phantom ? "#7cffc0" : "#ff2a1a");
        if (m.text === "bleed") break;
        this.audio.hurt(phantom ? 8 : dmg);
        break; }
      case "hit":
        if (pos) { this.audio.playFx("hit", pos); this.entities.dissolve(pos, m.text === "barricade" ? "graphite" : "spark", m.text === "barricade" ? 10 : 7); }
        if (d < 14) this.hud.hitMarker();
        break;
      case "swing": if (d > 1.4 && pos) this.audio.weapon("pickaxe", "swing", pos); break;
      case "gunshot":
        if (d > 1.6) { if (pos) this.audio.weapon(m.text ?? "rusty_revolver", "fire", pos); }
        break;
      case "shatter": case "dust_pop":
        if (pos) { this.entities.dissolve(pos, m.text === "graphite" ? "graphite" : "chalk", 36); this.audio.playFx(k, pos); this.lastDissolveFx = performance.now(); }
        if (m.text === "spread") this.renderer.flashScreen(0.3, "#7cffc0");
        break;
      case "static_shriek":
        this.audio.playFx("static_shriek", pos); this.hud.flash("#e8f0ff", 380); this.renderer.flashScreen(0.9, "#ffffff"); this.renderer.lamp.flicker(1.2); this.shake = Math.max(this.shake, 0.7);
        break;
      case "flash":
        if (m.text?.startsWith("ping:") && pos) {
          const who = m.text.slice(5); const name = this.lobbyPlayers.find((p) => p.id === who)?.name ?? "Ping";
          this.pings = this.pings.filter((p) => p.id !== `ping${who}`);
          this.pings.push({ id: `ping${who}`, label: name, pos, until: performance.now() + 5000, kind: "ping" });
          this.audio.playFx("pickup", pos);
        } else if (m.text === "elevator_power") { this.audio.playFx("banked", pos); this.renderer.lamp.flicker(0.5); this.hud.flash("#ffd68a", 300); }
        else if (m.text === "pills") { this.audio.playFx("revive", pos); this.hud.flash("#cfe8ff", 260); }
        else if (m.text === "mimic_unmask") { if (pos) this.entities.dissolve(pos, "graphite", 30); this.audio.playFx("static_shriek", pos); this.renderer.flashScreen(0.4, "#ffffff"); }
        else this.audio.playFx("flash", pos);
        break;
      case "pickup":
        this.audio.playFx("pickup", pos);
        if (m.text) this.hud.notice(`+ ${m.text}${m.value ? ` (${money(m.value)})` : ""}`, "good");
        break;
      case "down": this.audio.playFx("down", pos); if (d < 1.5) { this.renderer.flashScreen(0.6, "#500808"); this.shake = 1; } break;
      case "revive": this.audio.playFx("revive", pos); if (d < 1.5) { this.hud.flash("#bfe8ff", 400); this.hud.notice(m.text === "healed" ? "Healed" : "Back on your feet", "good"); } break;
      case "flare_burst":
        if (pos) { this.entities.dissolve(pos, "spark", 44); this.audio.playFx("flare_burst", pos); if (d < 9) { this.hud.flash("#ff9a40", 260); this.renderer.flashScreen(0.35, "#ffb060"); } }
        break;
      case "break_barricade": this.audio.playFx("break_barricade", pos); if (pos) this.entities.dissolve(pos, "graphite", 40); this.shake = Math.max(this.shake, d < 8 ? 0.4 : 0.15); break;
      case "banked": this.audio.playFx("banked", pos); this.hud.flash("#ffe08a", 300); if (m.text) this.hud.notice(m.text, "good"); break;
      case "foreman_roar":
        this.audio.playFx("foreman_roar", pos); this.roarT = 2.4; this.shake = 1; this.renderer.lamp.flicker(2.2); this.hud.flash("#7a1008", 600); this.renderer.flashScreen(0.5, "#601008");
        this.hud.notice("THE FOREMAN HAS ARRIVED", "warn");
        break;
    }
  }

  private onRunEnd(m: Extract<ServerMsg, { t: "run_end" }>) {
    if (this.mode === "ended") return;
    this.mode = "ended";
    const extracted = m.reason === "extract";
    if (!this.cashApplied) { this.cashApplied = true; meta.recordRun({ extracted, floor: m.floor, earned: m.earned }); }
    this.hud.show(false); this.elevator.update(null); this.pause.show(false);
    this.input.exitPointerLock(); this.lockHint.classList.add("hidden");
    this.dust.style.opacity = "0";
    this.audio.playFx(extracted ? "banked" : "down");
    // squad stands on the hub landing behind the summary
    this.lobby.setRoom(this.roomView());
    this.enterHubView(false); this.mode = "ended";
    this.runEnd.show({ reason: m.reason, floor: m.floor, earned: m.earned, banked: m.banked, carried: m.carried, stash: meta.data.cash }, true);
    this.updateBlocking();
  }

  // ───────────────────────── input / pause ─────────────────────────
  private get elevatorOpen() { return !!this.elevData?.open && performance.now() - this.elevAt < 1500 && this.mode === "run"; }

  private updateBlocking() {
    const blocked = this.mode !== "run" || this.pause.visible || this.modal.isOpen || this.runEnd.visible;
    this.uiBlock = blocked;
    this.input.setEnabled(!blocked);
    if (this.mode === "run" && !blocked) this.input.setOverlayVisible(true);
  }

  private onLockChange() {
    const locked = document.pointerLockElement === this.canvas;
    if (this.mode !== "run") return;
    if (!locked && !this.pause.visible && !this.modal.isOpen && !this.elevatorOpen && !isMobileDevice && !this.lockWanted) this.showPause();
    this.lockWanted = false;
  }

  private showPause() {
    if (this.mode !== "run") return;
    this.pause.show(true); this.input.exitPointerLock(); this.updateBlocking();
  }
  private resume() {
    this.pause.show(false); this.modal.close(); this.updateBlocking();
    if (!isMobileDevice) { this.lockWanted = true; try { this.input.requestPointerLock(); } catch { /* ignore */ } }
  }

  private onKey(e: KeyboardEvent) {
    if (this.mode === "run") {
      if (e.code === "Escape" && this.pause.visible && !this.modal.isOpen) { this.resume(); return; }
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
  }

  private frame(now: number) {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, Math.max(0.0001, (now - this.lastFrame) / 1000)); this.lastFrame = now;
    this.fps += (1 / dt - this.fps) * 0.05; this.tAbs += dt; this.frameCount++;
    try {
      if (this.mode === "run" && this.pred && this.level && this.fm) this.runFrame(dt);
      else this.hubFrame(dt);
    } catch (err) { console.error("frame error", err); }
  }

  private hubFrame(dt: number) {
    const W = this.renderer.width, H = this.renderer.height;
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

  private runFrame(dt: number) {
    const pred = this.pred!, level = this.level!, fm = this.fm!;
    const snap = this.snap;
    const self = snap?.self ?? null;
    const state = self?.state ?? "alive";
    const alive = state === "alive";
    const s = this.input.poll();
    this.lastInput = s;
    const allow = !this.uiBlock;
    if (allow) {
      this.yaw += s.yawDelta;
      this.pitch = clamp(this.pitch + s.pitchDelta, -1.5, 1.5);
    }
    const connected = this.net.status === "open";

    // ── fixed-step prediction + input packets (20 Hz) ──
    let move: [number, number] = allow && alive ? s.move : [0, 0];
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
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n++ < 5) {
        this.acc -= STEP;
        this.prevSim = [pred.x, pred.z];
        const pkt = pred.apply({ move, yaw: this.yaw, pitch: this.pitch, headlamp: s.headlamp, crouch, sprint }, STEP);
        this.send(pkt);
      }
      if (this.acc > STEP) this.acc = 0;
    }
    const [ex, ez] = pred.renderPos(dt);
    const k = clamp(this.acc / STEP, 0, 1);
    const px = this.prevSim[0] + (pred.x - this.prevSim[0]) * k + (ex - pred.x), pz = this.prevSim[1] + (pred.z - this.prevSim[1]) * k + (ez - pred.z);
    this.speed = Math.hypot(px - this.lastRender[0], pz - this.lastRender[1]) / Math.max(dt, 1e-3); this.lastRender = [px, pz];
    if (this.speed > 12) this.speed = 0; // teleport guard

    // ── actions ──
    if (allow) this.handleActions(s, alive, self);

    // ── camera ──
    this.updateCamera(dt, px, pz, state, crouch, s);

    // ── lucidity / status driven rendering ──
    const luc = self?.lucidity ?? 100;
    this.renderer.setLucidity(luc); this.audio.setLucidity(luc);
    this.renderer.setBreathing(snap?.hudOverride?.breathingWallIntensity ?? 0);
    const blurring = (self?.blurMs ?? 0) > 0;
    this.renderer.setBlur(blurring ? 1 : 0); this.audio.setMuffle(blurring ? 1 : 0);
    this.renderer.lamp.setOn(s.headlamp && state !== "dead");
    this.renderer.lamp.setCold(luc < 25 ? (25 - luc) / 25 * 0.8 : 0);
    this.flickerT -= dt;
    if (this.flickerT <= 0) { this.flickerT = 3 + Math.random() * 7; if (luc < 35 || (snap?.collapse ?? 1) <= 0.0) this.renderer.lamp.flicker(0.25 + Math.random() * 0.4); }
    // collapse: tremor, dust fog, falling grit
    const collapse = snap?.collapse ?? 1;
    const tremor = collapse < 0.3 ? clamp((0.3 - collapse) / 0.3, 0, 1) : 0;
    const roar = this.roarT > 0 ? 1 : 0;
    this.roarT = Math.max(0, this.roarT - dt);
    this.audio.setTremor(clamp(tremor + roar * 0.4, 0, 1));
    this.dust.style.opacity = String(clamp(tremor * 0.55 + roar * 0.25, 0, 0.7));
    this.dustT -= dt;
    if (tremor > 0.15 && this.dustT <= 0) {
      this.dustT = 0.25 - tremor * 0.15;
      const a = Math.random() * 6.28, r = 1 + Math.random() * 3;
      this.entities.dissolve([px + Math.cos(a) * r, 1.4, pz + Math.sin(a) * r], "graphite", 3);
    }

    // ── viewmodel / hotbar ──
    const selIdx = performance.now() < this.selUntil ? this.selLocal : (self?.sel ?? 0);
    const held = self?.hotbar[selIdx]?.itemId || null;
    if (held !== this.viewItem) { this.viewItem = held ?? ""; this.view3d.setItem(held); if (held) this.audio.weapon(held, "equip"); }
    this.view3d.update(dt, { speed: this.speed, sprint: s.sprint && this.speed > 1, crouch, yawDelta: s.yawDelta, pitchDelta: s.pitchDelta, lampOn: s.headlamp });
    if (this.input.isMobile && self) this.input.setHotbar(self.hotbar.map((sl) => ({ itemId: sl.itemId || undefined, count: sl.count })), selIdx);
    if (s.headlampToggled) this.audio.headlampClick(s.headlamp);
    this.entities.setWatchActive(performance.now() < this.watchUntil);

    // ── world: remote players, entities, items ──
    this.updateRemote(dt, px, pz);
    const ents = this.sampleEntities();
    this.entities.sync(ents, snap?.items ?? [], dt);
    if (this.selfAvatar) this.selfAvatar.update(dt, { pos: [px, 0, pz], yaw: this.yaw, pitch: this.pitch, headlamp: s.headlamp, crouch, state });
    this.mirrors.update();
    fm.update(dt, this.tAbs, this.camera.position);

    // ── audio ──
    const quiet = (this.myCfg.trait === "quiet_step" ? 0.65 : 1) * (s.sprint ? 1 - 0.18 * (meta.data.upgrades.boots ?? 0) : 1);
    this.audio.setListener(this.camera.position, this.camera.rotation.y); this.audio.update(dt);
    if (alive && allow) this.audio.moveUpdate(dt, this.speed, crouch, s.sprint && this.speed > 1, quiet);

    this.renderer.render(this.scene, this.camera, dt);

    // ── HUD (after render so projection matrices are current) ──
    this.updateHud(dt, s, self, snap, selIdx, state, level);
    this.updateElevatorPanel();
    this.pings = this.pings.filter((p) => p.until > performance.now());
    const showHint = !isMobileDevice && !this.uiBlock && document.pointerLockElement !== this.canvas && !this.elevatorOpen && this.mode === "run";
    this.lockHint.classList.toggle("hidden", !showHint);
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
      if (s.interact) this.spectateIdx++;
      return;
    }
    if (s.primary && item && ready) {
      const def = ITEMS[item];
      const ranged = def?.category === "ranged";
      if (ranged && (stack?.count ?? 0) <= 0) { this.audio.weapon(item, "empty"); this.cooldownUntil = nowMs + 300; }
      else {
        this.cooldownUntil = nowMs + (COOLDOWN[item] ?? 300);
        this.send({ t: "action", kind: "primary", slot: sel, dir });
        if (item === "pickaxe" || item === "shovel") { this.view3d.trigger("swing"); this.audio.weapon(item, "swing"); setTimeout(() => this.audio.weapon(item, "hit"), 170); }
        else if (ranged) { this.view3d.trigger("fire"); this.audio.weapon(item, "fire"); this.renderer.flashScreen(item === "rusty_revolver" ? 0.3 : 0.15, "#ffd890"); this.shake = Math.max(this.shake, item === "rusty_revolver" ? 0.35 : 0.15); }
        else { this.view3d.trigger("use"); this.audio.weapon(item, "use"); }
      }
    } else if (s.secondary && item && ready) {
      this.cooldownUntil = nowMs + (item === "pickaxe" ? 1100 : COOLDOWN[item] ?? 300);
      if (item === "pickaxe") {
        this.send({ t: "action", kind: "secondary", slot: sel, dir });
        this.view3d.trigger("charge"); this.audio.weapon(item, "charge");
        setTimeout(() => { this.view3d.release(); this.audio.weapon(item, "swing"); }, 380); setTimeout(() => this.audio.weapon(item, "hit"), 560);
      } else if (item === "pocket_watch") {
        this.send({ t: "action", kind: "secondary", slot: sel, dir }); this.view3d.trigger("check"); this.watchUntil = nowMs + 2200; this.audio.weapon(item, "use");
      } else { this.send({ t: "action", kind: "use", slot: sel, dir }); this.view3d.trigger("use"); this.audio.weapon(item, "use"); }
    }
    if (s.realityCheckPressed) {
      this.send({ t: "action", kind: "reality_check", slot: sel, dir });
      this.view3d.trigger("check"); this.audio.playFx("flash");
      if (item === "pocket_watch") this.watchUntil = nowMs + 2200;
    }
    if (s.interact) this.send({ t: "action", kind: "interact", slot: sel, dir });
    if (s.ping) this.send({ t: "action", kind: "ping", slot: sel, dir });
  }

  private updateCamera(dt: number, px: number, pz: number, state: "alive" | "down" | "dead", crouch: boolean, s: InputState) {
    const cam = this.camera;
    let tx = px, tz = pz, yaw = this.yaw, pitch = this.pitch, targetEye = crouch ? EYE_HEIGHT_CROUCH : EYE_HEIGHT, roll = 0;
    this.spectateName = undefined;
    if (state === "down") { targetEye = 0.45; roll = 0.45; pitch = clamp(pitch, -0.6, 0.5); }
    else if (state === "dead") {
      const others = this.interpP.sample().filter((p) => this.snapIds.has(p.id));
      const alive = others.filter((p) => p.state === "alive");
      const pool = alive.length ? alive : others;
      if (pool.length) {
        const t = pool[((this.spectateIdx % pool.length) + pool.length) % pool.length]!;
        tx = t.pos[0]; tz = t.pos[2]; yaw = t.yaw; pitch = t.pitch ?? 0; targetEye = t.crouch ? EYE_HEIGHT_CROUCH : EYE_HEIGHT;
        this.spectateName = this.lobbyPlayers.find((p) => p.id === t.id)?.name;
      }
    }
    this.eyeY += (targetEye - this.eyeY) * Math.min(1, dt * 10);
    this.shake = Math.max(0, this.shake - dt * 1.6);
    const collapse = this.snap?.collapse ?? 1;
    const tremor = collapse < 0.3 ? clamp((0.3 - collapse) / 0.3, 0, 1) : 0;
    const amp = this.shake * 0.05 + tremor * 0.012 + (this.roarT > 0 ? 0.03 : 0);
    const sx = (Math.random() - 0.5) * amp * 2, sy = (Math.random() - 0.5) * amp * 2;
    cam.position.set(tx + sx, this.eyeY + sy, tz + (Math.random() - 0.5) * amp * 2);
    cam.rotation.set(pitch + sy * 0.6, yaw + sx * 0.6, roll + (Math.random() - 0.5) * amp * 1.5);
    cam.updateMatrixWorld();
    void s;
  }
  private spectateName: string | undefined;
  private snapIds = new Set<string>();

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
      a.update(dt, { pos: [p.pos[0], 0, p.pos[2]], yaw: p.yaw, pitch: p.pitch ?? 0, headlamp: p.headlamp, crouch: p.crouch, state: p.state, distortion: p.distortion });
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

  private updateHud(dt: number, s: InputState, self: Snap["self"] | null, snap: Snap | null, selIdx: number, state: "alive" | "down" | "dead", level: Level) {
    if (!self || !snap) return;
    const lies = snap.hudOverride?.fakeTeammateHp;
    const roster = this.lobbyPlayers.filter((p) => p.id !== this.selfId).map((p) => ({
      id: p.id, name: p.name, connected: p.connected,
      state: (snap.players.find((q) => q.id === p.id)?.state ?? "alive") as "alive" | "down" | "dead", fakeHp: lies?.[p.id],
    }));
    const tags: TagView[] = [];
    for (const p of this.interpP.sample()) {
      if (!this.snapIds.has(p.id) || p.state === "dead") continue;
      const dx = p.pos[0] - this.pred!.x, dz = p.pos[2] - this.pred!.z, dist = Math.hypot(dx, dz);
      if (dist > 20 || dist < 0.8) continue;
      if (!hasLineOfSight(level, this.pred!.x, this.pred!.z, p.pos[0], p.pos[2])) continue;
      const [x, y, on] = this.project([p.pos[0], (p.crouch ? 1.45 : 2.0) + (p.state === "down" ? -1 : 0), p.pos[2]]);
      if (!on) continue;
      tags.push({ id: p.id, name: this.lobbyPlayers.find((q) => q.id === p.id)?.name ?? "?", x, y, state: p.state, fakeHp: lies?.[p.id], dist });
    }
    const markers: MarkerView[] = [];
    for (const p of this.pings) {
      const [x, y, on] = this.project(p.pos);
      markers.push({ id: p.id, label: p.label, x: clamp(x, 20, this.renderer.width - 20), y: clamp(y, 20, this.renderer.height - 20), onScreen: on, kind: p.kind });
    }
    const hs: HudState = {
      hp: self.hp, maxHp: self.maxHp, stamina: self.stamina, lucidity: self.lucidity, state, bleedMs: self.bleedMs ?? 0,
      hotbar: self.hotbar, sel: selIdx, pack: self.pack, packCap: self.packCap, carried: self.carried, banked: self.banked,
      prompt: self.prompt ?? "", collapse: snap.collapse, floor: this.floor, biomeName: biomeName(this.biome),
      fakeAmmo: this.fakeAmmo, fakeTeammateHp: lies, roster, tags, markers,
      rtt: this.net.rtt, fps: this.fps, showStats: meta.data.settings.showStats, checking: s.realityCheck,
      spectating: this.spectateName, offline: this.net.status !== "open", hasElevator: this.hasElevator,
    };
    this.hud.update(dt, hs);
    if (this.input.isMobile) this.input.setInteractPrompt(state === "dead" ? "Next" : /^(Applying|Stabilising)/.test(hs.prompt) ? null : shortPrompt(hs.prompt));
  }

  private updateElevatorPanel() {
    this.elevator.update(this.elevatorOpen ? this.elevData : null);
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
    const out: Array<{ floor: number; geometries: number; textures: number; programs: number }> = [];
    const seed = this.floorSeed;
    for (let i = 0; i < n; i++) {
      const f = floors ? floors[i % floors.length]! : this.floor;
      this.fm?.dispose(); this.fm = null;
      const lv = generateLevel(seed, f);
      const biome = biomeForFloor(f);
      this.renderer.applyBiome(this.scene, biome);
      this.fm = buildFloorMesh(lv, biome);
      this.scene.add(this.fm.group);
      this.mirrors.setPlanes(this.fm.mirrors);
      this.renderer.render(this.scene, this.camera, 0.016);
      const m = this.renderer.info();
      out.push({ floor: f, geometries: m.geometries, textures: m.textures, programs: m.programs });
    }
    return out;
  }
  sendRaw(m: ClientMsg) { this.net.send(m); }
  sceneStats() {
    let n = 0; this.scene.traverse(() => n++);
    return { objects: n, geometries: this.renderer.gl.info.memory.geometries, textures: this.renderer.gl.info.memory.textures };
  }
}

