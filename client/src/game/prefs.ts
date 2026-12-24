/**
 * Extended player preferences (graphics extras, controls, accessibility, onboarding flags).
 * Kept apart from meta.ts (which owns volume / sensitivity / jitter / res scale / subtitles) so the two never conflict.
 * Everything is persisted in localStorage and applied live through `prefs.subscribe`.
 */

import { DEFAULT_PAD_MAP, sanitizePadMap, type PadAction, type PadPreset } from "./padProfile";
export type ActionId = "forward" | "back" | "left" | "right" | "sprint" | "crouch" | "lamp" | "lampLow" | "interact" | "use" | "ping" | "radio" | "chat" | "scoreboard" | "slot1" | "slot2" | "slot3" | "slot4" | "drop";
export type ColorMode = "off" | "deuteranopia" | "protanopia" | "tritanopia" | "mono";
/** Scares: 0 full, 1 soft, 2 off. Mirrors shared `ScarePref`; the server applies it per player (`prefs` message + `join.scare`). */
export type ScareLevel = 0 | 1 | 2;
export const SCARE_LABELS: readonly string[] = ["Full", "Soft", "Off"];
export const SCARE_HELP: readonly string[] = [
  "The mine as designed, jump scares included.",
  "Jump scares are gentler: shorter drain, slower hits, no flash or camera punch.",
  "Nothing lunges at you. Dens become plain supply caches.",
];
/** Anything unknown becomes Full (0): never silently soften or disable scares from corrupt data. */
export const normScare = (v: unknown): ScareLevel => (v === 1 || v === 2 ? v : 0);

export type CaptionMode = "off" | "hallucinations" | "all";

export const ACTIONS: Array<{ id: ActionId; label: string }> = [
  { id: "forward", label: "Move forward" }, { id: "back", label: "Move back" }, { id: "left", label: "Strafe left" }, { id: "right", label: "Strafe right" },
  { id: "sprint", label: "Sprint" }, { id: "crouch", label: "Crouch" }, { id: "lamp", label: "Headlamp" }, { id: "lampLow", label: "Lamp low / bright" }, { id: "interact", label: "Interact / loot / revive" },
  { id: "use", label: "Use item" }, { id: "ping", label: "Ping" }, { id: "radio", label: "Ask the radio (solo)" }, { id: "chat", label: "Quick-chat wheel (hold)" }, { id: "scoreboard", label: "Squad scoreboard (hold)" },
  { id: "slot1", label: "Hotbar 1" }, { id: "slot2", label: "Hotbar 2" }, { id: "slot3", label: "Hotbar 3" }, { id: "slot4", label: "Hotbar 4" },
  { id: "drop", label: "Drop item (Shift = pack)" },
];

export const DEFAULT_BINDINGS: Record<ActionId, string> = {
  forward: "KeyW", back: "KeyS", left: "KeyA", right: "KeyD", sprint: "ShiftLeft", crouch: "KeyC", lamp: "KeyF", lampLow: "KeyB", interact: "KeyE", use: "KeyQ", ping: "KeyV", radio: "KeyR",
  chat: "KeyG", scoreboard: "Tab", slot1: "Digit1", slot2: "Digit2", slot3: "Digit3", slot4: "Digit4", drop: "KeyZ",
};

export interface Prefs {
  // graphics
  fov: number; dither: number; brightness: number; viewBob: number; fxIntensity: number; /** 3D monster models (off = sprites only) */ monsterModels: boolean;
  // controls
  invertY: boolean; leftHanded: boolean; buttonSize: number; gamepadSens: number; gamepadSensX: number; gamepadSensY: number; gamepadDeadzone: number; gamepadPreset: PadPreset; gamepadVibStrength: number; gamepadMap: Record<PadAction, number>;
  bindings: Record<ActionId, string>;
  // accessibility
  reducedFlicker: boolean; reducedShake: boolean; haptics: boolean; aimAssist: boolean; captions: CaptionMode; colorMode: ColorMode; textScale: number;
  sprintToggle: boolean; crouchHold: boolean; realityToggle: boolean; hints: boolean; highContrast: boolean;
  // onboarding / flags
  scare: ScareLevel; /** true once the player picked a Scares level themselves (so onboarding never overrides it) */ scareChosen: boolean;
  /** proximity voice chat (beta): off until the player turns it on, since it uses the microphone */ voiceChat: boolean;
  /** let the dark replay a few seconds of my voice to the squad (or to me, alone); needs voice chat */ voiceEcho: boolean;
  photoAck: boolean; tutorialDone: boolean; hintsSeen: string[]; seenTitleIntro: boolean;
}

const KEY = "stratum-zero/prefs/v1";

export const DEFAULT_PREFS: Prefs = {
  fov: 74, dither: 1, brightness: 0.5, viewBob: 1, fxIntensity: 1, monsterModels: true,
  invertY: false, leftHanded: false, buttonSize: 1, gamepadSens: 1, gamepadSensX: 1, gamepadSensY: 1, gamepadDeadzone: 0.18, gamepadPreset: "default", gamepadVibStrength: 1, gamepadMap: { ...DEFAULT_PAD_MAP }, bindings: { ...DEFAULT_BINDINGS },
  reducedFlicker: false, reducedShake: false, haptics: true, aimAssist: true, captions: "hallucinations", colorMode: "off", textScale: 1,
  sprintToggle: false, crouchHold: false, realityToggle: false, hints: true, highContrast: false,
  scare: 0, scareChosen: false, voiceChat: false, voiceEcho: false,
  photoAck: false, tutorialDone: false, hintsSeen: [], seenTitleIntro: false,
};

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);

export function loadPrefs(): Prefs {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) raw = parsed as Record<string, unknown>;
  } catch { /* corrupt -> defaults */ }
  const d = DEFAULT_PREFS;
  const b = (raw.bindings && typeof raw.bindings === "object" ? raw.bindings : {}) as Record<string, unknown>;
  const bindings = { ...DEFAULT_BINDINGS };
  for (const a of ACTIONS) { const v = b[a.id]; if (typeof v === "string" && /^[A-Za-z0-9]{1,24}$/.test(v)) bindings[a.id] = v; }
  const cm = raw.colorMode, cap = raw.captions;
  return {
    fov: num(raw.fov, 60, 100, d.fov), dither: num(raw.dither, 0, 1, d.dither), brightness: num(raw.brightness, 0, 1, d.brightness), viewBob: num(raw.viewBob, 0, 1.5, d.viewBob), fxIntensity: num(raw.fxIntensity, 0, 1.5, d.fxIntensity), monsterModels: bool(raw.monsterModels, true),
    invertY: bool(raw.invertY, false), leftHanded: bool(raw.leftHanded, false), buttonSize: num(raw.buttonSize, 0.8, 1.4, 1),
    gamepadSens: num(raw.gamepadSens, 0.4, 2.5, 1),
    gamepadSensX: num(raw.gamepadSensX, 0.4, 2.5, 1),
    gamepadSensY: num(raw.gamepadSensY, 0.4, 2.5, 1),
    gamepadDeadzone: num(raw.gamepadDeadzone, 0.05, 0.4, d.gamepadDeadzone),
    gamepadPreset: raw.gamepadPreset === "southpaw" || raw.gamepadPreset === "legacy" ? raw.gamepadPreset : "default",
    gamepadVibStrength: num(raw.gamepadVibStrength, 0, 1, 1),
    gamepadMap: sanitizePadMap(raw.gamepadMap),
    bindings,
    reducedFlicker: bool(raw.reducedFlicker, false), reducedShake: bool(raw.reducedShake, false), haptics: bool(raw.haptics, true), aimAssist: bool(raw.aimAssist, true),
    captions: cap === "off" || cap === "all" || cap === "hallucinations" ? cap : d.captions,
    colorMode: cm === "deuteranopia" || cm === "protanopia" || cm === "tritanopia" || cm === "mono" ? cm : "off",
    textScale: num(raw.textScale, 0.85, 1.5, 1), sprintToggle: bool(raw.sprintToggle, false), crouchHold: bool(raw.crouchHold, false),
    realityToggle: bool(raw.realityToggle, false), hints: bool(raw.hints, true), highContrast: bool(raw.highContrast, false),
    scare: normScare(raw.scare), scareChosen: bool(raw.scareChosen, false), voiceChat: bool(raw.voiceChat, false), voiceEcho: bool(raw.voiceEcho, false),
    photoAck: bool(raw.photoAck, false), tutorialDone: bool(raw.tutorialDone, false), seenTitleIntro: bool(raw.seenTitleIntro, false),
    hintsSeen: Array.isArray(raw.hintsSeen) ? raw.hintsSeen.filter((x): x is string => typeof x === "string").slice(0, 200) : [],
  };
}

class PrefStore {
  data: Prefs = loadPrefs();
  private subs = new Set<(p: Prefs) => void>();
  private prevAck = this.data.photoAck;
  private scareSubs = new Set<(s: ScareLevel) => void>();
  /** Listen for Scares changes (the game sends `prefs` from here). Not fired on load: send `prefs.data.scare` in `join`. */
  onScare(f: (s: ScareLevel) => void) { this.scareSubs.add(f); return () => { this.scareSubs.delete(f); }; }
  /** Player-chosen Scares level (Settings). */
  setScare(v: ScareLevel) {
    const n = normScare(v), changed = n !== this.data.scare;
    this.data.scare = n; this.data.scareChosen = true; this.save();
    if (changed) this.scareSubs.forEach((f) => f(n));
  }
  save() {
    // The first-launch photosensitivity screen's "Reduce flashing and shake" button sets both reduce flags together with photoAck:
    // treat that as choosing Soft scares, unless the player already picked a level.
    if (!this.prevAck && this.data.photoAck) {
      if (this.data.reducedFlicker && this.data.reducedShake && !this.data.scareChosen && this.data.scare === 0) { this.data.scare = 1; queueMicrotask(() => this.scareSubs.forEach((f) => f(1))); }
    }
    this.prevAck = this.data.photoAck;
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* private mode */ } this.subs.forEach((f) => f(this.data));
  }
  subscribe(f: (p: Prefs) => void) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  set<K extends keyof Prefs>(k: K, v: Prefs[K]) { this.data[k] = v; this.save(); }
  bind(action: ActionId, code: string) {
    // a key may only drive one action: swap with whoever had it
    for (const a of ACTIONS) if (a.id !== action && this.data.bindings[a.id] === code) this.data.bindings[a.id] = this.data.bindings[action];
    this.data.bindings[action] = code; this.save();
  }
  resetBindings() { this.data.bindings = { ...DEFAULT_BINDINGS }; this.save(); }
  hintSeen(id: string) { return this.data.hintsSeen.includes(id); }
  markHint(id: string) { if (!this.data.hintsSeen.includes(id)) { this.data.hintsSeen.push(id); this.save(); } }
  /** Wipe onboarding flags (training replay). */
  resetOnboarding() { this.data.hintsSeen = []; this.data.tutorialDone = false; this.save(); }
}
export const prefs = new PrefStore();

/** Human-readable key label for the controls screens. */
export function keyLabel(code: string): string {
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  const m: Record<string, string> = { ShiftLeft: "L-Shift", ShiftRight: "R-Shift", ControlLeft: "L-Ctrl", ControlRight: "R-Ctrl", AltLeft: "L-Alt", Space: "Space", Tab: "Tab", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", CapsLock: "Caps", Backquote: "`" };
  return m[code] ?? code;
}

/** Push prefs that live in CSS (text size, colour-blind palette, motion) onto the document. */
export function applyPrefsToDom(p: Prefs = prefs.data) {
  const r = document.documentElement, b = document.body;
  r.style.setProperty("--tscale", String(p.textScale));
  for (const m of ["deuteranopia", "protanopia", "tritanopia", "mono"]) b.classList.toggle(`cb-${m}`, p.colorMode === m);
  b.classList.toggle("reduce-flicker", p.reducedFlicker);
  b.classList.toggle("reduce-shake", p.reducedShake);
  b.classList.toggle("hi-contrast", p.highContrast);
}
