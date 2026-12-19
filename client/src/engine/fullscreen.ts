/** Fullscreen helper: enters on play, re-enters on next tap if the player left it, optional manual toggle button. */
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };

const KEY = "sz_autofs";
export const isFullscreen = () => !!((document as FsDoc).fullscreenElement || (document as FsDoc).webkitFullscreenElement);
export const autoFullscreen = () => localStorage.getItem(KEY) !== "0";
export const setAutoFullscreen = (v: boolean) => localStorage.setItem(KEY, v ? "1" : "0");

type KbLock = { lock?: (keys?: string[]) => Promise<void>; unlock?: () => void };
const kb = () => (navigator as Navigator & { keyboard?: KbLock }).keyboard;
let tipShown = false;
let notify: (msg: string) => void = () => {};
/** Where the one-time "close panels with E" tip goes (the HUD notice). */
export const setFullscreenNotice = (fn: (msg: string) => void) => { notify = fn; };

/** Chromium/Edge: deliver a short Esc press to the page instead of exiting fullscreen (a 1 s hold still exits). */
async function lockEscape(): Promise<void> {
  const k = kb();
  if (k?.lock) { try { await k.lock(["Escape"]); } catch { /* unsupported context / denied */ } return; }
  if (!tipShown && isFullscreen()) { tipShown = true; notify("Tip: close panels with E to stay fullscreen"); }
}
function unlockEscape(): void { try { kb()?.unlock?.(); } catch { /* ignore */ } }

export async function enterFullscreen(): Promise<void> {
  if (isFullscreen()) return;
  const el = document.documentElement as FsEl;
  try {
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: "hide" } as FullscreenOptions);
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
  } catch { /* needs a user gesture / unsupported (iPhone Safari) */ }
  if (isFullscreen()) void lockEscape();
  // Landscape reads best on phones; only allowed while fullscreen.
  try { await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape"); } catch { /* ignore */ }
}

export async function exitFullscreen(): Promise<void> {
  try {
    if (document.exitFullscreen && isFullscreen()) await document.exitFullscreen();
    else (document as FsDoc).webkitExitFullscreen?.();
  } catch { /* ignore */ }
}

document.addEventListener("fullscreenchange", () => { if (isFullscreen()) void lockEscape(); else unlockEscape(); });
document.addEventListener("webkitfullscreenchange", () => { if (isFullscreen()) void lockEscape(); else unlockEscape(); });

export const toggleFullscreen = () => (isFullscreen() ? exitFullscreen() : enterFullscreen());

/**
 * While `active()` is true and auto-fullscreen is on, the next tap/click/keypress re-enters fullscreen
 * (browsers only allow it from a gesture). Adds a small corner toggle button.
 */
export function installFullscreen(active: () => boolean): void {
  const retry = () => { if (active() && autoFullscreen() && !isFullscreen()) void enterFullscreen(); };
  addEventListener("pointerdown", retry, true);
  addEventListener("keydown", (e) => {
    if (e.key === "F11" ) { e.preventDefault(); void toggleFullscreen(); return; }
    if (e.key === "Enter" && e.altKey) { e.preventDefault(); void toggleFullscreen(); return; }
    retry();
  }, true);

  // Fullscreen lost mid-run (e.g. native Esc): tiny non-blocking hint; the next click/key re-requests once (no auto-spam).
  const tip = document.createElement("div");
  tip.id = "fs-hint"; tip.textContent = "Press F11 / click to return to fullscreen";
  tip.style.cssText = "position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:150;padding:4px 10px;font:12px monospace;color:#e8e0c8;background:rgba(12,11,9,.6);border:1px solid #6c6858;pointer-events:none;display:none";
  document.body.appendChild(tip);
  let tipT = 0;
  const onChange = () => {
    clearTimeout(tipT);
    if (isFullscreen() || !active() || !autoFullscreen()) { tip.style.display = "none"; return; }
    tip.style.display = "block"; tipT = window.setTimeout(() => { tip.style.display = "none"; }, 6000);
  };
  document.addEventListener("fullscreenchange", onChange); document.addEventListener("webkitfullscreenchange", onChange);

  if (!document.fullscreenEnabled && !(document as FsDoc & { webkitFullscreenEnabled?: boolean }).webkitFullscreenEnabled) return;
  const b = document.createElement("button");
  b.id = "fs-btn"; b.type = "button"; b.setAttribute("aria-label", "Toggle fullscreen"); b.title = "Fullscreen (F11 / Alt+Enter)";
  b.textContent = "⛶";
  b.style.cssText = "position:fixed;top:max(6px,env(safe-area-inset-top));left:max(6px,env(safe-area-inset-left));z-index:150;width:34px;height:34px;padding:0;font:bold 18px monospace;color:#e8e0c8;background:rgba(12,11,9,.55);border:1px solid #6c6858;cursor:pointer;opacity:.55";
  b.addEventListener("pointerdown", (e) => e.stopPropagation());
  b.addEventListener("click", (e) => { e.stopPropagation(); void toggleFullscreen(); });
  document.body.appendChild(b);
  const sync = () => { b.style.opacity = isFullscreen() ? ".25" : ".7"; };
  document.addEventListener("fullscreenchange", sync); document.addEventListener("webkitfullscreenchange", sync); sync();
}
