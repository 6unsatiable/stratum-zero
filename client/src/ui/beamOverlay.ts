/**
 * Screen overlay for two private states: a Shadowcaster wash-out (0..1, slow fade, never a flash) and The Weight's pin prompt.
 * Reduce flashing / Soft scares swap the pale wash for a dark vignette.
 */
let wash: HTMLDivElement | null = null, pin: HTMLDivElement | null = null;
let lastCalm: boolean | null = null, lastOp = "", lastPinned: boolean | null = null;
export function showBeam(exposure: number, pinned: boolean, calm: boolean): void {
  if (!wash) {
    if (exposure <= 0 && !pinned) return;
    wash = document.createElement("div"); wash.id = "beam-wash"; wash.setAttribute("aria-hidden", "true");
    wash.style.cssText = "position:fixed;inset:0;pointer-events:none;opacity:0;transition:opacity .45s linear;z-index:4";
    pin = document.createElement("div"); pin.id = "pin-hint"; pin.setAttribute("role", "alert");
    pin.textContent = "PINNED: swing, or wait for a teammate";
    pin.style.cssText = "position:fixed;left:0;right:0;top:62%;text-align:center;pointer-events:none;z-index:5;font:bold 16px monospace;color:#ece9dd;text-shadow:0 0 4px #000,0 0 2px #000;display:none";
    document.body.append(wash, pin);
    lastCalm = null; lastOp = ""; lastPinned = null;
  }
  if (calm !== lastCalm) {
    lastCalm = calm;
    wash.style.background = calm ? "radial-gradient(ellipse at center, transparent 20%, rgba(0,0,0,0.95) 90%)" : "radial-gradient(ellipse at center, rgba(255,250,230,0.75), rgba(255,246,215,0.95))";
  }
  const op = String(Math.max(0, Math.min(1, exposure)) * (calm ? 1 : 0.7));
  if (op !== lastOp) { lastOp = op; wash.style.opacity = op; }
  if (pinned !== lastPinned) { lastPinned = pinned; pin!.style.display = pinned ? "block" : "none"; }
}
