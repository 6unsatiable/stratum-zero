import type { ClientMsg, EnemyId, ServerMsg } from "@stratum/shared";
import { Pad } from "./gamepad";
import { Hints } from "./hints";
import { Tutorial } from "./tutorial";
import { journal, type UnlockNotice } from "./journal";
import { chat, PHRASES, type Phrase } from "./chat";
import { BEAST_BY_ID, SUBTITLE_FX } from "./lore";
import { keyLabel, prefs } from "./prefs";
import { meta } from "./meta";
import type { RunTracker } from "./runTracker";
import { isMobileDevice } from "../engine/device";
import { Captions, relativeAngle } from "../ui/captions";
import { InnerVoice } from "../ui/innerVoice";
import { ChatFeed, ChatWheel } from "../ui/chatWheel";
import { MenuNav } from "../ui/menuNav";
import { Confirm, EndScreen, NetIndicator, ReconnectScreen, UnlockToasts } from "../ui/netUi";
import { RecapPanel, Scoreboard } from "../ui/recap";
import { Screens } from "../ui/screens";
import { lazyPanel } from "../ui/lazy";
import { TitleScreen, WarnScreen, creditsPanel, changelogPanel } from "../ui/title";
import { h } from "../ui/dom";
import "../ui/screens.css";

const settingsUi = lazyPanel(() => import("../ui/settingsUi"));
const helpUi = lazyPanel(() => import("../ui/helpUi"));
const journalUi = lazyPanel(() => import("../ui/journalUi"));

type Snap = Extract<ServerMsg, { t: "snapshot" }>;
type Fx = Extract<ServerMsg, { t: "fx" }>;

/** What the shell needs from the game. Kept as a narrow interface so game.ts stays small and the shell stays testable. */
export interface ShellHost {
  /** Title/menu became visible (music hook). */
  onTitle?(): void;
  /** true once an invite link or a resumed session is joining / in a room: the title must not cover it */
  inSession?(): boolean;
  openModal(title: string, content: HTMLElement): void;
  closeModal(): void;
  modalOpen(): boolean;
  applyAll(): void;
  /** leave the title and show the squad / descend panel; `code` focuses the join-code field */
  showLobby(focus?: "code"): void;
  startTraining(): void;
  daily(): void;
  mode(): "hub" | "run" | "ended";
  paused(): boolean;
  resume(): void;
  send(m: ClientMsg): void;
  sendPing(): void;
  names(): Map<string, string>;
  selfName(): string;
  selfId(): string;
  yaw(): number;
  leaveRoom(): void;
  retryJoin(): void;
  cycleSpectate(d: number): void;
  /** dead-miner role: nudge the spectated living teammate (server enforces 20 s cooldown) */
  haunt(kind: "flicker" | "knock"): void;
  pause(): void;
}

/** Everything that wraps the 3D game in menus, onboarding and accessibility. Owns no game state beyond UI. */
export class Shell {
  readonly warn = new WarnScreen();
  readonly title: TitleScreen;
  readonly screens = new Screens();
  readonly tutorial = new Tutorial();
  readonly hints = new Hints();
  readonly wheel = new ChatWheel();
  readonly feed = new ChatFeed();
  readonly captions = new Captions();
  readonly voice = new InnerVoice();
  readonly recap = new RecapPanel();
  readonly scoreboard = new Scoreboard();
  readonly reconnect = new ReconnectScreen();
  readonly endScreen = new EndScreen();
  readonly confirm = new Confirm();
  readonly toasts = new UnlockToasts();
  readonly netq = new NetIndicator();
  readonly pad = new Pad();
  readonly nav: MenuNav;
  private spect = h("div", { class: "spectbar hidden" });
  private spectName = h("b", null, "");
  private chatBtn = h("button", { class: "chatbtn hidden", type: "button", id: "chat-btn", "aria-label": "Quick chat" }, "CHAT");
  private sbBtn = h("button", { class: "chatbtn sbbtn hidden", type: "button", id: "sb-btn", "aria-label": "Squad scoreboard", style: { right: "calc(var(--u) * 39)" } }, "SQD");
  private chatHeldKey = false; private sbHeldKey = false; private sbToggle = false;
  private lastDarkAt = 0; private darkFor = 0;
  private seenTeammateDown = new Set<string>();
  private wasState: "alive" | "down" | "dead" = "alive";
  private lastPad = { start: false };
  private padWheelOn = false;
  /** a spectate-while-down toggle (interact) */
  watchingWhileDown = false;

  constructor(private host: ShellHost) {
    this.title = new TitleScreen({
      play: () => this.host.showLobby(), daily: () => this.host.daily(), coop: () => this.host.showLobby("code"), help: () => this.openHelp(), training: () => this.host.startTraining(),
      settings: () => this.openSettings(), bestiary: () => this.openBestiary(), journal: () => this.openLogs(), achievements: () => this.openAchievements(), credits: () => this.openCredits(), changelog: () => this.openChangelog(),
    });
    this.nav = new MenuNav(() => this.menuActive(), () => this.back());
    this.warn.onDone = () => { if (this.host.inSession?.()) return; this.title.show(); this.host.onTitle?.(); this.focusSoon(); };
    this.recap.onSpectate = () => this.recap.hide();
    this.reconnect.onLeave = () => { this.reconnect.hide(); host.leaveRoom(); };
    this.endScreen.onBack = () => { host.leaveRoom(); this.showTitle(); };
    this.endScreen.onRetry = () => host.retryJoin();
    this.spect.append(h("button", { class: "btn small", id: "spec-prev", type: "button", on: { click: () => host.cycleSpectate(-1) } }, "<"), this.spectName,
      h("button", { class: "btn small", id: "spec-next", type: "button", on: { click: () => host.cycleSpectate(1) } }, ">"),
      h("button", { class: "btn small", id: "spec-flicker", type: "button", title: "Flicker their lamp", on: { click: () => host.haunt("flicker") } }, "Flicker"),
      h("button", { class: "btn small", id: "spec-knock", type: "button", title: "A faint knock nearby", on: { click: () => host.haunt("knock") } }, "Knock"));
    this.chatBtn.addEventListener("click", () => { if (this.wheel.open) this.wheel.close(); else if (this.canChat()) this.wheel.show(); });
    this.chatBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.sbBtn.addEventListener("click", () => { this.sbToggle = !this.sbToggle; });
    this.sbBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    this.wheel.onPick = (p) => this.sendPhrase(p);
    chat.onLine((l) => this.feed.add(l.who, l.text, l.self));
    chat.onPing = () => host.sendPing();
    journal.onNotice = (n) => this.onNotice(n);
    window.addEventListener("keydown", (e) => this.keydown(e), true);
    window.addEventListener("keyup", (e) => this.keyup(e), true);
    window.addEventListener("mousemove", (e) => { if (this.wheel.open && document.pointerLockElement) this.wheel.nudge(e.movementX, e.movementY); });
    window.addEventListener("blur", () => { this.chatHeldKey = false; this.sbHeldKey = false; if (this.wheel.open) this.wheel.close(); });
  }

  /** DOM nodes the game must mount under #ui, in z-order. */
  get elements(): HTMLElement[] {
    return [this.title.el, this.recap.el, this.scoreboard.el, this.wheel.el, this.feed.el, this.captions.el, this.voice.el, this.tutorial.el, this.hints.el, this.spect, this.chatBtn, this.sbBtn, this.netq.el,
      this.reconnect.el, this.endScreen.el, this.confirm.el, this.toasts.el, this.screens.el, this.warn.el];
  }

  // ───────── start-up ─────────
  /** Show the photosensitivity notice (first launch) then the title; skipped when a share link or saved session goes straight to the lobby. */
  boot(directToLobby: boolean) {
    if (!prefs.data.photoAck) { this.warn.show(); this.focusSoon(); return; }
    if (directToLobby) return;
    this.title.show(); this.host.onTitle?.(); this.focusSoon();
  }
  focusSoon() { if (!isMobileDevice) setTimeout(() => this.nav.focusFirst(), 60); }
  showTitle() { void this.screens.wipe(() => { this.title.show(); this.host.onTitle?.(); this.focusSoon(); }); }

  // ───────── modals ─────────
  private menuReady = () => { this.focusSoon(); };
  openSettings() { this.host.openModal("Settings", settingsUi((m) => m.settingsPanel(() => this.host.applyAll()), this.menuReady)); }
  openHelp() { this.host.openModal("Controls & Rules", helpUi((m) => m.helpPanel(), this.menuReady)); }
  openBestiary() { this.host.openModal("Bestiary", journalUi((m) => m.bestiaryPanel(), this.menuReady)); }
  openLogs() { this.host.openModal("Mine Logs", journalUi((m) => m.logsPanel(), this.menuReady)); }
  openAchievements() { this.host.openModal("Achievements", journalUi((m) => m.achievementsPanel(), this.menuReady)); }
  openChangelog() { this.host.openModal("Changelog", changelogPanel()); }
  openCredits() { this.host.openModal("Credits", creditsPanel()); }

  // ───────── gating helpers ─────────
  /** true while a menu (not the miner) owns the keyboard */
  menuActive(): boolean {
    return this.host.mode() !== "run" || this.host.paused() || this.host.modalOpen() || this.recap.visible || this.confirm.visible || this.endScreen.visible || this.reconnect.visible || this.warn.visible || this.title.visible;
  }
  /** overlays that should stop gameplay input in a run */
  get blocking() { return this.confirm.visible || this.endScreen.visible || this.reconnect.visible || this.recap.visible; } // (a covering transition is handled per frame by the game loop)
  private back(): boolean {
    if (this.confirm.visible) { this.confirm.dismiss(); return true; }
    if (this.host.modalOpen()) { this.host.closeModal(); return true; }
    if (this.host.paused()) { this.host.resume(); return true; }
    return false;
  }
  private canChat() { return this.host.mode() === "run" && !this.host.paused() && !this.host.modalOpen() && !this.confirm.visible && !this.recap.visible; }

  // ───────── input ─────────
  private keydown(e: KeyboardEvent) {
    if (e.repeat) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA") && (t as HTMLInputElement).type !== "range") return;
    if (e.code === "Escape" && this.confirm.visible) { this.confirm.dismiss(); e.stopPropagation(); e.preventDefault(); return; }
    if (e.code === "Escape" && this.wheel.open) { this.wheel.close(); e.stopPropagation(); return; }
    if (this.host.mode() !== "run" || this.host.paused() || this.host.modalOpen() || this.confirm.visible) return;
    if (this.tutorial.active && !this.recap.visible) {
      // the mouse is captured during play, so the training card is also driven from the keyboard
      if (e.code === "Enter") { this.tutorial.next(); e.preventDefault(); return; }
      if (e.code === "Backspace") { this.tutorial.skip(); e.preventDefault(); return; }
    }
    const b = prefs.data.bindings;
    if (e.code === b.chat && !this.wheel.open && !this.recap.visible) { this.chatHeldKey = true; this.wheel.show(); e.preventDefault(); }
    else if (e.code === b.scoreboard) { this.sbHeldKey = true; e.preventDefault(); }
  }
  private keyup(e: KeyboardEvent) {
    const b = prefs.data.bindings;
    if (e.code === b.chat && this.chatHeldKey) { this.chatHeldKey = false; this.wheel.commit(); }
    else if (e.code === b.scoreboard) this.sbHeldKey = false;
  }

  sendPhrase(p: Phrase) { chat.send(p, this.host.selfName()); }

  // ───────── per frame ─────────
  /** Called every run frame (after the HUD). */
  frame(dt: number, c: { self: Snap["self"] | null; state: "alive" | "down" | "dead"; rtt: number; status: Parameters<NetIndicator["update"]>[1]; stale: number; tracker: RunTracker; floor: number; spectatorName?: string; mode: "hub" | "run" | "ended" }) {
    const run = c.mode === "run";
    // gamepad: pause, scoreboard hold, chat wheel
    const e = this.pad.edges();
    if (run) {
      if (e.start && !this.lastPad.start) { if (this.host.paused()) this.host.resume(); else if (!this.menuActive()) this.host.pause(); }
      if (e.chatHeld && !this.wheel.open && this.canChat() && !this.host.paused()) { this.wheel.show(); this.padWheelOn = true; }
      if (this.wheel.open && this.padWheelOn) { this.wheel.nudge(e.chatStick[0], e.chatStick[1], true); if (!e.chatHeld) { this.padWheelOn = false; this.wheel.commit(); } }
    }
    this.lastPad.start = e.start;
    this.pad.sel = c.self ? c.self.sel : 0;

    this.tutorial.tick();
    const scare = run && this.scareActive;
    document.body.classList.toggle("scare-window", scare);
    this.hints.suppressed = this.tutorial.active || this.screens.isCovered || scare;
    this.hints.tick(dt);

    // scoreboard (hold / toggle)
    const showSb = run && (this.sbHeldKey || this.sbToggle || e.backHeld) && !this.recap.visible;
    this.scoreboard.show(showSb);
    if (showSb) {
      const rtts = new Map<string, number>();
      this.scoreboard.update(c.tracker.summary(c.state).players, c.floor, c.tracker.elapsed, rtts);
    }
    // chat buttons (touch)
    const showTouch = run && isMobileDevice && !this.host.paused() && this.roster > 0; // alone there is nobody to call or to list
    this.chatBtn.classList.toggle("hidden", !showTouch); this.sbBtn.classList.toggle("hidden", !showTouch);
    // connection quality
    this.netq.update(c.rtt, c.status, c.stale, (run || this.host.mode() === "hub") && c.status !== "idle");
    // spectator bar
    const spec = run && (c.state === "dead" || (c.state === "down" && this.watchingWhileDown)) && !!c.spectatorName;
    this.spect.classList.toggle("hidden", !spec || this.recap.visible);
    if (spec) { this.spectName.textContent = c.spectatorName ?? ""; if (e.spectatePrev) this.host.cycleSpectate(-1); if (e.spectateNext) this.host.cycleSpectate(1); }
    if (c.state !== this.wasState) { this.wasState = c.state; if (c.state === "alive") this.watchingWhileDown = false; }
    // menu pad navigation (any screen where a menu owns focus)
    const mp = this.pad.menu();
    if (mp && this.menuActive()) this.nav.pad(mp);
  }

  private scareUntil = 0;
  /** teammates in the room (0 = alone): picks solo wording */
  private roster = 0;
  /** B06: true while a hostile is within 12 m or was seen in the last 6 s. */
  get scareActive(): boolean { return performance.now() < this.scareUntil; }
  noteHostileSeen(now = performance.now()) { this.scareUntil = Math.max(this.scareUntil, now + 6000); }
  onSnapshot(s: Snap, ctx: { headlamp: boolean; dt: number; roster: number; exhausted: boolean }) {
    const self = s.self, hp = this.hints;
    const solo = ctx.roster === 0; this.roster = ctx.roster;
    const now = performance.now();
    for (const e of s.entities) {
      if (e.archetype === "whisperer") continue;
      if (Math.hypot(e.pos[0] - self.pos[0], e.pos[2] - self.pos[2]) <= 12) { this.noteHostileSeen(now); break; }
    }
    if (!ctx.headlamp && self.state === "alive") { this.darkFor += ctx.dt; if (this.darkFor > 6) hp.trigger("dark", isMobileDevice ? "Darkness drains your Lucidity. Tap the bulb button to relight your headlamp." : `Darkness drains your Lucidity. Press ${keyLabel(prefs.data.bindings.lamp)} to relight your headlamp.`); } else this.darkFor = 0;
    if (self.lucidity < 70) hp.trigger("reality_hint", `${isMobileDevice ? "Hold the Eye button" : "Hold Right Mouse"} to Reality Check suspicious sights${solo ? "." : " with a clear-minded teammate."}`);
    if (self.lucidity < 55) hp.trigger("low_luc", solo ? "Your Lucidity is falling. Stand in flare light or take Rx Pills." : "Your Lucidity is falling. Stay near your squad, stand in flare light, or take Rx Pills.");
    if (self.lucidity < 30) hp.trigger("psychosis", solo ? "Psychosis: some of what you see is not there. Check it before you trust it." : "Psychosis: some of what you see is not there. Ask a teammate to Reality Check it before you trust it.");
    if (self.hp / self.maxHp < 0.35 && self.state === "alive") hp.trigger("low_hp", "You are badly hurt. A Med Kit heals you: select it and use it.");
    if (self.pack.length >= self.packCap) hp.trigger("pack_full", "Your pack is full. Bank at a Freight Elevator on an even floor to make room.");
    if (s.collapse < 0.3 && s.collapse > 0) hp.trigger("collapse", "The structure is failing. Head for the lift before the Foreman comes.");
    if (self.state === "down" && !solo) hp.trigger("down", `You are down. A teammate with a Med Kit can stabilise you before you bleed out. ${isMobileDevice ? "Tap the hand button" : `Press ${keyLabel(prefs.data.bindings.interact)}`} to watch your squad meanwhile.`);
    if (ctx.exhausted) hp.trigger("stamina", "Out of stamina. Walk or crouch to recover before you sprint again.");
    for (const e of s.entities) {
      const b = BEAST_BY_ID.get(e.archetype as EnemyId);
      // B08: never spoil a brand-new archetype's name or counter on first sight; wait until revealed
      if (b && journal.isRevealed(b.id)) hp.trigger(`beast_${b.id}`, `${b.name}: ${(solo && b.soloHint) || b.hint}`);
    }
    for (const p of s.players) {
      if (p.state === "down" && !this.seenTeammateDown.has(p.id)) { this.seenTeammateDown.add(p.id); hp.trigger("mate_down", `A teammate is down. Stand over them and hold ${isMobileDevice ? "the hand button" : keyLabel(prefs.data.bindings.interact)} with a Med Kit to bring them back.`); }
    }
    if (ctx.roster > 0) hp.trigger("squad_chat", isMobileDevice ? "Teammates around? The CHAT button has quick calls (try Raise lamp: if they answer, you both steady)." : `Teammates around? Hold ${keyLabel(prefs.data.bindings.chat)} for the quick-chat wheel (try Raise lamp: if they answer, you both steady), or press ${keyLabel(prefs.data.bindings.ping)} to ping.`);
  }
  hintBreaker() { this.hints.trigger("breaker", isMobileDevice ? "Find the breaker fuse and seat it at the panel to unlock the exit." : `Find the breaker fuse and press ${keyLabel(prefs.data.bindings.interact)} at the panel to unlock the exit.`); }
  /** C4 onboarding: four non-blocking event toasts (first pickup / sighting / low stamina / lucidity < 60). */
  hintFirstPickup() { this.hints.trigger("ob_pickup", `Loot goes in your pack. Only banked loot is safe: the elevator banks it.`); }
  /** A first-ever player is told how to move and act: nothing else in a normal run says it (Training is optional and tucked away). */
  hintBasics() {
    const k = (a: Parameters<typeof keyLabel>[0]) => keyLabel(a), b = prefs.data.bindings;
    this.hints.trigger("ob_move", isMobileDevice ? "Left thumb walks (push to the rim to run). Right thumb looks around." : `Walk with ${k(b.forward)} ${k(b.left)} ${k(b.back)} ${k(b.right)}, look with the mouse, hold ${k(b.sprint)} to run.`, undefined, true);
    this.hints.trigger("ob_act", isMobileDevice ? "The big button swings. The hand button picks things up and works doors and panels." : `Left click swings. ${k(b.interact)} picks things up and works doors and panels. ${k(b.lamp)} is your lamp.`, undefined, true);
  }
  markOnboardSeen() { for (const id of ["ob_move", "ob_act", "ob_pickup", "ob_sight", "ob_stamina", "ob_luc", "ob_lamp", "ob_rollcall"]) prefs.markHint(id); }
  onboardTick(c: { stamina: number; lucidity: number; nearestEnemy: number }) {
    if (c.nearestEnemy < 16) this.hints.trigger("ob_sight", isMobileDevice ? `Something is out there. Tap the big button to swing, back away from the light, and hold the eye button to check if it is real.` : `Something is out there. Swing with left mouse, back away from the light, and hold Right Mouse to check if it is real.`);
    if (c.stamina < 20) this.hints.trigger("ob_stamina", "Out of breath. Sprinting drains stamina and makes noise. Stop to recover.");
    if (c.lucidity < 85) this.hints.trigger("ob_lamp", isMobileDevice ? "Your headlamp is your nerve. Tap the bulb button to toggle it, double-tap for Low (short sight, quieter) or Bright (see far, noticed from farther). Darkness drains Lucidity." : `Your headlamp is your nerve. Press ${keyLabel(prefs.data.bindings.lamp)} to toggle it, ${keyLabel(prefs.data.bindings.lampLow)} for Low (short sight, quieter) or Bright (see far, noticed from farther). Darkness drains Lucidity.`);
    if (c.lucidity < 60) this.hints.trigger("ob_luc", "Lucidity is slipping. Keep the lamp lit, stay near flares and teammates. Low Lucidity makes the mine lie.");
  }
  /** First Roll Call (pre-lift head count): taught by doing, once. */
  hintRadio() { this.hints.trigger("ob_radio", `Unsure if something is real? Point at it and ${isMobileDevice ? "tap RADIO" : `press ${keyLabel(prefs.data.bindings.radio)}`}. It costs lamp and makes noise.`); }
  hintRollCall() { this.hints.trigger("ob_rollcall", "Roll Call: before the lift leaves, count your squad out loud. If the count is one too many, one of them is not a miner."); }
  hintElevator() { this.hints.trigger("elevator", isMobileDevice ? "Freight Elevator: Bank saves your loot, Push goes deeper for a bigger multiplier, Extract ends the run with your haul. Unbanked loot dies with you." : "Freight Elevator: B banks your loot, N pushes deeper, X extracts. Unbanked loot dies with you."); this.tutorial.noteElevator(); }
  hintFakeCrate() { this.hints.trigger("fake_crate", "That crate was a hallucination. A Pocket Watch makes fake loot jitter before you open it."); }
  spectBarHide() { this.spect.classList.add("hidden"); }
  resetRun() { this.seenTeammateDown.clear(); this.darkFor = 0; this.scareUntil = 0; document.body.classList.remove("scare-window"); journal.beginRun(); this.watchingWhileDown = false; this.sbToggle = false; this.feed.clear(); this.captions.clear(); this.voice.clear(); this.wheel.close(); this.hints.clear(); }

  // ───────── captions ─────────
  private captionMode() { return meta.data.settings.subtitles ? prefs.data.captions : "off"; }
  /** hallucination sound: always captioned when captions are on, with a direction arrow */
  captionHallu(soundId: string, offset: [number, number, number], text: string) {
    if (this.captionMode() === "off") return;
    const r = relativeAngle(offset, this.host.yaw());
    this.captions.add(text, r.close ? undefined : r.angle, "phantom");
  }
  /** real sounds (fx events); only in "all" mode */
  captionFx(m: Fx, self: [number, number] | null) {
    if (this.captionMode() !== "all") return;
    const text = SUBTITLE_FX[m.kind]; if (!text) return;
    if (m.kind === "pickup" || m.kind === "flash" || m.kind === "hurt") return; // your own feedback, nothing to locate
    let angle: number | undefined;
    if (m.pos && self) {
      const dx = m.pos[0] - self[0], dz = m.pos[2] - self[1];
      if (Math.hypot(dx, dz) > 45) return;
      const r = relativeAngle([dx, 0, dz], this.host.yaw()); angle = r.close ? undefined : r.angle;
    }
    this.captions.add(text, angle, "real");
  }

  // ───────── notices ─────────
  private onNotice(n: UnlockNotice) {
    if (this.host.mode() === "run") return; // marks and journal entries are listed on the death card, never popped mid-run
    this.toasts.drop = () => this.recap.visible || this.endScreen.visible;
    this.toasts.hold = () => this.scareActive || this.screens.isActive || !!document.querySelector(".pause:not(.hidden), .modal:not(.hidden), #trade-panel:not(.hidden), #note-card:not(.hidden)") /* a scare, pause menu, dialog, or a trade / bench / altar panel or note card owns the screen: queue marks until it closes */
    this.toasts.show(n);
  }
  /** server pushes (achievement / bestiary / chat) are accepted structurally */
  onServerMsg(m: ServerMsg) {
    journal.onServerMsg(m);
    chat.onServerMsg(m, this.host.selfId());
  }
}
export { PHRASES };
