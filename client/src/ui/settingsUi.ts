import { meta } from "../game/meta";
import { ACTIONS, DEFAULT_PREFS, SCARE_HELP, SCARE_LABELS, keyLabel, normScare, prefs, type CaptionMode, type ColorMode } from "../game/prefs";
import { isMobileDevice } from "../engine/device";
import { h, clear } from "./dom";
import { DEFAULT_PAD_MAP, detectPadKind } from "../game/padProfile";

/**
 * Tabbed settings: Graphics / Audio / Controls / Access. Every control writes straight into the persisted stores and calls
 * `onChange`, so the game applies the new value on the spot (no "Apply" button).
 */
type TabId = "graphics" | "audio" | "controls" | "access";
let lastTab: TabId = "graphics";
function ensureStyle() {
  if (document.getElementById("p9-settings-css")) return;
  const st = document.createElement("style"); st.id = "p9-settings-css";
  st.textContent = "#s-scare .seg{display:grid;grid-template-columns:repeat(3,1fr)}#s-scare .segbtn{min-height:44px}.set-tabs .tab{min-height:44px}";
  document.head.append(st);
}

export function settingsPanel(onChange: () => void, opts: { startTab?: TabId } = {}): HTMLElement {
  ensureStyle();
  const s = meta.data.settings, p = prefs.data;
  const commitMeta = () => { meta.save(); onChange(); };
  const commitPrefs = () => { prefs.save(); onChange(); };
  const body = h("div", { class: "set-body", role: "tabpanel" });
  const tabs = h("div", { class: "set-tabs", role: "tablist" });

  const slider = (id: string, label: string, desc: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt: (v: number) => string, commit: () => void) => {
    const val = h("span", { class: "sval" }, fmt(get()));
    const inp = h("input", { type: "range", id, min: String(min), max: String(max), step: String(step), value: String(get()), "aria-label": label });
    inp.addEventListener("input", () => { set(Number(inp.value)); val.textContent = fmt(get()); commit(); });
    return h("label", { class: "srow" }, h("span", { class: "sl" }, label, desc ? h("small", null, desc) : null), inp, val);
  };
  const toggle = (id: string, label: string, desc: string, get: () => boolean, set: (v: boolean) => void, commit: () => void) => {
    const b = h("button", { class: `toggle${get() ? " on" : ""}`, id, type: "button", role: "switch", "aria-checked": String(get()) }, get() ? "ON" : "OFF");
    b.addEventListener("click", () => { set(!get()); b.classList.toggle("on", get()); b.textContent = get() ? "ON" : "OFF"; b.setAttribute("aria-checked", String(get())); commit(); });
    return h("div", { class: "srow" }, h("span", { class: "sl" }, label, desc ? h("small", null, desc) : null), b);
  };
  const choice = <T extends string>(id: string, label: string, desc: string, opts2: Array<[T, string]>, get: () => T, set: (v: T) => void, commit: () => void) => {
    const wrap = h("div", { class: "seg", role: "radiogroup", "aria-label": label });
    const paint = () => { for (const c of Array.from(wrap.children)) { const on = (c as HTMLElement).dataset.v === get(); c.classList.toggle("on", on); c.setAttribute("aria-checked", String(on)); } };
    for (const [v, t] of opts2) wrap.append(h("button", { class: "segbtn", type: "button", role: "radio", "data-v": v, on: { click: () => { set(v); paint(); commit(); } } }, t));
    paint();
    return h("div", { class: "srow col", id }, h("span", { class: "sl" }, label, desc ? h("small", null, desc) : null), wrap);
  };
  /** keep the Scares description in step with the selection without a full re-render */
  const descScare = () => { const el = body.querySelector("#s-scare .sl small"); if (el) el.textContent = SCARE_HELP[normScare(p.scare)] ?? ""; };
  const head = (t: string) => h("div", { class: "shead" }, t);

  const graphics = () => [
    head("Image"),
    slider("s-res", "Render scale", "Lower is chunkier and faster", 0.35, 1, 0.05, () => s.renderScale, (v) => (s.renderScale = v), (v) => Math.round(v * 100) + "% " + (v < 0.5 ? "chunky" : v < 0.75 ? "classic" : "crisp"), commitMeta),
    slider("s-bright", "Brightness", "Raise it if your screen is dim", 0, 1, 0.05, () => p.brightness, (v) => (p.brightness = v), (v) => Math.round(v * 100) + "%", commitPrefs),
    slider("s-dither", "Dither strength", "Bayer pattern vs flat colour bands", 0, 1, 0.05, () => p.dither, (v) => (p.dither = v), (v) => (v <= 0.02 ? "off" : Math.round(v * 100) + "%"), commitPrefs),
    toggle("s-jitter", "Vertex jitter", "PS1-style wobbling geometry", () => s.jitter, (v) => (s.jitter = v), commitMeta),
    slider("s-fov", "Field of view", "Wider sees more, bends the edges", 60, 100, 1, () => p.fov, (v) => (p.fov = v), (v) => `${Math.round(v)} deg`, commitPrefs),
    slider("s-bob", "View bob", "Head and tool sway while walking", 0, 1.5, 0.05, () => p.viewBob, (v) => (p.viewBob = v), (v) => (v <= 0.02 ? "off" : Math.round(v * 100) + "%"), commitPrefs),
    slider("s-fxi", "Effects intensity", "Hit juice, camera kick and screen punch", 0, 1.5, 0.05, () => p.fxIntensity, (v) => (p.fxIntensity = v), (v) => (v <= 0.02 ? "off" : Math.round(v * 100) + "%"), commitPrefs),
    toggle("s-models3d", "3D monsters", "Models for the nearest monsters; off keeps the flat ink sprites (also used on low-end phones)", () => p.monsterModels, (v) => (p.monsterModels = v), commitPrefs),
    // iPhones have no fullscreen button for web pages: the home screen icon is the only way to lose the browser bars
    /iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator as Navigator & { standalone?: boolean }).standalone ? h("div", { class: "hint", id: "s-a2hs" }, "For full screen: tap Share in Safari, then Add to Home Screen.") : null,
    head("Overlay"),
    toggle("s-stats", "Show ping / FPS", "Network and frame stats", () => s.showStats, (v) => (s.showStats = v), commitMeta),
  ];
  const audio = () => [
    head("Volume"),
    slider("s-vol", "Master volume", "", 0, 1, 0.01, () => s.volume, (v) => (s.volume = v), (v) => Math.round(v * 100) + "%", commitMeta),
    slider("s-music", "Music volume", "Adaptive score", 0, 1, 0.01, () => s.musicVolume, (v) => (s.musicVolume = v), (v) => Math.round(v * 100) + "%", commitMeta),
    slider("s-sfx", "SFX volume", "Effects and ambience", 0, 1, 0.01, () => s.sfxVolume, (v) => (s.sfxVolume = v), (v) => Math.round(v * 100) + "%", commitMeta),
    toggle("s-mute", "Mute all audio", "Also toggled with the M key", () => s.muted, (v) => (s.muted = v), commitMeta),
    head("Voice chat"),
    toggle("s-voice", "Proximity voice chat (beta)", "Talk to nearby teammates. Uses your microphone. H mutes you in a run.", () => p.voiceChat, (v) => (p.voiceChat = v), commitPrefs),
    toggle("s-voice-echo", "Let the mine borrow my voice", "Something down there may repeat a few seconds of what you said. Kept only in memory on your squad's devices, never uploaded. Needs voice chat.", () => p.voiceEcho, (v) => (p.voiceEcho = v), commitPrefs),
    h("div", { class: "hint", id: "settings-audio-extra" }, "Sounds are generated live. Spatial audio works best on headphones."),
  ];
  const controls = () => {
    const out: Array<HTMLElement | null> = [
      head("Look"),
      slider("s-sens", "Mouse sensitivity", "", 0.2, 3, 0.05, () => s.sensitivity, (v) => (s.sensitivity = v), (v) => v.toFixed(2) + "x", commitMeta),
      isMobileDevice ? slider("s-tsens", "Touch look sensitivity", "", 0.3, 3, 0.05, () => s.touchSensitivity, (v) => (s.touchSensitivity = v), (v) => v.toFixed(2) + "x", commitMeta) : null,
      toggle("s-assist", "Aim assist", "Touch and controller only: eases the reticle onto what you are aiming at", () => p.aimAssist, (v) => (p.aimAssist = v), commitPrefs),
      toggle("s-invert", "Invert Y axis", "Push up to look down", () => p.invertY, (v) => (p.invertY = v), commitPrefs),
      head("Hold or toggle"),
      toggle("s-sprint-toggle", "Toggle sprint", "Tap once to run until you stop", () => p.sprintToggle, (v) => (p.sprintToggle = v), commitPrefs),
      toggle("s-crouch-hold", "Hold to crouch", "Off: press once to crouch, again to stand", () => p.crouchHold, (v) => (p.crouchHold = v), commitPrefs),
      toggle("s-reality-toggle", "Toggle Reality Check", "Off: hold the button while checking", () => p.realityToggle, (v) => (p.realityToggle = v), commitPrefs),
    ];
    if (isMobileDevice) {
      out.push(head("Touch layout"),
        toggle("s-lefty", "Left-handed layout", "Swaps the thumbstick and the buttons", () => p.leftHanded, (v) => (p.leftHanded = v), commitPrefs),
        slider("s-btnsize", "Button size", "", 0.8, 1.4, 0.05, () => p.buttonSize, (v) => (p.buttonSize = v), (v) => Math.round(v * 100) + "%", commitPrefs));
    }
    out.push(head("Controller"),
      choice<"default" | "southpaw" | "legacy">("s-pad-preset", "Layout preset", "Stick & movement layout",
        [["default", "Default"], ["southpaw", "Southpaw"], ["legacy", "Legacy"]],
        () => p.gamepadPreset, (v) => { p.gamepadPreset = v; }, commitPrefs),
      slider("s-pad-sens", "Look speed", "Right stick overall", 0.4, 2.5, 0.05, () => p.gamepadSens, (v) => (p.gamepadSens = v), (v) => v.toFixed(2) + "x", commitPrefs),
      slider("s-pad-sens-x", "Look speed X", "Horizontal multiplier", 0.4, 2.5, 0.05, () => p.gamepadSensX, (v) => (p.gamepadSensX = v), (v) => v.toFixed(2) + "x", commitPrefs),
      slider("s-pad-sens-y", "Look speed Y", "Vertical multiplier", 0.4, 2.5, 0.05, () => p.gamepadSensY, (v) => (p.gamepadSensY = v), (v) => v.toFixed(2) + "x", commitPrefs),
      slider("s-pad-dead", "Stick dead zone", "Raise it if the view drifts", 0.05, 0.4, 0.01, () => p.gamepadDeadzone, (v) => (p.gamepadDeadzone = v), (v) => Math.round(v * 100) + "%", commitPrefs),
      slider("s-pad-vib", "Vibration strength", "Scaled with haptics toggle", 0, 1, 0.05, () => p.gamepadVibStrength, (v) => (p.gamepadVibStrength = v), (v) => Math.round(v * 100) + "%", commitPrefs),
      (() => {
        const list = navigator.getGamepads?.();
        let active: Gamepad | null = null;
        if (list) for (const g of list) { if (g && g.connected) { active = g; break; } }
        const label = active ? `Connected: ${detectPadKind(active.id).toUpperCase()} (${active.id.slice(0, 36)})` : "No controller detected — press any button on your pad";
        return h("div", { class: "hint", id: "pad-live-status" }, label);
      })(),
      h("button", { class: "btn small", id: "reset-pad-binds", type: "button", on: { click: () => { p.gamepadMap = { ...DEFAULT_PAD_MAP }; p.gamepadPreset = DEFAULT_PREFS.gamepadPreset; p.gamepadSens = DEFAULT_PREFS.gamepadSens; p.gamepadSensX = DEFAULT_PREFS.gamepadSensX; p.gamepadSensY = DEFAULT_PREFS.gamepadSensY; p.gamepadDeadzone = DEFAULT_PREFS.gamepadDeadzone; p.gamepadVibStrength = DEFAULT_PREFS.gamepadVibStrength; commitPrefs(); render(); } } }, "Reset controller settings"));
    if (!isMobileDevice) out.push(head("Key bindings"), bindingsTable(), h("button", { class: "btn small", id: "reset-binds", type: "button", on: { click: () => { prefs.resetBindings(); onChange(); render(); } } }, "Reset to defaults"));
    return out;
  };
  const access = () => [
    head("Photosensitivity"),
    toggle("s-flicker", "Reduce flicker and flashing", "Steadier lamp, dimmer screen flashes, no strobing", () => p.reducedFlicker, (v) => (p.reducedFlicker = v), commitPrefs),
    toggle("s-shake", "Reduce camera shake", "Calmer hits, tremors and roars", () => p.reducedShake, (v) => (p.reducedShake = v), commitPrefs),
    toggle("s-haptics", "Haptics and vibration", "Tactile pulses on hits, damage, pickups and low health", () => p.haptics, (v) => (p.haptics = v), commitPrefs),
    head("Scares"),
    choice<"0" | "1" | "2">("s-scare", "Jump scares", SCARE_HELP[normScare(p.scare)]!, [["0", SCARE_LABELS[0]!], ["1", SCARE_LABELS[1]!], ["2", SCARE_LABELS[2]!]],
      () => String(normScare(p.scare)) as "0" | "1" | "2", (v) => prefs.setScare(normScare(Number(v))), () => { onChange(); descScare(); }),
    head("Captions"),
    choice<CaptionMode>("s-captions", "Sound captions", "Direction arrows show where a sound came from", [["off", "Off"], ["hallucinations", "Phantom sounds"], ["all", "All sounds"]],
      () => (s.subtitles ? p.captions === "all" ? "all" : "hallucinations" : "off"),
      (v) => { s.subtitles = v !== "off"; p.captions = v; meta.save(); }, commitPrefs),
    head("Vision"),
    choice<ColorMode>("s-color", "Colour-blind HUD", "Re-colours health, Lucidity and alerts", [["off", "Off"], ["deuteranopia", "Deuter."], ["protanopia", "Protan."], ["tritanopia", "Tritan."], ["mono", "Mono"]], () => p.colorMode, (v) => (p.colorMode = v), commitPrefs),
    toggle("s-contrast", "High contrast text", "Solid backing behind small text", () => p.highContrast, (v) => (p.highContrast = v), commitPrefs),
    slider("s-text", "Text size", "", 0.85, 1.5, 0.05, () => p.textScale, (v) => (p.textScale = v), (v) => Math.round(v * 100) + "%", commitPrefs),
    toggle("s-highvis", "High-visibility enemies", "Keeps monsters and teammates clear at a distance instead of fading into the dark", () => { try { return localStorage.getItem("sz_highvis_enemies") === "1"; } catch { return false; } }, (v) => { try { localStorage.setItem("sz_highvis_enemies", v ? "1" : "0"); } catch { /* private mode */ } }, () => {}),
    head("Guidance"),
    toggle("s-hints", "Contextual hints", "One-time tips the first time something happens", () => p.hints, (v) => (p.hints = v), commitPrefs),
    h("button", { class: "btn small", id: "reset-hints", type: "button", on: { click: () => { prefs.resetOnboarding(); onChange(); render(); } } }, "Replay training and hints"),
  ];

  let cancelCapture: (() => void) | null = null;
  function bindingsTable(): HTMLElement {
    const t = h("div", { class: "binds" });
    for (const a of ACTIONS) {
      const btn = h("button", { class: "keycap", id: `bind-${a.id}`, type: "button" }, keyLabel(p.bindings[a.id]));
      btn.addEventListener("click", () => {
        cancelCapture?.();
        btn.textContent = "press a key..."; btn.classList.add("capture"); btn.dataset.capture = "1";
        const done = (code?: string) => {
          window.removeEventListener("keydown", on, true);
          if (cancelCapture === cancel) cancelCapture = null;
          delete btn.dataset.capture; btn.classList.remove("capture");
          if (code) { prefs.bind(a.id, code); onChange(); render(); } else btn.textContent = keyLabel(p.bindings[a.id]);
        };
        const cancel = () => done();
        const on = (e: KeyboardEvent) => {
          // closing Settings only hides it, so a capture can outlive the screen: drop it and let the key through
          if (!btn.isConnected || btn.getClientRects?.().length === 0) { done(); return; }
          e.preventDefault(); e.stopPropagation(); done(e.code === "Escape" ? undefined : e.code);
        };
        cancelCapture = cancel;
        window.addEventListener("keydown", on, true);
      });
      t.append(h("div", { class: "brow2" }, h("span", null, a.label), btn));
    }
    return t;
  }

  const defs: Array<[TabId, string, () => Array<HTMLElement | null>]> = [["graphics", "Graphics", graphics], ["audio", "Audio", audio], ["controls", "Controls", controls], ["access", "Access", access]];
  let cur: TabId = opts.startTab ?? lastTab;
  function render() {
    cancelCapture?.();
    lastTab = cur;
    const keep = body.scrollTop;
    const active = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const focusId = active && (tabs.contains(active) || body.contains(active)) ? active.id : "";
    clear(tabs); clear(body);
    for (const [id, label] of defs) tabs.append(h("button", { class: `tab${cur === id ? " on" : ""}`, id: `set-tab-${id}`, type: "button", role: "tab", "aria-selected": String(cur === id), ...(cur === id ? { "data-autofocus": "1" } : {}), on: { click: () => { cur = id; render(); body.scrollTop = 0; } } }, label));
    for (const el of defs.find((d) => d[0] === cur)![2]()) if (el) body.append(el);
    body.scrollTop = keep;
    if (focusId) {
      const target = (tabs.querySelector(`#${focusId}`) ?? body.querySelector(`#${focusId}`)) as HTMLButtonElement | null;
      if (target && !target.disabled) target.focus({ preventScroll: true });
    }
  }
  render();
  void DEFAULT_PREFS;
  return h("div", { class: "settings sx" }, tabs, body);
}
